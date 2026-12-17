import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import type { User } from '@prisma/client'
import type { User as SupabaseUser } from '@supabase/supabase-js'

/**
 * Fetches the Supabase auth user once per request. The Supabase SDK's
 * getUser() performs a network round-trip to the auth server, so every
 * consumer in a request cycle shares this one call via React's cache().
 */
export const getAuthUser = cache(async (): Promise<SupabaseUser | null> => {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user
})

/**
 * Resolves the authenticated user's Prisma row.
 *
 * Lookup order matters:
 *   1. id — matches users created via the original invite flow (Unit 15.6)
 *      whose Prisma id equals their Supabase auth id.
 *   2. google_workspace_id — matches users pre-provisioned in Unit 27A whose
 *      Prisma id is a fresh UUID but whose Supabase id is linked via the OAuth
 *      callback.
 *   3. email — final fallback for any user whose Supabase id is not yet linked.
 *
 * NOTE: The three branches are OR'd in a single findFirst. Strict priority
 * is not enforced at the DB layer — the query returns any matching row. In
 * practice this is safe: id is the PK, google_workspace_id is unique, and
 * email is unique per account. A row matched by more than one branch would
 * require a corrupt DB.
 *
 * Cached per-request so the layout, page, guards, and actions all share one
 * query.
 */
export const getCurrentDbUser = cache(async (): Promise<User | null> => {
  const authUser = await getAuthUser()
  if (!authUser) return null

  const email = authUser.email
  return prisma.user.findFirst({
    where: {
      OR: [
        { id: authUser.id },
        { google_workspace_id: authUser.id },
        ...(email ? [{ email }] : []),
      ],
    },
  })
})

/**
 * Combined session resolver for guards that need both the Supabase identity
 * (actorId / actorEmail — the audit-trail key) and the Prisma row (role,
 * church_id, region_id, etc.).
 *
 * Returns null when there is no authenticated Supabase user. When the user
 * is authenticated but has no Prisma row (an un-provisioned OAuth account),
 * returns { authUser, dbUser: null } so callers can distinguish
 * "Unauthorized" from "User not found" and throw the right error.
 */
export const getCurrentSession = cache(
  async (): Promise<{ authUser: SupabaseUser; dbUser: User | null } | null> => {
    const authUser = await getAuthUser()
    if (!authUser) return null
    const dbUser = await getCurrentDbUser()
    return { authUser, dbUser }
  }
)