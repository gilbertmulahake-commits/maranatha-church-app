import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import type { User } from '@prisma/client'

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
 */
export async function getCurrentDbUser(): Promise<User | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  return prisma.user.findFirst({
    where: {
      OR: [
        { id: user.id },
        { google_workspace_id: user.id },
        ...(user.email ? [{ email: user.email }] : []),
      ],
    },
  })
}