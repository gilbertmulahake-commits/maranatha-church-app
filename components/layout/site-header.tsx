'use client'

import { useMemo } from 'react'
import { Separator } from '@/components/ui/separator'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { usePathname, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ChevronRight, Building2, Globe, Network, type LucideIcon } from 'lucide-react'
import { HelpTrigger } from '@/components/help/help-trigger'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import {
  isNationalLevel,
  isRegionalLevel,
  isPastorateLevel,
  isLocalLevel,
} from '@/lib/auth/roles'

type ViewOption = {
  value: string
  label: string
  icon: LucideIcon
  color: string
  href: string
}

export function SiteHeader({
  role,
  hasChurchAssignment,
  hasPastorateAssignment,
}: {
  role?: string | null
  hasChurchAssignment?: boolean
  hasPastorateAssignment?: boolean
}) {
  const pathname = usePathname()
  const router = useRouter()
  const segments = pathname.split('/').filter(Boolean)

  // Context list — built dynamically from role + assignments. Primary view
  // is derived from role; Local Church and Pastorate are added when the user
  // has those assignments AND their primary isn't already that view. The
  // list is the single source of truth for switcher options.
  const views = useMemo<ViewOption[]>(() => {
    const list: ViewOption[] = []

    if (isNationalLevel(role)) {
      list.push({
        value: 'primary',
        label: 'National HQ',
        icon: Globe,
        color: 'text-primary',
        href: '/dashboard',
      })
    } else if (isRegionalLevel(role)) {
      list.push({
        value: 'primary',
        label: 'Regional HQ',
        icon: Globe,
        color: 'text-primary',
        href: '/dashboard/regional',
      })
    } else if (isPastorateLevel(role)) {
      list.push({
        value: 'primary',
        label: 'Pastorate',
        icon: Network,
        color: 'text-emerald-600',
        href: '/dashboard/pastorate',
      })
    } else if (isLocalLevel(role)) {
      list.push({
        value: 'primary',
        label: 'Local Church',
        icon: Building2,
        color: 'text-emerald-600',
        href: '/dashboard/local',
      })
    }

    if (hasChurchAssignment && !isLocalLevel(role)) {
      list.push({
        value: 'local',
        label: 'Local Church',
        icon: Building2,
        color: 'text-emerald-600',
        href: '/dashboard/local',
      })
    }
    if (hasPastorateAssignment && !isPastorateLevel(role)) {
      list.push({
        value: 'pastorate',
        label: 'Pastorate',
        icon: Network,
        color: 'text-emerald-600',
        href: '/dashboard/pastorate',
      })
    }

    return list
  }, [role, hasChurchAssignment, hasPastorateAssignment])

  // Which view are we currently on? Longest matching href prefix wins so
  // `/dashboard/local` beats `/dashboard`.
  const currentValue = useMemo(() => {
    let best: ViewOption | null = null
    for (const v of views) {
      if (pathname === v.href || pathname.startsWith(v.href + '/')) {
        if (!best || v.href.length > best.href.length) best = v
      }
    }
    return best?.value ?? 'primary'
  }, [views, pathname])

  const handleContextSwitch = (value: string | null) => {
    if (!value) return
    const view = views.find((v) => v.value === value)
    if (view) {
      router.push(view.href)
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
          {/* Context Switcher — shown only when the user has more than one context */}
          {views.length > 1 && (
            <div className="hidden md:flex items-center gap-2">
              <Badge variant="outline" className="text-xs bg-muted/50 border-border">
                Context
              </Badge>
              <Select value={currentValue} onValueChange={handleContextSwitch}>
                <SelectTrigger className="h-8 w-[200px] bg-card text-xs font-medium">
                  <SelectValue placeholder="Select View" />
                </SelectTrigger>
                <SelectContent align="end" sideOffset={4}>
                  {views.map((v) => {
                    const Icon = v.icon
                    return (
                      <SelectItem key={v.value} value={v.value}>
                        <div className="flex items-center gap-2">
                          <Icon className={`h-3.5 w-3.5 ${v.color}`} />
                          {v.label}
                        </div>
                      </SelectItem>
                    )
                  })}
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