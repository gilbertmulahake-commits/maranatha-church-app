'use client'

import { useState } from 'react'
import { Send, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { TableShell } from '@/components/ui/table-shell'
import {
  TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import type { RegionalPastorateRow } from '@/lib/actions/regional-actions'
import { sendPastorateReminder } from '@/lib/actions/regional-actions'

function formatCurrency(amount: number) {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 0,
  }).format(amount)
}

export function RegionalPastoratesTable({ pastorates }: { pastorates: RegionalPastorateRow[] }) {
  const [sending, setSending] = useState<string | null>(null)

  async function handleSendSms(row: RegionalPastorateRow) {
    if (!row.pastor_phone) {
      toast.error('No phone number on file for this pastorate pastor')
      return
    }
    setSending(row.id)
    const message = `Dear Pastor ${row.pastor_name ?? 'Pastor'}, this is a reminder from the Maranatha Regional Office. ${row.name} Pastorate currently has ${formatCurrency(row.total_outstanding)} in outstanding contributions across ${row.church_count} ${row.church_count === 1 ? 'church' : 'churches'}. Please follow up with your local treasurers.`
    const res = await sendPastorateReminder(row.id, message)
    setSending(null)
    if ('error' in res) toast.error(res.error)
    else toast.success(`Reminder sent to ${row.pastor_name ?? 'pastor'}`)
  }

  return (
    <TableShell>
      <TableHeader className="bg-muted/50">
        <TableRow>
          <TableHead className="text-paragraph-small font-medium text-muted-foreground">Pastorate</TableHead>
          <TableHead className="text-paragraph-small font-medium text-muted-foreground">Pastor</TableHead>
          <TableHead className="text-paragraph-small font-medium text-muted-foreground">Phone</TableHead>
          <TableHead className="text-right text-paragraph-small font-medium text-muted-foreground">Churches</TableHead>
          <TableHead className="text-right text-paragraph-small font-medium text-muted-foreground">Outstanding</TableHead>
          <TableHead className="text-right text-paragraph-small font-medium text-muted-foreground">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pastorates.length === 0 ? (
          <TableRow>
            <TableCell colSpan={6} className="text-center py-12 text-paragraph-small text-muted-foreground">
              No pastorates in this region yet.
            </TableCell>
          </TableRow>
        ) : (
          pastorates.map((p) => (
            <TableRow key={p.id} className="hover:bg-muted/50">
              <TableCell className="text-paragraph-small font-medium text-foreground">{p.name}</TableCell>
              <TableCell className="text-paragraph-small text-foreground">{p.pastor_name ?? '—'}</TableCell>
              <TableCell className="text-paragraph-small tabular-nums text-muted-foreground">{p.pastor_phone ?? '—'}</TableCell>
              <TableCell className="text-paragraph-small tabular-nums text-foreground text-right">{p.church_count}</TableCell>
              <TableCell className="text-paragraph-small tabular-nums font-medium text-right">
                {p.total_outstanding > 0 ? (
                  <span className="text-destructive">{formatCurrency(p.total_outstanding)}</span>
                ) : (
                  <span className="text-emerald-600">—</span>
                )}
              </TableCell>
              <TableCell className="text-right">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={sending === p.id || !p.pastor_phone}
                  onClick={() => handleSendSms(p)}
                  className="h-8"
                >
                  {sending === p.id ? (
                    <Loader2 className="mr-2 h-3 w-3 animate-spin" />
                  ) : (
                    <Send className="mr-2 h-3 w-3" />
                  )}
                  Send SMS
                </Button>
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </TableShell>
  )
}