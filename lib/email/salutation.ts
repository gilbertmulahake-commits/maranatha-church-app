/**
 * Salutation engine (Unit 27B.2, extracted to lib/email/salutation.ts in
 * Unit 27D A1). Single source for Inngest dispatch, audience preview, and
 * test send. Do not re-implement.
 *
 *   title + first_name                  → "{title} {first_name}"
 *   title only                          → "{title}"
 *   no title, LOCAL_PASTOR/PASTORATE    → "Pastor {first_name}"
 *   no title, other role, first_name    → "{first_name}"
 *   nothing at all                      → "Friend"
 *
 * `role` is typed as string | null | undefined so this module can be imported
 * from client-side preview code without pulling Prisma types into the bundle.
 */
export interface SalutationUser {
  title?: string | null
  first_name?: string | null
  last_name?: string | null
  role?: string | null
}

export function buildSalutation(user: SalutationUser): string {
  const title = user.title?.trim() || null
  const first = user.first_name?.trim() || null

  if (title && first) return `${title} ${first}`
  if (title) return title
  if (first && (user.role === 'LOCAL_PASTOR' || user.role === 'PASTORATE_PASTOR')) {
    return `Pastor ${first}`
  }
  if (first) return first
  return 'Friend'
}

/**
 * Escape an untrusted string before interpolation into an HTML template.
 * `body_html` itself is intentionally NOT escaped (user-authored HTML).
 */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Replace every `{{salutation}}` (whitespace-tolerant) in the sanitized body
 * HTML with the HTML-escaped salutation value. The body itself is NOT escaped
 * — it is user-authored, server-sanitized HTML (see lib/email/sanitize.ts).
 */
export function interpolateSalutation(bodyHtml: string, salutation: string): string {
  return bodyHtml.replace(/\{\{\s*salutation\s*\}\}/g, escapeHtml(salutation))
}