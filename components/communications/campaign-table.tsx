import { TableShell } from '@/components/ui/table-shell'
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { formatDateTime } from '@/lib/utils'
import type { CampaignRow } from '@/lib/actions/communication-actions'
import { CreateCampaignDialog } from './create-campaign-dialog'

type RegionOption = { id: string; name: string }
type PastorateOption = { id: string; name: string }

export function CampaignTable({
  campaigns,
  regions,
  pastorates,
}: {
  campaigns: CampaignRow[]
  regions: RegionOption[]
  pastorates: PastorateOption[]
}) {
  return (
    <div className="space-y-md">
      {/* Header replaces <TableToolbar> — TableToolbar requires a search
          callback that cannot cross the RSC boundary, and this table is a
          Server Component per spec 27B.2 item 11. Precedent for the
          deviation: church-deletion-requests approval queue (architecture § 8).
          This is a history list, not an action queue; if campaigns grow past
          ~100 rows, add a Client wrapper for search + pagination. */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-heading-4 font-bold text-foreground">Campaign History</h2>
          <p className="text-paragraph-small text-muted-foreground">
            {campaigns.length === 1 ? '1 campaign' : `${campaigns.length} campaigns`}
          </p>
        </div>
        <CreateCampaignDialog regions={regions} pastorates={pastorates} />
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
          </TableRow>
        </TableHeader>
        <TableBody>
          {campaigns.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={6}
                className="text-center py-8 text-paragraph-small text-muted-foreground"
              >
                No campaigns yet. Create your first broadcast to get started.
              </TableCell>
            </TableRow>
          ) : (
            campaigns.map((c) => (
              <TableRow key={c.id} className="hover:bg-muted/50">
                <TableCell className="font-medium text-foreground text-paragraph-small">
                  {c.subject}
                </TableCell>
                <TableCell className="text-paragraph-small text-muted-foreground">
                  {c.segment_label}
                </TableCell>
                <TableCell>
                  <Badge
                    variant="outline"
                    className={
                      c.status === 'Completed'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]'
                        : c.status === 'Sending'
                          ? 'bg-amber-50 text-amber-700 border-amber-200 text-[10px]'
                          : 'bg-red-50 text-red-700 border-red-200 text-[10px]'
                    }
                  >
                    {c.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-paragraph-small text-foreground text-right tabular-nums">
                  {c.recipient_count}
                </TableCell>
                <TableCell className="text-paragraph-small text-muted-foreground">
                  {c.sent_at ? formatDateTime(c.sent_at) : '—'}
                </TableCell>
                <TableCell className="text-paragraph-small text-muted-foreground">
                  {c.created_by}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </TableShell>
    </div>
  )
}