import { Suspense } from 'react'
import { connection } from 'next/server'
import { prisma } from '@/lib/prisma'
import { notFound } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { EntityBackButton } from '@/components/shared/entity-back-button'
import { ChurchProfileClient } from '@/components/churches/church-profile-client'
import { getPeriodStatus, getCreditPosition } from '@/lib/utils/financial'
import { KpiGrid } from '@/components/ui/kpi-grid'
import { AlertTriangle } from 'lucide-react'
import { getCurrentDbUser } from '@/lib/auth/current-user'
import { buildChurchWhere } from '@/lib/utils/report-scope'

// Unit 20.6b — church detail pending-deletion banner
function formatDaysAgo(days: number): string {
  if (days === 0) return 'today'
  if (days === 1) return '1 day ago'
  return `${days} days ago`
}

async function ChurchProfileContent({ params }: { params: Promise<{ code: string }> }) {
  await connection()
  const resolvedParams = await params

  // 27C QA catch — the page used an unscoped findUnique({ where: { church_code } })
  // so ANY authenticated role could open any church's detail + payment history.
  // Scope via buildChurchWhere(dbUser) — National → all (deleted_at null);
  // Regional → own region; Pastorate → own pastorate; Local → own church.
  // Out-of-scope church → null → notFound().
  const dbUser = await getCurrentDbUser()
  if (!dbUser) return notFound()

  const church = await prisma.church.findFirst({
    where: {
      church_code: resolvedParams.code,
      ...buildChurchWhere(dbUser),
    },
    include: {
      region: true,
      payments: {
        where: { status: 'Paid' },
        include: { allocations: true },
        orderBy: { payment_date: 'desc' },
      },
      // 🚨 FIX: Include approved write-offs
      write_offs: {
        where: { status: 'Approved' }
      },
      // Unit 20.6b: pending deletion request — banner data, piggybacks on the
      // existing round trip. take:1 is safe because proposeChurchDeletion has
      // a server-side duplicate backstop; a church can have at most one Pending.
      deletion_requests: {
        where: { status: 'Pending' },
        select: { id: true, proposed_at: true },
        take: 1,
      },
    },
  })

 // Unit 20.6a: a soft-deleted church's detail page 404s. The row still
  // exists (financial trail preserved), but it is not an active entity — the
  // same treatment as a missing code. buildChurchWhere also filters deleted_at
  // null — the explicit check below stays as belt-and-suspenders.
  if (!church || church.deleted_at) return notFound()

  const now = new Date()
  const pendingDeletion = church.deletion_requests[0] ?? null
  const pendingDeletionDaysOld = pendingDeletion
    ? Math.floor(
        (now.getTime() - pendingDeletion.proposed_at.getTime()) / (1000 * 60 * 60 * 24)
      )
    : null

  const credit = getCreditPosition(church, now)
  const { annualPaid, monthlyPaid, expectedAnnual, expectedMonthly } = credit

  const totalPaid = annualPaid + monthlyPaid
  const totalExpected = expectedAnnual + expectedMonthly

  const grossAnnualOutstanding = Math.max(0, expectedAnnual - annualPaid)
  const grossMonthlyOutstanding = Math.max(0, expectedMonthly - monthlyPaid)
  const grossOutstanding = grossAnnualOutstanding + grossMonthlyOutstanding

  // 🚨 FIX: Calculate write-offs and net outstanding
  const totalWrittenOff = church.write_offs.reduce((sum, w) => sum + Number(w.amount), 0)
  const netOutstanding = Math.max(0, grossOutstanding - totalWrittenOff)

  let annualStatus: 'Paid' | 'Partial' | 'Overdue' | 'N/A' = getPeriodStatus(annualPaid, expectedAnnual)
  const monthlyStatus = getPeriodStatus(monthlyPaid, expectedMonthly)
  if (expectedAnnual === 0 && annualPaid === 0) annualStatus = 'N/A'

  let overallStatus: 'Paid' | 'Partial' | 'Overdue' = 'Partial'
  if (annualStatus === 'Paid' && monthlyStatus === 'Paid') overallStatus = 'Paid'
  else if (annualStatus === 'Overdue' && monthlyStatus === 'Overdue') overallStatus = 'Overdue'

  const formattedPayments = church.payments.map((p) => {
    let hasAnnual = false
    let hasMonthly = false

    if (p.allocations.length === 0) {
      if (p.payment_type === 'Annual') hasAnnual = true
      else hasMonthly = true
    } else {
      hasAnnual = p.allocations.some(a => a.allocation_type === 'Annual')
      hasMonthly = p.allocations.some(a => a.allocation_type === 'Monthly')
    }

    return {
      id: p.id,
      transaction_id: p.transaction_id,
      amount_paid: Number(p.amount_paid),
      payment_type: p.payment_type,
      payment_date: p.payment_date.toISOString(),
      payment_method: p.payment_method,
      has_annual: hasAnnual,
      has_monthly: hasMonthly,
      is_mixed: hasAnnual && hasMonthly,
      allocations: p.allocations.map(a => ({
        allocation_type: a.allocation_type,
        billing_year: a.billing_year,
        billing_month: a.billing_month,
        amount: Number(a.amount)
      }))
    }
  })

  const stats = {
    churchId: church.id,
    churchName: church.church_name,
    churchCode: church.church_code,
    regionName: church.region?.name || 'Unassigned',
    totalPaid,
    annualPaid,
    monthlyPaid,
    expectedAnnual,
    expectedMonthly,
    totalExpected,

    // 🚨 FIX: Pass the new gross/net values
    annualOutstanding: grossAnnualOutstanding,
    monthlyOutstanding: grossMonthlyOutstanding,
    grossOutstanding: grossOutstanding,
    totalWrittenOff: totalWrittenOff,
    netOutstanding: netOutstanding,

    annualCredit: credit.annualCredit,
    monthlyCredit: credit.monthlyCredit,
    annualStatus,
    monthlyStatus,
    overallStatus,
    payments: formattedPayments,
  }

  return (
    <div className="space-y-xl">
      {pendingDeletionDaysOld !== null && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
          <div className="space-y-1">
            <p className="text-heading-4 font-bold text-amber-900">
              Deletion request pending
            </p>
            <p className="text-paragraph-small text-amber-800">
              A deletion request for this church is pending National approval
              (submitted {formatDaysAgo(pendingDeletionDaysOld)}).
            </p>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-sm">
          <EntityBackButton fallbackHref="/dashboard/churches" />
          <div>
            <h1 className="text-heading-2 font-bold text-foreground">{church.church_name}</h1>
            <p className="mt-xs text-paragraph-small text-muted-foreground">
              {church.church_code} &middot; {church.region?.name || 'Unassigned'} Region
            </p>
          </div>
        </div>

        <Badge
          variant="outline"
          className={
            overallStatus === 'Paid'
              ? 'text-emerald-600 border-emerald-200 bg-emerald-50'
              : overallStatus === 'Partial'
              ? 'text-amber-600 border-amber-200 bg-amber-50'
              : 'text-destructive border-destructive/20 bg-destructive/10'
          }
        >
          {overallStatus}
        </Badge>
      </div>

      <ChurchProfileClient stats={stats} />
    </div>
  )
}

export default function ChurchProfilePage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="space-y-xl">
          <div className="flex items-center gap-3">
            <Skeleton className="h-8 w-8 rounded-md" />
            <div className="space-y-2">
              <Skeleton className="h-8 w-[250px]" />
              <Skeleton className="h-4 w-[150px]" />
            </div>
          </div>
          <KpiGrid>
            <Skeleton className="h-32 w-full rounded-xl" />
            <Skeleton className="h-32 w-full rounded-xl" />
            <Skeleton className="h-32 w-full rounded-xl" />
            <Skeleton className="h-32 w-full rounded-xl" />
          </KpiGrid>
          <Skeleton className="h-[400px] rounded-xl" />
        </div>
      }
    >
      <ChurchProfileContent params={params} />
    </Suspense>
  )
}