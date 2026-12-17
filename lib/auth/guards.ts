import { prisma } from '@/lib/prisma'
import { getCurrentSession } from '@/lib/auth/current-user'
import {
  isOperationsAdmin,
  isFinanceAdmin,
  isRegionalLevel,
  isNationalTreasurer,
  isNationalSecretary,
  isNationalOverseer,
  isSystemAdmin,
} from '@/lib/auth/roles'
import type { Role } from '@prisma/client'

export async function verifyOperationsAccess() {
  const session = await getCurrentSession()
  if (!session) throw new Error('Unauthorized')
  const { authUser, dbUser } = session
  if (!dbUser) throw new Error('User not found')

  // Operations-domain authority. isOperationsAdmin now includes NATIONAL_TREASURER
  // (client decision 2026-12-17), so no separate Treasurer check is needed here.
  const allowed = isOperationsAdmin(dbUser.role)
  if (!allowed) {
    throw new Error('Forbidden: Requires Operations Admin or National Treasurer privileges')
  }
  return { actorId: authUser.id, actorEmail: authUser.email, actorRole: dbUser.role }
}

export async function verifyFinanceAccess() {
  const session = await getCurrentSession()
  if (!session) throw new Error('Unauthorized')
  const { authUser, dbUser } = session
  if (!dbUser) throw new Error('User not found')

  // Only Finance Admins or National Treasurers can modify payments
  const allowed = isFinanceAdmin(dbUser.role) || isNationalTreasurer(dbUser.role)
  if (!allowed) {
    throw new Error('Forbidden: Requires Finance Admin or National Treasurer privileges')
  }
  return { actorId: authUser.id, actorEmail: authUser.email, actorRole: dbUser.role }
}

export async function verifyReconciliationAccess() {
  const session = await getCurrentSession()
  if (!session) throw new Error('Unauthorized')
  const { authUser, dbUser } = session
  if (!dbUser) throw new Error('User not found')

  // Only Finance Admins, National Treasurers, or System Admins can access reconciliation
  const allowed =
    isFinanceAdmin(dbUser.role) || isNationalTreasurer(dbUser.role) || isSystemAdmin(dbUser.role)
  if (!allowed) {
    throw new Error('Forbidden: Requires Finance Admin, Treasurer, or System Admin privileges')
  }
  return { actorId: authUser.id, actorEmail: authUser.email, actorRole: dbUser.role }
}

export async function verifyTreasurerAuthority() {
  const session = await getCurrentSession()
  if (!session) throw new Error('Unauthorized')
  const { authUser, dbUser } = session
  if (!dbUser) throw new Error('User not found')

  // Only National Treasurer or System Admin — used for approvals and write-offs
  const allowed = isNationalTreasurer(dbUser.role) || isSystemAdmin(dbUser.role)
  if (!allowed) {
    throw new Error('Forbidden: Requires National Treasurer or System Admin authority')
  }
  return { actorId: authUser.id, actorEmail: authUser.email, actorRole: dbUser.role }
}

export async function verifyReportsAccess() {
  const session = await getCurrentSession()
  if (!session) throw new Error('Unauthorized')
  const { authUser, dbUser } = session
  if (!dbUser) throw new Error('User not found')

  // All authenticated roles can access reports.
  // Strict scoping is enforced by buildChurchWhere() / buildPaymentWhere() and RLS.
  return { actorId: authUser.id, actorEmail: authUser.email, actorRole: dbUser.role, dbUser }
}

const CHURCH_SCOPED_ROLES: Role[] = ['CHURCH_TREASURER', 'LOCAL_PASTOR']
const FINANCE_ROLES: Role[] = ['FINANCE_ADMIN', 'NATIONAL_TREASURER', 'SYSTEM_ADMIN']

/**
 * Guard for the guided payment flow (Unit 19).
 * Finance-level roles may act on behalf of any church (assist-by-phone).
 * Church-scoped roles may only act on their own church.
 */
export async function verifyChurchPaymentAccess(churchId: string) {
  const session = await getCurrentSession()
  if (!session) throw new Error('Unauthorized')
  const { authUser, dbUser } = session
  if (!dbUser) throw new Error('User not found')

  if (FINANCE_ROLES.includes(dbUser.role)) {
    return { actorId: authUser.id, actorEmail: authUser.email, actorRole: dbUser.role, dbUser }
  }
  if (CHURCH_SCOPED_ROLES.includes(dbUser.role) && dbUser.church_id === churchId) {
    return { actorId: authUser.id, actorEmail: authUser.email, actorRole: dbUser.role, dbUser }
  }
  throw new Error('Forbidden: Requires church-scoped or finance-level access')
}

/**
 * Guard for church deletion requests (Unit 20.6b).
 * Regional Chairman / Regional Treasurer only — scoped to their own region.
 * National roles refused — they have direct delete and should not be forced
 * through the request workflow. Also refuses for churches already soft-deleted.
 */
export async function verifyChurchDeletionRequestAccess(churchId: string) {
  const session = await getCurrentSession()
  if (!session) throw new Error('Unauthorized')
  const { authUser, dbUser } = session
  if (!dbUser) throw new Error('User not found')

  if (!isRegionalLevel(dbUser.role)) {
    throw new Error('Forbidden: Only regional roles may request church deletion')
  }

  const church = await prisma.church.findUnique({
    where: { id: churchId },
    select: {
      id: true,
      church_name: true,
      church_code: true,
      region_id: true,
      deleted_at: true,
    },
  })
  if (!church) throw new Error('Church not found')
  if (church.deleted_at) throw new Error('Church is already deleted')
  if (dbUser.region_id !== church.region_id) {
    throw new Error('Forbidden: Can only request deletion for churches in your region')
  }

  return {
    actorId: authUser.id,
    actorEmail: authUser.email,
    actorRole: dbUser.role,
    dbUser,
    church,
  }
}

/**
 * Guard for the Communications surface (Unit 27B.2).
 * Allowlist per spec + 2026-12-17 design brief:
 *   - NATIONAL_SECRETARY  — Communications-domain owner (Calendar, Newsletters, Statements)
 *   - NATIONAL_OVERSEER   — spiritual head of the ministry; sends national communications
 *   - NATIONAL_TREASURER  — per brief; sends directly (no approval workflow in 27B.2)
 *   - isOperationsAdmin   — OPERATIONS_ADMIN + SYSTEM_ADMIN
 *
 * Note: isOperationsAdmin already includes NATIONAL_TREASURER — the explicit
 * isNationalTreasurer check is retained for readability (per amended spec,
 * Amendment 3). No inline `role === 'SYSTEM_ADMIN'` checks — isOperationsAdmin
 * covers SYSTEM_ADMIN.
 */
export async function verifyCommunicationsAccess() {
  const session = await getCurrentSession()
  if (!session) throw new Error('Unauthorized')
  const { authUser, dbUser } = session
  if (!dbUser) throw new Error('User not found')

  const allowed =
    isNationalSecretary(dbUser.role) ||
    isNationalOverseer(dbUser.role) ||
    isNationalTreasurer(dbUser.role) ||
    isOperationsAdmin(dbUser.role)
  if (!allowed) {
    throw new Error(
      'Forbidden: Requires National Secretary, National Overseer, National Treasurer, or Operations Admin privileges'
    )
  }
  return { actorId: authUser.id, actorEmail: authUser.email, actorRole: dbUser.role, dbUser }
}