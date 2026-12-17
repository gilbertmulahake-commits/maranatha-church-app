'use server'

import { prisma } from '@/lib/prisma'
import { getCurrentSession } from '@/lib/auth/current-user'

export type AuditPayload = {
  action: string        // e.g., 'USER_DEACTIVATED', 'CHURCH_UPDATED'
  entity: string        // e.g., 'User', 'Church'
  entityId: string
  beforeData?: Record<string, unknown> | null
  afterData?: Record<string, unknown> | null
  metadata?: Record<string, unknown> | null
}

/**
 * Centralized audit logger.
 * 
 * CRITICAL INVARIANT: This function catches ALL errors internally.
 * An audit log failure must NEVER roll back the main transaction 
 * (e.g., if we are saving a payment, the payment must succeed even if logging fails).
 */
export async function logAudit(payload: AuditPayload) {
  try {
    const session = await getCurrentSession()
    if (!session) return
    const { authUser, dbUser } = session
    
    if (!authUser.email || !dbUser) return

    await prisma.auditLog.create({
      data: {
        actor_id: authUser.id,
        actor_email: authUser.email,
        actor_role: dbUser.role,
        action: payload.action,
        entity: payload.entity,
        entity_id: payload.entityId,
        // Prisma requires serializing unknown JSON payloads
        before_data: payload.beforeData ? JSON.parse(JSON.stringify(payload.beforeData)) : undefined,
        after_data: payload.afterData ? JSON.parse(JSON.stringify(payload.afterData)) : undefined,
        metadata: payload.metadata ? JSON.parse(JSON.stringify(payload.metadata)) : undefined,
      }
    })
  } catch (error) {
    // Swallow error to protect the main transaction
    console.error('Failed to write audit log:', error)
  }
}

export async function getAuditLogs() {
  try {
    return await prisma.auditLog.findMany({
      orderBy: { created_at: 'desc' }
    })
  } catch (error) {
    console.error('Failed to fetch audit logs:', error)
    return []
  }
}