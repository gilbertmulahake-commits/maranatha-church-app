import { prisma } from '@/lib/prisma'
import {
  BROADCAST_MAX_RETRIES,
  BROADCAST_CLAIM_STALE_MINUTES,
  PRISMA_TRANSACTION_TIMEOUT,
} from '@/lib/constants'
import { resolveRecipients, type SegmentType } from '@/lib/email/segment'

/**
 * Claim primitives for broadcast dispatch (Unit 27D, Part B — Issue 5 fix).
 *
 * Claim-on-update: Pending → Sending with claimed_at, so a sweep-triggered
 * invocation cannot re-load recipients already claimed by an in-flight batch.
 * Every release path either marks Sent, reverts to Pending (transient, with
 * retry_count++), or marks Failed (permanent). Stale claims (process death)
 * are recovered by reclaimStale from the sweep.
 */

/**
 * Classify a Postmark per-recipient error code as transient.
 *
 * ErrorCode 0 = success; 429 = rate limit (transient); 5xx = server error
 * (transient); other 4xx (300, 405, 406, 422, …) = permanent (invalid email,
 * inactive recipient, invalid content). Spec: "Transient failures (5xx / 429
 * / network) … permanent (4xx non-429) → Failed".
 */
export function isTransientPostmarkError(errorCode: number): boolean {
  if (errorCode === 0) return false
  if (errorCode === 429) return true
  if (errorCode >= 500 && errorCode < 600) return true
  return false
}

/**
 * Claim up to `limit` Pending recipients by flipping them to Sending.
 *
 * `updateMany` carries a WHERE guard on status='Pending' so concurrent
 * invocations cannot double-claim the same row. `claimed_at` is captured once
 * per call and used to filter the read-back to our own claims — the guard
 * against a concurrent claim returning the same rows.
 */
export async function claimPendingRecipients(
  campaignId: string,
  limit: number
): Promise<Array<{ id: string; user_id: string; email: string }>> {
  const campaign = await prisma.broadcastCampaign.findUnique({
    where: { id: campaignId },
    select: { status: true },
  })
  if (!campaign || campaign.status !== 'Sending') return []

  const candidates = await prisma.broadcastRecipient.findMany({
    where: { campaign_id: campaignId, status: 'Pending' },
    orderBy: [{ retry_count: 'asc' }, { id: 'asc' }],
    take: limit,
    select: { id: true },
  })
  if (candidates.length === 0) return []

  const candidateIds = candidates.map((c) => c.id)
  const claimTimestamp = new Date()

  const claimResult = await prisma.broadcastRecipient.updateMany({
    where: { id: { in: candidateIds }, status: 'Pending' },
    data: { status: 'Sending', claimed_at: claimTimestamp },
  })
  if (claimResult.count === 0) return []

  return prisma.broadcastRecipient.findMany({
    where: {
      id: { in: candidateIds },
      status: 'Sending',
      claimed_at: claimTimestamp,
    },
    select: { id: true, user_id: true, email: true },
  })
}

export async function releaseClaimSent(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await prisma.broadcastRecipient.updateMany({
    where: { id: { in: ids }, status: 'Sending' },
    data: { status: 'Sent', sent_at: new Date(), error_message: null },
  })
}

export async function releaseClaimPermanent(
  ids: string[],
  errorMessage: string
): Promise<void> {
  if (ids.length === 0) return
  await prisma.broadcastRecipient.updateMany({
    where: { id: { in: ids }, status: 'Sending' },
    data: { status: 'Failed', error_message: errorMessage.slice(0, 500) },
  })
}

export async function releaseClaimTransient(
  ids: string[],
  errorMessage?: string
): Promise<void> {
  if (ids.length === 0) return

  // Split: retryable (retry_count < MAX) → Pending with retry_count++ ;
  // exhausted (retry_count >= MAX) → Failed.
  const retryable = await prisma.broadcastRecipient.findMany({
    where: {
      id: { in: ids },
      status: 'Sending',
      retry_count: { lt: BROADCAST_MAX_RETRIES },
    },
    select: { id: true },
  })
  const retryableIds = new Set(retryable.map((r) => r.id))
  const exhaustedIds = ids.filter((id) => !retryableIds.has(id))

  if (retryableIds.size > 0) {
    await prisma.broadcastRecipient.updateMany({
      where: { id: { in: Array.from(retryableIds) }, status: 'Sending' },
      data: {
        status: 'Pending',
        retry_count: { increment: 1 },
        claimed_at: null,
        error_message: errorMessage ? errorMessage.slice(0, 500) : null,
      },
    })
  }

  if (exhaustedIds.length > 0) {
    await prisma.broadcastRecipient.updateMany({
      where: { id: { in: exhaustedIds }, status: 'Sending' },
      data: {
        status: 'Failed',
        error_message: (errorMessage ?? 'Max retries reached').slice(0, 500),
      },
    })
  }
}

export async function reclaimStale(
  campaignId: string
): Promise<{ recovered: number; failed: number }> {
  const staleCutoff = new Date(Date.now() - BROADCAST_CLAIM_STALE_MINUTES * 60 * 1000)

  const stale = await prisma.broadcastRecipient.findMany({
    where: {
      campaign_id: campaignId,
      status: 'Sending',
      claimed_at: { lt: staleCutoff },
    },
    select: { id: true, retry_count: true },
  })
  if (stale.length === 0) return { recovered: 0, failed: 0 }

  const retryable = stale.filter((r) => r.retry_count < BROADCAST_MAX_RETRIES)
  const exhausted = stale.filter((r) => r.retry_count >= BROADCAST_MAX_RETRIES)

  if (retryable.length > 0) {
    await prisma.broadcastRecipient.updateMany({
      where: { id: { in: retryable.map((r) => r.id) } },
      data: {
        status: 'Pending',
        retry_count: { increment: 1 },
        claimed_at: null,
        error_message: 'Claim expired — recovered by sweep',
      },
    })
  }

  if (exhausted.length > 0) {
    await prisma.broadcastRecipient.updateMany({
      where: { id: { in: exhausted.map((r) => r.id) } },
      data: {
        status: 'Failed',
        error_message: 'Claim expired — max retries reached',
      },
    })
  }

  return { recovered: retryable.length, failed: exhausted.length }
}

export async function maybeCompleteCampaign(campaignId: string): Promise<void> {
  const remaining = await prisma.broadcastRecipient.count({
    where: {
      campaign_id: campaignId,
      status: { in: ['Pending', 'Sending'] },
    },
  })
  if (remaining > 0) return

  await prisma.broadcastCampaign.updateMany({
    where: { id: campaignId, status: 'Sending' },
    data: { status: 'Completed', sent_at: new Date() },
  })
}

/**
 * Ensure recipients exist for a campaign (Unit 27D, Part B — scheduled
 * dispatch). Draft and Scheduled campaigns have no BroadcastRecipient rows —
 * recipients are resolved at dispatch time so opt-outs between draft/schedule
 * and send are respected. Idempotent: if recipients already exist (send-now
 * path), it is a no-op.
 */
export async function ensureRecipientsExist(
  campaignId: string
): Promise<{ created: number }> {
  const existing = await prisma.broadcastRecipient.count({
    where: { campaign_id: campaignId },
  })
  if (existing > 0) return { created: 0 }

  const campaign = await prisma.broadcastCampaign.findUnique({
    where: { id: campaignId },
    select: { segment_type: true, segment_value: true, status: true },
  })
  if (!campaign || campaign.status !== 'Sending') return { created: 0 }

  const recipients = await resolveRecipients(
    campaign.segment_type as SegmentType,
    campaign.segment_value
  )
  if (recipients.length === 0) return { created: 0 }

  await prisma.$transaction(
    async (tx) => {
      await tx.broadcastRecipient.createMany({
        data: recipients.map((r) => ({
          campaign_id: campaignId,
          user_id: r.id,
          email: r.email,
          status: 'Pending',
        })),
      })
    },
    { timeout: PRISMA_TRANSACTION_TIMEOUT, maxWait: 10000 }
  )

  return { created: recipients.length }
}
