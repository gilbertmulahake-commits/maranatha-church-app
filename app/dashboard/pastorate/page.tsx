import { Suspense } from 'react'
import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { getPastorateStats } from '@/lib/actions/pastorate-actions'
import { PastorateDashboardClient } from '@/components/pastorate/pastorate-dashboard-client'
import { Skeleton } from '@/components/ui/skeleton'
import { KpiGrid } from '@/components/ui/kpi-grid'

async function PastorateContent() {
  await connection()

  const stats = await getPastorateStats()

  if ('error' in stats) {
    redirect('/dashboard')
  }

  return (
    <div className="space-y-xl">
      <div>
        <h1 className="text-heading-2 font-bold text-foreground">{stats.pastorateName}</h1>
        <p className="mt-xs text-paragraph-small text-muted-foreground">
          {stats.regionName} Region{stats.overseerName ? ` · Overseer: ${stats.overseerName}` : ''}
        </p>
      </div>

      <PastorateDashboardClient stats={stats} />
    </div>
  )
}

export default function PastorateDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-xl">
          <Skeleton className="h-[60px] w-[250px]" />
          <KpiGrid>
            <Skeleton className="h-[140px] rounded-xl" />
            <Skeleton className="h-[140px] rounded-xl" />
            <Skeleton className="h-[140px] rounded-xl" />
            <Skeleton className="h-[140px] rounded-xl" />
          </KpiGrid>
          <Skeleton className="h-[400px] rounded-xl" />
        </div>
      }
    >
      <PastorateContent />
    </Suspense>
  )
}