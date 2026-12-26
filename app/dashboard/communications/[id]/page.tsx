import { Suspense } from "react"
import { connection } from "next/server"
import { redirect } from "next/navigation"
import { verifyCommunicationsAccess } from "@/lib/auth/guards"
import { getCampaignById } from "@/lib/actions/communication-actions"
import { CampaignDetailView } from "@/components/communications/campaign-detail"
import { EntityBackButton } from "@/components/shared/entity-back-button"
import { Skeleton } from "@/components/ui/skeleton"

export const instant = false

export default function CampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="space-y-xl">
      <div className="flex items-center gap-sm">
        <EntityBackButton fallbackHref="/dashboard/communications" />
        <h1 className="text-heading-2 font-bold text-foreground">Campaign</h1>
      </div>
      <Suspense fallback={<Skeleton className="h-[600px] rounded-xl" />}>
        <CampaignDetailContent params={params} />
      </Suspense>
    </div>
  )
}

async function CampaignDetailContent({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  try {
    await verifyCommunicationsAccess()
  } catch {
    redirect("/dashboard")
  }
  const { id } = await params
  const detail = await getCampaignById(id)
  if ("error" in detail) {
    return <div className="text-destructive text-sm">{detail.error}</div>
  }
  return <CampaignDetailView detail={detail} />
}

