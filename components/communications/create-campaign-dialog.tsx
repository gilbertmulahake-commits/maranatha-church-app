'use client'

import { useState, type ChangeEvent, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, Send } from 'lucide-react'
import { createBroadcastCampaign } from '@/lib/actions/communication-actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { InfoTooltip } from '@/components/help/info-tooltip'

type SegmentType = 'ALL_PASTORS' | 'ALL_TREASURERS' | 'REGION' | 'PASTORATE'

const SEGMENT_OPTIONS: { value: SegmentType; label: string }[] = [
  { value: 'ALL_PASTORS', label: 'All Pastors' },
  { value: 'ALL_TREASURERS', label: 'All Treasurers' },
  { value: 'REGION', label: 'By Region' },
  { value: 'PASTORATE', label: 'By Pastorate' },
]

const SALUTATION_HELP =
  'Use {{salutation}} anywhere in the body. It is replaced per recipient: ' +
  '"{title} {first_name}" when both exist, "{title}" alone if first_name is empty, ' +
  '"Pastor {first_name}" for LOCAL_PASTOR or PASTORATE_PASTOR with no title, ' +
  '"{first_name}" for other roles, or "Friend" as the last-resort fallback.'

export function CreateCampaignDialog({
  regions,
  pastorates,
}: {
  regions: { id: string; name: string }[]
  pastorates: { id: string; name: string }[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [subject, setSubject] = useState('')
  const [segmentType, setSegmentType] = useState<SegmentType>('ALL_PASTORS')
  const [segmentValue, setSegmentValue] = useState('')
  const [bodyHtml, setBodyHtml] = useState('')

  const isRegionSegment = segmentType === 'REGION'
  const isPastorateSegment = segmentType === 'PASTORATE'
  const needsSegmentValue = isRegionSegment || isPastorateSegment

  // Look up the human-readable label for the SelectValue render — Base UI
  // shows the raw UUID otherwise (code-standards.md § Base UI <Select> rules).
  const selectedRegion = isRegionSegment
    ? regions.find(r => r.id === segmentValue)
    : undefined
  const selectedPastorate = isPastorateSegment
    ? pastorates.find(p => p.id === segmentValue)
    : undefined
  const selectedSegmentLabel = SEGMENT_OPTIONS.find(o => o.value === segmentType)?.label

  // Base UI's onValueChange passes string | null — guard before cast.
  function handleSegmentTypeChange(val: string | null) {
    if (!val) return
    setSegmentType(val as SegmentType)
    // Reset the segment value — switching between REGION / PASTORATE / ALL_*
    // must not leave a stale UUID attached to a different segment type.
    setSegmentValue('')
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (loading) return
    setLoading(true)

    try {
      const fd = new FormData()
      fd.append('subject', subject)
      fd.append('body_html', bodyHtml)
      fd.append('segment_type', segmentType)
      if (needsSegmentValue && segmentValue) {
        fd.append('segment_value', segmentValue)
      }

      const result = await createBroadcastCampaign(fd)

      if ('error' in result) {
        toast.error(result.error)
      } else {
        toast.success(
          result.recipientCount > 0
            ? `Campaign created — sending to ${result.recipientCount} recipient${result.recipientCount === 1 ? '' : 's'}`
            : 'Campaign created — no matching recipients (marked Completed)'
        )
        setOpen(false)
        setSubject('')
        setBodyHtml('')
        setSegmentType('ALL_PASTORS')
        setSegmentValue('')
        router.refresh()
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create campaign')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button className="h-9 bg-primary hover:bg-primary/90 text-primary-foreground">
            <Send className="mr-2 h-4 w-4" /> New Campaign
          </Button>
        }
      />

      <DialogContent className="w-[95vw] sm:w-full sm:max-w-[600px] p-6 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New Broadcast Campaign</DialogTitle>
          <DialogDescription>
            Build a segment and dispatch a broadcast email through Postmark&apos;s broadcast stream.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-4">
          <div>
            <label
              htmlFor="campaign-subject"
              className="block text-paragraph-small font-medium text-foreground mb-xs"
            >
              Subject
            </label>
            <Input
              id="campaign-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. End of Year Thanksgiving Service"
              required
              maxLength={200}
              className="h-9"
            />
          </div>

          <div>
            <label className="block text-paragraph-small font-medium text-foreground mb-xs">
              Segment Type
            </label>
            <Select value={segmentType} onValueChange={handleSegmentTypeChange}>
              <SelectTrigger className="h-9 w-full">
                <SelectValue placeholder="Select segment type">
                  {selectedSegmentLabel}
                </SelectValue>
              </SelectTrigger>
              <SelectContent align="start" sideOffset={0}>
                {SEGMENT_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {isRegionSegment && (
            <div>
              <label className="block text-paragraph-small font-medium text-foreground mb-xs">
                Region
              </label>
              <Select
                value={segmentValue}
                onValueChange={(val) => {
                  if (val) setSegmentValue(val)
                }}
              >
                <SelectTrigger className="h-9 w-full">
                  <SelectValue placeholder="Select a region...">
                    {selectedRegion?.name}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent align="start" sideOffset={0}>
                  {regions.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {isPastorateSegment && (
            <div>
              <label className="block text-paragraph-small font-medium text-foreground mb-xs">
                Pastorate
              </label>
              <Select
                value={segmentValue}
                onValueChange={(val) => {
                  if (val) setSegmentValue(val)
                }}
              >
                <SelectTrigger className="h-9 w-full">
                  <SelectValue placeholder="Select a pastorate...">
                    {selectedPastorate?.name}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent align="start" sideOffset={0}>
                  {pastorates.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div>
            <div className="flex items-center gap-2 mb-xs">
              <label
                htmlFor="campaign-body"
                className="block text-paragraph-small font-medium text-foreground"
              >
                Message Body (HTML)
              </label>
              <InfoTooltip label="Personalization" content={SALUTATION_HELP} />
            </div>
            <Textarea
              id="campaign-body"
              value={bodyHtml}
              onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setBodyHtml(e.target.value)}
              placeholder={`<p>Dear {{salutation}},</p>\n<p>...</p>`}
              rows={8}
              required
              maxLength={10000}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground mt-1">
              {bodyHtml.length.toLocaleString()} / 10,000 characters
            </p>
          </div>

          <DialogFooter className="pt-4 gap-2 flex-col-reverse sm:flex-row">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                loading ||
                !subject.trim() ||
                !bodyHtml.trim() ||
                (needsSegmentValue && !segmentValue)
              }
              className="bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Creating...
                </>
              ) : (
                'Create & Send'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}