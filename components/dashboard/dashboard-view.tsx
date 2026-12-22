'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HeroKpi } from '@/components/dashboard/hero-kpi'
import { ActionCenter } from '@/components/dashboard/action-center'
import { RecentPayments } from '@/components/dashboard/recent-payments'
import { KpiCards } from '@/components/dashboard/kpi-cards'
import { DashboardCharts } from '@/components/dashboard/dashboard-charts'
import { RegionalLeaderboard } from '@/components/dashboard/regional-leaderboard'

type RangeKey = 'week' | 'month' | 'year' | 'all'

interface DashboardViewProps {
  stats: Awaited<ReturnType<typeof import('@/lib/actions/dashboard-actions').getDashboardStats>>
  scores: Awaited<ReturnType<typeof import('@/lib/actions/scoring-actions').getRegionalScores>>
  canSimulate: boolean
}

export function DashboardView({ stats, scores, canSimulate }: DashboardViewProps) {
  const [range, setRange] = useState<RangeKey>('year')

  return (
    <div className="space-y-xl @container/dashboard">
      {/* Page Header */}
      <div className="flex flex-col @[600px]/dashboard:flex-row @[600px]/dashboard:items-center justify-between gap-4">
        <div>
          <h1 className="text-heading-2 font-bold text-foreground">National Dashboard</h1>
          <p className="mt-xs text-paragraph-small text-muted-foreground">
            Real-time overview of Maranatha Faith Assemblies Kenya collections.
          </p>
        </div>

        {canSimulate && (
          <Link href="/dashboard/mock-kcb" className="w-full @[450px]/dashboard:w-auto">
            <Button className="bg-primary hover:bg-primary/90 text-primary-foreground h-9 w-full">
              <Zap className="mr-2 h-4 w-4" />
              Simulate Payment
            </Button>
          </Link>
        )}
      </div>

      {/* ROW 1: COMMAND BAR */}
      <div className="grid grid-cols-1 @[800px]/dashboard:grid-cols-12 gap-md items-stretch">
        <div className="col-span-1 @[800px]/dashboard:col-span-6 @[1100px]/dashboard:col-span-7">
          <HeroKpi range={range} stats={stats} />
        </div>
        <div className="col-span-1 @[800px]/dashboard:col-span-6 @[1100px]/dashboard:col-span-5">
          <ActionCenter stats={stats} />
        </div>
      </div>

      {/* ROW 2: BUCKET HEALTH ROW */}
      <KpiCards stats={stats} />

      {/* ROW 3: ANALYTICS */}
      <DashboardCharts
        range={range}
        setRange={setRange}
        last7Days={stats.last7Days}
        last6Months={stats.last6Months}
        yearlyCollections={stats.yearlyCollections}
        allTimeCollections={stats.allTimeCollections}
        aging0_30={stats.aging0_30}
        aging31_60={stats.aging31_60}
        aging61_90={stats.aging61_90}
        aging90_plus={stats.aging90_plus}
        totalActionRequired={stats.overdueChurches + stats.partialChurches}
      />

      {/* ROW 4: ACTIVITY & ACCOUNTABILITY */}
      <div className="grid grid-cols-1 @[800px]/dashboard:grid-cols-12 gap-md">
        <div className="col-span-1 @[800px]/dashboard:col-span-6 @[1100px]/dashboard:col-span-7">
          <RegionalLeaderboard scores={scores} />
        </div>
        <div className="col-span-1 @[800px]/dashboard:col-span-6 @[1100px]/dashboard:col-span-5">
          <RecentPayments transactions={stats.recentTransactions} />
        </div>
      </div>
    </div>
  )
}
