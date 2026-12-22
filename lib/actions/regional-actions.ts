'use server'

import { prisma } from '@/lib/prisma'
import { getChurchOverallStatus, getExpectedUpToDate, getNetOutstanding, getPeriodStatus, isChurchCompliant, sumApprovedWriteOffs } from '@/lib/utils/financial'
import { getCurrentDbUser } from '@/lib/auth/current-user'
import { isRegionalLevel } from '@/lib/auth/roles'
import { sendSms } from '@/lib/actions/sms-actions'

export type RegionalChurchData = {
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
  totalWrittenOff: number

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
            pastorate: { select: { name: true } },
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
    let totalWrittenOff = 0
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
        pastorate_name: church.pastorate?.name ?? null,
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
      regionName: region.name,
      chairmanName: region.chairman_name,
      totalCollected, totalCollectedAnnual, totalCollectedMonthly,
      totalExpectedAnnual, totalExpectedMonthly, totalExpected,
      outstanding, outstandingAnnual, outstandingMonthly, totalWrittenOff,
      thisMonthCollectedAnnual, thisMonthCollectedMonthly, thisMonthExpected, thisMonthCollectionPct,
      compliancePct, compliantChurches, partialChurches, overdueChurches,
      churches: churchesData,
    }
  } catch (error) {
    console.error('Failed to fetch regional stats:', error)
    return { error: 'Internal Server Error' }
  }
}

export async function getPastoratesForRegion(): Promise<RegionalPastorateRow[]> {
  try {
    const dbUser = await getCurrentDbUser()
    if (!dbUser || !isRegionalLevel(dbUser.role) || !dbUser.region_id) return []

    const pastorates = await prisma.pastorate.findMany({
      where: { region_id: dbUser.region_id },
      include: {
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
        const c = isChurchCompliant(church, today)
        const grossAnnual = Math.max(0, c.expectedAnnual - c.annualPaid)
        const grossMonthly = Math.max(0, c.expectedMonthly - c.monthlyPaid)
        totalOutstanding += getNetOutstanding(
          grossAnnual + grossMonthly,
          sumApprovedWriteOffs(church.write_offs)
        )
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