'use server'

import { prisma } from '@/lib/prisma'
import {
  getAgingBuckets,
  getChurchOverallStatus,
  getExpectedUpToDate,
  sumApprovedWriteOffs,
} from '@/lib/utils/financial'
import { DASHBOARD_TREND_MONTHS, DASHBOARD_WEEK_DAYS } from '@/lib/constants'

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

function monthKeyOf(d: Date) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1)
}

function dayKeyOf(d: Date) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
}

function monthLabelFromKey(key: string) {
  const parts = key.split('-')
  return MONTH_NAMES[parseInt(parts[1], 10) - 1] + ' ' + parts[0].slice(-2)
}

export async function getDashboardStats() {
  try {
    // Unit 20.6a: soft-deleted churches are excluded from every
    // church-based aggregate below (KPIs, compliance counts, aging,
    // payment-type mix, method mix, church totals). Payment-level views
    // (recentTransactions further down) are NOT filtered - the money
    // moved, and the ledger view preserves that history even after the
    // church is soft-deleted. See architecture.md section 8.
    const churches = await prisma.church.findMany({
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
    })

    const totalRegions = await prisma.region.count()

    const recentTransactionsRaw = await prisma.payment.findMany({
      take: 5,
      orderBy: { payment_date: 'desc' },
      include: { church: true, allocations: true },
      where: { status: 'Paid' },
    })

    const recentTransactions = recentTransactionsRaw.map((p) => {
      const hasAnnual = p.allocations.some((a) => a.allocation_type === 'Annual')
      const hasMonthly = p.allocations.some((a) => a.allocation_type === 'Monthly')
      const isMixed = hasAnnual && hasMonthly

      return {
        id: p.id,
        transaction_id: p.transaction_id,
        church_name: p.church.church_name,
        church_code: p.church.church_code,
        amount_paid: Number(p.amount_paid),
        payment_type: isMixed ? 'Mixed' : p.payment_type,
        payment_method: p.payment_method,
        payment_date: p.payment_date.toISOString(),
        is_mixed: isMixed,
      }
    })

    const today = new Date()
    const currentYear = today.getFullYear()
    const endOfLastYear = new Date(currentYear - 1, 11, 31, 23, 59, 59, 999)
    const endOfCurrentYear = new Date(currentYear, 11, 31, 23, 59, 59, 999)

    // Rolling 7-day window: today and the previous (DASHBOARD_WEEK_DAYS - 1) days
    const daySeries: Array<{ key: string; label: string }> = []
    const dayMap: Record<string, number> = {}
    for (let i = DASHBOARD_WEEK_DAYS - 1; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i)
      const key = dayKeyOf(d)
      daySeries.push({ key, label: MONTH_NAMES[d.getMonth()] + ' ' + d.getDate() })
      dayMap[key] = 0
    }

    // Rolling 6-month window: current month and the previous (DASHBOARD_TREND_MONTHS - 1) months.
    // Keyed YYYY-MM so year boundaries (Dec -> Jan) never collide.
    const monthSeries: Array<{ key: string; label: string }> = []
    const sixMonthMap: Record<string, number> = {}
    for (let i = DASHBOARD_TREND_MONTHS - 1; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1)
      const key = monthKeyOf(d)
      monthSeries.push({ key, label: monthLabelFromKey(key) })
      sixMonthMap[key] = 0
    }

    const yearlyMap: Record<string, number> = {}
    for (let i = 0; i < 12; i++) yearlyMap[MONTH_NAMES[i]] = 0
    const allTimeMap: Record<string, number> = {}
    const paymentTypeCounts = { Annual: 0, Monthly: 0, Mixed: 0 }

    let totalCollected = 0
    let totalCollectedAnnual = 0
    let totalCollectedMonthly = 0
    let totalExpected = 0
    let totalExpectedAnnual = 0
    let totalExpectedMonthly = 0

    let grossOutstandingAnnual = 0
    let grossOutstandingMonthly = 0
    let totalWrittenOff = 0

    let totalCollectedThisYear = 0
    let totalExpectedThisYear = 0
    let totalCollectedThisWeek = 0
    let targetAmount = 0

    let compliantChurches = 0
    let partialChurches = 0
    let overdueChurches = 0
    let naChurches = 0
    let activeChurchCount = 0

    let mpesaCount = 0
    let bankCount = 0
    let cashCount = 0

    let aging0_30 = 0
    let aging31_60 = 0
    let aging61_90 = 0
    let aging90_plus = 0

    churches.forEach((church) => {
      const { expectedAnnual, expectedMonthly, totalExpected: churchExpectedToday } =
        getExpectedUpToDate(church.created_at, today)
      const { totalExpected: churchExpectedLastYear } = getExpectedUpToDate(
        church.created_at,
        endOfLastYear
      )
      const { totalExpected: churchExpectedYearEnd } = getExpectedUpToDate(
        church.created_at,
        endOfCurrentYear
      )

      totalExpectedAnnual += expectedAnnual
      totalExpectedMonthly += expectedMonthly
      totalExpected += churchExpectedToday

      // Current-year expected-to-date
      totalExpectedThisYear += Math.max(0, churchExpectedToday - churchExpectedLastYear)

      // Year-End Target = actual 2026 obligation (expected at Dec 31 minus expected at prior Dec 31)
      targetAmount += Math.max(0, churchExpectedYearEnd - churchExpectedLastYear)

      let churchTotalPaid = 0
      let churchAnnualPaid = 0
      let churchMonthlyPaid = 0

      church.payments.forEach((p) => {
        const amount = Number(p.amount_paid)
        const pDate = new Date(p.payment_date)
        churchTotalPaid += amount

        if (p.allocations.length === 0) {
          if (p.payment_type === 'Annual') {
            totalCollectedAnnual += amount
            churchAnnualPaid += amount
          } else {
            totalCollectedMonthly += amount
            churchMonthlyPaid += amount
          }
        } else {
          p.allocations.forEach((a) => {
            const allocAmount = Number(a.amount)
            if (a.allocation_type === 'Annual') {
              totalCollectedAnnual += allocAmount
              churchAnnualPaid += allocAmount
            } else {
              totalCollectedMonthly += allocAmount
              churchMonthlyPaid += allocAmount
            }
          })
        }

        if (pDate.getFullYear() === currentYear) {
          totalCollectedThisYear += amount
          yearlyMap[MONTH_NAMES[pDate.getMonth()]] += amount
        }

        const dKey = dayKeyOf(pDate)
        if (dayMap[dKey] !== undefined) {
          dayMap[dKey] += amount
          totalCollectedThisWeek += amount
        }

        const mKey = monthKeyOf(pDate)
        if (sixMonthMap[mKey] !== undefined) sixMonthMap[mKey] += amount

        allTimeMap[mKey] = (allTimeMap[mKey] || 0) + amount

        const hasAnnual = p.allocations.some((a) => a.allocation_type === 'Annual')
        const hasMonthly = p.allocations.some((a) => a.allocation_type === 'Monthly')
        const isMixed = hasAnnual && hasMonthly

        if (isMixed) paymentTypeCounts.Mixed++
        else if (p.payment_type === 'Annual') paymentTypeCounts.Annual++
        else paymentTypeCounts.Monthly++

        if (p.payment_method === 'M_Pesa') mpesaCount++
        else if (p.payment_method === 'Bank_Transfer') bankCount++
        else if (p.payment_method === 'Cash' || p.payment_method === 'Cheque') cashCount++
      })

      totalCollected += churchTotalPaid

      // Gross outstanding (obligation stands - never reduced by write-offs)
      grossOutstandingAnnual += Math.max(0, expectedAnnual - churchAnnualPaid)
      grossOutstandingMonthly += Math.max(0, expectedMonthly - churchMonthlyPaid)

      // Approved write-offs for this church
      const writtenOff = sumApprovedWriteOffs(church.write_offs)
      totalWrittenOff += writtenOff

      // Aging buckets - FIFO due-date aging (single source of truth)
      const churchAging = getAgingBuckets(church, 'Combined', today)

      aging90_plus += churchAging.bucket90_plus
      aging61_90 += churchAging.bucket61_90
      aging31_60 += churchAging.bucket31_60
      aging0_30 += churchAging.bucket0_30

      // Compliance counts - defunct churches excluded from denominators
      if (!church.is_defunct) {
        activeChurchCount++

        const overallStatus = getChurchOverallStatus(church, today)

        if (overallStatus === 'Paid') compliantChurches++
        else if (overallStatus === 'Partial') partialChurches++
        else if (overallStatus === 'Overdue') overdueChurches++
        else naChurches++
      }
    })

    const grossOutstanding = grossOutstandingAnnual + grossOutstandingMonthly
    const netOutstanding = Math.max(0, grossOutstanding - totalWrittenOff)

    const collectionPct = totalExpected > 0 ? (totalCollected / totalExpected) * 100 : 0
    const compliancePct =
      activeChurchCount > 0 ? (compliantChurches / activeChurchCount) * 100 : 0

    const last7Days = daySeries.map((d) => ({ label: d.label, amount: dayMap[d.key] }))
    const last6Months = monthSeries.map((m) => ({ label: m.label, amount: sixMonthMap[m.key] }))
    const last6MonthsTotal = last6Months.reduce((sum, m) => sum + m.amount, 0)

    const yearlyCollections = MONTH_NAMES.map((month) => ({
      label: month,
      amount: yearlyMap[month],
    }))

    const allTimeCollections = Object.keys(allTimeMap)
      .sort()
      .map((key) => ({
        label: monthLabelFromKey(key),
        amount: allTimeMap[key],
      }))

    return {
      targetAmount,
      totalCollectedThisYear,
      totalExpectedThisYear,
      totalCollectedThisWeek,
      last6MonthsTotal,
      recentTransactions,
      totalCollected,
      totalCollectedAnnual,
      totalCollectedMonthly,
      totalExpected,
      totalExpectedAnnual,
      totalExpectedMonthly,
      outstanding: netOutstanding,
      grossOutstanding,
      totalWrittenOff,
      outstandingAnnual: grossOutstandingAnnual,
      outstandingMonthly: grossOutstandingMonthly,
      collectionPct,
      compliancePct,
      compliantChurches,
      partialChurches,
      overdueChurches,
      naChurches,
      totalChurches: activeChurchCount,
      totalChurchesAll: churches.length,
      totalRegions,
      paymentMethods: { mpesa: mpesaCount, bank: bankCount, cash: cashCount },
      last7Days,
      last6Months,
      yearlyCollections,
      allTimeCollections,
      paymentTypeCounts,
      aging0_30,
      aging31_60,
      aging61_90,
      aging90_plus,
    }
  } catch (error) {
    console.error('Failed to fetch dashboard stats:', error)
    return {
      targetAmount: 0,
      totalCollectedThisYear: 0,
      totalExpectedThisYear: 0,
      totalCollectedThisWeek: 0,
      last6MonthsTotal: 0,
      recentTransactions: [],
      totalCollected: 0,
      totalCollectedAnnual: 0,
      totalCollectedMonthly: 0,
      totalExpected: 0,
      totalExpectedAnnual: 0,
      totalExpectedMonthly: 0,
      outstanding: 0,
      grossOutstanding: 0,
      totalWrittenOff: 0,
      outstandingAnnual: 0,
      outstandingMonthly: 0,
      collectionPct: 0,
      compliancePct: 0,
      compliantChurches: 0,
      partialChurches: 0,
      overdueChurches: 0,
      naChurches: 0,
      totalChurches: 0,
      totalChurchesAll: 0,
      totalRegions: 0,
      paymentMethods: { mpesa: 0, bank: 0, cash: 0 },
      last7Days: [],
      last6Months: [],
      yearlyCollections: [],
      allTimeCollections: [],
      paymentTypeCounts: { Annual: 0, Monthly: 0, Mixed: 0 },
      aging0_30: 0,
      aging31_60: 0,
      aging61_90: 0,
      aging90_plus: 0,
    }
  }
}
