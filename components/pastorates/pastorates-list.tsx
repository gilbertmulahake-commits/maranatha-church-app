import { TableShell } from '@/components/ui/table-shell'
import {
  TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { CreatePastorateDialog } from './create-pastorate-dialog'
import { Users } from 'lucide-react'

export type PastorateRow = {
  id: string
  name: string
  overseer_name: string | null
  church_count: number
  pastor_name: string | null
  pastor_phone: string | null
}

export function PastoratesList({
  regionId,
  regionName,
  pastorates,
}: {
  regionId: string
  regionName: string
  pastorates: PastorateRow[]
}) {
  return (
    <div className="space-y-md">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-heading-4 font-bold text-foreground">Pastorates</h2>
          <p className="text-paragraph-small text-muted-foreground">
            {pastorates.length} {pastorates.length === 1 ? 'pastorate' : 'pastorates'} in {regionName}
          </p>
        </div>
        <CreatePastorateDialog regionId={regionId} regionName={regionName} />
      </div>

      <TableShell>
        <TableHeader className="bg-muted/50">
          <TableRow>
            <TableHead className="text-paragraph-small font-medium text-muted-foreground">Pastorate</TableHead>
            <TableHead className="text-paragraph-small font-medium text-muted-foreground">Overseer</TableHead>
            <TableHead className="text-paragraph-small font-medium text-muted-foreground">Assigned Pastor</TableHead>
            <TableHead className="text-paragraph-small font-medium text-muted-foreground">Phone</TableHead>
            <TableHead className="text-right text-paragraph-small font-medium text-muted-foreground">Churches</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pastorates.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} className="text-center py-10 text-paragraph-small text-muted-foreground">
                No pastorates yet. Add the first one to begin grouping churches.
              </TableCell>
            </TableRow>
          ) : (
            pastorates.map((p) => (
              <TableRow key={p.id} className="hover:bg-muted/50">
                <TableCell className="text-paragraph-small font-medium text-foreground">{p.name}</TableCell>
                <TableCell className="text-paragraph-small text-muted-foreground">{p.overseer_name ?? '—'}</TableCell>
                <TableCell className="text-paragraph-small text-foreground">
                  {p.pastor_name ? p.pastor_name : <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className="text-paragraph-small tabular-nums text-muted-foreground">
                  {p.pastor_phone ?? '—'}
                </TableCell>
                <TableCell className="text-paragraph-small tabular-nums text-right text-foreground">
                  <div className="flex items-center justify-end gap-1.5">
                    <Users className="h-3.5 w-3.5 text-muted-foreground" />
                    {p.church_count}
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </TableShell>
    </div>
  )
}