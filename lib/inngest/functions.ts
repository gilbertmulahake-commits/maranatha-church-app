import { inngest } from './client'
import { prisma } from '@/lib/prisma'
import { getPostmarkClient, getPostmarkFromEmail } from '@/lib/email/postmark'
import { getBroadcastFromEmail, getBroadcastReplyTo } from '@/lib/email/postmark'
import { buildSalutation, interpolateSalutation } from '@/lib/email/salutation'
import { buildUnsubscribeUrl } from '@/lib/email/unsubscribe-token'
import { downloadObject } from '@/lib/storage/broadcast-attachments'
import { renderEmail } from '@/lib/email/render'
import { ReceiptEmail } from '@/lib/email/templates/receipt'
import { StatementEmail } from '@/lib/email/templates/statement'
import {
  claimPendingRecipients,
  releaseClaimSent,
  releaseClaimPermanent,
  releaseClaimTransient,
  reclaimStale,
  maybeCompleteCampaign,
  ensureRecipientsExist,
  isTransientPostmarkError,
} from '@/lib/email/broadcast-dispatch'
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

// ─── Unit 27D (Part B) — Claim-based broadcast dispatch ──────────────────────
//
// Issue 5 fix: the old fan-out (processBroadcastCampaign → broadcast/batch →
// processBroadcastBatch) had no claim mechanism — the sweep could re-fire
// while a batch was in flight, re-loading the same Pending recipients and
// sending duplicates. The new dispatch claims Pending → Sending with
// claimed_at via updateMany (WHERE status='Pending'), so concurrent
// invocations cannot double-claim. Sweep recovers stale claims and re-fires.

export const processBroadcastCampaign = inngest.createFunction(
  {
    id: 'process-broadcast-campaign',
    retries: 3,
    triggers: { event: 'broadcast/queued' },
  },
  async ({ event }) => {
    const campaignId = event.data.campaignId as string

    const campaign = await prisma.broadcastCampaign.findUnique({
      where: { id: campaignId },
    })

    if (!campaign) {
      console.error(`processBroadcastCampaign: campaign ${campaignId} not found`)
      return { campaignId, error: 'campaign not found' }
    }

    if (campaign.status !== 'Sending') {
      return { campaignId, skipped: true, status: campaign.status }
    }

    // Scheduled campaigns transition Scheduled → Sending in the sweep and
    // never create recipient rows at schedule time (opt-outs between schedule
    // and dispatch must be respected). The send-now path creates rows in
    // dispatchBroadcastCampaign — for that path this call is a no-op.
    await ensureRecipientsExist(campaignId)

    const broadcastFrom = getBroadcastFromEmail()
    const broadcastReplyTo = getBroadcastReplyTo()

    let totalSent = 0
    let totalFailed = 0
    let totalUnmapped = 0
    let totalOrphans = 0
    let batches = 0

    while (true) {
      const claimed = await claimPendingRecipients(campaignId, 100)
      if (claimed.length === 0) break
      batches += 1

      // Re-check status before each batch — cancel-in-flight path. A cancel
      // flips status → Cancelled; on detecting that, release claims as
      // permanent failures (the campaign will not resume) and stop.
      const fresh = await prisma.broadcastCampaign.findUnique({
        where: { id: campaignId },
        select: { status: true, subject: true, body_html: true, reply_to: true, attachments: true },
      })
      if (!fresh || fresh.status !== 'Sending') {
        await releaseClaimPermanent(
          claimed.map(r => r.id),
          `Campaign ${fresh?.status ?? 'deleted'}`
        )
        break
      }

      const userIds = Array.from(new Set(claimed.map(r => r.user_id)))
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
        ReplyTo?: string
        Headers?: { Name: string; Value: string }[]
        Metadata?: Record<string, string>
        Attachments?: { Name: string; Content: string; ContentType: string; ContentID: string | null }[]
      }

      type PostmarkAttachment = { Name: string; Content: string; ContentType: string; ContentID: string | null }
      let postmarkAttachments: PostmarkAttachment[] = []
      if (Array.isArray(fresh.attachments) && fresh.attachments.length > 0) {
        try {
          const metas = fresh.attachments as unknown as Array<{
            storage_path: string
            filename: string
            content_type: string
            cid?: string | null
          }>
          const built: PostmarkAttachment[] = []
          for (const a of metas) {
            const { bytes, contentType } = await downloadObject(a.storage_path)
            built.push({
              Name: a.filename,
              Content: bytes.toString('base64'),
              ContentType: a.content_type || contentType,
              ContentID: a.cid ?? null,
            })
          }
          postmarkAttachments = built
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Attachment download failed'
          await releaseClaimTransient(claimed.map(r => r.id), msg)
          throw err
        }
      }

      const payloads: EmailBatchItem[] = []
      const payloadRecipientIds: string[] = []
      const recipientIdByEmail = new Map<string, string>()
      const orphanRecipientIds: string[] = []

      for (const r of claimed) {
        const user = userMap.get(r.user_id)
        if (!user) {
          orphanRecipientIds.push(r.id)
          continue
        }
        const salutation = buildSalutation(user)
        const unsubscribeUrl = buildUnsubscribeUrl(campaignId, r.email)
        const footer = "<p style=\"font-size:12px;color:#64748b;margin-top:24px;\">You are receiving this as part of Maranatha Faith Assemblies Kenya communications. <a href=\"" + unsubscribeUrl + "\">Unsubscribe</a>.</p>"
        const html = interpolateSalutation(fresh.body_html, salutation) + footer
        const replyTo = fresh.reply_to || broadcastReplyTo
        payloads.push({
          From: broadcastFrom,
          To: r.email,
          Subject: fresh.subject,
          HtmlBody: html,
          MessageStream: 'broadcast',
          ...(replyTo ? { ReplyTo: replyTo } : {}),
          Headers: [
            { Name: 'List-Unsubscribe', Value: '<' + unsubscribeUrl + '>' },
            { Name: 'List-Unsubscribe-Post', Value: 'List-Unsubscribe=One-Click' },
          ],
          Metadata: { campaign_id: campaignId },
          ...(postmarkAttachments.length > 0 ? { Attachments: postmarkAttachments } : {}),
        })
        payloadRecipientIds.push(r.id)
        recipientIdByEmail.set(r.email.toLowerCase(), r.id)
      }

      if (orphanRecipientIds.length > 0) {
        await releaseClaimPermanent(orphanRecipientIds, 'User row no longer exists')
        totalOrphans += orphanRecipientIds.length
      }

      if (payloads.length === 0) {
        // All claimed were orphans — continue to the next claim loop.
        continue
      }

      // Batch-level failures (network, auth, rate limit at API level) throw.
      // Release claims transient so the retry picks them up immediately, then
      // rethrow so Inngest retries the whole function.
      let responses
      try {
        responses = await getPostmarkClient().sendEmailBatch(payloads)
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Batch send failed'
        await releaseClaimTransient(payloadRecipientIds, msg)
        throw err
      }

      if (responses.length !== payloads.length) {
        console.error(
          `processBroadcastCampaign: Postmark response length mismatch (campaign=${campaignId}, sent=${payloads.length}, received=${responses.length}); falling back to To-address matching`
        )
      }

      const sentIds: string[] = []
      const permanentFails: Array<{ id: string; error: string }> = []
      const transientByError = new Map<string, string[]>()
      let batchUnmapped = 0

      for (let i = 0; i < responses.length; i++) {
        const resp = responses[i]
        const toAddress = resp.To?.toLowerCase()
        const recipientId =
          payloadRecipientIds[i] ??
          (toAddress ? recipientIdByEmail.get(toAddress) : undefined)

        if (!recipientId) {
          batchUnmapped += 1
          console.error(
            `processBroadcastCampaign: unmapped response (campaign=${campaignId}, index=${i}, To=${resp.To ?? '<undefined>'}, ErrorCode=${resp.ErrorCode}, Message=${resp.Message})`
          )
          continue
        }
        if (resp.ErrorCode === 0) {
          sentIds.push(recipientId)
        } else {
          const msg = `${resp.ErrorCode}: ${resp.Message}`.slice(0, 500)
          if (isTransientPostmarkError(resp.ErrorCode)) {
            const arr = transientByError.get(msg) ?? []
            arr.push(recipientId)
            transientByError.set(msg, arr)
          } else {
            permanentFails.push({ id: recipientId, error: msg })
          }
        }
      }

      if (sentIds.length > 0) {
        await releaseClaimSent(sentIds)
        totalSent += sentIds.length
      }

      if (permanentFails.length > 0) {
        for (const f of permanentFails) {
          await releaseClaimPermanent([f.id], f.error)
        }
        totalFailed += permanentFails.length
      }

      if (transientByError.size > 0) {
        for (const [errMsg, ids] of transientByError) {
          await releaseClaimTransient(ids, errMsg)
        }
        for (const ids of transientByError.values()) {
          totalFailed += ids.length
        }
      }

      totalUnmapped += batchUnmapped
    }

    await maybeCompleteCampaign(campaignId)

    return {
      campaignId,
      batches,
      sent: totalSent,
      failed: totalFailed,
      unmapped: totalUnmapped,
      orphans: totalOrphans,
    }
  }
)

export const sweepBroadcastCampaigns = inngest.createFunction(
  {
    id: 'sweep-broadcast-campaigns',
    triggers: { cron: '*/5 * * * *' },
  },
  async () => {
    const results: string[] = []

    // 1. Due schedules — flip Scheduled → Sending, fire broadcast/queued.
    const now = new Date()
    const due = await prisma.broadcastCampaign.findMany({
      where: {
        status: 'Scheduled',
        scheduled_at: { lte: now },
      },
      take: 50,
      orderBy: { scheduled_at: 'asc' },
      select: { id: true },
    })

    for (const c of due) {
      try {
        const claimResult = await prisma.broadcastCampaign.updateMany({
          where: { id: c.id, status: 'Scheduled' },
          data: { status: 'Sending' },
        })
        if (claimResult.count === 0) continue
        await inngest.send({
          name: 'broadcast/queued',
          data: { campaignId: c.id },
        })
        results.push(`scheduled:${c.id}`)
      } catch (err) {
        console.error(`sweepBroadcastCampaigns: scheduled dispatch failed for ${c.id}:`, err)
        results.push(`sched-err:${c.id}`)
      }
    }

    // 2. Stale-claim recovery + safety-net requeue for Sending campaigns.
    const sending = await prisma.broadcastCampaign.findMany({
      where: { status: 'Sending' },
      take: 50,
      orderBy: { created_at: 'asc' },
      select: { id: true },
    })

    for (const c of sending) {
      try {
        const { recovered, failed } = await reclaimStale(c.id)

        const pendingCount = await prisma.broadcastRecipient.count({
          where: { campaign_id: c.id, status: 'Pending' },
        })

        if (recovered > 0 || pendingCount > 0) {
          await inngest.send({
            name: 'broadcast/queued',
            data: { campaignId: c.id },
          })
          results.push(`requeued:${c.id}`)
        } else {
          // No Pending and no fresh stale recovery — either an in-flight
          // batch (Sending rows exist → maybeCompleteCampaign is a no-op) or
          // all rows are terminal (flip to Completed + sent_at).
          await maybeCompleteCampaign(c.id)
          results.push(
            failed > 0 ? `stale-exhausted:${c.id}:${failed}` : `checked:${c.id}`
          )
        }
      } catch (err) {
        console.error(`sweepBroadcastCampaigns: sweep failed for ${c.id}:`, err)
        results.push(`err:${c.id}`)
      }
    }

    return { swept: results.length, details: results }
  }
)