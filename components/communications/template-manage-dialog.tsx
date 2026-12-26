'use client'

import { useState } from "react"
import { toast } from "sonner"
import { Check, Loader2, Pencil, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { updateBroadcastTemplate, deleteBroadcastTemplate, type BroadcastTemplateRow } from "@/lib/actions/communication-actions"

export function TemplateManageDialog({
  open,
  onOpenChange,
  templates,
  onRefresh,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  templates: BroadcastTemplateRow[]
  onRefresh: () => Promise<void>
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<BroadcastTemplateRow | null>(null)

  function startEdit(tpl: BroadcastTemplateRow) {
    setEditingId(tpl.id)
    setEditName(tpl.name)
  }

  async function saveRename(tpl: BroadcastTemplateRow) {
    if (!editName.trim()) { toast.error("Name is required"); return }
    if (editName.trim() === tpl.name) { setEditingId(null); return }
    setBusy("rename-" + tpl.id)
    try {
      const fd = new FormData()
      fd.append("name", editName.trim())
      fd.append("subject", tpl.subject)
      fd.append("body_html", tpl.body_html)
      const res = await updateBroadcastTemplate(tpl.id, fd)
      if ("error" in res) { toast.error(res.error); return }
      toast.success("Template renamed")
      setEditingId(null)
      await onRefresh()
    } finally {
      setBusy(null)
    }
  }

  async function runDelete() {
    if (!deleteTarget) return
    setBusy("delete-" + deleteTarget.id)
    try {
      const res = await deleteBroadcastTemplate(deleteTarget.id)
      if ("error" in res) { toast.error(res.error); return }
      toast.success("Template deleted")
      setDeleteTarget(null)
      await onRefresh()
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>Manage templates</DialogTitle>
            <DialogDescription>Rename or delete your saved broadcast templates. Deleting a template does not affect any campaign.</DialogDescription>
          </DialogHeader>
          {templates.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">No templates yet. Save one from the composer.</p>
          ) : (
            <ul className="space-y-1 max-h-[400px] overflow-y-auto">
              {templates.map(tpl => (
                <li key={tpl.id} className="flex items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5 text-sm">
                  {editingId === tpl.id ? (
                    <>
                      <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="h-8 text-sm flex-1" maxLength={200} />
                      <Button type="button" size="sm" variant="outline" onClick={() => saveRename(tpl)} disabled={busy !== null}>
                        {busy === "rename-" + tpl.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => setEditingId(null)} disabled={busy !== null}>
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  ) : (
                    <>
                      <span className="flex-1 truncate">{tpl.name}</span>
                      <span className="text-xs text-muted-foreground truncate max-w-[160px]">{tpl.subject}</span>
                      <Button type="button" size="sm" variant="outline" onClick={() => startEdit(tpl)} disabled={busy !== null} aria-label={"Rename " + tpl.name}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button type="button" size="sm" variant="outline" className="text-destructive" onClick={() => setDeleteTarget(tpl)} disabled={busy !== null} aria-label={"Delete " + tpl.name}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          <DialogFooter className="pt-4 gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={deleteTarget !== null} onOpenChange={(o) => { if (!o) setDeleteTarget(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this template?</AlertDialogTitle>
            <AlertDialogDescription>The template {deleteTarget?.name} will be permanently deleted. Existing campaigns that used it are unaffected.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy !== null}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={runDelete} disabled={busy !== null} className="bg-destructive hover:bg-destructive/90">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
