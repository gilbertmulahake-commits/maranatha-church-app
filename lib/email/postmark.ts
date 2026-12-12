import { ServerClient } from 'postmark'

if (!process.env.POSTMARK_SERVER_TOKEN) {
  console.warn('[postmark] POSTMARK_SERVER_TOKEN is not set. Emails will fail until configured.')
}

export const postmark = new ServerClient(process.env.POSTMARK_SERVER_TOKEN || '')

export const POSTMARK_FROM_EMAIL =
  process.env.POSTMARK_FROM_EMAIL || 'receipts@maranatha.org'