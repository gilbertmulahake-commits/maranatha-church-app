import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'

const postmarkWebhookSchema = z.object({
  ID: z.number().optional(),
  Type: z.string(),
  TypeCode: z.number().optional(),
  // Postmark uses Email for bounce/complaint, Recipient for other event types.
  Email: z.string().min(1).optional(),
  Recipient: z.string().min(1).optional(),
  BouncedAt: z.string().optional(),
  Details: z.string().optional(),
  Metadata: z.object({ campaign_id: z.string().optional() }).optional(),
})

function timingSafeEqualStr(a: string, b: string): boolean {
  const aBuf = Buffer.from(a)
  const bBuf = Buffer.from(b)
  if (aBuf.length !== bBuf.length) return false
  return timingSafeEqual(aBuf, bBuf)
}

export async function POST(request: Request) {
  // 1. Token auth — fail-closed if secret is not configured
  const expectedSecret = process.env.POSTMARK_WEBHOOK_SECRET
  if (!expectedSecret) {
    console.error('POSTMARK_WEBHOOK_SECRET is not configured — refusing webhook')
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 500 })
  }

  const providedToken = new URL(request.url).searchParams.get('token') ?? ''
  if (!timingSafeEqualStr(providedToken, expectedSecret)) {
    console.warn('Postmark webhook: invalid token — rejecting')
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // 2. Parse + validate body. Valid token → trusted sender (Postmark);
  //    malformed body is a Postmark-side issue — log + ack, don't retry.
  let body: unknown
  try {
    body = await request.json()
  } catch {
    console.error('Postmark webhook: invalid JSON body — ack')
    return NextResponse.json({ ok: true })
  }

  const parsed = postmarkWebhookSchema.safeParse(body)
  if (!parsed.success) {
    console.error('Postmark webhook: schema validation failed', parsed.error.issues)
    return NextResponse.json({ ok: true })
  }

  const payload = parsed.data

  // 3. Branch on Type. Unknown event types → ack-and-ignore.
  try {
    if (payload.Type === 'HardBounce') {
      await handleBounce(payload.Email ?? payload.Recipient, true, payload.ID)
    } else if (payload.Type === 'SoftBounce') {
      await handleBounce(payload.Email ?? payload.Recipient, false, payload.ID)
    } else if (payload.Type === 'SpamComplaint') {
      await handleComplaint(payload.Email ?? payload.Recipient, payload.ID)
    } else if (payload.Type === 'Delivery') {
      await handleDelivery(payload.Email ?? payload.Recipient, payload.Metadata?.campaign_id)
    }
  } catch (err) {
    // Log the error.
    console.error('Postmark webhook processing error:', err)

    // Distinguish transient infrastructure errors from data-level no-ops:
    //   - DB unreachable / connection timeout → 500 → Postmark retries (30 min)
    //   - Any other processing error          → 200 → ack-and-move-on (retry won't help)
    //
    // Prisma P1001 (can't reach) and P1017 (connection closed) are the
    // transient cases. Anything else is treated as a data issue — already
    // logged, no retry needed.
    const code = (err as { code?: string }).code
    if (code === 'P1001' || code === 'P1017' || code === 'P2024') {
      return NextResponse.json(
        { error: 'Database temporarily unavailable — retry' },
        { status: 500 }
      )
    }
  }

  return NextResponse.json({ ok: true })
}

async function handleBounce(
  email: string | undefined,
  hard: boolean,
  postmarkId: number | undefined
) {
  if (!email) {
    console.error('Postmark bounce without Email/Recipient — ignoring')
    return
  }

  // Most recent Sent BroadcastRecipient for this email. A bounce arriving
  // after the campaign was marked Completed is still matched.
  const recipient = await prisma.broadcastRecipient.findFirst({
    where: { email, status: 'Sent' },
    orderBy: { sent_at: 'desc' },
    select: { id: true },
  })

  if (!recipient) {
    console.warn(
      `Postmark bounce for ${email} — no Sent BroadcastRecipient found (may be non-broadcast email or already processed)`
    )
    return
  }

  await prisma.$transaction(async (tx) => {
    await tx.broadcastRecipient.update({
      where: { id: recipient.id },
      data: { status: 'Bounced' },
    })
    if (hard) {
      await tx.emailOptOut.upsert({
        where: { email },
        create: { email, reason: 'HardBounce' },
        update: {}, // already opted out — no-op
      })
    }
  })

  console.log(
    `Postmark ${hard ? 'HardBounce' : 'SoftBounce'} recorded for ${email} (recipient ${recipient.id}, postmark ID ${postmarkId ?? 'n/a'})`
  )
}

async function handleComplaint(
  email: string | undefined,
  postmarkId: number | undefined
) {
  if (!email) {
    console.error('Postmark SpamComplaint without Email/Recipient — ignoring')
    return
  }

  const recipient = await prisma.broadcastRecipient.findFirst({
    where: { email, status: 'Sent' },
    orderBy: { sent_at: 'desc' },
    select: { id: true },
  })

  if (!recipient) {
    console.warn(`Postmark SpamComplaint for ${email} — no Sent BroadcastRecipient found`)
    return
  }

  await prisma.$transaction(async (tx) => {
    await tx.broadcastRecipient.update({
      where: { id: recipient.id },
      data: { status: 'Failed', error_message: 'SpamComplaint' },
    })
    await tx.emailOptOut.upsert({
      where: { email },
      create: { email, reason: 'SpamComplaint' },
      update: {},
    })
  })

  console.log(
    `Postmark SpamComplaint recorded for ${email} (recipient ${recipient.id}, postmark ID ${postmarkId ?? 'n/a'})`
  )
}

/**
 * Unit 27D Part A: Postmark Delivery event -> Sent becomes Delivered.
 * Idempotent (Sent-only); no audit (no authenticated actor).
 */
async function handleDelivery(email: string | undefined, campaignId: string | undefined) {
  if (!email) {
    console.error("Postmark Delivery without Email/Recipient - ignoring")
    return
  }

  if (campaignId) {
    await prisma.broadcastRecipient.updateMany({
      where: { email, campaign_id: campaignId, status: "Sent" },
      data: { status: "Delivered" },
    })
    return
  }

  // No campaign metadata - fall back to the most recent Sent recipient.
  const recipient = await prisma.broadcastRecipient.findFirst({
    where: { email, status: "Sent" },
    orderBy: { sent_at: "desc" },
    select: { id: true },
  })
  if (recipient) {
    await prisma.broadcastRecipient.update({ where: { id: recipient.id }, data: { status: "Delivered" } })
  }
}
