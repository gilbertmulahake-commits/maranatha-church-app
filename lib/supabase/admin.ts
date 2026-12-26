import { createClient } from '@supabase/supabase-js'

/**
 * Service-role Supabase client (Unit 27D, Part B).
 *
 * Bypasses RLS — only for trusted server-side operations that have no user
 * session: broadcast attachment upload/download and signed-URL generation.
 * Never import this from a Client Component or any user-scoped action — use
 * `createClient` from `@/lib/supabase/server` for those.
 *
 * Fail-closed: throws if either env var is missing (mirrors 27E decision 8 —
 * no silent fallback to the anon key).
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error(
      'Supabase admin client: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set'
    )
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}