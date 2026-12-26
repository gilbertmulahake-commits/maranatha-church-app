import { Suspense } from "react"
import { connection } from "next/server"
import { redirect } from "next/navigation"
import { prisma } from "@/lib/prisma"
import { verifyCommunicationsAccess } from "@/lib/auth/guards"
import { getBroadcastFromEmail } from "@/lib/email/postmark"
import { Composer } from "@/components/communications/composer"
import type { BroadcastAttachmentMeta } from "@/lib/actions/communication-actions"
import { EntityBackButton } from "@/components/shared/entity-back-button"
import { Skeleton } from "@/components/ui/skeleton"

export const instant = false

export default function EditCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="space-y-xl @container/dashboard">
      <div className="flex items-center gap-sm">
        <EntityBackButton fallbackHref="/dashboard/communications" />
        <h1 className="text-heading-2 font-bold text-foreground">Edit Draft</h1>
      </div>
      <Suspense fallback={<Skeleton className="h-[600px] rounded-xl" />}>
        <EditCampaignContent params={params} />
      </Suspense>
    </div>
  )
}

async function EditCampaignContent({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  try {
    await verifyCommunicationsAccess()
  } catch {
    redirect("/dashboard")
  }
  const { id } = await params
  const campaign = await prisma.broadcastCampaign.findUnique({ where: { id } })
  if (!campaign) redirect("/dashboard/communications")
  if (campaign.status !== "Draft") redirect("/dashboard/communications/" + id)

  const [regions, pastorates] = await Promise.all([
    prisma.region.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.pastorate.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ])

  let broadcastFrom = ""
  try { broadcastFrom = getBroadcastFromEmail() } catch { broadcastFrom = "Broadcast sender not configured" }

  return (
    <Composer
      initial={{ id: campaign.id, subject: campaign.subject, body_html: campaign.body_html, segment_type: campaign.segment_type as "ALL_PASTORS" | "ALL_TREASURERS" | "REGION" | "PASTORATE", segment_value: campaign.segment_value, reply_to: campaign.reply_to, template_id: campaign.template_id }}
      initialAttachments={Array.isArray(campaign.attachments) ? (campaign.attachments as unknown as BroadcastAttachmentMeta[]) : []}
      regions={regions}
      pastorates={pastorates}
      broadcastFrom={broadcastFrom}
    />
  )
}

