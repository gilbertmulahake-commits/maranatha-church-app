import {
  ANNUAL_FEE,
  MONTHLY_FEE,
  ANNUAL_FEE_DUE_THROUGH_MONTH,
  ARREARS_AGING_BUCKET_1_DAYS,
  ARREARS_AGING_BUCKET_2_DAYS,
  ARREARS_AGING_BUCKET_3_DAYS,
} from '@/lib/constants'

/**
 * Calculates the cumulative expected amount owed by a church from a start date.
 */
export function getExpectedUpToDate(startDate: Date, upToDate: Date = new Date()) {
  let expectedAnnual = 0
  let expectedMonthly = 0

  if (startDate > upToDate) {
    return { expectedAnnual: 0, expectedMonthly: 0, totalExpected: 0 }
  }

  let currentYear = startDate.getFullYear()
  const endYear = upToDate.getFullYear()

  while (currentYear <= endYear) {
    const isStartYear = currentYear === startDate.getFullYear()
    const isEndYear = currentYear === endYear

    // --- 1. Annual Fee (due if created on or before March) ---
    if (isStartYear) {
      if (startDate.getMonth() + 1 <= ANNUAL_FEE_DUE_THROUGH_MONTH) expectedAnnual += ANNUAL_FEE
    } else {
      expectedAnnual += ANNUAL_FEE
    }

    // --- 2. Monthly Fee ---
    let startMonth = 0
    let endMonth = 11

    if (isStartYear) startMonth = startDate.getMonth()
    if (isEndYear) endMonth = upToDate.getMonth()

    const monthsInYear = endMonth - startMonth + 1
    if (monthsInYear > 0) {
      expectedMonthly += (monthsInYear * MONTHLY_FEE)
    }

    currentYear++
  }

  return {
    expectedAnnual,
    expectedMonthly,
    totalExpected: expectedAnnual + expectedMonthly
  }
}

/**
 * Calculates the status of a specific fee stream (Annual or Monthly).
 */
export function getPeriodStatus(
  paid: number,
  expected: number
): 'Paid' | 'Partial' | 'Overdue' {
  if (paid >= expected) return 'Paid'
  if (paid > 0) return 'Partial'
  if (expected > 0) return 'Overdue'
  return 'Partial'
}

/**
 * Calculates the credit balance (overpayment).
 */
export function getCreditBalance(totalPaid: number, expectedToDate: number): number {
  return Math.max(0, totalPaid - expectedToDate)
}


// ============================================================================
// UNIT 17: WRITE-OFFS & DEFUNCT CHURCH HANDLING
// ============================================================================

/**
 * Net Outstanding (after write-offs).
 *
 * Write-offs do NOT reduce the historical expectation - the obligation
 * truly existed. They reduce what we can still collect. This helper
 * returns gross - writtenOff, floored at zero.
 *
 * Use this in every financial report per IFRS 9 / IPSAS 29:
 *   Gross Arrears:        KES X
 *   Less: Written Off:   (KES Y)
 *   Net Recoverable:      KES Z
 */
export function getNetOutstanding(
  grossOutstanding: number,
  writtenOffAmount: number
): number {
  return Math.max(0, grossOutstanding - writtenOffAmount)
}

/**
 * Returns true when the church is NOT defunct.
 *
 * Defunct churches are excluded from:
 *   - Compliance percentage denominators
 *   - Regional incentive scoring
 *   - SMS reminder lists
 *
 * They remain visible in financial reports (gross arrears, write-off register).
 *
 * IMPORTANT (Unit 20.6a): This predicate does NOT check deleted_at. A church
 * can be non-defunct AND soft-deleted. Soft-deleted churches must be excluded
 * at the Prisma query layer (where: { deleted_at: null }) - that is the
 * canonical filter, applied via buildChurchWhere for reports and by each
 * actions file during the Phase A sweep. Use isNotDeleted() only when
 * filtering an already-loaded in-memory list.
 */
export function isActiveChurch(
  church: { is_defunct?: boolean | null }
): boolean {
  return !church.is_defunct
}

/**
 * Returns true when the church is NOT soft-deleted (Unit 20.6a).
 *
 * Mirror of isActiveChurch for the deleted_at field. The canonical filter
 * is still the Prisma query layer (where: { deleted_at: null }); this helper
 * exists for cases where a church list is already loaded and an in-memory
 * check is clearer than a second query.
 *
 * Do NOT merge isNotDeleted and isActiveChurch into one predicate -
 * defunct (written off to zero, still in financial reports) and deleted
 * (removed from active views, historical records preserved) are distinct
 * states. See architecture.md section 8.
 */
export function isNotDeleted(
  church: { deleted_at?: Date | string | null }
): boolean {
  return church.deleted_at === null || church.deleted_at === undefined
}

/**
 * Filters out defunct churches. Delegates to isActiveChurch.
 *
 * Does NOT filter soft-deleted churches - the query layer is expected to have
 * already applied where: { deleted_at: null }. If you have a mixed list that
 * may contain soft-deleted churches, chain .filter(isNotDeleted).
 */
export function filterActiveChurches<
  T extends { is_defunct?: boolean | null }
>(churches: T[]): T[] {
  return churches.filter(isActiveChurch)
}

/**
 * Sums the total written-off amount.
 *
 * Accepts either:
 *   - A pre-filtered list (status already = Approved from a Prisma where clause)
 *   - An unfiltered list (only status = Approved rows are counted)
 *
 * Handles Prisma.Decimal amounts via Number() coercion.
 */
export function sumApprovedWriteOffs(
  writeOffs:
    | Array<{ amount: number | string | { toString(): string }; status?: string }>
    | null
    | undefined
): number {
  if (!writeOffs || writeOffs.length === 0) return 0
  return writeOffs
    .filter((w) => !w.status || w.status === 'Approved')
    .reduce((sum, w) => sum + Number(w.amount), 0)
}

// ============================================================================
// UNIT 18.2: COMPLIANCE RULE (single source of truth)
// ============================================================================

export type ChurchComplianceInput = {
  created_at: Date
  payments: Array<{
    amount_paid: number | string | { toString(): string }
    payment_type: string
    allocations: Array<{
      amount: number | string | { toString(): string }
      allocation_type: string
    }>
  }>
}

export type ChurchComplianceResult = {
  compliant: boolean
  annualStatus: 'Paid' | 'Partial' | 'Overdue'
  monthlyStatus: 'Paid' | 'Partial' | 'Overdue'
  annualPaid: number
  monthlyPaid: number
  expectedAnnual: number
  expectedMonthly: number
}

/**
 * Strict Bucket Isolation compliance rule. A church is compliant only when
 * BOTH the Annual and Monthly buckets are Paid. Shared by the scoring engine
 * (scoring-actions.ts) and the Compliance report - one implementation.
 */
export function isChurchCompliant(
  church: ChurchComplianceInput,
  now: Date = new Date()
): ChurchComplianceResult {
  let annualPaid = 0
  let monthlyPaid = 0

  church.payments.forEach((p) => {
    if (p.allocations.length === 0) {
      const amount = Number(p.amount_paid)
      if (p.payment_type === 'Annual') annualPaid += amount
      else monthlyPaid += amount
    } else {
      p.allocations.forEach((a) => {
        const amount = Number(a.amount)
        if (a.allocation_type === 'Annual') annualPaid += amount
        else monthlyPaid += amount
      })
    }
  })

  const { expectedAnnual, expectedMonthly } = getExpectedUpToDate(church.created_at, now)
  const annualStatus = getPeriodStatus(annualPaid, expectedAnnual)
  const monthlyStatus = getPeriodStatus(monthlyPaid, expectedMonthly)

  return {
    compliant: annualStatus === 'Paid' && monthlyStatus === 'Paid',
    annualStatus,
    monthlyStatus,
    annualPaid,
    monthlyPaid,
    expectedAnnual,
    expectedMonthly,
  }
}

// ============================================================================
// UNIT 27F: COMPOSITE OVERALL STATUS (single source of truth)
// ============================================================================

export type ChurchOverallStatus = 'Paid' | 'Partial' | 'Overdue' | 'N/A'

/**
 * Composite overall compliance status for a church (Decisions 7 and 11).
 *
 * Built on isChurchCompliant - never re-derive the bucket math.
 *
 * N/A is checked FIRST: a church with no obligations and no payments
 * (newly created after the due-through month, nothing owed yet) is N/A,
 * not Paid. This ordering is the fix for the dead N/A branch on the
 * dashboard (the old inline logic checked Paid first).
 *
 *   N/A     - expectedAnnual === 0 && expectedMonthly === 0 &&
 *             annualPaid === 0 && monthlyPaid === 0
 *   Paid    - both buckets Paid
 *   Overdue - both buckets Overdue
 *   Partial - anything else
 *
 * Every overall-status surface (dashboard snapshot, getChurchStats,
 * getChurches, local / pastorate / regional / single-region actions,
 * the church detail page) must use this helper.
 */
export function getChurchOverallStatus(
  church: ChurchComplianceInput,
  now: Date = new Date()
): ChurchOverallStatus {
  const c = isChurchCompliant(church, now)

  if (
    c.expectedAnnual === 0 &&
    c.expectedMonthly === 0 &&
    c.annualPaid === 0 &&
    c.monthlyPaid === 0
  ) {
    return 'N/A'
  }

  if (c.annualStatus === 'Paid' && c.monthlyStatus === 'Paid') return 'Paid'
  if (c.annualStatus === 'Overdue' && c.monthlyStatus === 'Overdue') return 'Overdue'
  return 'Partial'
}


// ============================================================================
// UNIT 18.2.2a: ARREARS AGING (single source of truth) - rewritten in 27F
// ============================================================================

export type AgingChurchInput = {
  created_at: Date
  is_defunct: boolean
  payments: Array<{
    amount_paid: number | string | { toString(): string }
    payment_type: string
    payment_date: Date
    allocations: Array<{
      amount: number | string | { toString(): string }
      allocation_type: string
    }>
  }>
  write_offs: Array<{
    amount: number | string | { toString(): string }
    status?: string
  }>
}

export type AgingBuckets = {
  bucket0_30: number
  bucket31_60: number
  bucket61_90: number
  bucket90_plus: number
}

type AgingObligation = { dueDate: Date; amount: number }

const MS_PER_DAY = 86_400_000

/**
 * Builds the full obligation schedule for ONE ledger from the church's
 * creation through the month of now inclusive. Due dates are end-of-period
 * (aligned with due-through March):
 *   - Monthly: last calendar day of the obligation month.
 *   - Annual:  last day of ANNUAL_FEE_DUE_THROUGH_MONTH of the obligation year.
 * Every amount and due-date boundary comes from lib/constants.
 */
function buildObligations(
  created_at: Date,
  ledger: 'Annual' | 'Monthly',
  now: Date
): AgingObligation[] {
  const obligations: AgingObligation[] = []
  const created = new Date(created_at)
  const startYear = created.getFullYear()
  const endYear = now.getFullYear()

  if (ledger === 'Annual') {
    for (let year = startYear; year <= endYear; year++) {
      if (year === startYear && created.getMonth() + 1 > ANNUAL_FEE_DUE_THROUGH_MONTH) {
        continue
      }
      obligations.push({
        dueDate: new Date(year, ANNUAL_FEE_DUE_THROUGH_MONTH, 0),
        amount: ANNUAL_FEE,
      })
    }
    return obligations
  }

  let year = startYear
  let month = created.getMonth()
  const endMonth = now.getMonth()
  while (year < endYear || (year === endYear && month <= endMonth)) {
    obligations.push({
      dueDate: new Date(year, month + 1, 0),
      amount: MONTHLY_FEE,
    })
    month++
    if (month > 11) {
      month = 0
      year++
    }
  }
  return obligations
}

/**
 * Paid total for ONE ledger - exactly how isChurchCompliant computes it.
 * Allocations win when they exist; otherwise fall back to amount_paid by
 * payment_type. Never mix the two bases.
 */
function paidForLedger(
  payments: AgingChurchInput['payments'],
  ledger: 'Annual' | 'Monthly'
): number {
  let paid = 0
  payments.forEach((p) => {
    if (p.allocations.length === 0) {
      const amount = Number(p.amount_paid)
      if (p.payment_type === 'Annual') {
        if (ledger === 'Annual') paid += amount
      } else if (ledger === 'Monthly') {
        paid += amount
      }
    } else {
      p.allocations.forEach((a) => {
        if (a.allocation_type === ledger) paid += Number(a.amount)
      })
    }
  })
  return paid
}

/**
 * FIFO settlement of one ledger's obligations, then age each unpaid
 * remainder by days past due. The sum of the buckets equals
 * max(0, obligations - paid) - the strict-bucket gross outstanding.
 */
function bucketLedger(
  obligations: AgingObligation[],
  paidTotal: number,
  now: Date
): AgingBuckets {
  const sorted = [...obligations].sort(
    (a, b) => a.dueDate.getTime() - b.dueDate.getTime()
  )
  const buckets: AgingBuckets = {
    bucket0_30: 0,
    bucket31_60: 0,
    bucket61_90: 0,
    bucket90_plus: 0,
  }

  let remainingPaid = paidTotal
  for (const ob of sorted) {
    const consumed = Math.min(ob.amount, remainingPaid)
    remainingPaid -= consumed
    const unpaid = ob.amount - consumed
    if (unpaid <= 0) continue

    const ageDays = Math.floor((now.getTime() - ob.dueDate.getTime()) / MS_PER_DAY)
    if (ageDays <= ARREARS_AGING_BUCKET_1_DAYS) buckets.bucket0_30 += unpaid
    else if (ageDays <= ARREARS_AGING_BUCKET_2_DAYS) buckets.bucket31_60 += unpaid
    else if (ageDays <= ARREARS_AGING_BUCKET_3_DAYS) buckets.bucket61_90 += unpaid
    else buckets.bucket90_plus += unpaid
  }

  return buckets
}

/**
 * Aging buckets for a church - FIFO due-date aging of the current unpaid
 * strict-bucket balance (Unit 27F, Decision 1).
 *
 * Obligations are generated per ledger (Monthly: every calendar month from
 * creation through the current month, due on the last day of that month;
 * Annual: creation year if created on/before the due-through month, then
 * every later year through the current year, due on the last day of
 * ANNUAL_FEE_DUE_THROUGH_MONTH). Payments are consumed oldest-due-first and
 * each obligation's unpaid remainder is bucketed by days past due. The
 * current month's obligation is not yet due and lands in 0-30, so the
 * buckets always sum to expected minus paid.
 *
 * The bucket total equals the strict-bucket outstanding:
 *   - Annual / Monthly: GROSS per ledger (no write-off reduction - WriteOff
 *     has no ledger attribution, Unit 18.2.2a).
 *   - Combined: bucket-wise sum of both ledgers, then approved write-offs
 *     reduced FIFO (90+ -> 61-90 -> 31-60 -> 0-30), capped per bucket.
 *     Sum = max(0, gross outstanding - approved write-offs) = the canonical
 *     net outstanding (getNetOutstanding).
 */
export function getAgingBuckets(
  church: AgingChurchInput,
  ledger: 'Annual' | 'Monthly' | 'Combined',
  now: Date = new Date()
): AgingBuckets {
  if (ledger === 'Annual' || ledger === 'Monthly') {
    const obligations = buildObligations(church.created_at, ledger, now)
    const paid = paidForLedger(church.payments, ledger)
    return bucketLedger(obligations, paid, now)
  }

  const annual = getAgingBuckets(church, 'Annual', now)
  const monthly = getAgingBuckets(church, 'Monthly', now)
  const combined: AgingBuckets = {
    bucket0_30: annual.bucket0_30 + monthly.bucket0_30,
    bucket31_60: annual.bucket31_60 + monthly.bucket31_60,
    bucket61_90: annual.bucket61_90 + monthly.bucket61_90,
    bucket90_plus: annual.bucket90_plus + monthly.bucket90_plus,
  }

  // Approved write-offs reduce the combined total FIFO - oldest debt first.
  let remaining = sumApprovedWriteOffs(church.write_offs)
  const reduce = (bucket: number): number => {
    if (remaining <= 0) return bucket
    const reduction = Math.min(bucket, remaining)
    remaining -= reduction
    return bucket - reduction
  }
  combined.bucket90_plus = reduce(combined.bucket90_plus)
  combined.bucket61_90 = reduce(combined.bucket61_90)
  combined.bucket31_60 = reduce(combined.bucket31_60)
  combined.bucket0_30 = reduce(combined.bucket0_30)

  return combined
}

// ============================================================================
// UNIT 18.2.2b: CREDIT POSITION (single source of truth)
// ============================================================================

export type CreditPosition = {
  annualCredit: number
  monthlyCredit: number
  annualPaid: number
  monthlyPaid: number
  expectedAnnual: number
  expectedMonthly: number
}

/**
 * Prepayment / credit position per ledger for a church, as of now.
 *
 * Composes the existing single-source helpers:
 *  - isChurchCompliant - annualPaid / monthlyPaid / expectedAnnual / expectedMonthly
 *  - getCreditBalance - max(0, paid - expected)
 *
 * Strict Bucket Isolation: Annual and Monthly credit are independent.
 * There is no combined-credit concept. Do not re-derive this math in a report.
 */
export function getCreditPosition(
  church: ChurchComplianceInput,
  now: Date = new Date()
): CreditPosition {
  const c = isChurchCompliant(church, now)
  return {
    annualCredit: getCreditBalance(c.annualPaid, c.expectedAnnual),
    monthlyCredit: getCreditBalance(c.monthlyPaid, c.expectedMonthly),
    annualPaid: c.annualPaid,
    monthlyPaid: c.monthlyPaid,
    expectedAnnual: c.expectedAnnual,
    expectedMonthly: c.expectedMonthly,
  }
}
