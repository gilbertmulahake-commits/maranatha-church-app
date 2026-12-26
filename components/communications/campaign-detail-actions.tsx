'use client'

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Loader2, Pencil, Trash2, XCircle, Send, CalendarX, RotateCcw, CalendarClock } from "lucide-react"
import {
  cancelBroadcastCampaign,
  deleteBroadcastDraft,
  sendTestBroadcast,
  scheduleBroadcastCampaign,
  unscheduleBroadcastCampaign,
  retryFailedRecipients,
} from "@/lib/actions/communication-actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { BROADCAST_SCHEDULE_MIN_LEAD_MINUTES } from "@/lib/constants"

function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function CampaignDetailActions({ id, status, failedCount }: { id: string; status: string; failedCount: number }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [scheduleAt, setScheduleAt] = useState("")
  const [minSchedule, setMinSchedule] = useState("")

  function openSchedule() {
    setScheduleAt("")
    setMinSchedule(toLocalInputValue(new Date(Date.now() + BROADCAST_SCHEDULE_MIN_LEAD_MINUTES * 60 * 1000)))
    setScheduleOpen(true)
  }

  async function runTest() {
    setBusy("test")
    try {
      const res = await sendTestBroadcast(id)
      if ("error" in res) toast.error(res.error)
      else toast.success("Test email sent")
    } finally { setBusy(null) }
  }

  async function runDelete() {
    setBusy("delete")
    try {
      const res = await deleteBroadcastDraft(id)
      if ("error" in res) toast.error(res.error)
      else { toast.success("Draft deleted"); router.push("/dashboard/communications") }
    } finally { setBusy(null); setDeleteOpen(false) }
  }

  async function runCancel() {
    setBusy("cancel")
    try {
      const res = await cancelBroadcastCampaign(id)
      if ("error" in res) toast.error(res.error)
      else { toast.success("Campaign cancelled"); router.refresh() }
    } finally { setBusy(null); setCancelOpen(false) }
  }

  async function runSchedule() {
    if (!scheduleAt) { toast.error("Choose a date and time to schedule"); return }
    const d = new Date(scheduleAt)
    if (Number.isNaN(d.getTime())) { toast.error("Invalid schedule date"); return }
    setBusy("schedule")
    try {
      const res = await scheduleBroadcastCampaign(id, d.toISOString())
      if ("error" in res) toast.error(res.error)
      else { toast.success("Campaign scheduled"); setScheduleOpen(false); router.refresh() }
    } finally { setBusy(null) }
  }

  async function runUnschedule() {
    setBusy("unschedule")
    try {
      const res = await unscheduleBroadcastCampaign(id)
      if ("error" in res) toast.error(res.error)
      else { toast.success("Campaign unscheduled — moved back to Draft"); router.refresh() }
    } finally { setBusy(null) }
  }

  async function runRetry() {
    setBusy("retry")
    try {
      const res = await retryFailedRecipients(id)
      if ("error" in res) toast.error(res.error)
      else { toast.success("Retrying " + (res.recipientCount ?? 0) + " failed recipient(s)"); router.refresh() }
    } finally { setBusy(null) }
  }

  return (
    <>
      {status === "Draft" && (
        <Link href={"/dashboard/communications/" + id + "/edit"}><Button variant="outline" size="sm"><Pencil className="mr-2 h-4 w-4" /> Edit draft</Button></Link>
      )}
      {status === "Draft" && (
        <Button variant="outline" size="sm" onClick={openSchedule} disabled={busy !== null}>
          <CalendarClock className="mr-2 h-4 w-4" /> Schedule
        </Button>
      )}
      {status === "Scheduled" && (
        <Button variant="outline" size="sm" onClick={runUnschedule} disabled={busy !== null}>
          {busy === "unschedule" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CalendarX className="mr-2 h-4 w-4" />} Unschedule
        </Button>
      )}
      {(status === "Sending" || status === "Completed") && failedCount > 0 && (
        <Button variant="outline" size="sm" onClick={runRetry} disabled={busy !== null}>
          {busy === "retry" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-2 h-4 w-4" />} Retry {failedCount} failed
        </Button>
      )}
      <Button variant="outline" size="sm" onClick={runTest} disabled={busy !== null}>
        {busy === "test" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />} Send test
      </Button>
      {status === "Draft" && (
        <Button variant="outline" size="sm" className="text-destructive" onClick={() => setDeleteOpen(true)} disabled={busy !== null}><Trash2 className="mr-2 h-4 w-4" /> Delete</Button>
      )}
      {(status === "Sending" || status === "Scheduled") && (
        <Button variant="outline" size="sm" className="text-destructive" onClick={() => setCancelOpen(true)} disabled={busy !== null}><XCircle className="mr-2 h-4 w-4" /> Cancel</Button>
      )}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete this draft?</AlertDialogTitle><AlertDialogDescription>This permanently deletes the draft campaign.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel disabled={busy !== null}>Cancel</AlertDialogCancel><AlertDialogAction onClick={runDelete} disabled={busy !== null} className="bg-destructive hover:bg-destructive/90">Delete draft</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Cancel this campaign?</AlertDialogTitle><AlertDialogDescription>Remaining recipients will not be sent to. This cannot be undone.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel disabled={busy !== null}>Keep sending</AlertDialogCancel><AlertDialogAction onClick={runCancel} disabled={busy !== null} className="bg-destructive hover:bg-destructive/90">Cancel campaign</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Schedule this campaign</DialogTitle>
            <DialogDescription>Choose when the sweep should dispatch this campaign. Minimum lead time {BROADCAST_SCHEDULE_MIN_LEAD_MINUTES} minutes. Scheduled campaigns are locked until unscheduled.</DialogDescription>
          </DialogHeader>
          <Input type="datetime-local" value={scheduleAt} min={minSchedule} onChange={(e) => setScheduleAt(e.target.value)} className="h-9" suppressHydrationWarning />
          <DialogFooter className="pt-4 gap-2 flex-col-reverse sm:flex-row">
            <Button type="button" variant="outline" onClick={() => setScheduleOpen(false)} disabled={busy !== null}>Cancel</Button>
            <Button type="button" className="bg-primary hover:bg-primary/90" onClick={runSchedule} disabled={!scheduleAt || busy !== null}>
              {busy === "schedule" ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Scheduling…</> : "Schedule"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
