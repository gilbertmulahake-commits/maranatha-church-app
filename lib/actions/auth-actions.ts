'use server'

import { cache } from 'react'
import { getCurrentDbUser } from '@/lib/auth/current-user'

export const getCurrentUserRole = cache(async () => {
  try {
    const dbUser = await getCurrentDbUser()
    return dbUser?.role || null
  } catch (error) {
    console.error('Failed to get user role:', error)
    return null
  }
})