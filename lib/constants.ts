// lib/constants.ts

/**
 * Financial and Operational business rules for Maranatha Church System.
 * Centralized here to prevent magic numbers and ensure consistency
 * across server actions, UI components, and validation schemas.
 */

// Any payment or resolution above this amount requires a second approver (Four-Eyes)
export const FOUR_EYES_THRESHOLD = 20000

// Default Prisma transaction timeout (15 seconds)
export const PRISMA_TRANSACTION_TIMEOUT = 15000

// The age (in days) at which an outstanding balance is considered critical arrears
export const ARREARS_CRITICAL_DAYS = 90


// Per-church contribution obligations. Relocated from lib/utils/financial.ts
// (Unit 20.7). Single source of truth — every ledger calculation, help string,
// and system-config row reads these. Never inline 5000 or 500 anywhere.
export const ANNUAL_FEE = 5000
export const MONTHLY_FEE = 500

// 1-indexed month. Churches created on or before March owe the current year's
// annual fee; churches created in April or later begin owing the following
// year. Reads as plain English ("March") — do NOT convert to a 0-indexed JS
// month. The comparison site handles the `+ 1` shift.
export const ANNUAL_FEE_DUE_THROUGH_MONTH = 3

// Arrears aging bucket boundaries (Unit 27F) — 0–30 / 31–60 / 61–90 / 90+ days.
// Distinct semantic from ARREARS_CRITICAL_DAYS (the four-eyes critical-arrears
// threshold) — per Unit 20.7 ruling: same value, do not alias.
export const ARREARS_AGING_BUCKET_1_DAYS = 30
export const ARREARS_AGING_BUCKET_2_DAYS = 60
export const ARREARS_AGING_BUCKET_3_DAYS = 90

// 90+ escalation warning share (percent) for the dashboard Arrears Aging chart (Unit 27F)
export const ARREARS_90PLUS_ESCALATION_PCT = 25

// Dashboard Collection Trend windows (Unit 27F) — 6-month rolling and 7-day rolling.
// Not SLA constants; do not reuse SLA_YELLOW_DAYS.
export const DASHBOARD_TREND_MONTHS = 6
export const DASHBOARD_WEEK_DAYS = 7

// Broadcast email (Unit 27D, Part A) — audience size above which the composer
// requires a typed SEND confirmation before dispatch.
export const BROADCAST_LARGE_AUDIENCE_CONFIRM = 100

// Broadcast email (Unit 27D, Part B) — reliability, scheduling, attachment caps.
// Read by the claim-based dispatch worker (lib/email/broadcast-dispatch.ts),
// the composer Schedule field, and the attachment upload action.
export const BROADCAST_MAX_RETRIES = 3
export const BROADCAST_CLAIM_STALE_MINUTES = 10
export const BROADCAST_SCHEDULE_MIN_LEAD_MINUTES = 5
export const BROADCAST_ATTACHMENT_MAX_BYTES = 5242880
export const BROADCAST_ATTACHMENT_MAX_COUNT = 5
export const BROADCAST_ATTACHMENT_TOTAL_MAX_BYTES = 15728640
export const BROADCAST_ATTACHMENT_ALLOWED_MIME: readonly string[] = [
  "application/pdf",
  "image/png",
  "image/jpeg",
]

// SLA Limits for Unmatched Payments
export const SLA_YELLOW_DAYS = 7
export const SLA_RED_DAYS = 30

// SLA Limits for Church Deletion Approval Queue (Unit 20.6b)
// Different domain from reconciliation: a two-role approval cycle should be
// resolved within a business week, not a month. Do NOT merge with
// SLA_YELLOW_DAYS — reconciliation aging measures money-in-limbo; deletion
// aging measures approval throughput. Single source of truth per domain.
export const CHURCH_DELETION_SLA_YELLOW_DAYS = 3
export const CHURCH_DELETION_SLA_RED_DAYS = 7


// Payment Intent (Unit 19) — guided wizard lifecycle
export const PAYMENT_INTENT_EXPIRY_MINUTES = 30
export const PAYMENT_INTENT_POLL_INTERVAL_MS = 5000
export const PAYMENT_INTENT_GRACE_SECONDS = 60
export const PAYMENT_INTENT_AMOUNT_CEILING = 500_000