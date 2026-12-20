import { Suspense } from 'react'
import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { getRegionsWithStats, getRegionStats } from '@/lib/actions/region-actions'
import { CreateRegionDialog } from '@/components/regions/create-region-dialog'
import { RegionDashboard } from '@/components/regions/region-dashboard'
import { Skeleton } from '@/components/ui/skeleton'
import { KpiGrid } from '@/components/ui/kpi-grid'
import { getCurrentDbUser } from '@/lib/auth/current-user'
import { isNationalLevel, isRegionalLevel, isPastorateLevel } from '@/lib/auth/roles'

async function RegionsContent() {
  await connection()

  // 27C QA catch — National-tier surface ("Portfolio View"). Previously
  // ungated → PASTORATE_PASTOR saw all 4 regions + full-system totals.
  const dbUser = await getCurrentDbUser()
  if (!dbUser) redirect('/login')
  if (!isNationalLevel(dbUser.role)) {
    if (isRegionalLevel(dbUser.role)) redirect('/dashboard/regional')
    if (isPastorateLevel(dbUser.role)) redirect('/dashboard/pastorate')
    redirect('/dashboard/local')
  }

  const [regions, stats] = await Promise.all([
    getRegionsWithStats(),
    getRegionStats(),
  ])

  return <RegionDashboard initialData={regions} stats={stats} />
}

export default function RegionsPage() {
  return (
    <div className="space-y-xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-heading-2 font-bold text-foreground">Regions</h1>
          <p className="mt-xs text-paragraph-small text-muted-foreground">
            Manage the 60 regional units and monitor their performance.
          </p>
        </div>
        <CreateRegionDialog />
      </div>

      <Suspense
        fallback={
          <div className="space-y-xl">
            <KpiGrid>
              <Skeleton className="h-[120px] rounded-xl" />
              <Skeleton className="h-[120px] rounded-xl" />
              <Skeleton className="h-[120px] rounded-xl" />
              <Skeleton className="h-[120px] rounded-xl" />
            </KpiGrid>
            <Skeleton className="h-[400px] rounded-xl" />
          </div>
        }
      >
        <RegionsContent />
      </Suspense>
    </div>
  )
}