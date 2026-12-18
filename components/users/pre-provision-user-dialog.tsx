'use client'

import { useState, useId } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, UserPlus } from 'lucide-react'
import { preProvisionUser } from '@/lib/actions/user-actions'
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

// Church honorifics (Unit 27B.2). Free-text allowed — the datalist only
// suggests, so combinations like "Bishop Dr." or "Rev. Canon" work.
// NOTE: duplicated in components/settings/personal-info-form.tsx (2 consumers,
// below the 3+ extraction threshold per code-standards Component Reuse).
const TITLE_SUGGESTIONS = [
  'Pastor', 'Rev.', 'Reverend', 'Bishop', 'Apostle', 'Elder', 'Evangelist',
  'Deacon', 'Deaconess', 'Canon', 'Overseer', 'Chairman', 'Chairlady',
  'Dr.', 'Prof.', 'Engr.', 'Hon.', 'Mr.', 'Mrs.', 'Ms.',
]

export function PreProvisionUserDialog({ 
  regions, 
  churches,
  pastorates = []
}: { 
  regions: { id: string, name: string }[]
  churches: { id: string, church_name: string, church_code: string }[]
  pastorates?: { id: string, name: string }[]
}) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [role, setRole] = useState('CHURCH_TREASURER')
  const router = useRouter()
  const titleDatalistId = useId()

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setLoading(true)
    
    const formData = new FormData(e.currentTarget)
    const result = await preProvisionUser(formData)
    
    if (result.error) {
      toast.error(result.error)
      setLoading(false)
    } else {
      toast.success('User pre-provisioned successfully')
      setOpen(false)
      setLoading(false)
      router.refresh()
    }
  }

  const isNational = role.includes('NATIONAL') || role.includes('ADMIN')
  const isRegional = role.includes('REGIONAL')
  const isPastorate = role.includes('PASTORATE')
  const isLocal = role.includes('CHURCH') || role.includes('LOCAL')

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={
        <Button className="h-9 bg-primary hover:bg-primary/90 text-primary-foreground">
          <UserPlus className="mr-2 h-4 w-4" /> Pre-Provision User
        </Button>
      } />
      
      <DialogContent style={{ maxWidth: '28rem' }}>
        <DialogHeader>
          <DialogTitle>Pre-Provision User</DialogTitle>
          <DialogDescription>
            Create a system record for a user. They will be able to log in once their Google Workspace account is active.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-4">
          <div>
            <label htmlFor="pre-provision-title" className="block text-paragraph-small font-medium text-foreground mb-xs">Title</label>
            <Input
              id="pre-provision-title"
              name="title"
              type="text"
              placeholder="e.g. Rev. Dr."
              className="h-9"
              list={titleDatalistId}
            />
            <datalist id={titleDatalistId}>
              {TITLE_SUGGESTIONS.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>

          <div>
            <label className="block text-paragraph-small font-medium text-foreground mb-xs">Email Address</label>
            <Input name="email" type="email" required placeholder="name@maranathafaithassemblies-ke.org" className="h-9" />
          </div>

          <div>
            <label className="block text-paragraph-small font-medium text-foreground mb-xs">System Role</label>
            <select
              name="role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="flex h-9 w-full rounded-md border border-border bg-card px-3 py-1 text-paragraph-small text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="SYSTEM_ADMIN" disabled>System Admin (Vendor)</option>
              <option value="NATIONAL_OVERSEER">National Overseer</option>
              <option value="NATIONAL_TREASURER">National Treasurer</option>
              <option value="NATIONAL_SECRETARY">National Secretary</option>
              <option value="FINANCE_ADMIN">Finance Admin</option>
              <option value="OPERATIONS_ADMIN">Operations Admin</option>
              <option value="REGIONAL_CHAIRMAN">Regional Chairman</option>
              <option value="REGIONAL_TREASURER">Regional Treasurer</option>
              <option value="PASTORATE_PASTOR" disabled>Pastorate Pastor (Pending activation — Unit 27C)</option>
              <option value="LOCAL_PASTOR">Local Pastor</option>
              <option value="CHURCH_TREASURER">Church Treasurer</option>
            </select>
          </div>

          {isRegional && (
            <div>
              <label className="block text-paragraph-small font-medium text-foreground mb-xs">Assign Region</label>
              <select
                name="region_id"
                required
                className="flex h-9 w-full rounded-md border border-border bg-card px-3 py-1 text-paragraph-small text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="">Select a region...</option>
                {regions.map(r => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
          )}

          {isPastorate && (
            <div>
              <label className="block text-paragraph-small font-medium text-foreground mb-xs">Assign Pastorate</label>
              <select
                name="pastorate_id"
                required
                className="flex h-9 w-full rounded-md border border-border bg-card px-3 py-1 text-paragraph-small text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="">Select a pastorate...</option>
                {pastorates.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
          )}

          {isLocal && (
            <div>
              <label className="block text-paragraph-small font-medium text-foreground mb-xs">Assign Church</label>
              <select
                name="church_id"
                required
                className="flex h-9 w-full rounded-md border border-border bg-card px-3 py-1 text-paragraph-small text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="">Select a church...</option>
                {churches.map(c => (
                  <option key={c.id} value={c.id}>{c.church_code} - {c.church_name}</option>
                ))}
              </select>
            </div>
          )}

          {isNational && !isRegional && !isLocal && (
            <div className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground border border-border">
              National roles do not require a specific location assignment.
            </div>
          )}

          <Button type="submit" disabled={loading} className="w-full mt-2 h-9">
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {loading ? 'Creating Record...' : 'Pre-Provision User'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}