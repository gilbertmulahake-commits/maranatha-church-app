'use client'

import { useEffect, useState, useRef, type ChangeEvent, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, Camera } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { updateUserProfile, uploadProfilePhoto, type UserProfile } from '@/lib/actions/user-actions'

// Church honorifics (Unit 27B.2). Free-text is allowed — the datalist only
// suggests, so combinations like "Bishop Dr." or "Rev. Canon" work.
// NOTE: identical list also appears in pre-provision-user-dialog.tsx (Step 6).
// Extract to a shared constant when a third consumer appears (3+ threshold).
const TITLE_SUGGESTIONS = [
  'Pastor', 'Rev.', 'Reverend', 'Bishop', 'Apostle', 'Elder', 'Evangelist',
  'Deacon', 'Deaconess', 'Canon', 'Overseer', 'Chairman', 'Chairlady',
  'Dr.', 'Prof.', 'Engr.', 'Hon.', 'Mr.', 'Mrs.', 'Ms.',
]

export function PersonalInfoForm({ profile }: { profile: UserProfile }) {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [title, setTitle] = useState(profile.title ?? '')
  const [firstName, setFirstName] = useState(profile.first_name ?? '')
  const [lastName, setLastName] = useState(profile.last_name ?? '')
  const [phone, setPhone] = useState(profile.phone ?? '')
  const [bio, setBio] = useState(profile.bio ?? '')
  const [saving, setSaving] = useState(false)

  // Photo state
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)

  const isDirty =
    title !== (profile.title ?? '') ||
    firstName !== (profile.first_name ?? '') ||
    lastName !== (profile.last_name ?? '') ||
    phone !== (profile.phone ?? '') ||
    bio !== (profile.bio ?? '')

  // Cleanup object URL on unmount or when preview changes
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  useEffect(() => {
    if (!isDirty) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [isDirty])

  // Compute initials for fallback
  const getInitials = () => {
    const first = firstName.trim() || profile.first_name || ''
    const last = lastName.trim() || profile.last_name || ''
    if (first || last) return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
    return profile.email.charAt(0).toUpperCase()
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return

    // Client-side validation
    if (file.size > 2 * 1024 * 1024) {
      toast.error('File size must be less than 2MB.')
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }
    const validTypes = ['image/jpeg', 'image/png', 'image/webp']
    if (!validTypes.includes(file.type)) {
      toast.error('File must be a JPEG, PNG, or WEBP image.')
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    setPhotoFile(file)
    setPreviewUrl(URL.createObjectURL(file))
  }

  async function handlePhotoUpload() {
    if (!photoFile || uploadingPhoto) return
    setUploadingPhoto(true)

    try {
      const fd = new FormData()
      fd.append('photo', photoFile)

      const result = await uploadProfilePhoto(fd)
      
      if ('error' in result) {
        toast.error(result.error)
      } else {
        toast.success('Profile photo updated')
        setPhotoFile(null)
        setPreviewUrl(null)
        if (fileInputRef.current) fileInputRef.current.value = ''
        router.refresh() // Refresh server components to show new photo
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to upload photo')
    } finally {
      setUploadingPhoto(false)
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      const fd = new FormData()
      fd.append('title', title)
      fd.append('first_name', firstName)
      fd.append('last_name', lastName)
      fd.append('phone', phone)
      fd.append('bio', bio)

      const result = await updateUserProfile(fd)
      if ('error' in result) {
        toast.error(result.error)
      } else {
        toast.success('Profile updated')
        router.refresh()
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save profile')
    } finally {
      setSaving(false)
    }
  }

  const currentAvatarUrl = previewUrl || profile.profile_photo_url

  return (
    <Card className="w-full min-w-0">
      <CardHeader>
        <CardTitle className="text-heading-4 font-bold text-foreground">Personal Information</CardTitle>
        <CardDescription>Update the personal details associated with your account.</CardDescription>
      </CardHeader>
      <CardContent className="min-w-0">
        
        {/* Photo Upload Section */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6 mb-8 pb-8 border-b border-border">
          <div className="relative group">
            <div className="h-24 w-24 rounded-full overflow-hidden bg-muted flex items-center justify-center border border-border shadow-sm">
              {currentAvatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img 
                  src={currentAvatarUrl} 
                  alt="Profile preview" 
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-heading-3 font-bold text-muted-foreground">
                  {getInitials()}
                </span>
              )}
            </div>
            {uploadingPhoto && (
              <div className="absolute inset-0 bg-background/80 rounded-full flex items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            )}
          </div>
          
          <div className="flex flex-col gap-2">
            <p className="text-paragraph-small font-medium text-foreground">Profile Photo</p>
            <p className="text-xs text-muted-foreground mb-1">JPEG, PNG or WEBP. Max 2MB.</p>
            <input 
              type="file" 
              ref={fileInputRef} 
              onChange={handleFileChange} 
              accept="image/jpeg, image/png, image/webp" 
              className="hidden" 
            />
            <div className="flex items-center gap-2">
              <Button 
                type="button" 
                variant="outline" 
                size="sm" 
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingPhoto}
              >
                <Camera className="mr-2 h-4 w-4" />
                {profile.profile_photo_url ? 'Change Photo' : 'Upload Photo'}
              </Button>
              {photoFile && (
                <Button 
                  type="button" 
                  size="sm"
                  onClick={handlePhotoUpload}
                  disabled={uploadingPhoto}
                  className="bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  {uploadingPhoto ? 'Uploading...' : 'Save Photo'}
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Personal Info Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 @[600px]:grid-cols-3 gap-md">
            <div>
              <label htmlFor="title" className="block text-paragraph-small font-medium text-foreground mb-xs">
                Title
              </label>
              <Input
                id="title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Rev. Dr."
                className="h-9"
                list="title-suggestions"
              />
              <datalist id="title-suggestions">
                {TITLE_SUGGESTIONS.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
            <div>
              <label htmlFor="first-name" className="block text-paragraph-small font-medium text-foreground mb-xs">
                First Name
              </label>
              <Input
                id="first-name"
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="e.g. John"
                className="h-9"
                autoComplete="given-name"
              />
            </div>
            <div>
              <label htmlFor="last-name" className="block text-paragraph-small font-medium text-foreground mb-xs">
                Last Name
              </label>
              <Input
                id="last-name"
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="e.g. Kamau"
                className="h-9"
                autoComplete="family-name"
              />
            </div>
          </div>

          <div>
            <label htmlFor="phone" className="block text-paragraph-small font-medium text-foreground mb-xs">
              Phone
            </label>
            <Input
              id="phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. +254 700 000 000"
              className="h-9"
              autoComplete="tel"
            />
          </div>

          <div>
            <label htmlFor="bio" className="block text-paragraph-small font-medium text-foreground mb-xs">
              Bio
            </label>
            <Textarea
              id="bio"
              value={bio}
              onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setBio(e.target.value)}
              placeholder="Optional short description"
              rows={4}
            />
          </div>

          <div className="flex justify-end pt-4">
            <Button
              type="submit"
              disabled={!isDirty || saving}
              className="bg-primary hover:bg-primary/90 text-primary-foreground h-9"
            >
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                'Save Changes'
              )}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}