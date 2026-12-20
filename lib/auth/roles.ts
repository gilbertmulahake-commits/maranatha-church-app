import type { Role } from '@prisma/client'

// Centralized role groupings. 
// Use these arrays instead of hardcoded string checks (e.g., role === 'NATIONAL_TREASURER').

export const NATIONAL_ROLES: Role[] = [
  'SYSTEM_ADMIN',
  'FINANCE_ADMIN',
  'OPERATIONS_ADMIN',
  'NATIONAL_TREASURER',
  'NATIONAL_OVERSEER',
  'NATIONAL_SECRETARY'
]

export const REGIONAL_ROLES: Role[] = [
  'REGIONAL_CHAIRMAN',
  'REGIONAL_TREASURER'
]

export const PASTORATE_ROLES: Role[] = [
  'PASTORATE_PASTOR'
]

export const LOCAL_ROLES: Role[] = [
  'LOCAL_PASTOR',
  'CHURCH_TREASURER'
]

// Helper functions for readable guards
export function isSystemAdmin(role: Role | string | null | undefined): boolean {
  return role === 'SYSTEM_ADMIN'
}

export function isNationalLevel(role: Role | string | null | undefined): boolean {
  return !!role && NATIONAL_ROLES.includes(role as Role)
}

export function isRegionalLevel(role: Role | string | null | undefined): boolean {
  return !!role && REGIONAL_ROLES.includes(role as Role)
}

export function isPastorateLevel(role: Role | string | null | undefined): boolean {
  return !!role && PASTORATE_ROLES.includes(role as Role)
}

export function isLocalLevel(role: Role | string | null | undefined): boolean {
  return !!role && LOCAL_ROLES.includes(role as Role)
}

// New Separation of Duties Helpers
export function isFinanceAdmin(role: Role | string | null | undefined): boolean {
  return role === 'FINANCE_ADMIN' || role === 'SYSTEM_ADMIN'
}

// Operations-domain capability. Includes NATIONAL_TREASURER per the 2026-12-17
// client decision ("custodian of the system in the Ministry") — this unlocks
// Users management (sidebar nav, /dashboard/users, user-actions
// verifyOperationsAdmin, System Configuration Management Surfaces link) for
// the Treasurer. Mock KCB remains gated to isFinanceAdmin only.
export function isOperationsAdmin(role: Role | string | null | undefined): boolean {
  return role === 'OPERATIONS_ADMIN' || role === 'SYSTEM_ADMIN' || role === 'NATIONAL_TREASURER'
}

export function isNationalTreasurer(role: Role | string | null | undefined): boolean {
  return role === 'NATIONAL_TREASURER'
}

// Unit 27B.2 (Communications). Per the 2026-12-17 design brief: National
// Secretary owns Communications (Calendar, Newsletters, Statements);
// National Overseer is the spiritual head of the ministry and sends national
// communications directly. Both predicates are direct role equality — matches
// isNationalTreasurer precedent.
export function isNationalSecretary(role: Role | string | null | undefined): boolean {
  return role === 'NATIONAL_SECRETARY'
}

export function isNationalOverseer(role: Role | string | null | undefined): boolean {
  return role === 'NATIONAL_OVERSEER'
}

// Report-layer role mapping. Returns the report visibility bucket for a user.
// Never returns 'ALL' — that value exists only in the report registry's
// `visibleTo` arrays (a report visible to everyone), not as a caller identity.
export function toReportRole(
  role: Role | string | null | undefined
): 'NATIONAL' | 'REGIONAL' | 'LOCAL' {
  if (isNationalLevel(role)) return 'NATIONAL'
  if (isRegionalLevel(role)) return 'REGIONAL'
  if (isLocalLevel(role)) return 'LOCAL'
  return 'LOCAL' // least visibility — safest default for unknown/null roles
}