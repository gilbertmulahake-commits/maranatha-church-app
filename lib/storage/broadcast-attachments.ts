import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Broadcast attachment storage helpers (Unit 27D, Part B).
 *
 * Private bucket `broadcast-attachments`. Path layout:
 * `{campaignId}/{uuid}-{filename}`. All operations use the service-role
 * client — the dispatch worker has no user session, and the bucket has no
 * per-user RLS (access is gated by the caller's verifyCommunicationsAccess).
 *
 * Callers enforce MIME / size / count caps — this module is transport-only.
 */
export const BROADCAST_ATTACHMENTS_BUCKET = 'broadcast-attachments'

export async function uploadObject(
  path: string,
  bytes: Buffer,
  contentType: string
): Promise<void> {
  const supabase = createAdminClient()
  const { error } = await supabase.storage
    .from(BROADCAST_ATTACHMENTS_BUCKET)
    .upload(path, bytes, { contentType, upsert: false })
  if (error) throw new Error(`Failed to upload broadcast attachment: ${error.message}`)
}

export async function removeObject(path: string): Promise<void> {
  const supabase = createAdminClient()
  const { error } = await supabase.storage
    .from(BROADCAST_ATTACHMENTS_BUCKET)
    .remove([path])
  if (error) throw new Error(`Failed to remove broadcast attachment: ${error.message}`)
}

export async function createSignedUrl(
  path: string,
  expiresInSeconds = 300
): Promise<string> {
  const supabase = createAdminClient()
  const { data, error } = await supabase.storage
    .from(BROADCAST_ATTACHMENTS_BUCKET)
    .createSignedUrl(path, expiresInSeconds)
  if (error || !data) {
    throw new Error(`Failed to create signed URL: ${error?.message ?? 'unknown error'}`)
  }
  return data.signedUrl
}

/**
 * Download the object bytes server-side (dispatch worker — Postmark
 * Attachments array). Returns the bytes and the stored content-type.
 */
export async function downloadObject(
  path: string
): Promise<{ bytes: Buffer; contentType: string }> {
  const supabase = createAdminClient()
  const { data, error } = await supabase.storage
    .from(BROADCAST_ATTACHMENTS_BUCKET)
    .download(path)
  if (error || !data) {
    throw new Error(`Failed to download broadcast attachment: ${error?.message ?? 'unknown error'}`)
  }
  const arrayBuffer = await data.arrayBuffer()
  return {
    bytes: Buffer.from(arrayBuffer),
    contentType: data.type || 'application/octet-stream',
  }
}