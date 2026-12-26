'use client'

import { useRef } from "react"
import { Paperclip, X, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { BroadcastAttachmentMeta } from "@/lib/actions/communication-actions"
import { BROADCAST_ATTACHMENT_MAX_COUNT } from "@/lib/constants"

function formatSize(bytes: number): string {
  if (bytes < 1024) return bytes + " B"
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB"
  return (bytes / (1024 * 1024)).toFixed(1) + " MB"
}

export function AttachmentList({
  attachments,
  uploadingTag,
  onUpload,
  onRemove,
}: {
  attachments: BroadcastAttachmentMeta[]
  uploadingTag: string | null
  onUpload: (file: File) => Promise<void>
  onRemove: (storagePath: string) => Promise<void>
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    await onUpload(file)
  }

  const canAddMore = attachments.length < BROADCAST_ATTACHMENT_MAX_COUNT

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <label className="block text-paragraph-small font-medium text-foreground">Attachments</label>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {attachments.length} / {BROADCAST_ATTACHMENT_MAX_COUNT}
        </span>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,image/png,image/jpeg"
        className="hidden"
        onChange={handleFileChange}
      />
      {attachments.length > 0 && (
        <ul className="space-y-1">
          {attachments.map((a) => (
            <li
              key={a.storage_path}
              className="flex items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5 text-xs"
            >
              <Paperclip className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <span className="truncate flex-1" title={a.filename}>{a.filename}</span>
              {a.cid && (
                <span className="text-[10px] rounded bg-purple-50 text-purple-700 border border-purple-200 px-1">
                  inline
                </span>
              )}
              <span className="text-muted-foreground tabular-nums shrink-0">{formatSize(a.size)}</span>
              <button
                type="button"
                onClick={() => onRemove(a.storage_path)}
                disabled={uploadingTag !== null}
                className="text-muted-foreground hover:text-destructive transition-colors disabled:opacity-40"
                aria-label={"Remove " + a.filename}
              >
                {uploadingTag === "remove-" + a.storage_path
                  ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  : <X className="h-3.5 w-3.5" />}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => inputRef.current?.click()}
        disabled={!canAddMore || uploadingTag !== null}
        className="h-8 text-xs"
      >
        {uploadingTag === "upload"
          ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
          : <Paperclip className="mr-2 h-3.5 w-3.5" />}
        Add attachment
      </Button>
      <p className="text-xs text-muted-foreground">
        PDF, PNG, or JPEG. Max 5 MB per file, {BROADCAST_ATTACHMENT_MAX_COUNT} files.
      </p>
    </div>
  )
}
