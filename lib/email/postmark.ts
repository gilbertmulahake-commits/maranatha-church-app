import { ServerClient } from 'postmark'

let _client: ServerClient | null = null

/**
 * Lazily instantiate the Postmark client.
 *
 * The client is NOT created at module load time — Next.js/Vercel evaluates
 * top-level module code during the build, and `new ServerClient('')` throws
 * if POSTMARK_SERVER_TOKEN is missing at build time. Deferring instantiation
 * until first use means builds succeed even without the env var, and the
 * error surfaces only at runtime (which the Outbox retry worker handles).
 */
export function getPostmarkClient(): ServerClient {
  if (_client) return _client

  const token = process.env.POSTMARK_SERVER_TOKEN
  if (!token) {
    throw new Error(
      'POSTMARK_SERVER_TOKEN is not set. Configure it in your environment (local .env or Vercel).'
    )
  }

  _client = new ServerClient(token)
  return _client
}

/**
 * Resolve the outbound From address (Unit 27E, decision 8).
 *
 * Fail-closed: no hardcoded fallback sender. Both the transactional
 * (`outbound`) and broadcast (`broadcast`) send paths read this — one
 * env var, both streams. The value is read at CALL time, not module load
 * time — `next build` evaluates top-level module code without the
 * production env vars present, and a top-level read would throw during
 * the build.
 */
export function getPostmarkFromEmail(): string {
  const from = process.env.POSTMARK_FROM_EMAIL?.trim()
  if (!from) {
    throw new Error(
      'POSTMARK_FROM_EMAIL is not set. Configure it in your environment (local .env or Vercel).'
    )
  }
  return from
}
