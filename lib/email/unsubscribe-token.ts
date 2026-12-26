import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Unsubscribe token engine (Unit 27D A1).
 *
 * Token = HMAC-SHA256 hex over `${campaignId}:${email.toLowerCase()}` keyed by
 * BROADCAST_UNSUBSCRIBE_SECRET. The email is lowercased inside the HMAC so a
 * case-only difference between the address embedded in the link and the
 * address echoed back on the click cannot invalidate the token. The URL itself
 * carries the email exactly as stored on the BroadcastRecipient.
 *
 * Fail-closed (consistent with 27E decision 8 — getPostmarkFromEmail): a
 * missing secret or missing app URL throws rather than producing a broken
 * token or a dead link. The dispatch action catches and returns { error }.
 *
 * APP_URL is the canonical server-only name (added to .env.example in 27D).
 * NEXT_PUBLIC_APP_URL is accepted as a fallback if it is ever introduced —
 * the spec permits "use whichever exists".
 */

function getSecret(): string {
  const secret = process.env.BROADCAST_UNSUBSCRIBE_SECRET
  if (!secret) {
    throw new Error(
      'BROADCAST_UNSUBSCRIBE_SECRET is not set. Configure it in your environment (local .env or Vercel).'
    )
  }
  return secret
}

function getAppUrl(): string {
  const url = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || '').trim()
  if (!url) {
    throw new Error(
      'APP_URL is not set. Configure it in your environment (local .env or Vercel). It must be the full origin, e.g. https://maranatha-church-app.vercel.app.'
    )
  }
  return url.replace(/\/+$/, '')
}

export function signUnsubscribeToken(campaignId: string, email: string): string {
  const secret = getSecret()
  return createHmac('sha256', secret)
    .update(`${campaignId}:${email.toLowerCase()}`)
    .digest('hex')
}

export function verifyUnsubscribeToken(
  campaignId: string,
  email: string,
  token: string
): boolean {
  const expected = signUnsubscribeToken(campaignId, email)
  // Hex digest length is fixed (64); a length mismatch is a cheap early-out.
  // The byte-level compare below is constant-time for equal-length inputs.
  if (token.length !== expected.length) return false
  try {
    return timingSafeEqual(
      Buffer.from(expected, 'hex'),
      Buffer.from(token, 'hex')
    )
  } catch {
    return false
  }
}

export function buildUnsubscribeUrl(campaignId: string, email: string): string {
  const base = getAppUrl()
  const token = signUnsubscribeToken(campaignId, email)
  return `${base}/api/unsubscribe?c=${encodeURIComponent(campaignId)}&e=${encodeURIComponent(email)}&t=${token}`
}