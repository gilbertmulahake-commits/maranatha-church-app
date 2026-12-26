'use client'

import { useMemo, useState } from "react"
import { TableShell } from "@/components/ui/table-shell"
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Download } from "lucide-react"
import { formatDateTime } from "@/lib/utils"
import type { CampaignRecipientRow } from "@/lib/actions/communication-actions"

const STATUSES = ["All", "Pending", "Sending", "Sent", "Delivered", "Bounced", "Failed"]

function statusClass(status: string): string {
  if (status === "Delivered" || status === "Sent") return "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
  if (status === "Pending" || status === "Sending") return "bg-amber-50 text-amber-700 border-amber-200 text-[10px]"
  return "bg-red-50 text-red-700 border-red-200 text-[10px]"
}


export function CampaignRecipientsTable({ rows }: { rows: CampaignRecipientRow[] }) {
  const [statusFilter, setStatusFilter] = useState("All")
  const [search, setSearch] = useState("")

  const filtered = useMemo(() => {
    return rows.filter(r => {
      if (statusFilter !== "All" && r.status !== statusFilter) return false
      if (search.trim() && !r.email.toLowerCase().includes(search.trim().toLowerCase())) return false
      return true
    })
  }, [rows, statusFilter, search])

  function exportCsv() {
    const header = "Email,Status,Error,Sent At"
    const lines = filtered.map(r => [r.email, r.status, r.error_message || "", r.sent_at ? formatDateTime(r.sent_at) : ""].map(v => '"' + String(v).split('"').join('""') + '"').join(","))
    const csv = [header, ...lines].join(String.fromCharCode(10))
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "campaign-recipients.csv"
    a.click()
    URL.revokeObjectURL(url)
  }


  return (
    <div className="space-y-md">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search email..." className="h-9 sm:max-w-[280px]" />
        <Select value={statusFilter} onValueChange={(val) => { if (val) setStatusFilter(val) }}>
          <SelectTrigger className="h-9 w-[160px]"><SelectValue placeholder="Status">{statusFilter}</SelectValue></SelectTrigger>
          <SelectContent align="start" sideOffset={0}>
            {STATUSES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" size="sm" className="ml-auto h-9" onClick={exportCsv}><Download className="mr-1 h-4 w-4" /> Export CSV</Button>
      </div>
      <TableShell>
        <TableHeader className="bg-muted/50">
          <TableRow>
            <TableHead className="text-paragraph-small">Email</TableHead>
            <TableHead className="text-paragraph-small">Status</TableHead>
            <TableHead className="text-paragraph-small">Error</TableHead>
            <TableHead className="text-paragraph-small">Sent At</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.length === 0 ? (
            <TableRow><TableCell colSpan={4} className="text-center py-8 text-paragraph-small text-muted-foreground">No recipients match.</TableCell></TableRow>
          ) : filtered.map(r => (
            <TableRow key={r.id} className="hover:bg-muted/50">
              <TableCell className="text-paragraph-small text-foreground">{r.email}</TableCell>
              <TableCell><Badge variant="outline" className={statusClass(r.status)}>{r.status}</Badge></TableCell>
              <TableCell className="text-paragraph-small text-muted-foreground max-w-[260px] truncate">{r.error_message || "-"}</TableCell>
              <TableCell className="text-paragraph-small text-muted-foreground">{r.sent_at ? formatDateTime(r.sent_at) : "-"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </TableShell>
    </div>
  )
}

