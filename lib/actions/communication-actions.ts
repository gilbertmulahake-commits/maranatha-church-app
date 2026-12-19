'use server'

import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { inngest } from '@/lib/inngest/client'
import { logAudit } from '@/lib/actions/audit-actions'
import { verifyCommunicationsAccess } from '@/lib/auth/guards'
import { PRISMA_TRANSACTION_TIMEOUT } from '@/lib/constants'

const SEGMENT_TYPES = ['ALL_PASTORS', 'ALL_TREASURERS', 'REGION', 'PASTORATE'] as const
type SegmentType = typeof SEGMENT_TYPES[number]

const CampaignSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(200, 'Subject is too long (max 200 chars)'),
  body_html: z.string().trim().min(1, 'Message body is required').max(10000, 'Message body is too long (max 10,000 chars)'),
  segment_type: z.enum(SEGMENT_TYPES),
  segment_value: z.string().trim().optional().nullable(),
}).refine(
  (data) => {
    if ((data.segment_type === 'REGION' || data.segment_type === 'PASTORATE') && !data.segment_value) {
      return false
    }
    return true
  },
  {
    message: 'Please select a Region or Pastorate for this segment type',
    path: ['segment_value'],
  }
)

export type CampaignRow = {
  id: string
  subject: string
  segment_type: string
  segment_label: string
  status: string
  recipient_count: number
  sent_at: string | null
  created_by: string
  created_at: string
}

export type CreateCampaignResult =
  | { success: true; campaignId: string; recipientCount: number }
  | { error: string }

async function resolveRecipients(
  segmentType: SegmentType,
  segmentValue: string | null
): Promise<{ id: string; email: string }[]> {
  const where: Prisma.UserWhereInput = { is_active: true }

  if (segmentType === 'ALL_PASTORS') {
    where.role = { in: ['LOCAL_PASTOR', 'PASTORATE_PASTOR', 'REGIONAL_CHAIRMAN'] }
  } else if (segmentType === 'ALL_TREASURERS') {
    where.role = { in: ['CHURCH_TREASURER', 'REGIONAL_TREASURER'] }
  } else if (segmentType === 'REGION') {
    where.region_id = segmentValue ?? '__missing__'
  } else if (segmentType === 'PASTORATE') {
    where.pastorate_id = segmentValue ?? '__missing__'
  }

  const users = await prisma.user.findMany({
    where,
    select: { id: true, email: true },
  })

  if (users.length === 0) return []

  // Fetch opt-out list (typically tiny) — filter in JS to avoid a large IN clause
  const optOuts = await prisma.emailOptOut.findMany({ select: { email: true } })
  const optOutSet = new Set(optOuts.map(o => o.email))

  return users.filter(u => !optOutSet.has(u.email))
}

export async function createBroadcastCampaign(formData: FormData): Promise<CreateCampaignResult> {
  try {
    const { dbUser } = await verifyCommunicationsAccess()
    const creatorEmail = dbUser.email

    const raw = {
      subject: formData.get('subject') ?? '',
      body_html: formData.get('body_html') ?? '',
      segment_type: formData.get('segment_type') ?? '',
      segment_value: formData.get('segment_value') ?? null,
    }

    const parsed = CampaignSchema.safeParse(raw)
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? 'Invalid campaign data' }
    }

    const { subject, body_html, segment_type } = parsed.data
    // Normalize `string | null | undefined` → `string | null` — Zod .optional()
    // makes the parsed value `undefined`-able; downstream helpers expect `string | null`.
    const segment_value = parsed.data.segment_value ?? null

    const recipients = await resolveRecipients(segment_type, segment_value)

    // ── Zero recipients — mark Completed and skip Inngest (spec B5) ───────
    if (recipients.length === 0) {
      const campaign = await prisma.broadcastCampaign.create({
        data: {
          subject,
          body_html,
          segment_type,
          segment_value: segment_value || null,
          status: 'Completed',
          created_by: creatorEmail,
        },
      })

      await logAudit({
        action: 'BROADCAST_CAMPAIGN_CREATED',
        entity: 'BroadcastCampaign',
        entityId: campaign.id,
        beforeData: null,
        afterData: {
          subject,
          segment_type,
          segment_value,
          recipient_count: 0,
          status: 'Completed',
        },
      })

      return { success: true, campaignId: campaign.id, recipientCount: 0 }
    }

    // ── Transaction: create campaign + recipients ─────────────────────────
    const campaign = await prisma.$transaction(
      async (tx) => {
        const newCampaign = await tx.broadcastCampaign.create({
          data: {
            subject,
            body_html,
            segment_type,
            segment_value: segment_value || null,
            status: 'Sending',
            created_by: creatorEmail,
          },
        })

        await tx.broadcastRecipient.createMany({
          data: recipients.map(r => ({
            campaign_id: newCampaign.id,
            user_id: r.id,
            email: r.email,
            status: 'Pending',
          })),
        })

        return newCampaign
      },
      { timeout: PRISMA_TRANSACTION_TIMEOUT, maxWait: 10000 }
    )

    // ── Fire Inngest (outside transaction, non-fatal — sweep will pick up) ──
    try {
      await inngest.send({
        name: 'broadcast/queued',
        data: { campaignId: campaign.id },
      })
    } catch (err) {
      console.error('Inngest broadcast/queued send failed (will be picked up by sweep):', err)
    }

    // ── Audit (post-commit, per architecture.md § 8) ──────────────────────
    await logAudit({
      action: 'BROADCAST_CAMPAIGN_CREATED',
      entity: 'BroadcastCampaign',
      entityId: campaign.id,
      beforeData: null,
      afterData: {
        subject,
        segment_type,
        segment_value,
        recipient_count: recipients.length,
        status: 'Sending',
      },
    })

    return { success: true, campaignId: campaign.id, recipientCount: recipients.length }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create campaign'
    return { error: message }
  }
}

export async function getCampaigns(): Promise<CampaignRow[]> {
  try {
    await verifyCommunicationsAccess()

    const campaigns = await prisma.broadcastCampaign.findMany({
      orderBy: { created_at: 'desc' },
      include: { _count: { select: { recipients: true } } },
    })

    const regionIds = campaigns
      .filter(c => c.segment_type === 'REGION' && c.segment_value)
      .map(c => c.segment_value as string)
    const pastorateIds = campaigns
      .filter(c => c.segment_type === 'PASTORATE' && c.segment_value)
      .map(c => c.segment_value as string)

    const [regions, pastorates, sentStats] = await Promise.all([
      regionIds.length
        ? prisma.region.findMany({ where: { id: { in: regionIds } }, select: { id: true, name: true } })
        : Promise.resolve([] as { id: string; name: string }[]),
      pastorateIds.length
        ? prisma.pastorate.findMany({ where: { id: { in: pastorateIds } }, select: { id: true, name: true } })
        : Promise.resolve([] as { id: string; name: string }[]),
      prisma.broadcastRecipient.groupBy({
        by: ['campaign_id'],
        where: { sent_at: { not: null } },
        _max: { sent_at: true },
      }),
    ])

    const regionMap = new Map(regions.map(r => [r.id, r.name]))
    const pastorateMap = new Map(pastorates.map(p => [p.id, p.name]))
    const sentAtMap = new Map(sentStats.map(s => [s.campaign_id, s._max.sent_at]))

    const STATIC_LABELS: Record<string, string> = {
      ALL_PASTORS: 'All Pastors',
      ALL_TREASURERS: 'All Treasurers',
    }

    return campaigns.map(c => {
      let segment_label: string
      if (c.segment_type === 'REGION' && c.segment_value) {
        segment_label = `Region: ${regionMap.get(c.segment_value) ?? 'Unknown'}`
      } else if (c.segment_type === 'PASTORATE' && c.segment_value) {
        segment_label = `Pastorate: ${pastorateMap.get(c.segment_value) ?? 'Unknown'}`
      } else {
        segment_label = STATIC_LABELS[c.segment_type] ?? c.segment_type
      }

      return {
        id: c.id,
        subject: c.subject,
        segment_type: c.segment_type,
        segment_label,
        status: c.status,
        recipient_count: c._count.recipients,
        sent_at: sentAtMap.get(c.id)?.toISOString() ?? null,
        created_by: c.created_by,
        created_at: c.created_at.toISOString(),
      }
    })
  } catch (error) {
    console.error('Failed to fetch campaigns:', error)
    return []
  }
}