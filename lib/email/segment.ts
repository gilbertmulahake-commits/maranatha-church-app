import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"

export const SEGMENT_TYPES = ["ALL_PASTORS", "ALL_TREASURERS", "REGION", "PASTORATE"] as const
export type SegmentType = typeof SEGMENT_TYPES[number]

export type SegmentUser = {
  id: string
  email: string
  title: string | null
  first_name: string | null
  last_name: string | null
  role: string
}

/**
 * Resolve every active user matching a segment — BEFORE opt-out filtering.
 * Single source of truth for segment membership (Unit 27D): used by
 * resolveRecipients (dispatch), previewAudience (composer) and the
 * sample-salutation preview.
 */
export async function resolveSegmentUsers(
  segmentType: SegmentType,
  segmentValue: string | null
): Promise<SegmentUser[]> {
  const where: Prisma.UserWhereInput = { is_active: true }

  if (segmentType === "ALL_PASTORS") {
    where.role = { in: ["LOCAL_PASTOR", "PASTORATE_PASTOR", "REGIONAL_CHAIRMAN"] }
  } else if (segmentType === "ALL_TREASURERS") {
    where.role = { in: ["CHURCH_TREASURER", "REGIONAL_TREASURER"] }
  } else if (segmentType === "REGION") {
    where.region_id = segmentValue ?? "__missing__"
  } else if (segmentType === "PASTORATE") {
    where.pastorate_id = segmentValue ?? "__missing__"
  }

  return prisma.user.findMany({
    where,
    select: {
      id: true,
      email: true,
      title: true,
      first_name: true,
      last_name: true,
      role: true,
    },
    orderBy: { created_at: "asc" },
  })
}

/**
 * Resolve recipients for dispatch: segment users minus EmailOptOut.
 * Fetch the opt-out list (typically tiny) and filter in JS to avoid a
 * large IN clause — the 27B.2 approach, kept as the single implementation.
 */
export async function resolveRecipients(
  segmentType: SegmentType,
  segmentValue: string | null
): Promise<{ id: string; email: string }[]> {
  const users = await resolveSegmentUsers(segmentType, segmentValue)
  if (users.length === 0) return []

  const optOuts = await prisma.emailOptOut.findMany({ select: { email: true } })
  const optOutSet = new Set(optOuts.map(o => o.email))

  return users.filter(u => !optOutSet.has(u.email)).map(u => ({ id: u.id, email: u.email }))
}

