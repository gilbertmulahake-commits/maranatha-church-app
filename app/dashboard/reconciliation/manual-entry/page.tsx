import { Suspense } from 'react'
import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { isFinanceAdmin, isNationalTreasurer } from '@/lib/auth/roles'
import { getCurrentDbUser } from '@/lib/auth/current-user'
import { ManualEntryForm } from '@/components/reconciliation/manual-entry-form'
import { Skeleton } from '@/components/ui/skeleton'

async function ManualEntryContent() {
  await connection()

  const dbUser = await getCurrentDbUser()
  if (!dbUser) redirect('/login')

  if (!isFinanceAdmin(dbUser.role) && !isNationalTreasurer(dbUser.role)) {
    redirect('/dashboard')
  }

  const churches = await prisma.church.findMany({
    where: { is_defunct: false },
    select: { id: true, church_code: true, church_name: true },
    orderBy: { church_code: 'asc' },
  })

  return <ManualEntryForm churches={churches} />
}

export default function ManualEntryPage() {
  return (
    // FIXED: Using flex-col and min-w-0 to completely prevent layout crushing
    <div className="flex flex-col w-full min-w-0 space-y-xl">
      <div className="w-full">
        <h1 className="text-heading-2 font-bold text-foreground">Manual Entry</h1>
        <p className="mt-xs text-paragraph-small text-muted-foreground">
          Record a cash, cheque, or direct bank transfer payment.
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-[600px] w-full rounded-xl" />}>
        <ManualEntryContent />
      </Suspense>
    </div>
  )
}