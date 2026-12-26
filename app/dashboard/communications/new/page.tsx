import { Suspense } from "react"
import { connection } from "next/server"
import { redirect } from "next/navigation"
import { prisma } from "@/lib/prisma"
import { verifyCommunicationsAccess } from "@/lib/auth/guards"
import { getBroadcastFromEmail } from "@/lib/email/postmark"
import { Composer } from "@/components/communications/composer"
import { EntityBackButton } from "@/components/shared/entity-back-button"
import { Skeleton } from "@/components/ui/skeleton"

export const instant = false

export default function NewCampaignPage() {
  return (
    <div className="space-y-xl @container/dashboard">
      <div className="flex items-center gap-sm">
        <EntityBackButton fallbackHref="/dashboard/communications" />
        <div>
          <h1 className="text-heading-2 font-bold text-foreground">New Broadcast Campaign</h1>
          <p className="mt-xs text-paragraph-small text-muted-foreground">Compose, preview and dispatch a broadcast email.</p>
        </div>
      </div>
      <Suspense fallback={<Skeleton className="h-[600px] rounded-xl" />}>
        <NewCampaignContent />
      </Suspense>
    </div>
  )
}

async function NewCampaignContent() {
  await connection()
  try {
    await verifyCommunicationsAccess()
  } catch {
    redirect("/dashboard")
  }

  const [regions, pastorates] = await Promise.all([
    prisma.region.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.pastorate.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ])

  let broadcastFrom = ""
  try { broadcastFrom = getBroadcastFromEmail() } catch { broadcastFrom = "Broadcast sender not configured" }

  return (
    <Composer
      initial={{ id: null, subject: "", body_html: "", segment_type: "ALL_PASTORS", segment_value: null }}
      regions={regions}
      pastorates={pastorates}
      broadcastFrom={broadcastFrom}
    />
  )
}

