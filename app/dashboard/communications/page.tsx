import { Suspense } from 'react'
import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { verifyCommunicationsAccess } from '@/lib/auth/guards'
import { getCampaigns } from '@/lib/actions/communication-actions'
import { CampaignTable } from '@/components/communications/campaign-table'
import { Skeleton } from '@/components/ui/skeleton'

export const instant = false

export default function CommunicationsPage() {
  return (
    <div className="space-y-xl">
      <div>
        <h1 className="text-heading-2 font-bold text-foreground">Communications</h1>
        <p className="mt-xs text-paragraph-small text-muted-foreground">
          Build segments and send broadcast emails to ministry audiences.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="space-y-xl">
            <Skeleton className="h-[600px] rounded-xl" />
          </div>
        }
      >
        <CommunicationsContent />
      </Suspense>
    </div>
  )
}

async function CommunicationsContent() {
  await connection()

  try {
    await verifyCommunicationsAccess()
  } catch {
    redirect('/dashboard')
  }

  const [campaigns, regions, pastorates] = await Promise.all([
    getCampaigns(),
    prisma.region.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.pastorate.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ])

  return (
    <CampaignTable
      campaigns={campaigns}
      regions={regions}
      pastorates={pastorates}
    />
  )
}