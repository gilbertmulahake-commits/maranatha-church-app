'use server'

import { prisma } from '@/lib/prisma'
import { getExpectedUpToDate, getCreditBalance, getPeriodStatus } from '@/lib/utils/financial'
import { getCurrentDbUser } from '@/lib/auth/current-user'
import { isRegionalLevel } from '@/lib/auth/roles'
import { sendSms } from '@/lib/actions/sms-actions'

export type RegionalChurchData = {
  id: string
  church_code: string
  church_name: string
  pastor_name: string
  pastor_phone: string
  treasurer_name: string
  contact_phone: string
  status: 'Paid' | 'Partial' | 'Overdue'
  is_defunct: boolean // Unit 20.6.1 - defunct churches shown with badge, excluded from compliance counters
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

export type RegionalStatsSuccess = {
  regionName: string
  chairmanName: string
  totalCollected: number
  totalCollectedAnnual: number
  totalCollectedMonthly: number
  totalExpectedAnnual: number
  totalExpectedMonthly: number
  totalExpected: number
  outstanding: number
  outstandingAnnual: number
  outstandingMonthly: number
  
  thisMonthCollectedAnnual: number
  thisMonthCollectedMonthly: number
  thisMonthExpected: number
  thisMonthCollectionPct: number

  compliancePct: number
  compliantChurches: number
  partialChurches: number
  overdueChurches: number
  churches: RegionalChurchData[]
}

export type RegionalStatsError = { error: string }

export type RegionalPastorateRow = {
  id: string
  name: string
  pastor_name: string | null
  pastor_phone: string | null
  church_count: number
  total_outstanding: number
}

export async function getRegionalStats(): Promise<RegionalStatsSuccess | RegionalStatsError> {
  try {
    const dbUser = await getCurrentDbUser()

    if (!dbUser || !isRegionalLevel(dbUser.role) || !dbUser.region_id) {
      return { error: 'User is not a Regional role or has no assigned region.' }
    }

    const region = await prisma.region.findUnique({
      where: { id: dbUser.region_id },
      include: { 
        churches: { 
          where: { deleted_at: null },
          include: { 
            payments: { include: { allocations: true } } 
          } 
        } 
      },
    })

    if (!region) return { error: 'Region not found' }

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
    let activeChurchCount = 0

    const churchesData: RegionalChurchData[] = region.churches.map((church) => {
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

      let overallStatus: 'Paid' | 'Partial' | 'Overdue' = 'Partial'
      if (annualStatus === 'Paid' && monthlyStatus === 'Paid') overallStatus = 'Paid'
      else if (annualStatus === 'Overdue' && monthlyStatus === 'Overdue') overallStatus = 'Overdue'

      if (!church.is_defunct) {
        activeChurchCount++
        if (overallStatus === 'Paid') compliantChurches++
        else if (overallStatus === 'Partial') partialChurches++
        else overdueChurches++
      }

      outstanding += Math.max(0, churchExpectedToday - churchTotalPaid)
      outstandingAnnual += Math.max(0, expectedAnnual - annualPaid)
      outstandingMonthly += Math.max(0, expectedMonthly - monthlyPaid)

      if (churchTotalPaid > 0) {
        totalCollectedAnnual += annualPaid
        totalCollectedMonthly += monthlyPaid
      }

      return {
        id: church.id,
        church_code: church.church_code,
        church_name: church.church_name,
        pastor_name: church.pastor_name,
        pastor_phone: church.pastor_phone,
        treasurer_name: church.treasurer_name,
        contact_phone: church.contact_phone,
        status: overallStatus,
        is_defunct: church.is_defunct,
        annualStatus,
        monthlyStatus,
        amountPaid: churchTotalPaid,
        outstanding: Math.max(0, churchExpectedToday - churchTotalPaid),
        creditBalance: getCreditBalance(churchTotalPaid, churchExpectedToday),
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
      regionName: region.name,
      chairmanName: region.chairman_name,
      totalCollected, totalCollectedAnnual, totalCollectedMonthly,
      totalExpectedAnnual, totalExpectedMonthly, totalExpected,
      outstanding, outstandingAnnual, outstandingMonthly,
      thisMonthCollectedAnnual, thisMonthCollectedMonthly, thisMonthExpected, thisMonthCollectionPct,
      compliancePct, compliantChurches, partialChurches, overdueChurches,
      churches: churchesData,
    }
  } catch (error) {
    console.error('Failed to fetch regional stats:', error)
    return { error: 'Internal Server Error' }
  }
}

/**
 * Unit 27C — Regional Chairman → Pastorate Pastors view.
 *
 * Lists the pastorates in the current Regional user's region with the
 * assigned PASTORATE_PASTOR (joined via User.pastorate_id), church count,
 * and aggregate outstanding — fed by the same getExpectedUpToDate ledger math
 * the Regional dashboard uses (Strict Bucket Isolation — amounts are the sum
 * of the annual + monthly outstanding per church).
 *
 * Self-scoped: returns [] for any non-Regional caller.
 */
export async function getPastoratesForRegion(): Promise<RegionalPastorateRow[]> {
  try {
    const dbUser = await getCurrentDbUser()
    if (!dbUser || !isRegionalLevel(dbUser.role) || !dbUser.region_id) return []

    const pastorates = await prisma.pastorate.findMany({
      where: { region_id: dbUser.region_id },
      include: {
        churches: {
          where: { deleted_at: null },
          include: { payments: { include: { allocations: true } } },
        },
      },
      orderBy: { name: 'asc' },
    })

    if (pastorates.length === 0) return []

    const pastorateIds = pastorates.map((p) => p.id)
    const pastors = await prisma.user.findMany({
      where: {
        pastorate_id: { in: pastorateIds },
        role: 'PASTORATE_PASTOR',
        is_active: true,
      },
      select: { pastorate_id: true, first_name: true, last_name: true, phone: true },
    })

    const pastorByPastorate = new Map<string, (typeof pastors)[number]>()
    for (const p of pastors) {
      if (p.pastorate_id && !pastorByPastorate.has(p.pastorate_id)) {
        pastorByPastorate.set(p.pastorate_id, p)
      }
    }

    const today = new Date()
    return pastorates.map((p) => {
      let totalOutstanding = 0
      for (const church of p.churches) {
        let churchPaid = 0
        for (const pay of church.payments) {
          churchPaid += Number(pay.amount_paid)
        }
        const { totalExpected } = getExpectedUpToDate(church.created_at, today)
        totalOutstanding += Math.max(0, totalExpected - churchPaid)
      }
      const pastor = pastorByPastorate.get(p.id)
      const pastorName = pastor
        ? [pastor.first_name, pastor.last_name].filter(Boolean).join(' ') || null
        : null

      return {
        id: p.id,
        name: p.name,
        pastor_name: pastorName,
        pastor_phone: pastor?.phone ?? null,
        church_count: p.churches.length,
        total_outstanding: totalOutstanding,
      }
    })
  } catch (error) {
    console.error('Failed to fetch pastorates for region:', error)
    return []
  }
}

/**
 * Unit 27C — send an SMS reminder to a pastorate pastor.
 *
 * Region-scoped: refuses if the pastorate is not in the current Regional
 * user's region. Also refuses if no active PASTORATE_PASTOR user (or phone)
 * is found for the pastorate. Uses the direct `sendSms` call pattern (matches
 * `sendChairmanReminder`), not the bulk helper.
 */
export async function sendPastorateReminder(
  pastorateId: string,
  message: string
): Promise<{ success: true } | { error: string }> {
  try {
    const dbUser = await getCurrentDbUser()
    if (!dbUser || !isRegionalLevel(dbUser.role) || !dbUser.region_id) {
      return { error: 'Forbidden' }
    }

    const pastorate = await prisma.pastorate.findUnique({
      where: { id: pastorateId },
      select: { region_id: true, name: true },
    })
    if (!pastorate) return { error: 'Pastorate not found' }
    if (pastorate.region_id !== dbUser.region_id) {
      return { error: 'Forbidden' }
    }

    const pastor = await prisma.user.findFirst({
      where: {
        pastorate_id: pastorateId,
        role: 'PASTORATE_PASTOR',
        is_active: true,
      },
      select: { phone: true, first_name: true, last_name: true },
    })
    if (!pastor || !pastor.phone) {
      return { error: 'No pastorate pastor with a phone number found' }
    }

    const result = await sendSms(pastor.phone, message, 'Reminder')
    if (result.error) return { error: result.error }
    return { success: true }
  } catch (error) {
    console.error('sendPastorateReminder failed:', error)
    return { error: 'Failed to send reminder' }
  }
}