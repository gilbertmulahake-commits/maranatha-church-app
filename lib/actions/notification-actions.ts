import { Prisma } from '@prisma/client'
import { inngest } from '@/lib/inngest/client'

// ─── Discriminated union types ────────────────────────────────────────────────
// The worker switches on `kind` to pick the right email template.

export type EmailReceiptPayload = {
  kind: 'receipt'
  to: string
  churchName: string
  churchCode: string
  amount: number
  transactionId: string
  paymentDate: string // ISO
}

export type EmailStatementPayload = {
  kind: 'statement'
  to: string
  churchName: string
  churchCode: string
  period: string
  totalCollected: number
  outstandingAnnual: number
  outstandingMonthly: number
  netOutstanding: number
  totalWrittenOff: number
  annualStatus: string
  monthlyStatus: string
}

export type SmsPayload = {
  kind: 'sms'
  to: string
  message: string
}

export type EmailPayload = EmailReceiptPayload | EmailStatementPayload

export interface QueueNotificationInput {
  type: 'SMS' | 'EMAIL' | 'STATEMENT'
  recipient_id: string
  event_id?: string
  payload_json: EmailPayload | SmsPayload
}

/**
 * Queues a notification inside the caller's Prisma transaction.
 * Writes the outbox row first (durable), then fires the Inngest event.
 * If the Inngest event fails, the sweepPendingOutbox cron picks it up
 * within 5 minutes — delivery is guaranteed.
 *
 * MUST be called inside prisma.$transaction.
 */
export async function queueNotification(
  tx: Prisma.TransactionClient,
  data: QueueNotificationInput
) {
  const outbox = await tx.notificationOutbox.create({
    data: {
      type: data.type,
      recipient_id: data.recipient_id,
      event_id: data.event_id ?? null,
      payload_json: data.payload_json as unknown as Prisma.InputJsonValue,
      status: 'Pending',
    },
  })

  // Fire-and-forget: do not let a transient Inngest outage roll back the DB write.
  try {
    await inngest.send({
      name: 'notification/queued',
      data: { outboxId: outbox.id },
    })
  } catch (err) {
    console.error('Inngest send failed (will retry via cron sweep):', err)
  }

  return outbox
}

/**
 * Convenience wrapper for payment receipts — queues BOTH SMS and EMAIL rows
 * for a confirmed payment. Resolves an active user attached to the church
 * as the email recipient (treasurer → pastor → any other attached user,
 * covering Unit 27A matrix assignments); falls back to SMS-only if the
 * church has no attached user.
 *
 * MUST be called inside prisma.$transaction alongside the payment write.
 */
export async function queueReceiptNotifications(
  tx: Prisma.TransactionClient,
  data: {
    church_id: string
    church_name: string
    church_code: string
    amount: number
    transaction_id: string
    payment_date: Date
    sms_to: string | null
  }
): Promise<{ smsId: string | null; emailId: string | null }> {
  let smsId: string | null = null
  let emailId: string | null = null

  // ── SMS ─────────────────────────────────────────────────────────────────
  // recipient_id for SMS is the phone number (not a User id) — the unique
  // constraint (type, recipient_id, event_id) still enforces idempotency.
  if (data.sms_to) {
    const outbox = await queueNotification(tx, {
      type: 'SMS',
      recipient_id: data.sms_to,
      event_id: data.transaction_id,
      payload_json: {
        kind: 'sms',
        to: data.sms_to,
        message: `Payment of KES ${data.amount.toLocaleString()} for ${data.church_name} (${data.church_code}) received. Ref: ${data.transaction_id}. Thank you. - Maranatha`,
      },
    })
    smsId = outbox.id
  }

  // ── EMAIL ───────────────────────────────────────────────────────────────
  // Resolve an active user attached to this church. Preference order:
  //   1. CHURCH_TREASURER — the church's own finance officer
  //   2. LOCAL_PASTOR     — the church's pastor
  //   3. Any other active user attached to the church. Unit 27A matrix
  //      roles allow a National user (e.g. NATIONAL_TREASURER who is also
  //      the church's pastor — the Context Switcher case) to carry a
  //      church_id. Without this fallback, a church whose only attached
  //      user holds a National primary role never gets receipt emails.
  //
  // Selection is done in JS: Postgres orders enum columns by declaration
  // order, not alphabetically, so `orderBy: { role: 'asc' }` cannot encode
  // the preference above. The query is ordered by created_at for a stable
  // fallback pick when no local role is present.
  const candidates = await tx.user.findMany({
    where: {
      church_id: data.church_id,
      is_active: true,
    },
    orderBy: { created_at: 'asc' },
    select: { id: true, email: true, role: true },
  })

  const recipient =
    candidates.find((u) => u.role === 'CHURCH_TREASURER') ??
    candidates.find((u) => u.role === 'LOCAL_PASTOR') ??
    candidates[0] ??
    null

  if (recipient) {
    const outbox = await queueNotification(tx, {
      type: 'EMAIL',
      recipient_id: recipient.id,
      event_id: data.transaction_id,
      payload_json: {
        kind: 'receipt',
        to: recipient.email,
        churchName: data.church_name,
        churchCode: data.church_code,
        amount: data.amount,
        transactionId: data.transaction_id,
        paymentDate: data.payment_date.toISOString(),
      },
    })
    emailId = outbox.id
  }

  return { smsId, emailId }
}