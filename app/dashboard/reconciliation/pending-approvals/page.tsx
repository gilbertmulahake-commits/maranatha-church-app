import { Suspense } from 'react'
import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { getPendingApprovals } from '@/lib/actions/manual-entry-actions'
import { PendingApprovalsTable } from '@/components/reconciliation/pending-approvals-table'
import { Skeleton } from '@/components/ui/skeleton'
import { getCurrentDbUser } from '@/lib/auth/current-user'
import { isNationalTreasurer, isSystemAdmin } from '@/lib/auth/roles'

async function PendingApprovalsContent() {
  await connection()

  const dbUser = await getCurrentDbUser()
  if (!dbUser) redirect('/login')

  // Only Treasurer and System Admin can view this queue
  if (!isNationalTreasurer(dbUser.role) && !isSystemAdmin(dbUser.role)) {
    redirect('/dashboard')
  }

  const items = await getPendingApprovals()
  return <PendingApprovalsTable items={items} />
}

export default function PendingApprovalsPage() {
  return (
    <div className="space-y-xl">
      <div>
        <h1 className="text-heading-2 font-bold text-foreground">Pending Approvals</h1>
        <p className="mt-xs text-paragraph-small text-muted-foreground">
          Review and approve high-value payments and write-offs.
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-[600px] rounded-xl" />}>
        <PendingApprovalsContent />
      </Suspense>
    </div>
  )
}