import Link from "next/link"
import { TableShell } from "@/components/ui/table-shell"
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Send } from "lucide-react"
import { formatDateTime } from "@/lib/utils"
import type { CampaignRow } from "@/lib/actions/communication-actions"
import { CampaignRowActions } from "./campaign-row-actions"

function statusBadgeClass(status: string): string {
  if (status === "Completed") return "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
  if (status === "Sending") return "bg-amber-50 text-amber-700 border-amber-200 text-[10px]"
  if (status === "Scheduled") return "bg-blue-50 text-blue-700 border-blue-200 text-[10px]"
  if (status === "Draft") return "bg-slate-50 text-slate-700 border-slate-200 text-[10px]"
  return "bg-red-50 text-red-700 border-red-200 text-[10px]"
}

export function CampaignTable({ campaigns }: { campaigns: CampaignRow[] }) {
  return (
    <div className="space-y-md">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-heading-4 font-bold text-foreground">Campaign History</h2>
          <p className="text-paragraph-small text-muted-foreground">
            {campaigns.length === 1 ? "1 campaign" : campaigns.length + " campaigns"}
          </p>
        </div>
        <Link href="/dashboard/communications/new">
          <Button className="h-9 bg-primary hover:bg-primary/90 text-primary-foreground">
            <Send className="mr-2 h-4 w-4" /> New Campaign
          </Button>
        </Link>
      </div>

      <TableShell>
        <TableHeader className="bg-muted/50">
          <TableRow>
            <TableHead className="text-paragraph-small">Subject</TableHead>
            <TableHead className="text-paragraph-small">Segment</TableHead>
            <TableHead className="text-paragraph-small">Status</TableHead>
            <TableHead className="text-paragraph-small text-right">Recipients</TableHead>
            <TableHead className="text-paragraph-small">Sent At</TableHead>
            <TableHead className="text-paragraph-small">Created By</TableHead>
            <TableHead className="w-[80px]"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {campaigns.length === 0 ? (
            <TableRow>
              <TableCell colSpan={7} className="text-center py-8 text-paragraph-small text-muted-foreground">
                No campaigns yet. Create your first broadcast to get started.
              </TableCell>
            </TableRow>
          ) : (
            campaigns.map((c) => (
              <TableRow key={c.id} className="group hover:bg-muted/50">
                <TableCell className="font-medium text-foreground text-paragraph-small">
                  <Link href={"/dashboard/communications/" + c.id} className="hover:underline">{c.subject}</Link>
                </TableCell>
                <TableCell className="text-paragraph-small text-muted-foreground">{c.segment_label}</TableCell>
                <TableCell>
                  <Badge variant="outline" className={statusBadgeClass(c.status)}>{c.status}</Badge>
                </TableCell>
                <TableCell className="text-paragraph-small text-foreground text-right tabular-nums">{c.recipient_count}</TableCell>
                <TableCell className="text-paragraph-small text-muted-foreground">{c.sent_at ? formatDateTime(c.sent_at) : "—"}</TableCell>
                <TableCell className="text-paragraph-small text-muted-foreground">{c.created_by}</TableCell>
                <TableCell className="text-right"><CampaignRowActions id={c.id} status={c.status} /></TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </TableShell>
    </div>
  )
}

