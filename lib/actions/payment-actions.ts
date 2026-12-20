'use server'

import { prisma } from '@/lib/prisma'
import { getCurrentDbUser } from '@/lib/auth/current-user'
import { buildPaymentWhere } from '@/lib/utils/report-scope'

export type PaymentRow = {
  id: string
  transaction_id: string
  church_code: string
  church_name: string
  amount_paid: number
  payment_type: string
  payment_method: string
  payment_date: string
  status: string
  is_mixed: boolean
  allocations: {
    allocation_type: string
    billing_year: number
    billing_month: number | null
    amount: number
  }[]
}

export async function getPayments(): Promise<{ 
  payments: PaymentRow[], 
  stats: { 
    totalTransactions: number
    totalVolume: number
    annualVolume: number
    monthlyVolume: number
    thisMonthVolume: number
    mpesaCount: number
    bankCount: number
    cashCount: number
  } 
}> {
  const emptyState = { 
    payments: [], 
    stats: { 
      totalTransactions: 0, 
      totalVolume: 0, 
      annualVolume: 0, 
      monthlyVolume: 0, 
      thisMonthVolume: 0, 
      mpesaCount: 0, 
      bankCount: 0, 
      cashCount: 0 
    } 
  }

  try {
    const dbUser = await getCurrentDbUser()
    if (!dbUser) return emptyState

    // 1. Role-based isolation (Invariant 2) — single source of truth via
    // buildPaymentWhere. National → no filter; Regional → church.region_id;
    // Local → church_id; Pastorate → church.pastorate_id (with FAIL_CLOSED_ID
    // fallback when the FK is null). Replaces the pre-27C inline isRegionalLevel
    // check that had no branch for PASTORATE_PASTOR (or LOCAL) — those roles
    // fell through to whereClause = {} and saw every payment in the system.
    const whereClause = buildPaymentWhere(dbUser)

    const payments = await prisma.payment.findMany({
      where: whereClause,
      include: {
        church: true,
        allocations: true,
      },
      orderBy: { payment_date: 'desc' },
    })

    // 2. Calculate Stats
    let totalVolume = 0
    let annualVolume = 0
    let monthlyVolume = 0
    let mpesaCount = 0
    let bankCount = 0
    let cashCount = 0

    const today = new Date()
    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1)
    let thisMonthVolume = 0

    const formattedPayments: PaymentRow[] = payments.map((p) => {
      const amount = Number(p.amount_paid)
      totalVolume += amount

      let isMixed = false
      let displayType = p.payment_type as string

      // READ FROM ALLOCATIONS
      if (p.allocations.length === 0) {
        if (p.payment_type === 'Annual') annualVolume += amount
        else monthlyVolume += amount
      } else {
        const uniqueTypes = new Set(p.allocations.map(a => a.allocation_type))
        
        if (uniqueTypes.size > 1) {
          isMixed = true
          displayType = 'Mixed'
        } else if (uniqueTypes.size === 1) {
          // Override stored fallback type with the actual allocation type
          // Example: An Auto payment that ended up 100% Monthly
          displayType = Array.from(uniqueTypes)[0]
        }

        p.allocations.forEach((a) => {
          const allocAmount = Number(a.amount)
          if (a.allocation_type === 'Annual') annualVolume += allocAmount
          else monthlyVolume += allocAmount
        })
      }

      if (p.payment_method === 'M_Pesa') mpesaCount++
      else if (p.payment_method === 'Bank_Transfer') bankCount++
      else if (p.payment_method === 'Cash') cashCount++

      if (new Date(p.payment_date) >= startOfMonth) {
        thisMonthVolume += amount
      }

      return {
        id: p.id,
        transaction_id: p.transaction_id,
        church_code: p.church.church_code,
        church_name: p.church.church_name,
        amount_paid: amount,
        payment_type: displayType,
        payment_method: p.payment_method,
        payment_date: p.payment_date.toISOString(),
        status: p.status,
        is_mixed: isMixed,
        allocations: p.allocations.map(a => ({
          allocation_type: a.allocation_type,
          billing_year: a.billing_year,
          billing_month: a.billing_month,
          amount: Number(a.amount)
        }))
      }
    })

    return {
      payments: formattedPayments,
      stats: {
        totalTransactions: payments.length,
        totalVolume,
        annualVolume,
        monthlyVolume,
        thisMonthVolume,
        mpesaCount,
        bankCount,
        cashCount
      }
    }

  } catch (error) {
    console.error('Failed to fetch payments:', error)
    return emptyState
  }
}