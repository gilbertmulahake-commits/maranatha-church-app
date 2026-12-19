'use server'

import { prisma } from '@/lib/prisma'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { logAudit } from '@/lib/actions/audit-actions'
import { isOperationsAdmin, isSystemAdmin } from '@/lib/auth/roles'
import { PROTECTED_USER_IDS } from '@/lib/auth/protected-users'
import { getCurrentSession } from '@/lib/auth/current-user'
import { Role } from '@prisma/client'
import { z } from 'zod'

export type SystemUser = {
  id: string
  email: string
  role: Role
  regionName: string | null
  pastorateName: string | null
  churchName: string | null
  isActive: boolean
  requiresPasswordReset: boolean
  createdAt: string
}

export type UserProfile = {
  id: string
  email: string
  role: Role
  title: string | null
  first_name: string | null
  last_name: string | null
  phone: string | null
  bio: string | null
  profile_photo_url: string | null
  regionName: string | null
  churchName: string | null
}

// Helper to verify the current user has Operations/Admin privileges
async function verifyOperationsAdmin() {
  const session = await getCurrentSession()
  if (!session) throw new Error('Unauthorized')
  const { authUser, dbUser } = session

  if (!dbUser || !isOperationsAdmin(dbUser.role)) {
    throw new Error('Forbidden: Requires Operations Admin or National Treasurer privileges')
  }
  return { actorId: authUser.id, actorEmail: authUser.email, actorRole: dbUser.role }
}

export async function getSystemUsers(): Promise<SystemUser[]> {
  try {
    const { actorRole } = await verifyOperationsAdmin()
    
    const users = await prisma.user.findMany({
      include: {
        region: { select: { name: true } },
        pastorate: { select: { name: true } },
        church: { select: { church_name: true } }
      },
      orderBy: { created_at: 'desc' }
    })

    // Filter out protected accounts if the viewer is not SYSTEM_ADMIN
    const filteredUsers = users.filter(u => {
      if (!isSystemAdmin(actorRole) && PROTECTED_USER_IDS.includes(u.id)) {
        return false
      }
      return true
    })

    return filteredUsers.map(u => ({
      id: u.id,
      email: u.email,
      role: u.role,
      regionName: u.region?.name || null,
      pastorateName: u.pastorate?.name || null,
      churchName: u.church?.church_name || null,
      isActive: u.is_active ?? true,
      requiresPasswordReset: u.requires_password_reset ?? false,
      createdAt: u.created_at.toISOString(),
    }))
  } catch (error) {
    console.error('Failed to fetch users:', error)
    return []
  }
}

export async function getCurrentUserProfile(): Promise<UserProfile | null> {
  const session = await getCurrentSession()
  if (!session) return null
  const baseUser = session.dbUser
  if (!baseUser) return null

  const dbUser = await prisma.user.findUnique({
    where: { id: baseUser.id },
    include: {
      region: { select: { name: true } },
      church: { select: { church_name: true } }
    }
  })

  if (!dbUser) return null

  return {
    id: dbUser.id,
    email: dbUser.email,
    role: dbUser.role,
    title: dbUser.title,
    first_name: dbUser.first_name,
    last_name: dbUser.last_name,
    phone: dbUser.phone,
    bio: dbUser.bio,
    profile_photo_url: dbUser.profile_photo_url,
    regionName: dbUser.region?.name || null,
    churchName: dbUser.church?.church_name || null,
  }
}

const ProfileSchema = z.object({
  title: z.string().trim().max(40).transform(v => v === '' ? null : v),
  first_name: z.string().trim().max(80).transform(v => v === '' ? null : v),
  last_name: z.string().trim().max(80).transform(v => v === '' ? null : v),
  phone: z.string().trim().max(20).transform(v => v === '' ? null : v),
  bio: z.string().trim().max(500).transform(v => v === '' ? null : v),
})

export async function updateUserProfile(formData: FormData) {
  try {
    const session = await getCurrentSession()
    if (!session) return { error: 'Unauthorized' }
    const beforeUser = session.dbUser
    if (!beforeUser) return { error: 'User not found' }

    const raw = {
      title: formData.get('title') ?? '',
      first_name: formData.get('first_name') ?? '',
      last_name: formData.get('last_name') ?? '',
      phone: formData.get('phone') ?? '',
      bio: formData.get('bio') ?? '',
    }

    const parsed = ProfileSchema.safeParse(raw)
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? 'Invalid profile data' }
    }

    await prisma.user.update({
      where: { id: beforeUser.id },
      data: parsed.data,
    })

    // Audit identity fields only. bio is cosmetic and deliberately not audited.
    // title is an identity field (church honorific) — audited alongside name/phone.
    const identityChanged =
      beforeUser.title !== parsed.data.title ||
      beforeUser.first_name !== parsed.data.first_name ||
      beforeUser.last_name !== parsed.data.last_name ||
      beforeUser.phone !== parsed.data.phone

    if (identityChanged) {
      await logAudit({
        action: 'USER_PROFILE_UPDATED',
        entity: 'User',
        entityId: beforeUser.id,
        beforeData: {
          title: beforeUser.title,
          first_name: beforeUser.first_name,
          last_name: beforeUser.last_name,
          phone: beforeUser.phone,
        },
        afterData: {
          title: parsed.data.title,
          first_name: parsed.data.first_name,
          last_name: parsed.data.last_name,
          phone: parsed.data.phone,
        },
      })
    }

    revalidatePath('/dashboard', 'layout')
    revalidatePath('/dashboard/settings/profile')
    return { success: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update profile'
    return { error: message }
  }
}

export async function uploadProfilePhoto(formData: FormData) {
  try {
    const session = await getCurrentSession()
    if (!session) return { error: 'Unauthorized' }
    const { authUser, dbUser: beforeUser } = session
    if (!beforeUser) return { error: 'User not found' }

    const file = formData.get('photo') as File
    if (!file || file.size === 0) {
      return { error: 'No file selected.' }
    }

    // Server-side validation
    if (file.size > 2 * 1024 * 1024) {
      return { error: 'File size must be less than 2MB.' }
    }
    const validTypes = ['image/jpeg', 'image/png', 'image/webp']
    if (!validTypes.includes(file.type)) {
      return { error: 'File must be a JPEG, PNG, or WEBP image.' }
    }

    const supabase = await createClient()

    // Sanitize filename and create path
    // NOTE: path uses Supabase auth id — documented convention per architecture.md § 3.
    const safeName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_')
    const filePath = `${authUser.id}/${Date.now()}-${safeName}`

    // Upload to Supabase Storage
    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(filePath, file, { contentType: file.type, upsert: false })

    if (uploadError) {
      console.error('Upload failed:', uploadError)
      return { error: 'Failed to upload image to storage.' }
    }

    const { data: { publicUrl } } = supabase.storage
      .from('avatars')
      .getPublicUrl(filePath)

    // Update Prisma
    await prisma.user.update({
      where: { id: beforeUser.id },
      data: { profile_photo_url: publicUrl }
    })

    // Delete old photo if it exists
    if (beforeUser.profile_photo_url) {
      try {
        // Extract the path from the old public URL
        const oldPath = beforeUser.profile_photo_url.split('/avatars/')[1]
        if (oldPath) {
          await supabase.storage.from('avatars').remove([oldPath])
        }
      } catch (err) {
        console.error('Failed to delete old avatar:', err)
        // Non-blocking: proceed even if old photo deletion fails
      }
    }

    await logAudit({
      action: 'USER_PROFILE_UPDATED',
      entity: 'User',
      entityId: beforeUser.id,
      beforeData: { profile_photo_url: beforeUser.profile_photo_url },
      afterData: { profile_photo_url: publicUrl },
      metadata: { type: 'avatar_upload' }
    })

    revalidatePath('/dashboard', 'layout')
    revalidatePath('/dashboard/settings/profile')
    
    return { success: true, url: publicUrl }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to upload profile photo'
    return { error: message }
  }
}

export async function preProvisionUser(formData: FormData) {
  try {
    await verifyOperationsAdmin()

    const email = formData.get('email') as string
    const role = formData.get('role') as Role
    const title = (formData.get('title') as string) || undefined
    const regionId = (formData.get('region_id') as string) || undefined
    const churchId = (formData.get('church_id') as string) || undefined
    const pastorateId = (formData.get('pastorate_id') as string) || undefined

    if (!email) return { error: 'Email is required.' }
    if (isSystemAdmin(role)) {
      return { error: 'Cannot provision SYSTEM_ADMIN accounts via UI.' }
    }

    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) {
      return { error: 'A user with this email already exists.' }
    }

    const newUser = await prisma.user.create({
      data: {
        email: email,
        role: role,
        title: title || null,
        region_id: regionId || null,
        church_id: churchId || null,
        pastorate_id: pastorateId || null,
        is_active: true,
        requires_password_reset: false, // No longer needed for Google Auth
      }
    })

    await logAudit({
      action: 'USER_PRE_PROVISIONED',
      entity: 'User',
      entityId: newUser.id,
      beforeData: null,
      afterData: { email, role, title: title || null, regionId, churchId, pastorateId },
    })

    revalidatePath('/dashboard/users')
    return { success: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to provision user'
    return { error: message }
  }
}

export async function toggleUserStatus(userId: string, isActive: boolean) {
  try {
    const { actorRole } = await verifyOperationsAdmin()

    if (PROTECTED_USER_IDS.includes(userId) && !isSystemAdmin(actorRole)) {
      return { error: 'Cannot modify protected accounts.' }
    }

    const beforeUser = await prisma.user.findUnique({ where: { id: userId } })
    if (!beforeUser) return { error: 'User not found' }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: { is_active: isActive }
    })

    await logAudit({
      action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      entity: 'User',
      entityId: userId,
      beforeData: { is_active: beforeUser.is_active },
      afterData: { is_active: updatedUser.is_active },
    })

    revalidatePath('/dashboard/users')
    return { success: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update user status'
    return { error: message }
  }
}

export async function forcePasswordReset(userId: string, origin: string) {
  try {
    const { actorRole } = await verifyOperationsAdmin()

    if (PROTECTED_USER_IDS.includes(userId) && !isSystemAdmin(actorRole)) {
      return { error: 'Cannot modify protected accounts.' }
    }

    const beforeUser = await prisma.user.findUnique({ where: { id: userId } })
    if (!beforeUser) return { error: 'User not found' }

    const supabase = await createClient()
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(beforeUser.email, {
      redirectTo: `${origin}/login/update-password`,
    })

    if (resetError) {
      return { error: resetError.message }
    }

    await prisma.user.update({
      where: { id: userId },
      data: { requires_password_reset: true }
    })

    await logAudit({
      action: 'PASSWORD_RESET_FORCED',
      entity: 'User',
      entityId: userId,
      beforeData: { requires_password_reset: beforeUser.requires_password_reset },
      afterData: { requires_password_reset: true },
    })

    revalidatePath('/dashboard/users')
    return { success: true, warning: 'Reset email sent.' }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to force password reset'
    return { error: message }
  }
}

export async function updateUserRole(userId: string, newRole: string) {
  try {
    const { actorRole } = await verifyOperationsAdmin()

    if (PROTECTED_USER_IDS.includes(userId) && !isSystemAdmin(actorRole)) {
      return { error: 'Cannot modify protected accounts.' }
    }

    const beforeUser = await prisma.user.findUnique({ where: { id: userId } })
    if (!beforeUser) return { error: 'User not found' }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: { role: newRole as Role }
    })

    await logAudit({
      action: 'USER_ROLE_CHANGED',
      entity: 'User',
      entityId: userId,
      beforeData: { role: beforeUser.role },
      afterData: { role: updatedUser.role },
    })

    revalidatePath('/dashboard/users')
    return { success: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update role'
    return { error: message }
  }
}

export async function clearPasswordResetFlag() {
  try {
    const session = await getCurrentSession()
    if (!session) return { error: 'Unauthorized' }
    const beforeUser = session.dbUser
    if (!beforeUser) return { error: 'User not found' }

    await prisma.user.update({
      where: { id: beforeUser.id },
      data: { requires_password_reset: false }
    })

    await logAudit({
      action: 'PASSWORD_CHANGED',
      entity: 'User',
      entityId: beforeUser.id,
      beforeData: { requires_password_reset: beforeUser.requires_password_reset },
      afterData: { requires_password_reset: false },
    })

    return { success: true }
  } catch {
    return { error: 'Failed to clear reset flag' }
  }
}

export async function updatePasswordAndClearFlag(password: string) {
  try {
    const session = await getCurrentSession()
    if (!session) return { error: 'Unauthorized' }
    const beforeUser = session.dbUser
    if (!beforeUser) return { error: 'User not found' }

    const supabase = await createClient()

    // 1. Update the actual password in Supabase Auth
    const { error: authError } = await supabase.auth.updateUser({ password })
    if (authError) {
      return { error: authError.message }
    }

    // 2. Clear the flag in Prisma
    await prisma.user.update({
      where: { id: beforeUser.id },
      data: { requires_password_reset: false }
    })

    // 3. Log the audit event
    await logAudit({
      action: 'PASSWORD_CHANGED',
      entity: 'User',
      entityId: beforeUser.id,
      beforeData: { requires_password_reset: true },
      afterData: { requires_password_reset: false },
    })

    return { success: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update password'
    return { error: message }
  }
}