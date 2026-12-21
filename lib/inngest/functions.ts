import { inngest } from './client'
import { prisma } from '@/lib/prisma'
import { getPostmarkClient, getPostmarkFromEmail } from '@/lib/email/postmark'
import { renderEmail } from '@/lib/email/render'
import { ReceiptEmail } from '@/lib/email/templates/receipt'
import { StatementEmail } from '@/lib/email/templates/statement'
import type { Role } from '@prisma/client'
import type {
  EmailReceiptPayload,
  EmailStatementPayload,
  SmsPayload,
} from '@/lib/actions/notification-actions'

const MAX_RETRIES = 5

async function processOne(outboxId: string) {
  const row = await prisma.notificationOutbox.findUnique({
    where: { id: outboxId },
  })

  if (!row || row.status === 'Sent' || row.status === 'Failed') {
    return
  }

  try {
    if (row.type === 'EMAIL' || row.type === 'STATEMENT') {
      const payload = row.payload_json as unknown as
        | EmailReceiptPayload
        | EmailStatementPayload

      let html: string
      let subject: string

      if (payload.kind === 'receipt') {
        html = await renderEmail(ReceiptEmail(payload))
        subject = `Payment Receipt — ${payload.churchName}`
      } else if (payload.kind === 'statement') {
        html = await renderEmail(StatementEmail(payload))
        subject = `Monthly Statement — ${payload.period}`
      } else {
        throw new Error(`Unknown email payload kind: ${(payload as { kind?: string }).kind}`)
      }

      await getPostmarkClient().sendEmail({
        From: getPostmarkFromEmail(),
        To: payload.to,
        Subject: subject,
        HtmlBody: html,
        MessageStream: 'outbound',
      })
    } else if (row.type === 'SMS') {
      const payload = row.payload_json as unknown as SmsPayload
      const { sendSms } = await import('@/lib/actions/sms-actions')
      await sendSms(payload.to, payload.message, 'Receipt')
    } else {
      throw new Error(`Unknown outbox type: ${row.type}`)
    }

    await prisma.notificationOutbox.update({
      where: { id: outboxId },
      data: { status: 'Sent', sent_at: new Date() },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const newRetryCount = row.retry_count + 1

    await prisma.notificationOutbox.update({
      where: { id: outboxId },
      data: {
        retry_count: newRetryCount,
        status: newRetryCount >= MAX_RETRIES ? 'Failed' : 'Pending',
        error_message: message,
      },
    })

    throw err
  }
}

export const processOutboxEvent = inngest.createFunction(
  {
    id: 'process-outbox-event',
    retries: 3,
    triggers: { event: 'notification/queued' },
  },
  async ({ event }) => {
    const outboxId = event.data.outboxId as string
    await processOne(outboxId)
    return { processed: outboxId }
  }
)

/**
 * Safety-net sweep: every 5 minutes, picks up Pending rows older than 5 minutes.
 * Guarantees eventual delivery even if the initial inngest.send() was lost.
 */
export const sweepPendingOutbox = inngest.createFunction(
  {
    id: 'sweep-pending-outbox',
    triggers: { cron: '*/5 * * * *' },
  },
  async () => {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000)

    const pending = await prisma.notificationOutbox.findMany({
      where: {
        status: 'Pending',
        retry_count: { lt: MAX_RETRIES },
        created_at: { lt: fiveMinutesAgo },
      },
      take: 50,
      orderBy: { created_at: 'asc' },
    })

    const results: string[] = []
    for (const row of pending) {
      try {
        await processOne(row.id)
        results.push(`sent:${row.id}`)
      } catch {
        results.push(`retry:${row.id}`)
      }
    }

    return { swept: results.length, details: results }
  }
)

// ─── Unit 27B.2 — Broadcast Email fan-out ────────────────────────────────────

/**
 * Salutation engine (Unit 27B.2). Per amended spec:
 *   title + first_name                  → "{title} {first_name}"
 *   title only                          → "{title}"
 *   no title, LOCAL_PASTOR/PASTORATE    → "Pastor {first_name}"
 *   no title, other role, first_name    → "{first_name}"
 *   nothing at all                      → "Friend"
 *
 * One consumer today (processBroadcastBatch). If a preview ever lands in the
 * CreateCampaignDialog, extract to lib/utils/salutation.ts.
 */
function buildSalutation(user: {
  title: string | null
  first_name: string | null
  role: Role
}): string {
  const title = user.title?.trim() || null
  const first = user.first_name?.trim() || null

  if (title && first) return `${title} ${first}`
  if (title) return title
  if (first && (user.role === 'LOCAL_PASTOR' || user.role === 'PASTORATE_PASTOR')) {
    return `Pastor ${first}`
  }
  if (first) return first
  return 'Friend'
}

/**
 * Escape an untrusted string before interpolation into an HTML template.
 * `body_html` itself is intentionally NOT escaped (user-authored HTML).
 */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

async function maybeCompleteCampaign(campaignId: string): Promise<void> {
  const pendingCount = await prisma.broadcastRecipient.count({
    where: { campaign_id: campaignId, status: 'Pending' },
  })
  if (pendingCount === 0) {
    await prisma.broadcastCampaign.updateMany({
      where: { id: campaignId, status: 'Sending' },
      data: { status: 'Completed' },
    })
  }
}

export const processBroadcastCampaign = inngest.createFunction(
  {
    id: 'process-broadcast-campaign',
    retries: 3,
    triggers: { event: 'broadcast/queued' },
  },
  async ({ event, step }) => {
    const campaignId = event.data.campaignId as string

    const campaign = await prisma.broadcastCampaign.findUnique({
      where: { id: campaignId },
      select: { id: true, status: true },
    })

    if (!campaign) {
      console.error(`processBroadcastCampaign: campaign ${campaignId} not found`)
      return { campaignId, error: 'campaign not found' }
    }

    if (campaign.status === 'Completed' || campaign.status === 'Failed') {
      return { campaignId, skipped: true, status: campaign.status }
    }

    const pending = await prisma.broadcastRecipient.findMany({
      where: { campaign_id: campaignId, status: 'Pending' },
      select: { id: true },
      orderBy: { id: 'asc' },
    })

    if (pending.length === 0) {
      await maybeCompleteCampaign(campaignId)
      return { campaignId, batches: 0, completed: true }
    }

    const CHUNK_SIZE = 100
    const chunks: string[][] = []
    for (let i = 0; i < pending.length; i += CHUNK_SIZE) {
      chunks.push(pending.slice(i, i + CHUNK_SIZE).map(r => r.id))
    }

    await step.sendEvent(
      'spawn-batches',
      chunks.map(chunk => ({
        name: 'broadcast/batch',
        data: { campaignId, recipientIds: chunk },
      }))
    )

    return { campaignId, batches: chunks.length, recipientCount: pending.length }
  }
)

export const processBroadcastBatch = inngest.createFunction(
  {
    id: 'process-broadcast-batch',
    retries: 3,
    concurrency: { limit: 5 },
    triggers: { event: 'broadcast/batch' },
  },
  async ({ event }) => {
    const campaignId = event.data.campaignId as string
    const recipientIds = event.data.recipientIds as string[]

    const campaign = await prisma.broadcastCampaign.findUnique({
      where: { id: campaignId },
    })

    if (!campaign) {
      console.error(`processBroadcastBatch: campaign ${campaignId} not found`)
      return { campaignId, processed: 0, error: 'campaign not found' }
    }

    const recipients = await prisma.broadcastRecipient.findMany({
      where: { id: { in: recipientIds }, status: 'Pending' },
    })

    if (recipients.length === 0) {
      await maybeCompleteCampaign(campaignId)
      return { campaignId, processed: 0 }
    }

    const userIds = Array.from(new Set(recipients.map(r => r.user_id)))
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, title: true, first_name: true, role: true },
    })
    const userMap = new Map(users.map(u => [u.id, u]))

    type EmailBatchItem = {
      From: string
      To: string
      Subject: string
      HtmlBody: string
      MessageStream: string
    }

    const payloads: EmailBatchItem[] = []
    // Parallel array — payloads[i] belongs to payloadRecipientIds[i]. Primary
    // response mapping (see below) zips by index; this array is the reliable
    // link between a Postmark response and its BroadcastRecipient row.
    const payloadRecipientIds: string[] = []
    // Fallback lookup for the (defensive) response-length-mismatch path.
    const recipientIdByEmail = new Map<string, string>()
    const orphanRecipientIds: string[] = []

    for (const r of recipients) {
      const user = userMap.get(r.user_id)
      if (!user) {
        // Orphan — User row deleted after campaign creation. Mark Failed so
        // the sweep doesn't keep re-queueing them forever.
        orphanRecipientIds.push(r.id)
        continue
      }
      const salutation = buildSalutation(user)
      const html = campaign.body_html.replace(
        /\{\{\s*salutation\s*\}\}/g,
        escapeHtml(salutation)
      )
      payloads.push({
        From: getPostmarkFromEmail(),
        To: r.email,
        Subject: campaign.subject,
        HtmlBody: html,
        MessageStream: 'broadcast',
      })
      payloadRecipientIds.push(r.id)
      recipientIdByEmail.set(r.email.toLowerCase(), r.id)
    }

    if (orphanRecipientIds.length > 0) {
      await prisma.broadcastRecipient.updateMany({
        where: { id: { in: orphanRecipientIds } },
        data: { status: 'Failed', error_message: 'User row no longer exists' },
      })
    }

    if (payloads.length === 0) {
      await maybeCompleteCampaign(campaignId)
      return { campaignId, processed: 0, orphans: orphanRecipientIds.length }
    }

    // Batch-level failures (network, auth, rate limit) → throw, Inngest retries.
    // Recipients stay Pending; the sweep is the safety net after retries exhaust.
    const responses = await getPostmarkClient().sendEmailBatch(payloads)

    // Postmark's sendEmailBatch preserves input order in the response per
    // their API contract (server-side "messages" array, one entry per input).
    // PRIMARY mapping: index-based zip (payloadRecipientIds[i] ↔ responses[i]).
    // FALLBACK: To-address lookup — only fires if the response length diverges
    // from the payload length, which would mean the API contract broke. In that
    // case we log loudly rather than silently dropping recipients.
    if (responses.length !== payloads.length) {
      console.error(
        `processBroadcastBatch: Postmark response length mismatch for campaign ${campaignId} — sent ${payloads.length}, received ${responses.length}; falling back to To-address matching for unmapped entries`
      )
    }

    const now = new Date()
    let sentCount = 0
    let failedCount = 0
    let unmappedCount = 0

    for (let i = 0; i < responses.length; i++) {
      const resp = responses[i]
      const toAddress = resp.To?.toLowerCase()
      const recipientId =
        payloadRecipientIds[i] ??
        (toAddress ? recipientIdByEmail.get(toAddress) : undefined)

      if (!recipientId) {
        unmappedCount++
        console.error(
          `processBroadcastBatch: cannot map Postmark response to a BroadcastRecipient (campaign=${campaignId}, index=${i}, To=${resp.To ?? '<undefined>'}, ErrorCode=${resp.ErrorCode}, Message=${resp.Message})`
        )
        continue
      }

      if (resp.ErrorCode === 0) {
        await prisma.broadcastRecipient.update({
          where: { id: recipientId },
          data: { status: 'Sent', sent_at: now, error_message: null },
        })
        sentCount++
      } else {
        await prisma.broadcastRecipient.update({
          where: { id: recipientId },
          data: {
            status: 'Failed',
            error_message: `${resp.ErrorCode}: ${resp.Message}`.slice(0, 500),
          },
        })
        failedCount++
      }
    }

    await maybeCompleteCampaign(campaignId)

    return {
      campaignId,
      processed: responses.length,
      sent: sentCount,
      failed: failedCount,
      unmapped: unmappedCount,
      orphans: orphanRecipientIds.length,
    }
  }
)

/**
 * Safety-net sweep for broadcast campaigns. Every 5 min, finds campaigns in
 * `Sending` with at least one `Pending` recipient whose campaign is older
 * than 5 minutes, and re-fires `broadcast/queued`.
 *
 * NOTE: `BroadcastRecipient` has no `created_at` column — campaign and
 * recipients are created in the same transaction, so campaign.created_at is
 * the correct proxy for "recipient older than 5 min".
 *
 * ⚠ Known race: if the sweep refires while a batch is still in flight, the
 * batch will re-load the same Pending recipients and send duplicate emails.
 * No claim mechanism exists in the schema (no retry_count, no intermediate
 * state). Logged for Step 12 — see progress-tracker / current-issues.
 */
export const sweepBroadcastCampaigns = inngest.createFunction(
  {
    id: 'sweep-broadcast-campaigns',
    triggers: { cron: '*/5 * * * *' },
  },
  async () => {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000)

    const stuck = await prisma.broadcastCampaign.findMany({
      where: {
        status: 'Sending',
        created_at: { lt: fiveMinutesAgo },
        recipients: { some: { status: 'Pending' } },
      },
      take: 50,
      orderBy: { created_at: 'asc' },
      select: { id: true },
    })

    const results: string[] = []
    for (const campaign of stuck) {
      try {
        await inngest.send({
          name: 'broadcast/queued',
          data: { campaignId: campaign.id },
        })
        results.push(`requeued:${campaign.id}`)
      } catch (err) {
        console.error(`sweepBroadcastCampaigns: requeue failed for ${campaign.id}:`, err)
        results.push(`error:${campaign.id}`)
      }
    }

    return { swept: results.length, details: results }
  }
)