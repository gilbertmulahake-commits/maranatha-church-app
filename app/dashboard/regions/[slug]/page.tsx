import { Suspense } from 'react'
import { connection } from 'next/server'
import { prisma } from '@/lib/prisma'
import { notFound, redirect } from 'next/navigation'
import { getSingleRegionStats } from '@/lib/actions/region-actions'
import { RegionalDashboardClient } from '@/components/regional/regional-dashboard-client'
import { PastoratesList } from '@/components/pastorates/pastorates-list'
import { Skeleton } from '@/components/ui/skeleton'
import { EntityBackButton } from '@/components/shared/entity-back-button'
import { KpiGrid } from '@/components/ui/kpi-grid'
import { getCurrentDbUser } from '@/lib/auth/current-user'
import { isNationalLevel, isRegionalLevel, isPastorateLevel } from '@/lib/auth/roles'

async function RegionDetailContent({ params }: { params: Promise<{ slug: string }> }) {
  await connection()

  // 27C QA catch — National-tier surface ("Viewed as National HQ"). Previously
  // ungated: PASTORATE_PASTOR typing /dashboard/regions/northern rendered the
  // National HQ view — 5 churches (incl. CH005/6/7 outside their pastorate),
  // full-system KPIs, and the pastorate section with pastor phone numbers.
  // Gate to National-only; other tiers redirect to their own dashboard.
  const dbUser = await getCurrentDbUser()
  if (!dbUser) redirect('/login')
  if (!isNationalLevel(dbUser.role)) {
    if (isRegionalLevel(dbUser.role)) redirect('/dashboard/regional')
    if (isPastorateLevel(dbUser.role)) redirect('/dashboard/pastorate')
    redirect('/dashboard/local')
  }

  const resolvedParams = await params

  // Convert "northern-region" back to "Northern Region"
  const regionName = resolvedParams.slug
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')

  const region = await prisma.region.findUnique({
    where: { name: regionName },
  })

  if (!region) return notFound()

  const [stats, pastoratesRaw] = await Promise.all([
    getSingleRegionStats(region.id),
    prisma.pastorate.findMany({
      where: { region_id: region.id },
      include: {
        churches: { select: { id: true }, where: { deleted_at: null } },
      },
      orderBy: { name: 'asc' },
    }),
  ])

  if ('error' in stats) {
    return <div className="p-xl text-destructive">{stats.error}</div>
  }

  const pastorateIds = pastoratesRaw.map(p => p.id)
  const pastors = pastorateIds.length > 0
    ? await prisma.user.findMany({
        where: {
          pastorate_id: { in: pastorateIds },
          role: 'PASTORATE_PASTOR',
          is_active: true,
        },
        select: { pastorate_id: true, first_name: true, last_name: true, phone: true },
      })
    : []

  const pastorByPastorate = new Map<string, { name: string | null; phone: string | null }>()
  for (const p of pastors) {
    if (p.pastorate_id && !pastorByPastorate.has(p.pastorate_id)) {
      pastorByPastorate.set(p.pastorate_id, {
        name: [p.first_name, p.last_name].filter(Boolean).join(' ') || null,
        phone: p.phone,
      })
    }
  }

  const pastorates = pastoratesRaw.map(p => ({
    id: p.id,
    name: p.name,
    overseer_name: p.overseer_name,
    church_count: p.churches.length,
    pastor_name: pastorByPastorate.get(p.id)?.name ?? null,
    pastor_phone: pastorByPastorate.get(p.id)?.phone ?? null,
  }))

  return (
    <div className="space-y-xl">
      <div className="flex items-center gap-sm">
        <EntityBackButton fallbackHref="/dashboard/regions" />
        <div>
          <h1 className="text-heading-2 font-bold text-foreground">{stats.regionName} Region</h1>
          <p className="text-paragraph-small text-muted-foreground">
            Chairman: {stats.chairmanName} · Viewed as National HQ
          </p>
        </div>
      </div>

      <RegionalDashboardClient stats={stats} userRole="NATIONAL" />

      <PastoratesList
        regionId={region.id}
        regionName={stats.regionName}
        pastorates={pastorates}
      />
    </div>
  )
}

export default function RegionDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="space-y-xl">
          <div className="flex items-center gap-3">
            <Skeleton className="h-8 w-8 rounded-md" />
            <div className="space-y-2">
              <Skeleton className="h-8 w-[200px]" />
              <Skeleton className="h-4 w-[150px]" />
            </div>
          </div>
          <KpiGrid>
            <Skeleton className="h-[140px] rounded-xl" />
            <Skeleton className="h-[140px] rounded-xl" />
            <Skeleton className="h-[140px] rounded-xl" />
            <Skeleton className="h-[140px] rounded-xl" />
          </KpiGrid>
          <Skeleton className="h-[500px] rounded-xl" />
        </div>
      }
    >
      <RegionDetailContent params={params} />
    </Suspense>
  )
}