'use client'

import {
  Icon,
  IconLayoutDashboard,
  IconMapPin,
  IconBuilding,
  IconCreditCard,
  IconFileText,
  IconUsers,
  IconSettings,
  IconBolt,
  IconBuildingBank,
  IconHistory,
  IconScale,
  IconTrash,
  IconHelp,
  IconSpeakerphone,
} from '@tabler/icons-react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar'
import { NavMain } from './nav-main'
import { NavUser } from './nav-user'
import { Role } from '@prisma/client'
import {
  isNationalLevel,
  isRegionalLevel,
  isPastorateLevel,
  isFinanceAdmin,
  isOperationsAdmin,
  isNationalTreasurer,
  isNationalSecretary,
  isNationalOverseer,
} from '@/lib/auth/roles'

type NavItem = {
  title: string
  url: string
  icon: Icon
  badge?: number
}

export function AppSidebar({
  role,
  userEmail,
  firstName,
  lastName,
  profilePhotoUrl,
  unresolvedCount = 0,
  pendingDeletionCount = 0,
}: {
  role: Role | null
  userEmail?: string
  firstName?: string | null
  lastName?: string | null
  profilePhotoUrl?: string | null
  unresolvedCount?: number
  pendingDeletionCount?: number
}) {
  let navMain: NavItem[] = []
  let navSecondary: NavItem[] = []

  if (isNationalLevel(role)) {
    const nationalNav: NavItem[] = [
      { title: 'Dashboard', url: '/dashboard', icon: IconLayoutDashboard },
      { title: 'Regions', url: '/dashboard/regions', icon: IconMapPin },
      { title: 'Churches', url: '/dashboard/churches', icon: IconBuilding },
      { title: 'Payments', url: '/dashboard/payments', icon: IconCreditCard },
    ]

    // Deletion Requests — Operations Admin, System Admin, National Treasurer.
    // (isOperationsAdmin already includes NATIONAL_TREASURER after Batch F —
    // the `|| isNationalTreasurer` is redundant but harmless; kept for clarity.)
    if (isOperationsAdmin(role) || isNationalTreasurer(role)) {
      nationalNav.push({
        title: 'Deletion Requests',
        url: '/dashboard/church-deletion-requests',
        icon: IconTrash,
        badge: pendingDeletionCount > 0 ? pendingDeletionCount : undefined,
      })
    }

    // Users — Operations Admin, System Admin, National Treasurer (Batch F)
    if (isOperationsAdmin(role)) {
      nationalNav.push({ title: 'Users', url: '/dashboard/users', icon: IconUsers })
    }

    // Communications — National Secretary, National Overseer, National Treasurer,
    // Operations Admin, System Admin (Unit 27B.2 amended spec item 13).
    // Predicate matches verifyCommunicationsAccess() exactly.
    if (
      isNationalSecretary(role) ||
      isNationalOverseer(role) ||
      isNationalTreasurer(role) ||
      isOperationsAdmin(role)
    ) {
      nationalNav.push({
        title: 'Communications',
        url: '/dashboard/communications',
        icon: IconSpeakerphone,
      })
    }

    nationalNav.push({ title: 'Reports', url: '/dashboard/reports', icon: IconFileText })

    // Reconciliation — Finance Admin, Treasurer, System Admin
    if (isFinanceAdmin(role) || isNationalTreasurer(role)) {
      nationalNav.push({
        title: 'Reconciliation',
        url: '/dashboard/reconciliation',
        icon: IconScale,
        badge: unresolvedCount,
      })
    }

    nationalNav.push({ title: 'Audit Logs', url: '/dashboard/audit-logs', icon: IconHistory })

    // Mock KCB — Finance Admin, National Treasurer, System Admin (Batch G)
    if (isFinanceAdmin(role) || isNationalTreasurer(role)) {
      nationalNav.push({ title: 'Mock KCB', url: '/dashboard/mock-kcb', icon: IconBolt })
    }

    navMain = nationalNav
  } else if (isRegionalLevel(role)) {
    navMain = [
      { title: 'Regional Dashboard', url: '/dashboard/regional', icon: IconLayoutDashboard },
      { title: 'Regional Payments', url: '/dashboard/payments', icon: IconCreditCard },
      { title: 'Reports', url: '/dashboard/reports', icon: IconFileText },
    ]
  } else if (isPastorateLevel(role)) {
    navMain = [
      { title: 'Pastorate Dashboard', url: '/dashboard/pastorate', icon: IconLayoutDashboard },
      { title: 'Pastorate Payments', url: '/dashboard/payments', icon: IconCreditCard },
      { title: 'Reports', url: '/dashboard/reports', icon: IconFileText },
    ]
  } else {
    navMain = [
      { title: 'Church Dashboard', url: '/dashboard/local', icon: IconLayoutDashboard },
      { title: 'Reports', url: '/dashboard/reports', icon: IconFileText },
    ]
  }

  navSecondary = [
    { title: 'Settings', url: '/dashboard/settings/profile', icon: IconSettings },
    { title: 'Help', url: '/dashboard/help', icon: IconHelp },
  ]

  const displayName = [firstName, lastName].filter(Boolean).join(' ')
  const user = {
    name: displayName || userEmail?.split('@')[0] || 'User',
    email: userEmail || 'user@maranathafaithassemblies-ke.org',
    avatar: profilePhotoUrl || undefined,
    role: role || 'CHURCH_TREASURER',
  }

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              render={
                <a href="/dashboard">
                  <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                    <IconBuildingBank className="size-4" />
                  </div>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-semibold">Maranatha</span>
                    <span className="truncate text-xs">Kenya</span>
                  </div>
                </a>
              }
            />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <NavMain items={navMain} />
        <NavMain items={navSecondary} label="Settings" />
      </SidebarContent>

      <SidebarFooter>
        <NavUser user={user} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}