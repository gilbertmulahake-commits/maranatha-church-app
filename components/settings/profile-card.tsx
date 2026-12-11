import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { UserProfile } from '@/lib/actions/user-actions'
import { Mail, Shield, MapPin, Church } from 'lucide-react'

export function ProfileCard({ profile }: { profile: UserProfile }) {
  const formatRole = (role: string) => {
    return role
      .split('_')
      .map(word => word.charAt(0) + word.slice(1).toLowerCase())
      .join(' ')
  }

  const getInitials = () => {
    const first = profile.first_name?.trim() || ''
    const last = profile.last_name?.trim() || ''
    if (first || last) return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
    return profile.email.charAt(0).toUpperCase()
  }

  return (
    <Card className="h-full w-full min-w-0">
      <CardHeader>
        <CardTitle className="text-heading-4 font-bold text-foreground">Profile Information</CardTitle>
        <CardDescription>
          Your identity and system access level.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6 min-w-0">
        
        {/* Avatar Section */}
        <div className="flex items-center gap-4 pb-6 border-b border-border">
          <div className="h-16 w-16 rounded-full overflow-hidden bg-muted flex items-center justify-center border border-border shadow-sm shrink-0">
            {profile.profile_photo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img 
                src={profile.profile_photo_url} 
                alt="Profile" 
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="text-heading-4 font-bold text-muted-foreground">
                {getInitials()}
              </span>
            )}
          </div>
          <div>
            <p className="text-paragraph font-bold text-foreground">
              {profile.first_name || profile.last_name 
                ? `${profile.first_name || ''} ${profile.last_name || ''}`.trim() 
                : 'User'}
            </p>
            <p className="text-xs text-muted-foreground">{formatRole(profile.role)}</p>
          </div>
        </div>

        <div className="flex items-start gap-3 min-w-0">
          <div className="mt-0.5 rounded-md bg-muted p-2 shrink-0">
            <Mail className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="min-w-0">
            <p className="text-paragraph-small font-medium text-foreground">
              Email Address
            </p>
            <p className="text-paragraph-small text-muted-foreground break-all">
              {profile.email}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-md bg-muted p-2 shrink-0">
            <Shield className="h-4 w-4 text-muted-foreground" />
          </div>
          <div>
            <p className="text-paragraph-small font-medium text-foreground">
              System Role
            </p>
            <Badge variant="outline" className="mt-1 bg-primary/10 text-primary border-primary/20">
              {formatRole(profile.role)}
            </Badge>
          </div>
        </div>

        {profile.regionName && (
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-md bg-muted p-2 shrink-0">
              <MapPin className="h-4 w-4 text-muted-foreground" />
            </div>
            <div>
              <p className="text-paragraph-small font-medium text-foreground">
                Assigned Region
              </p>
              <p className="text-paragraph-small text-muted-foreground">
                {profile.regionName}
              </p>
            </div>
          </div>
        )}

        {profile.churchName && (
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-md bg-muted p-2 shrink-0">
              <Church className="h-4 w-4 text-muted-foreground" />
            </div>
            <div>
              <p className="text-paragraph-small font-medium text-foreground">
                Assigned Church
              </p>
              <p className="text-paragraph-small text-muted-foreground">
                {profile.churchName}
              </p>
            </div>
          </div>
        )}
        
        {profile.bio && (
          <div>
            <p className="text-paragraph-small font-medium text-foreground">Bio</p>
            <p className="text-paragraph-small text-muted-foreground whitespace-pre-wrap break-words">
              {profile.bio}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}