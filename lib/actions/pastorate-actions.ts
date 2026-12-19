'use server'

import { prisma } from '@/lib/prisma'
import { getExpectedUpToDate, getPeriodStatus } from '@/lib/utils/financial'
import { getCurrentDbUser } from '@/lib/auth/current-user'
import { isPastorateLevel } from '@/lib/auth/roles'

export type PastorateChurchData = {
  id: string
  church_code: string
  church_name: string
  pastor_name: string
  pastor_phone: string
  treasurer_name: string
  contact_phone: string
  status: 'Paid' | 'Partial' | 'Overdue'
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
            payments: { include: { allocations: true } },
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
      outstanding, outstandingAnnual, outstandingMonthly,
      thisMonthCollectedAnnual, thisMonthCollectedMonthly, thisMonthExpected, thisMonthCollectionPct,
      compliancePct, compliantChurches, partialChurches, overdueChurches,
      churches: churchesData,
    }
  } catch (error) {
    console.error('Failed to fetch pastorate stats:', error)
    return { error: 'Internal Server Error' }
  }
}