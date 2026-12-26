'use client'

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { useEditor, EditorContent } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import Image from "@tiptap/extension-image"
import Placeholder from "@tiptap/extension-placeholder"
import { toast } from "sonner"
import { Bold, Italic, Underline as UnderlineIcon, Heading2, Heading3, List, ListOrdered, Quote, Link2, Undo2, Redo2, Loader2, Send, Save, Users, CalendarClock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { InfoTooltip } from "@/components/help/info-tooltip"
import { cn } from "@/lib/utils"
import { BROADCAST_LARGE_AUDIENCE_CONFIRM, BROADCAST_SCHEDULE_MIN_LEAD_MINUTES } from "@/lib/constants"
import { interpolateSalutation } from "@/lib/email/salutation"
import {
  saveBroadcastDraft,
  dispatchBroadcastCampaign,
  sendTestBroadcast,
  previewAudience,
  scheduleBroadcastCampaign,
  uploadBroadcastAttachment,
  removeBroadcastAttachment,
  getAttachmentSignedUrl,
  listBroadcastTemplates,
  type AudiencePreview,
  type BroadcastAttachmentMeta,
  type BroadcastTemplateRow,
} from "@/lib/actions/communication-actions"
import { AttachmentList } from "./attachment-list"
import { ImageUploadButton } from "./image-upload-button"
import { TemplatePicker } from "./template-picker"

type SegmentType = "ALL_PASTORS" | "ALL_TREASURERS" | "REGION" | "PASTORATE"

const SEGMENT_OPTIONS: { value: SegmentType; label: string }[] = [
  { value: "ALL_PASTORS", label: "All Pastors" },
  { value: "ALL_TREASURERS", label: "All Treasurers" },
  { value: "REGION", label: "By Region" },
  { value: "PASTORATE", label: "By Pastorate" },
]

const SALUTATION_HELP =
  "Use {{salutation}} anywhere in the body. Replaced per recipient: {title} {first_name} when both exist; {title} alone if first_name is empty; Pastor {first_name} for LOCAL_PASTOR or PASTORATE_PASTOR with no title; {first_name} for other roles; or Friend as the last-resort fallback."

export interface ComposerInitial {
  id: string | null
  subject: string
  body_html: string
  segment_type: SegmentType
  segment_value: string | null
  reply_to?: string | null
  template_id?: string | null
}

interface ComposerProps {
  initial: ComposerInitial
  initialAttachments?: BroadcastAttachmentMeta[]
  regions: { id: string; name: string }[]
  pastorates: { id: string; name: string }[]
  broadcastFrom: string
}

function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function Composer({ initial, initialAttachments, regions, pastorates, broadcastFrom }: ComposerProps) {
  const router = useRouter()
  const [campaignId, setCampaignId] = useState<string | null>(initial.id)
  const [subject, setSubject] = useState(initial.subject)
  const [segmentType, setSegmentType] = useState<SegmentType>(initial.segment_type)
  const [segmentValue, setSegmentValue] = useState(initial.segment_value ?? "")
  const [replyTo, setReplyTo] = useState(initial.reply_to ?? "")
  const [scheduleAt, setScheduleAt] = useState("")
  const [minSchedule, setMinSchedule] = useState("")
  const [saving, setSaving] = useState(false)
  const [sending, setSending] = useState(false)
  const [testing, setTesting] = useState(false)
  const [scheduling, setScheduling] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmText, setConfirmText] = useState("")
  const [audienceState, setAudienceState] = useState<{ key: string; data: AudiencePreview } | null>(null)
  const audienceKey = segmentType + "|" + (segmentValue || "")
  const audience = audienceState && audienceState.key === audienceKey ? audienceState.data : null
  const [previewIdx, setPreviewIdx] = useState(0)
  const [attachments, setAttachments] = useState<BroadcastAttachmentMeta[]>(initialAttachments ?? [])
  const [cidUrls, setCidUrls] = useState<Map<string, string>>(new Map())
  const [uploadingTag, setUploadingTag] = useState<string | null>(null)
  const [templates, setTemplates] = useState<BroadcastTemplateRow[]>([])
  const [templateId, setTemplateId] = useState<string | null>(initial.template_id ?? null)

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] } }),
      Image,
      Placeholder.configure({ placeholder: "<p>Dear {{salutation}},</p>" }),
    ],
    content: initial.body_html || "<p></p>",
    editorProps: { attributes: { class: "min-h-[260px] max-w-none px-4 py-3 text-sm text-foreground focus:outline-none [&_h2]:text-lg [&_h2]:font-bold [&_h3]:text-base [&_h3]:font-semibold [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_img]:max-w-full [&_img]:rounded-md [&_img]:my-2" } },
  })

  const isRegionSegment = segmentType === "REGION"
  const isPastorateSegment = segmentType === "PASTORATE"
  const needsSegmentValue = isRegionSegment || isPastorateSegment
  const selectedSegmentLabel = SEGMENT_OPTIONS.find(o => o.value === segmentType)?.label
  const selectedRegion = isRegionSegment ? regions.find(r => r.id === segmentValue) : undefined
  const selectedPastorate = isPastorateSegment ? pastorates.find(p => p.id === segmentValue) : undefined

  useEffect(() => {
    let cancelled = false
    listBroadcastTemplates().then(list => { if (!cancelled) setTemplates(list) })
    return () => { cancelled = true }
  }, [])

  const refreshTemplates = useCallback(async () => {
    const list = await listBroadcastTemplates()
    setTemplates(list)
  }, [])

  useEffect(() => {
    if (needsSegmentValue && !segmentValue) return
    let cancelled = false
    const key = segmentType + "|" + (segmentValue || "")
    previewAudience(segmentType, segmentValue || null).then(res => {
      if (!cancelled && !("error" in res)) setAudienceState({ key, data: res })
    })
    return () => { cancelled = true }
  }, [segmentType, segmentValue, needsSegmentValue])

  useEffect(() => {
    const needed = attachments.filter(a => a.cid).map(a => a.cid!).filter(c => !cidUrls.has(c))
    if (needed.length === 0) return
    let cancelled = false
    ;(async () => {
      const fetched: Array<{ cid: string; url: string }> = []
      for (const cid of needed) {
        const meta = attachments.find(a => a.cid === cid)
        if (!meta) continue
        const res = await getAttachmentSignedUrl(meta.storage_path)
        if ("url" in res) fetched.push({ cid, url: res.url })
      }
      if (cancelled) return
      setCidUrls(prev => {
        const next = new Map(prev)
        for (const f of fetched) next.set(f.cid, f.url)
        return next
      })
    })()
    return () => { cancelled = true }
  }, [attachments, cidUrls])

  const html = editor?.getHTML() ?? ""

  const samples = audience?.samples ?? []
  const activeSample = samples[Math.min(previewIdx, Math.max(samples.length - 1, 0))]
  const previewHtml = useMemo(() => {
    const salutation = activeSample?.salutation ?? "Friend"
    let body = interpolateSalutation(html, salutation)
    for (const [cid, url] of cidUrls) {
      body = body.split("cid:" + cid).join(url)
    }
    return "<!doctype html><html><body style=\"font-family: sans-serif; padding: 16px;\">" + body + "</body></html>"
  }, [html, activeSample, cidUrls])

  const buildFormData = useCallback(() => {
    const fd = new FormData()
    fd.append("subject", subject)
    fd.append("body_html", html)
    fd.append("segment_type", segmentType)
    if (needsSegmentValue && segmentValue) fd.append("segment_value", segmentValue)
    fd.append("reply_to", replyTo)
    if (templateId) fd.append("template_id", templateId)
    return fd
  }, [subject, html, segmentType, segmentValue, needsSegmentValue, replyTo, templateId])

  async function handleSaveDraft(): Promise<string | null> {
    if (saving) return campaignId
    setSaving(true)
    try {
      const res = await saveBroadcastDraft(campaignId, buildFormData())
      if ("error" in res) { toast.error(res.error); return campaignId }
      setCampaignId(res.campaignId)
      toast.success("Draft saved")
      return res.campaignId
    } finally {
      setSaving(false)
    }
  }

  async function handleTest() {
    if (testing) return
    setTesting(true)
    try {
      const id = campaignId ?? await handleSaveDraft()
      if (!id) return
      const res = await sendTestBroadcast(id)
      if ("error" in res) toast.error(res.error)
      else toast.success("Test email sent to your address")
    } finally {
      setTesting(false)
    }
  }

  function handleLoadTemplate(tpl: BroadcastTemplateRow) {
    const currentHtml = editor?.getHTML() ?? ""
    const dirty = subject.trim().length > 0 || (currentHtml.trim() !== "" && currentHtml !== "<p></p>")
    if (dirty && !window.confirm("Replace the current subject and body with this template? Your unsaved content will be lost.")) {
      return
    }
    setSubject(tpl.subject)
    editor?.commands.setContent(tpl.body_html)
    setTemplateId(tpl.id)
    toast.success("Template loaded")
  }

  async function handleUploadFile(file: File, kind: "attachment" | "image"): Promise<void> {
    if (uploadingTag) return
    setUploadingTag(kind === "image" ? "image" : "upload")
    try {
      const id = campaignId ?? await handleSaveDraft()
      if (!id) return
      const fd = new FormData()
      fd.append("file", file)
      const res = await uploadBroadcastAttachment(id, fd)
      if ("error" in res) { toast.error(res.error); return }
      setAttachments(prev => [...prev, res.attachment])
      if (kind === "image" && res.attachment.cid) {
        editor?.chain().focus().setImage({ src: "cid:" + res.attachment.cid, alt: res.attachment.filename }).run()
        toast.success("Image inserted")
      } else {
        toast.success("Attachment added")
      }
    } finally {
      setUploadingTag(null)
    }
  }

  async function handleRemoveAttachment(storagePath: string): Promise<void> {
    if (!campaignId) return
    const meta = attachments.find(a => a.storage_path === storagePath)
    setUploadingTag("remove-" + storagePath)
    try {
      const res = await removeBroadcastAttachment(campaignId, storagePath)
      if ("error" in res) { toast.error(res.error); return }
      setAttachments(prev => prev.filter(a => a.storage_path !== storagePath))
      if (meta?.cid) {
        const cidToRemove = meta.cid
        setCidUrls(prev => {
          const next = new Map(prev)
          next.delete(cidToRemove)
          return next
        })
      }
      toast.success("Attachment removed")
    } finally {
      setUploadingTag(null)
    }
  }

  function handleSendClick() {
    const eligible = audience?.eligible ?? 0
    if (eligible > BROADCAST_LARGE_AUDIENCE_CONFIRM) {
      setConfirmText("")
      setConfirmOpen(true)
    } else {
      void doSend()
    }
  }

  async function doSend() {
    if (sending) return
    setSending(true)
    setConfirmOpen(false)
    try {
      const id = campaignId ?? await handleSaveDraft()
      if (!id) return
      const res = await dispatchBroadcastCampaign(id)
      if ("error" in res) { toast.error(res.error); return }
      toast.success(res.recipientCount ? "Campaign dispatched to " + res.recipientCount + " recipient(s)" : "Campaign completed (no recipients)")
      router.push("/dashboard/communications/" + id)
    } finally {
      setSending(false)
    }
  }

  async function handleSchedule() {
    if (scheduling) return
    if (!scheduleAt) { toast.error("Choose a date and time to schedule"); return }
    const scheduledDate = new Date(scheduleAt)
    if (Number.isNaN(scheduledDate.getTime())) { toast.error("Invalid schedule date"); return }
    setScheduling(true)
    try {
      const id = campaignId ?? await handleSaveDraft()
      if (!id) return
      const res = await scheduleBroadcastCampaign(id, scheduledDate.toISOString())
      if ("error" in res) { toast.error(res.error); return }
      toast.success("Campaign scheduled")
      router.push("/dashboard/communications/" + id)
    } finally {
      setScheduling(false)
    }
  }

  if (!editor) return <div className="text-muted-foreground text-sm">Loading editor…</div>

  const eligible = audience?.eligible ?? 0
  const excluded = audience?.excludedOptOut ?? 0
  const canSend = subject.trim().length > 0 && html.trim().length > 0 && (!needsSegmentValue || segmentValue.length > 0)
  const toolbarBtn = "inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-40"

  return (
    <div className="grid grid-cols-1 @[1100px]/dashboard:grid-cols-12 gap-md">
      <Card className="@[1100px]/dashboard:col-span-7 shadow-sm">
        <CardHeader>
          <CardTitle className="text-heading-4 font-bold">{campaignId ? "Edit Broadcast Draft" : "New Broadcast Campaign"}</CardTitle>
          <CardDescription>Compose, preview, and dispatch a broadcast through the Postmark broadcast stream.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <TemplatePicker
            templates={templates}
            currentSubject={subject}
            currentBody={html}
            onLoad={handleLoadTemplate}
            onRefresh={refreshTemplates}
          />

          <div>
            <label htmlFor="campaign-subject" className="block text-paragraph-small font-medium text-foreground mb-xs">Subject</label>
            <Input id="campaign-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. End of Year Thanksgiving Service" maxLength={200} className="h-9" />
          </div>

          <div>
            <label htmlFor="campaign-replyto" className="block text-paragraph-small font-medium text-foreground mb-xs">Reply-To (optional)</label>
            <Input id="campaign-replyto" type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} placeholder="Leave blank for the default reply-to address" maxLength={320} className="h-9" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-paragraph-small font-medium text-foreground mb-xs">Segment Type</label>
              <Select value={segmentType} onValueChange={(val) => { if (!val) return; setSegmentType(val as SegmentType); setSegmentValue("") }}>
                <SelectTrigger className="h-9 w-full"><SelectValue placeholder="Select segment">{selectedSegmentLabel}</SelectValue></SelectTrigger>
                <SelectContent align="start" sideOffset={0}>
                  {SEGMENT_OPTIONS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {isRegionSegment && (
              <div>
                <label className="block text-paragraph-small font-medium text-foreground mb-xs">Region</label>
                <Select value={segmentValue} onValueChange={(val) => { if (val) setSegmentValue(val) }}>
                  <SelectTrigger className="h-9 w-full"><SelectValue placeholder="Select a region…">{selectedRegion?.name}</SelectValue></SelectTrigger>
                  <SelectContent align="start" sideOffset={0}>
                    {regions.map(r => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            {isPastorateSegment && (
              <div>
                <label className="block text-paragraph-small font-medium text-foreground mb-xs">Pastorate</label>
                <Select value={segmentValue} onValueChange={(val) => { if (val) setSegmentValue(val) }}>
                  <SelectTrigger className="h-9 w-full"><SelectValue placeholder="Select a pastorate…">{selectedPastorate?.name}</SelectValue></SelectTrigger>
                  <SelectContent align="start" sideOffset={0}>
                    {pastorates.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center gap-2 mb-xs">
              <label className="block text-paragraph-small font-medium text-foreground">Message Body</label>
              <InfoTooltip label="Personalization" content={SALUTATION_HELP} />
              <span className="ml-auto text-xs text-muted-foreground">{broadcastFrom}</span>
            </div>
            <div className="rounded-lg border border-border bg-card overflow-hidden">
              <div className="flex flex-wrap items-center gap-0.5 border-b border-border bg-muted/40 px-2 py-1.5">
                <button type="button" onClick={() => editor.chain().focus().toggleBold().run()} className={cn(toolbarBtn, editor.isActive("bold") && "bg-muted text-foreground")} aria-label="Bold"><Bold className="h-4 w-4" /></button>
                <button type="button" onClick={() => editor.chain().focus().toggleItalic().run()} className={cn(toolbarBtn, editor.isActive("italic") && "bg-muted text-foreground")} aria-label="Italic"><Italic className="h-4 w-4" /></button>
                <button type="button" onClick={() => editor.chain().focus().toggleUnderline().run()} className={cn(toolbarBtn, editor.isActive("underline") && "bg-muted text-foreground")} aria-label="Underline"><UnderlineIcon className="h-4 w-4" /></button>
                <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} className={cn(toolbarBtn, editor.isActive("heading", { level: 2 }) && "bg-muted text-foreground")} aria-label="Heading 2"><Heading2 className="h-4 w-4" /></button>
                <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} className={cn(toolbarBtn, editor.isActive("heading", { level: 3 }) && "bg-muted text-foreground")} aria-label="Heading 3"><Heading3 className="h-4 w-4" /></button>
                <button type="button" onClick={() => editor.chain().focus().toggleBulletList().run()} className={cn(toolbarBtn, editor.isActive("bulletList") && "bg-muted text-foreground")} aria-label="Bullet list"><List className="h-4 w-4" /></button>
                <button type="button" onClick={() => editor.chain().focus().toggleOrderedList().run()} className={cn(toolbarBtn, editor.isActive("orderedList") && "bg-muted text-foreground")} aria-label="Numbered list"><ListOrdered className="h-4 w-4" /></button>
                <button type="button" onClick={() => editor.chain().focus().toggleBlockquote().run()} className={cn(toolbarBtn, editor.isActive("blockquote") && "bg-muted text-foreground")} aria-label="Blockquote"><Quote className="h-4 w-4" /></button>
                <button type="button" onClick={() => { const url = window.prompt("Link URL"); if (url) editor.chain().focus().setLink({ href: url }).run() }} className={cn(toolbarBtn, editor.isActive("link") && "bg-muted text-foreground")} aria-label="Insert link"><Link2 className="h-4 w-4" /></button>
                <ImageUploadButton uploading={uploadingTag === "image"} onUpload={(file) => handleUploadFile(file, "image")} />
                <span className="mx-1 h-5 w-px bg-border" />
                <button type="button" onClick={() => editor.chain().focus().undo().run()} className={toolbarBtn} aria-label="Undo"><Undo2 className="h-4 w-4" /></button>
                <button type="button" onClick={() => editor.chain().focus().redo().run()} className={toolbarBtn} aria-label="Redo"><Redo2 className="h-4 w-4" /></button>
                <Button type="button" variant="outline" size="sm" className="ml-auto h-7 text-xs" onClick={() => editor.chain().focus().insertContent("{{salutation}}").run()}>Insert salutation</Button>
              </div>
              <EditorContent editor={editor} />
            </div>
            <p className="text-xs text-muted-foreground mt-1">{html.length.toLocaleString()} characters</p>
          </div>

          <AttachmentList
            attachments={attachments}
            uploadingTag={uploadingTag}
            onUpload={(file) => handleUploadFile(file, "attachment")}
            onRemove={handleRemoveAttachment}
          />
        </CardContent>
      </Card>

      <div className="@[1100px]/dashboard:col-span-5 space-y-md">
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="text-heading-4 font-bold">Preview</CardTitle>
            <CardDescription>Rendered with a real sample recipient salutation.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {samples.length > 0 && (
              <Select value={String(previewIdx)} onValueChange={(val) => { if (val) setPreviewIdx(Number(val)) }}>
                <SelectTrigger className="h-9 w-full"><SelectValue placeholder="Preview as…">{activeSample?.email ?? "Generic sample"}</SelectValue></SelectTrigger>
                <SelectContent align="start" sideOffset={0}>
                  {samples.map((s, i) => <SelectItem key={s.email} value={String(i)}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <iframe title="Email preview" srcDoc={previewHtml} sandbox="" className="w-full h-[320px] rounded-lg border border-border bg-white" />
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="text-heading-4 font-bold flex items-center gap-2"><Users className="h-4 w-4 text-primary" /> Audience</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex items-center justify-between"><span className="text-muted-foreground">Eligible</span><span className="font-bold tabular-nums">{eligible}</span></div>
            <div className="flex items-center justify-between"><span className="text-muted-foreground">Excluded (opted out)</span><span className="font-medium tabular-nums">{excluded}</span></div>
            {eligible > BROADCAST_LARGE_AUDIENCE_CONFIRM && (
              <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">Large audience — typed confirmation required</Badge>
            )}
          </CardContent>
        </Card>

        <div className="space-y-1">
          <label htmlFor="campaign-schedule" className="block text-paragraph-small font-medium text-foreground">Schedule for later (optional)</label>
          <Input id="campaign-schedule" type="datetime-local" value={scheduleAt} min={minSchedule} onChange={(e) => setScheduleAt(e.target.value)} onFocus={() => { if (!minSchedule) setMinSchedule(toLocalInputValue(new Date(Date.now() + BROADCAST_SCHEDULE_MIN_LEAD_MINUTES * 60 * 1000))) }} className="h-9" suppressHydrationWarning />
          <p className="text-xs text-muted-foreground">Minimum lead time {BROADCAST_SCHEDULE_MIN_LEAD_MINUTES} minutes. Scheduled campaigns are locked until unscheduled.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={handleSaveDraft} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} Save draft
          </Button>
          <Button type="button" variant="outline" onClick={handleTest} disabled={testing}>
            {testing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />} Send test
          </Button>
          <Button type="button" variant="outline" onClick={handleSchedule} disabled={!canSend || !scheduleAt || scheduling}>
            {scheduling ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CalendarClock className="mr-2 h-4 w-4" />} Schedule
          </Button>
          <Button type="button" className="bg-primary hover:bg-primary/90" onClick={handleSendClick} disabled={!canSend || sending}>
            {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />} Send now
          </Button>
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Send to {eligible} recipients?</DialogTitle>
            <DialogDescription>This dispatches the campaign immediately and cannot be undone. Type SEND to confirm.</DialogDescription>
          </DialogHeader>
          <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="SEND" className="h-9" />
          <DialogFooter className="pt-4 gap-2 flex-col-reverse sm:flex-row">
            <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)} disabled={sending}>Cancel</Button>
            <Button type="button" className="bg-primary hover:bg-primary/90" onClick={doSend} disabled={confirmText !== "SEND" || sending}>
              {sending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sending…</> : "Send now"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
