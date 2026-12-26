'use client'

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Loader2, Pencil, Trash2, XCircle, Send } from "lucide-react"
import { cancelBroadcastCampaign, deleteBroadcastDraft, sendTestBroadcast } from "@/lib/actions/communication-actions"
import { Button } from "@/components/ui/button"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"

export function CampaignDetailActions({ id, status }: { id: string; status: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)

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

  return (
    <>
      {status === "Draft" && (
        <Link href={"/dashboard/communications/" + id + "/edit"}><Button variant="outline" size="sm"><Pencil className="mr-2 h-4 w-4" /> Edit draft</Button></Link>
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
    </>
  )
}

