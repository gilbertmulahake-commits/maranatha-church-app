'use server'

import { prisma } from '@/lib/prisma'
import { getChurchOverallStatus, getExpectedUpToDate, getNetOutstanding, getPeriodStatus, sumApprovedWriteOffs } from '@/lib/utils/financial'
import { getCurrentDbUser } from '@/lib/auth/current-user'
import { isPastorateLevel } from '@/lib/auth/roles'
import { verifyOperationsAccess } from '@/lib/auth/guards'
import { logAudit } from '@/lib/actions/audit-actions'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'

export type PastorateChurchData = {
  id: string
  church_code: string
  church_name: string
  region_id: string
  pastorate_id: string | null
  pastorate_name: string | null
  pastor_name: string
  pastor_phone: string
  treasurer_name: string
  contact_phone: string
  status: 'Paid' | 'Partial' | 'Overdue' | 'N/A'
  is_defunct: boolean
  annualStatus: 'Paid' | 'Partial' | 'Overdue' | 'N/A'
  monthlyStatus: 'Paid' | 'Partial' | 'Overdue'
  amountPaid: number
  outstanding: number
  annualCredit: number
  monthlyCredit: number
  annualPaid: number
  monthlyPaid: number
  annualOutstanding: number
  monthlyOutstanding: number
}

export type PastorateStatsSuccess = {
  pastorateName: string
  regionName: string
  overseerName: string | null
  totalCollected: number
  totalCollectedAnnual: number
  totalCollectedMonthly: number
  totalExpectedAnnual: number
  totalExpectedMonthly: number
  totalExpected: number
  outstanding: number
  outstandingAnnual: number
  outstandingMonthly: number
  totalWrittenOff: number
  thisMonthCollectedAnnual: number
  thisMonthCollectedMonthly: number
  thisMonthExpected: number
  thisMonthCollectionPct: number
  compliancePct: number
  compliantChurches: number
  partialChurches: number
  overdueChurches: number
  churches: PastorateChurchData[]
}

export type PastorateStatsError = { error: string }

export async function getPastorateStats(): Promise<PastorateStatsSuccess | PastorateStatsError> {
  try {
    const dbUser = await getCurrentDbUser()

    if (!dbUser || !isPastorateLevel(dbUser.role) || !dbUser.pastorate_id) {
      return { error: 'User is not a Pastorate role or has no assigned pastorate.' }
    }

    const pastorate = await prisma.pastorate.findUnique({
      where: { id: dbUser.pastorate_id },
      include: {
        region: { select: { name: true } },
        churches: {
          where: { deleted_at: null },
          include: {
            payments: {
              where: { status: 'Paid' },
              include: { allocations: true },
            },
            write_offs: {
              where: { status: 'Approved' },
              select: { amount: true, status: true },
            },
          },
        },
      },
    })

    if (!pastorate) return { error: 'Pastorate not found' }

    const today = new Date()
    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1)
    const endOfLastMonth = new Date(startOfMonth.getTime() - 1)

    let totalExpectedAnnual = 0
    let totalExpectedMonthly = 0
    let totalExpected = 0
    let totalCollected = 0
    let totalCollectedAnnual = 0
    let totalCollectedMonthly = 0

    let outstanding = 0
    let outstandingAnnual = 0
    let outstandingMonthly = 0

    let thisMonthCollectedAnnual = 0
    let thisMonthCollectedMonthly = 0
    let thisMonthExpected = 0

    let compliantChurches = 0
    let partialChurches = 0
    let overdueChurches = 0
    let totalWrittenOff = 0
    let activeChurchCount = 0

    const churchesData: PastorateChurchData[] = pastorate.churches.map((church) => {
      let churchTotalPaid = 0
      let annualPaid = 0
      let monthlyPaid = 0
      let churchPaidLastMonth = 0

      church.payments.forEach((p) => {
        const pDate = new Date(p.payment_date)
        const amount = Number(p.amount_paid)
        churchTotalPaid += amount

        if (p.allocations.length === 0) {
          if (p.payment_type === 'Annual') {
            annualPaid += amount
            if (pDate >= startOfMonth) thisMonthCollectedAnnual += amount
          } else {
            monthlyPaid += amount
            if (pDate >= startOfMonth) thisMonthCollectedMonthly += amount
          }
        } else {
          p.allocations.forEach((a) => {
            const allocAmount = Number(a.amount)
            if (a.allocation_type === 'Annual') {
              annualPaid += allocAmount
              if (pDate >= startOfMonth) thisMonthCollectedAnnual += allocAmount
            } else {
              monthlyPaid += allocAmount
              if (pDate >= startOfMonth) thisMonthCollectedMonthly += allocAmount
            }
          })
        }

        if (pDate < startOfMonth) churchPaidLastMonth += amount
      })

      totalCollected += churchTotalPaid

      const { expectedAnnual, expectedMonthly, totalExpected: churchExpectedToday } = getExpectedUpToDate(church.created_at, today)
      totalExpectedAnnual += expectedAnnual
      totalExpectedMonthly += expectedMonthly
      totalExpected += churchExpectedToday

      const { totalExpected: churchExpectedLastMonth } = getExpectedUpToDate(church.created_at, endOfLastMonth)
      const churchExpectedThisMonth = Math.max(0, churchExpectedToday - churchExpectedLastMonth)
      const arrearsBroughtForward = Math.max(0, churchExpectedLastMonth - churchPaidLastMonth)
      thisMonthExpected += (churchExpectedThisMonth + arrearsBroughtForward)

      let annualStatus: 'Paid' | 'Partial' | 'Overdue' | 'N/A' = getPeriodStatus(annualPaid, expectedAnnual)
      const monthlyStatus = getPeriodStatus(monthlyPaid, expectedMonthly)

      if (expectedAnnual === 0 && annualPaid === 0) annualStatus = 'N/A'

      const overallStatus = getChurchOverallStatus(church, today)

      if (!church.is_defunct) {
        activeChurchCount++
        if (overallStatus === 'Paid') compliantChurches++
        else if (overallStatus === 'Partial') partialChurches++
        else if (overallStatus === 'Overdue') overdueChurches++
      }

      // Strict-bucket outstanding: gross per bucket, headline net of approved write-offs
      const grossAnnualOut = Math.max(0, expectedAnnual - annualPaid)
      const grossMonthlyOut = Math.max(0, expectedMonthly - monthlyPaid)
      const writtenOff = sumApprovedWriteOffs(church.write_offs)
      totalWrittenOff += writtenOff
      outstanding += getNetOutstanding(grossAnnualOut + grossMonthlyOut, writtenOff)
      outstandingAnnual += grossAnnualOut
      outstandingMonthly += grossMonthlyOut

      if (churchTotalPaid > 0) {
        totalCollectedAnnual += annualPaid
        totalCollectedMonthly += monthlyPaid
      }

      return {
        id: church.id,
        church_code: church.church_code,
        church_name: church.church_name,
        region_id: church.region_id,
        pastorate_id: church.pastorate_id,
        pastorate_name: pastorate.name,
        pastor_name: church.pastor_name,
        pastor_phone: church.pastor_phone,
        treasurer_name: church.treasurer_name,
        contact_phone: church.contact_phone,
        status: overallStatus,
        is_defunct: church.is_defunct,
        annualStatus,
        monthlyStatus,
        amountPaid: churchTotalPaid,
        outstanding: getNetOutstanding(
          Math.max(0, expectedAnnual - annualPaid) + Math.max(0, expectedMonthly - monthlyPaid),
          sumApprovedWriteOffs(church.write_offs)
        ),
        annualCredit: Math.max(0, annualPaid - expectedAnnual),
        monthlyCredit: Math.max(0, monthlyPaid - expectedMonthly),
        annualPaid,
        monthlyPaid,
        annualOutstanding: Math.max(0, expectedAnnual - annualPaid),
        monthlyOutstanding: Math.max(0, expectedMonthly - monthlyPaid),
      }
    })

    const compliancePct = activeChurchCount > 0 ? (compliantChurches / activeChurchCount) * 100 : 0
    const thisMonthCollected = thisMonthCollectedAnnual + thisMonthCollectedMonthly
    const thisMonthCollectionPct = thisMonthExpected > 0 ? (thisMonthCollected / thisMonthExpected) * 100 : 0

    return {
      pastorateName: pastorate.name,
      regionName: pastorate.region.name,
      overseerName: pastorate.overseer_name,
      totalCollected, totalCollectedAnnual, totalCollectedMonthly,
      totalExpectedAnnual, totalExpectedMonthly, totalExpected,
      outstanding, outstandingAnnual, outstandingMonthly, totalWrittenOff,
      thisMonthCollectedAnnual, thisMonthCollectedMonthly, thisMonthExpected, thisMonthCollectionPct,
      compliancePct, compliantChurches, partialChurches, overdueChurches,
      churches: churchesData,
    }
  } catch (error) {
    console.error('Failed to fetch pastorate stats:', error)
    return { error: 'Internal Server Error' }
  }
}

/**
 * Unit 27C — list pastorates for a region (id + name only).
 * Used by the create-church and edit-church dialog pastorate dropdowns.
 * Mirrors the getRegions() convention — no guard, returns [] on error.
 */
export async function getPastoratesByRegion(
  regionId: string
): Promise<{ id: string; name: string }[]> {
  try {
    if (!regionId) return []
    const pastorates = await prisma.pastorate.findMany({
      where: { region_id: regionId },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    })
    return pastorates
  } catch (error) {
    console.error('Failed to fetch pastorates by region:', error)
    return []
  }
}

// ============================================================================
// National pastorate management (create / update) — unchanged from Step 9
// ============================================================================

function isForbidden(error: unknown): boolean {
  return error instanceof Error && error.message.includes('Forbidden')
}
function isUnauthorized(error: unknown): boolean {
  return error instanceof Error && error.message.includes('Unauthorized')
}

const createPastorateSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  region_id: z.string().uuid('Invalid region'),
  overseer_name: z.string().trim().max(120).optional().transform(v => v === '' ? undefined : v),
  contact_phone: z.string().trim().max(20).optional().transform(v => v === '' ? undefined : v),
})

export async function createPastorate(formData: FormData) {
  try {
    await verifyOperationsAccess()

    const raw = {
      name: formData.get('name') ?? '',
      region_id: formData.get('region_id') ?? '',
      overseer_name: formData.get('overseer_name') ?? '',
      contact_phone: formData.get('contact_phone') ?? '',
    }

    const parsed = createPastorateSchema.safeParse(raw)
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? 'Invalid input' }
    }

    const data = parsed.data

    const region = await prisma.region.findUnique({
      where: { id: data.region_id },
      select: { id: true, name: true },
    })
    if (!region) return { error: 'Region not found' }

    const existing = await prisma.pastorate.findFirst({
      where: { region_id: data.region_id, name: data.name },
    })
    if (existing) {
      return { error: 'A pastorate with this name already exists in this region' }
    }

    const pastorate = await prisma.pastorate.create({
      data: {
        name: data.name,
        region_id: data.region_id,
        overseer_name: data.overseer_name ?? null,
        contact_phone: data.contact_phone ?? null,
        is_active: true,
      },
    })

    await logAudit({
      action: 'PASTORATE_CREATED',
      entity: 'Pastorate',
      entityId: pastorate.id,
      beforeData: null,
      afterData: {
        name: pastorate.name,
        region_id: pastorate.region_id,
        region_name: region.name,
        overseer_name: pastorate.overseer_name,
        contact_phone: pastorate.contact_phone,
      },
    })

    const slug = region.name.toLowerCase().replace(/\s+/g, '-')
    revalidatePath('/dashboard/regions')
    revalidatePath(`/dashboard/regions/${slug}`)
    revalidatePath('/dashboard/regional')

    return { success: true, pastorateId: pastorate.id }
  } catch (error) {
    if (isForbidden(error)) return { error: 'Forbidden' }
    if (isUnauthorized(error)) return { error: 'Unauthorized' }
    console.error('createPastorate failed:', error)
    return { error: 'Failed to create pastorate' }
  }
}

const updatePastorateSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  overseer_name: z.string().trim().max(120).optional().transform(v => v === '' ? undefined : v),
  contact_phone: z.string().trim().max(20).optional().transform(v => v === '' ? undefined : v),
})

export async function updatePastorate(pastorateId: string, formData: FormData) {
  try {
    await verifyOperationsAccess()

    const before = await prisma.pastorate.findUnique({
      where: { id: pastorateId },
      include: { region: { select: { name: true } } },
    })
    if (!before) return { error: 'Pastorate not found' }

    const raw = {
      name: formData.get('name') ?? '',
      overseer_name: formData.get('overseer_name') ?? '',
      contact_phone: formData.get('contact_phone') ?? '',
    }

    const parsed = updatePastorateSchema.safeParse(raw)
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? 'Invalid input' }
    }

    const data = parsed.data

    const conflict = await prisma.pastorate.findFirst({
      where: {
        region_id: before.region_id,
        name: data.name,
        id: { not: pastorateId },
      },
    })
    if (conflict) {
      return { error: 'Another pastorate with this name already exists in this region' }
    }

    const updated = await prisma.pastorate.update({
      where: { id: pastorateId },
      data: {
        name: data.name,
        overseer_name: data.overseer_name ?? null,
        contact_phone: data.contact_phone ?? null,
      },
    })

    await logAudit({
      action: 'PASTORATE_UPDATED',
      entity: 'Pastorate',
      entityId: pastorateId,
      beforeData: {
        name: before.name,
        overseer_name: before.overseer_name,
        contact_phone: before.contact_phone,
      },
      afterData: {
        name: updated.name,
        overseer_name: updated.overseer_name,
        contact_phone: updated.contact_phone,
        region_name: before.region.name,
      },
    })

    const slug = before.region.name.toLowerCase().replace(/\s+/g, '-')
    revalidatePath('/dashboard/regions')
    revalidatePath(`/dashboard/regions/${slug}`)
    revalidatePath('/dashboard/regional')

    return { success: true }
  } catch (error) {
    if (isForbidden(error)) return { error: 'Forbidden' }
    if (isUnauthorized(error)) return { error: 'Unauthorized' }
    console.error('updatePastorate failed:', error)
    return { error: 'Failed to update pastorate' }
  }
}