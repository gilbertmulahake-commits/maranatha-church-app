'use client'

import { useState } from "react"
import { toast } from "sonner"
import { Loader2, Save, Settings2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { saveBroadcastTemplate, type BroadcastTemplateRow } from "@/lib/actions/communication-actions"
import { TemplateManageDialog } from "./template-manage-dialog"

export function TemplatePicker({
  templates,
  currentSubject,
  currentBody,
  onLoad,
  onRefresh,
}: {
  templates: BroadcastTemplateRow[]
  currentSubject: string
  currentBody: string
  onLoad: (tpl: BroadcastTemplateRow) => void
  onRefresh: () => Promise<void>
}) {
  const [selectedId, setSelectedId] = useState("")
  const [saveOpen, setSaveOpen] = useState(false)
  const [manageOpen, setManageOpen] = useState(false)
  const [name, setName] = useState("")
  const [saving, setSaving] = useState(false)

  const activeValue = selectedId && templates.some(t => t.id === selectedId) ? selectedId : ""

  function handleSelect(val: string | null) {
    if (!val) return
    const tpl = templates.find(t => t.id === val)
    if (!tpl) return
    setSelectedId(val)
    onLoad(tpl)
  }

  async function handleSave() {
    if (!name.trim()) { toast.error("Template name is required"); return }
    setSaving(true)
    try {
      const fd = new FormData()
      fd.append("name", name)
      fd.append("subject", currentSubject)
      fd.append("body_html", currentBody)
      const res = await saveBroadcastTemplate(fd)
      if ("error" in res) { toast.error(res.error); return }
      toast.success("Template saved")
      setSaveOpen(false)
      setName("")
      await onRefresh()
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex-1 min-w-[200px]">
          <label className="block text-paragraph-small font-medium text-foreground mb-xs">Load template</label>
          <Select value={activeValue} onValueChange={handleSelect}>
            <SelectTrigger className="h-9 w-full" disabled={templates.length === 0}>
              <SelectValue placeholder={templates.length === 0 ? "No templates yet" : "Choose a template…"}>
                {templates.find(t => t.id === activeValue)?.name}
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="start" sideOffset={0}>
              {templates.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => setSaveOpen(true)} disabled={!currentSubject.trim() || !currentBody.trim()}>
          <Save className="mr-2 h-3.5 w-3.5" /> Save as template
        </Button>
        <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => setManageOpen(true)} disabled={templates.length === 0}>
          <Settings2 className="mr-2 h-3.5 w-3.5" /> Manage
        </Button>
      </div>
      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Save as template</DialogTitle>
            <DialogDescription>Saves the current subject and body as a reusable template. Names must be unique per user.</DialogDescription>
          </DialogHeader>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Monthly Statement Cover" maxLength={200} className="h-9" />
          <DialogFooter className="pt-4 gap-2 flex-col-reverse sm:flex-row">
            <Button type="button" variant="outline" onClick={() => setSaveOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="button" className="bg-primary hover:bg-primary/90" onClick={handleSave} disabled={!name.trim() || saving}>
              {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving…</> : "Save template"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <TemplateManageDialog open={manageOpen} onOpenChange={setManageOpen} templates={templates} onRefresh={onRefresh} />
    </>
  )
}
