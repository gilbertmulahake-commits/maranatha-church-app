'use client'

import { useState, useMemo } from 'react'
import { PastorateKpiCards } from './pastorate-kpi-cards'
import { PastorateTable } from './pastorate-table'
import type { PastorateStatsSuccess } from '@/lib/actions/pastorate-actions'

export function PastorateDashboardClient({
  stats,
}: {
  stats: PastorateStatsSuccess
}) {
  const [statusFilter, setStatusFilter] = useState<string>('All')
  const [search, setSearch] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [periodView, setPeriodView] = useState<'month' | 'year'>('year')

  const filteredChurches = useMemo(() => {
    return stats.churches.filter((church) => {
      const matchesSearch =
        church.church_name.toLowerCase().includes(search.toLowerCase()) ||
        church.pastor_name.toLowerCase().includes(search.toLowerCase()) ||
        church.church_code.toLowerCase().includes(search.toLowerCase())

      const activeStatus =
        periodView === 'year'
          ? church.annualStatus ?? church.status
          : church.monthlyStatus ?? church.status

      const matchesStatus = statusFilter === 'All' || activeStatus === statusFilter

      return matchesSearch && matchesStatus
    })
  }, [stats.churches, search, statusFilter, periodView])

  return (
    <div className="@container space-y-xl">
      <PastorateKpiCards
        stats={stats}
        periodView={periodView}
        onFilterChange={(status: string) => {
          setStatusFilter(status)
          setCurrentPage(1)
        }}
      />

      <PastorateTable
        churches={filteredChurches}
        pastorateName={stats.pastorateName}
        search={search}
        setSearch={setSearch}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        currentPage={currentPage}
        setCurrentPage={setCurrentPage}
        periodView={periodView}
        setPeriodView={setPeriodView}
      />
    </div>
  )
}