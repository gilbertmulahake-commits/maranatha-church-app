'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, Plus } from 'lucide-react'
import { createPastorate } from '@/lib/actions/pastorate-actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

export function CreatePastorateDialog({
  regionId,
  regionName,
}: {
  regionId: string
  regionName: string
}) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setLoading(true)

    const formData = new FormData(e.currentTarget)
    const result = await createPastorate(formData)

    if ('error' in result) {
      toast.error(result.error)
      setLoading(false)
    } else {
      toast.success('Pastorate created')
      setOpen(false)
      setLoading(false)
      router.refresh()
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={
        <Button className="h-9 bg-primary hover:bg-primary/90 text-primary-foreground">
          <Plus className="mr-2 h-4 w-4" /> Add Pastorate
        </Button>
      } />

      <DialogContent style={{ maxWidth: '28rem' }}>
        <DialogHeader>
          <DialogTitle>Add Pastorate</DialogTitle>
          <DialogDescription>
            Create a new pastorate in {regionName}. Churches can be assigned later.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-4">
          <input type="hidden" name="region_id" value={regionId} />

          <div>
            <label htmlFor="pastorate-name" className="block text-paragraph-small font-medium text-foreground mb-xs">
              Pastorate Name
            </label>
            <Input
              id="pastorate-name"
              name="name"
              type="text"
              required
              minLength={2}
              maxLength={100}
              placeholder="e.g. Northern Pastorate"
              className="h-9"
            />
          </div>

          <div>
            <label htmlFor="pastorate-overseer" className="block text-paragraph-small font-medium text-foreground mb-xs">
              Overseer Name (optional)
            </label>
            <Input
              id="pastorate-overseer"
              name="overseer_name"
              type="text"
              maxLength={120}
              placeholder="e.g. Pastor John Kamau"
              className="h-9"
            />
          </div>

          <div>
            <label htmlFor="pastorate-phone" className="block text-paragraph-small font-medium text-foreground mb-xs">
              Contact Phone (optional)
            </label>
            <Input
              id="pastorate-phone"
              name="contact_phone"
              type="tel"
              maxLength={20}
              placeholder="+254..."
              className="h-9"
            />
          </div>

          <Button type="submit" disabled={loading} className="w-full mt-2 h-9">
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {loading ? 'Creating...' : 'Create Pastorate'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}