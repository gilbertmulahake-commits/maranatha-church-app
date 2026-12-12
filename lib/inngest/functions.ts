import { inngest } from './client'
import { prisma } from '@/lib/prisma'
import { getPostmarkClient, POSTMARK_FROM_EMAIL } from '@/lib/email/postmark'
import { renderEmail } from '@/lib/email/render'
import { ReceiptEmail } from '@/lib/email/templates/receipt'
import { StatementEmail } from '@/lib/email/templates/statement'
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
        From: POSTMARK_FROM_EMAIL,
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