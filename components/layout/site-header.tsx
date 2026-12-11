'use client'

import { Separator } from '@/components/ui/separator'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { usePathname, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ChevronRight, Building2, Globe } from 'lucide-react'
import { HelpTrigger } from '@/components/help/help-trigger'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'

export function SiteHeader({
  role,
  hasChurchAssignment
}: {
  role?: string | null
  hasChurchAssignment?: boolean
}) {
  const pathname = usePathname()
  const router = useRouter()
  const segments = pathname.split('/').filter(Boolean)

  const isLocalView = pathname.startsWith('/dashboard/local')
  
  // Determine the primary route based on role
  const getPrimaryRoute = () => {
    if (role?.includes('REGIONAL')) return '/dashboard/regional'
    return '/dashboard'
  }

  const handleContextSwitch = (value: string | null) => {
    if (value === 'local') {
      router.push('/dashboard/local')
    } else {
      router.push(getPrimaryRoute())
    }
  }

  return (
    <header className="sticky top-0 z-30 flex h-(--header-height) shrink-0 items-center gap-2 border-b bg-background">
      <div className="flex w-full items-center gap-2 px-4 lg:gap-2 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mx-2 h-4" />
        
        <nav className="flex items-center gap-1.5 text-paragraph-small hidden sm:flex">
          <Link
            href="/dashboard"
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            Dashboard
          </Link>
          
          {segments.slice(1).map((segment, index) => {
            const isLast = index === segments.length - 2
            const label = segment.charAt(0).toUpperCase() + segment.slice(1).replace(/-/g, ' ')
            const href = '/' + segments.slice(0, index + 2).join('/')

            return (
              <span key={segment} className="flex items-center gap-1.5">
                <ChevronRight className="h-3 w-3 text-muted-foreground/50" />
                {isLast ? (
                  <span className="font-medium text-foreground">{label}</span>
                ) : (
                  <Link
                    href={href}
                    className="text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {label}
                  </Link>
                )}
              </span>
            )
          })}
        </nav>

        <div className="ml-auto flex items-center gap-4">
          
          {/* Context Switcher */}
          {hasChurchAssignment && (
            <div className="hidden md:flex items-center gap-2">
              <Badge variant="outline" className="text-xs bg-muted/50 border-border">
                Context
              </Badge>
              <Select 
                value={isLocalView ? 'local' : 'primary'} 
                onValueChange={handleContextSwitch}
              >
                <SelectTrigger className="h-8 w-[200px] bg-card text-xs font-medium">
                  <SelectValue placeholder="Select View" />
                </SelectTrigger>
                <SelectContent align="end" sideOffset={4}>
                  <SelectItem value="primary">
                    <div className="flex items-center gap-2">
                      <Globe className="h-3.5 w-3.5 text-primary" />
                      {role?.includes('REGIONAL') ? 'Regional HQ' : 'National HQ'}
                    </div>
                  </SelectItem>
                  <SelectItem value="local">
                    <div className="flex items-center gap-2">
                      <Building2 className="h-3.5 w-3.5 text-emerald-600" />
                      Local Church
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          <HelpTrigger data-tour="help-trigger" />
        </div>
      </div>
    </header>
  )
}