import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { getDashboardStats } from '@/lib/actions/dashboard-actions'
import { getRegionalScores } from '@/lib/actions/scoring-actions'
import { Skeleton } from '@/components/ui/skeleton'
import { KpiGrid } from '@/components/ui/kpi-grid'
import { DashboardView } from '@/components/dashboard/dashboard-view'
import { getCurrentDbUser } from '@/lib/auth/current-user'
import { isRegionalLevel, isLocalLevel, isFinanceAdmin, isNationalTreasurer } from '@/lib/auth/roles'

async function DashboardContent() {
  await connection()

  const dbUser = await getCurrentDbUser()

  if (isRegionalLevel(dbUser?.role)) {
    redirect('/dashboard/regional')
  }
  if (isLocalLevel(dbUser?.role)) {
    redirect('/dashboard/local')
  }

  const canSimulate = isFinanceAdmin(dbUser?.role) || isNationalTreasurer(dbUser?.role)

  const [stats, scores] = await Promise.all([
    getDashboardStats(),
    getRegionalScores(),
  ])

  return <DashboardView stats={stats} scores={scores} canSimulate={canSimulate} />
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-xl @container/dashboard">
          <div className="flex flex-col @[600px]/dashboard:flex-row justify-between gap-4">
            <Skeleton className="h-[60px] w-[300px]" />
            <Skeleton className="h-[36px] w-[140px]" />
          </div>
          <div className="grid grid-cols-1 @[800px]/dashboard:grid-cols-12 gap-md">
            <Skeleton className="col-span-1 @[800px]/dashboard:col-span-6 @[1100px]/dashboard:col-span-7 h-[240px] rounded-2xl" />
            <Skeleton className="col-span-1 @[800px]/dashboard:col-span-6 @[1100px]/dashboard:col-span-5 h-[240px] rounded-xl" />
          </div>
          <KpiGrid>
            <Skeleton className="h-[140px] rounded-xl" />
            <Skeleton className="h-[140px] rounded-xl" />
            <Skeleton className="h-[140px] rounded-xl" />
            <Skeleton className="h-[140px] rounded-xl" />
          </KpiGrid>
          <div className="grid grid-cols-1 @[800px]/dashboard:grid-cols-12 gap-md">
            <Skeleton className="col-span-1 @[800px]/dashboard:col-span-6 @[1100px]/dashboard:col-span-7 h-[380px] rounded-xl" />
            <Skeleton className="col-span-1 @[800px]/dashboard:col-span-6 @[1100px]/dashboard:col-span-5 h-[380px] rounded-xl" />
          </div>
          <div className="grid grid-cols-1 @[800px]/dashboard:grid-cols-12 gap-md">
            <Skeleton className="col-span-1 @[800px]/dashboard:col-span-6 @[1100px]/dashboard:col-span-7 h-[300px] rounded-xl" />
            <Skeleton className="col-span-1 @[800px]/dashboard:col-span-6 @[1100px]/dashboard:col-span-5 h-[300px] rounded-xl" />
          </div>
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  )
}