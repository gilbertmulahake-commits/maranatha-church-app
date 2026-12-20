import { Suspense } from 'react'
import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { getChurches, getChurchStats } from '@/lib/actions/church-actions'
import { CreateChurchDialog } from '@/components/churches/create-church-dialog'
import { ChurchDashboard } from '@/components/churches/church-dashboard'
import { Skeleton } from '@/components/ui/skeleton'
import { KpiGrid } from '@/components/ui/kpi-grid'
import { getCurrentDbUser } from '@/lib/auth/current-user'
import { isNationalLevel, isRegionalLevel, isPastorateLevel } from '@/lib/auth/roles'

async function ChurchesContent({
  searchParams,
}: {
  searchParams: Promise<{ region?: string; status?: string }>
}) {
  await connection()

  // 27C QA catch — National-tier surface ("National Registry"). Previously
  // ungated: any authenticated role typing the URL saw all churches — a
  // live Invariant 2 leak for PASTORATE_PASTOR (and Regional / Local).
  const dbUser = await getCurrentDbUser()
  if (!dbUser) redirect('/login')
  if (!isNationalLevel(dbUser.role)) {
    if (isRegionalLevel(dbUser.role)) redirect('/dashboard/regional')
    if (isPastorateLevel(dbUser.role)) redirect('/dashboard/pastorate')
    redirect('/dashboard/local')
  }

  const params = await searchParams

  const [churches, nationalStats] = await Promise.all([
    getChurches(),
    getChurchStats(),
  ])

  return (
    <ChurchDashboard
      initialData={churches}
      nationalStats={nationalStats}
      initialRegionFilter={params.region}
      initialStatusFilter={params.status}
    />
  )
}

export default function ChurchesPage({
  searchParams,
}: {
  searchParams: Promise<{ region?: string; status?: string }>
}) {
  return (
    <div className="space-y-xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-heading-2 font-bold text-foreground">Churches</h1>
          <p className="mt-xs text-paragraph-small text-muted-foreground">
            Manage all 1,600 local churches across the regions.
          </p>
        </div>
        <CreateChurchDialog />
      </div>

      <Suspense
        fallback={
          <div className="space-y-xl">
            <KpiGrid>
              <Skeleton className="h-[140px] rounded-xl" />
              <Skeleton className="h-[140px] rounded-xl" />
              <Skeleton className="h-[140px] rounded-xl" />
              <Skeleton className="h-[140px] rounded-xl" />
            </KpiGrid>
            <Skeleton className="h-[600px] rounded-xl" />
          </div>
        }
      >
        <ChurchesContent searchParams={searchParams} />
      </Suspense>
    </div>
  )
}