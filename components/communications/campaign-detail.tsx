import { Badge } from "@/components/ui/badge"
import { formatDateTime } from "@/lib/utils"
import type { CampaignDetail } from "@/lib/actions/communication-actions"
import { CampaignRecipientsTable } from "./campaign-recipients-table"
import { CampaignDetailActions } from "./campaign-detail-actions"

function statusBadgeClass(status: string): string {
  if (status === "Completed") return "bg-emerald-50 text-emerald-700 border-emerald-200"
  if (status === "Sending") return "bg-amber-50 text-amber-700 border-amber-200"
  if (status === "Scheduled") return "bg-blue-50 text-blue-700 border-blue-200"
  if (status === "Draft") return "bg-slate-50 text-slate-700 border-slate-200"
  return "bg-red-50 text-red-700 border-red-200"
}

export function CampaignDetailView({ detail }: { detail: CampaignDetail }) {
  return (
    <div className="space-y-xl">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-heading-2 font-bold text-foreground">{detail.subject}</h2>
            <Badge variant="outline" className={statusBadgeClass(detail.status)}>{detail.status}</Badge>
          </div>
          <p className="text-paragraph-small text-muted-foreground">
            {detail.segment_label} - created {formatDateTime(detail.created_at)} by {detail.created_by}
            {detail.status === "Scheduled" && detail.scheduled_at ? ` - scheduled for ${formatDateTime(detail.scheduled_at)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <CampaignDetailActions id={detail.id} status={detail.status} failedCount={detail.funnel.failed} />
        </div>
      </div>


      <div className="grid grid-cols-2 @[700px]/dashboard:grid-cols-3 @[1000px]/dashboard:grid-cols-6 gap-3">
        {(["delivered", "sent", "pending", "sending", "bounced", "failed"] as const).map((key) => (
          <div key={key} className="rounded-lg border border-border bg-card p-3">
            <p className="text-xs font-medium text-muted-foreground capitalize">{key}</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-foreground">{detail.funnel[key]}</p>
          </div>
        ))}
      </div>

      <div className="space-y-md">
        <div>
          <h3 className="text-heading-4 font-bold text-foreground">Recipients</h3>
          <p className="text-paragraph-small text-muted-foreground">{detail.recipients.length} recipient(s)</p>
        </div>
        <CampaignRecipientsTable rows={detail.recipients} />
      </div>
    </div>
  )
}

