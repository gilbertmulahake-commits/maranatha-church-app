'use server'

import { z } from "zod"
import crypto from "node:crypto"
import { prisma } from "@/lib/prisma"
import { inngest } from "@/lib/inngest/client"
import { logAudit } from "@/lib/actions/audit-actions"
import { verifyCommunicationsAccess } from "@/lib/auth/guards"
import { PRISMA_TRANSACTION_TIMEOUT, BROADCAST_SCHEDULE_MIN_LEAD_MINUTES, BROADCAST_ATTACHMENT_MAX_BYTES, BROADCAST_ATTACHMENT_MAX_COUNT, BROADCAST_ATTACHMENT_TOTAL_MAX_BYTES, BROADCAST_ATTACHMENT_ALLOWED_MIME } from "@/lib/constants"
import { getPostmarkClient, getBroadcastFromEmail, getBroadcastReplyTo } from "@/lib/email/postmark"
import { buildSalutation, interpolateSalutation } from "@/lib/email/salutation"
import { resolveSegmentUsers, resolveRecipients, SEGMENT_TYPES, type SegmentType } from "@/lib/email/segment"
import { sanitizeBroadcastHtml } from "@/lib/email/sanitize"
import { uploadObject, removeObject, createSignedUrl } from "@/lib/storage/broadcast-attachments"

const CampaignSchema = z.object({
  subject: z.string().trim().min(1, "Subject is required").max(200, "Subject is too long (max 200 chars)"),
  body_html: z.string().trim().min(1, "Message body is required").max(10000, "Message body is too long (max 10,000 chars)"),
  segment_type: z.enum(SEGMENT_TYPES),
  segment_value: z.string().trim().optional().nullable(),
  reply_to: z.union([z.string().trim().email("Invalid reply-to email"), z.literal(""), z.null()]).optional(),
  template_id: z.string().trim().optional().nullable(),
}).refine(
  (data) => {
    if ((data.segment_type === "REGION" || data.segment_type === "PASTORATE") && !data.segment_value) return false
    return true
  },
  { message: "Please select a Region or Pastorate for this segment type", path: ["segment_value"] }
 )

export type CampaignRow = {
  id: string
  subject: string
  segment_type: string
  segment_label: string
  status: string
  recipient_count: number
  sent_at: string | null
  created_by: string
  created_at: string
}

export type CampaignActionResult =
  | { success: true; campaignId: string; recipientCount?: number }
  | { error: string }

type ParsedDraft =
  | { ok: true; subject: string; body_html: string; segment_type: SegmentType; segment_value: string | null; reply_to: string | null; template_id: string | null }
  | { ok: false; error: string }

function parseDraftForm(formData: FormData): ParsedDraft {
  const raw = {
    subject: formData.get("subject") ?? "",
    body_html: formData.get("body_html") ?? "",
    segment_type: formData.get("segment_type") ?? "",
    segment_value: formData.get("segment_value") ?? null,
    reply_to: formData.get("reply_to") ?? null,
    template_id: formData.get("template_id") ?? null,
  }
  const parsed = CampaignSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid campaign data" }
  }
  return {
    ok: true,
    subject: parsed.data.subject,
    body_html: sanitizeBroadcastHtml(parsed.data.body_html),
    segment_type: parsed.data.segment_type as SegmentType,
    segment_value: parsed.data.segment_value ?? null,
    reply_to: parsed.data.reply_to || null,
    template_id: parsed.data.template_id || null,
  }
}

function bodyHash(html: string): string {
  return crypto.createHash("sha256").update(html).digest("hex")
}


/**
 * Save a Draft (create when id is null, update an existing Draft otherwise).
 * No recipient rows are created here — recipients are resolved at dispatch
 * time so opt-outs between draft and send are respected.
 */
export async function saveBroadcastDraft(id: string | null, formData: FormData): Promise<CampaignActionResult> {
  try {
    const { dbUser } = await verifyCommunicationsAccess()
    const parsed = parseDraftForm(formData)
    if (!parsed.ok) return { error: parsed.error }

    if (id) {
      const existing = await prisma.broadcastCampaign.findUnique({ where: { id } })
      if (!existing) return { error: "Campaign not found" }
      if (existing.status !== "Draft") return { error: "Only Draft campaigns can be edited" }

      const updated = await prisma.broadcastCampaign.update({
        where: { id },
        data: { subject: parsed.subject, body_html: parsed.body_html, segment_type: parsed.segment_type, segment_value: parsed.segment_value, reply_to: parsed.reply_to, template_id: parsed.template_id },
      })
      await logAudit({ action: "BROADCAST_CAMPAIGN_UPDATED", entity: "BroadcastCampaign", entityId: id, beforeData: { subject: existing.subject }, afterData: { subject: updated.subject, segment_type: updated.segment_type, template_id: updated.template_id } })
      return { success: true, campaignId: id }
    }

    const campaign = await prisma.broadcastCampaign.create({
      data: { subject: parsed.subject, body_html: parsed.body_html, segment_type: parsed.segment_type, segment_value: parsed.segment_value, reply_to: parsed.reply_to, template_id: parsed.template_id, status: "Draft", created_by: dbUser.email },
    })
    await logAudit({ action: "BROADCAST_CAMPAIGN_CREATED", entity: "BroadcastCampaign", entityId: campaign.id, beforeData: null, afterData: { subject: campaign.subject, segment_type: campaign.segment_type, segment_value: campaign.segment_value, recipient_count: 0, status: "Draft", template_id: campaign.template_id } })
    return { success: true, campaignId: campaign.id }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save draft"
    return { error: message }
  }
}

/**
 * Dispatch a Draft: resolve recipients at send time, create recipient rows,
 * flip to Sending, fire broadcast/queued. Zero recipients -> Completed.
 */
export async function dispatchBroadcastCampaign(id: string): Promise<CampaignActionResult> {
  try {
    const { dbUser } = await verifyCommunicationsAccess()
    const campaign = await prisma.broadcastCampaign.findUnique({ where: { id } })
    if (!campaign) return { error: "Campaign not found" }
    if (campaign.status !== "Draft") return { error: "Only Draft campaigns can be dispatched" }

    const recipients = await resolveRecipients(campaign.segment_type as SegmentType, campaign.segment_value)

    if (recipients.length === 0) {
      await prisma.broadcastCampaign.update({ where: { id }, data: { status: "Completed" } })
      await logAudit({ action: "BROADCAST_CAMPAIGN_DISPATCHED", entity: "BroadcastCampaign", entityId: id, beforeData: null, afterData: { subject: campaign.subject, segment_type: campaign.segment_type, segment_value: campaign.segment_value, recipient_count: 0, status: "Completed", body_hash: bodyHash(campaign.body_html), dispatched_by: dbUser.email } })
      return { success: true, campaignId: id, recipientCount: 0 }
    }

    await prisma.$transaction(async (tx) => {
      await tx.broadcastRecipient.createMany({ data: recipients.map(r => ({ campaign_id: id, user_id: r.id, email: r.email, status: "Pending" })) })
      await tx.broadcastCampaign.update({ where: { id }, data: { status: "Sending" } })
    }, { timeout: PRISMA_TRANSACTION_TIMEOUT, maxWait: 10000 })

    try {
      await inngest.send({ name: "broadcast/queued", data: { campaignId: id } })
    } catch (err) {
      console.error("Inngest broadcast/queued send failed (will be picked up by sweep):", err)
    }

    await logAudit({ action: "BROADCAST_CAMPAIGN_DISPATCHED", entity: "BroadcastCampaign", entityId: id, beforeData: null, afterData: { subject: campaign.subject, segment_type: campaign.segment_type, segment_value: campaign.segment_value, recipient_count: recipients.length, status: "Sending", body_hash: bodyHash(campaign.body_html), dispatched_by: dbUser.email } })
    return { success: true, campaignId: id, recipientCount: recipients.length }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to dispatch campaign"
    return { error: message }
  }
}


/**
 * Send a test copy to the signed-in user. No recipient rows are created.
 */
export async function sendTestBroadcast(id: string): Promise<CampaignActionResult> {
  try {
    const { dbUser } = await verifyCommunicationsAccess()
    const campaign = await prisma.broadcastCampaign.findUnique({ where: { id } })
    if (!campaign) return { error: "Campaign not found" }

    const salutation = buildSalutation({ title: null, first_name: dbUser.first_name ?? null, role: dbUser.role })
    const html = interpolateSalutation(campaign.body_html, salutation)

    await getPostmarkClient().sendEmail({
      From: getBroadcastFromEmail(),
      To: dbUser.email,
      ReplyTo: campaign.reply_to || getBroadcastReplyTo(),
      Subject: "[TEST] " + campaign.subject,
      HtmlBody: html,
      MessageStream: "broadcast",
    })

    await logAudit({ action: "BROADCAST_TEST_SENT", entity: "BroadcastCampaign", entityId: id, beforeData: null, afterData: { to: dbUser.email, subject: campaign.subject } })
    return { success: true, campaignId: id }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to send test email"
    return { error: message }
  }
}

export type AudiencePreview = {
  eligible: number
  excludedOptOut: number
  samples: { email: string; name: string; salutation: string }[]
}

/**
 * Preview a segment before dispatch: eligible count, excluded-by-opt-out
 * count, and the first 3 sample recipients with built salutations.
 */
export async function previewAudience(segmentType: SegmentType, segmentValue: string | null): Promise<AudiencePreview | { error: string }> {
  try {
    await verifyCommunicationsAccess()
    const users = await resolveSegmentUsers(segmentType, segmentValue)
    const optOuts = await prisma.emailOptOut.findMany({ select: { email: true } })
    const optOutSet = new Set(optOuts.map(o => o.email))
    const eligible = users.filter(u => !optOutSet.has(u.email))
    const samples = eligible.slice(0, 3).map(u => ({
      email: u.email,
      name: [u.title, u.first_name, u.last_name].filter(Boolean).join(" ") || u.email,
      salutation: buildSalutation(u),
    }))
    return { eligible: eligible.length, excludedOptOut: users.length - eligible.length, samples }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to preview audience"
    return { error: message }
  }
}

/** Delete a Draft (never a dispatched campaign). */
export async function deleteBroadcastDraft(id: string): Promise<CampaignActionResult> {
  try {
    await verifyCommunicationsAccess()
    const campaign = await prisma.broadcastCampaign.findUnique({ where: { id } })
    if (!campaign) return { error: "Campaign not found" }
    if (campaign.status !== "Draft") return { error: "Only Draft campaigns can be deleted" }

    await prisma.broadcastCampaign.delete({ where: { id } })
    await logAudit({ action: "BROADCAST_CAMPAIGN_DELETED", entity: "BroadcastCampaign", entityId: id, beforeData: { subject: campaign.subject }, afterData: null })
    return { success: true, campaignId: id }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete draft"
    return { error: message }
  }
}


export type CampaignRecipientRow = {
  id: string
  email: string
  status: string
  error_message: string | null
  sent_at: string | null
}

export type CampaignDetail = {
  id: string
  subject: string
  body_html: string
  segment_type: string
  segment_value: string | null
  segment_label: string
  status: string
  created_by: string
  created_at: string
  sent_at: string | null
  scheduled_at: string | null
  funnel: { pending: number; sending: number; sent: number; delivered: number; bounced: number; failed: number }
  recipients: CampaignRecipientRow[]
}

/** Campaign detail: fields + funnel counts + per-recipient rows. */
export async function getCampaignById(id: string): Promise<CampaignDetail | { error: string }> {
  try {
    await verifyCommunicationsAccess()
    const campaign = await prisma.broadcastCampaign.findUnique({ where: { id } })
    if (!campaign) return { error: "Campaign not found" }

    const [recipients, grouped, region, pastorate] = await Promise.all([
      prisma.broadcastRecipient.findMany({ where: { campaign_id: id }, orderBy: { email: "asc" }, select: { id: true, email: true, status: true, error_message: true, sent_at: true } }),
      prisma.broadcastRecipient.groupBy({ by: ["status"], where: { campaign_id: id }, _count: { _all: true } }),
      campaign.segment_type === "REGION" && campaign.segment_value ? prisma.region.findUnique({ where: { id: campaign.segment_value }, select: { name: true } }) : Promise.resolve(null),
      campaign.segment_type === "PASTORATE" && campaign.segment_value ? prisma.pastorate.findUnique({ where: { id: campaign.segment_value }, select: { name: true } }) : Promise.resolve(null),
    ])

    const counts: Record<string, number> = {}
    for (const g of grouped) counts[g.status] = g._count._all

    const STATIC_LABELS: Record<string, string> = { ALL_PASTORS: "All Pastors", ALL_TREASURERS: "All Treasurers" }
    let segment_label: string
    if (campaign.segment_type === "REGION") segment_label = "Region: " + (region?.name ?? "Unknown")
    else if (campaign.segment_type === "PASTORATE") segment_label = "Pastorate: " + (pastorate?.name ?? "Unknown")
    else segment_label = STATIC_LABELS[campaign.segment_type] ?? campaign.segment_type

    const lastSent = recipients.reduce<string | null>((max, r) => {
      if (!r.sent_at) return max
      const iso = r.sent_at.toISOString()
      return !max || iso > max ? iso : max
    }, null)

    return {
      id: campaign.id,
      subject: campaign.subject,
      body_html: campaign.body_html,
      segment_type: campaign.segment_type,
      segment_value: campaign.segment_value,
      segment_label,
      status: campaign.status,
      created_by: campaign.created_by,
      created_at: campaign.created_at.toISOString(),
      sent_at: lastSent,
      scheduled_at: campaign.scheduled_at ? campaign.scheduled_at.toISOString() : null,
      funnel: {
        pending: counts.Pending ?? 0,
        sending: counts.Sending ?? 0,
        sent: counts.Sent ?? 0,
        delivered: counts.Delivered ?? 0,
        bounced: counts.Bounced ?? 0,
        failed: counts.Failed ?? 0,
      },
      recipients: recipients.map(r => ({ id: r.id, email: r.email, status: r.status, error_message: r.error_message, sent_at: r.sent_at ? r.sent_at.toISOString() : null })),
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch campaign"
    return { error: message }
  }
}

/** Cancel an in-flight campaign. Batch re-checks status before each send. */
export async function cancelBroadcastCampaign(id: string): Promise<CampaignActionResult> {
  try {
    await verifyCommunicationsAccess()
    const campaign = await prisma.broadcastCampaign.findUnique({ where: { id } })
    if (!campaign) return { error: "Campaign not found" }
    if (campaign.status !== "Sending" && campaign.status !== "Scheduled") return { error: "Only Sending or Scheduled campaigns can be cancelled" }
    await prisma.broadcastCampaign.update({ where: { id }, data: { status: "Cancelled" } })
    await logAudit({ action: "BROADCAST_CAMPAIGN_CANCELLED", entity: "BroadcastCampaign", entityId: id, beforeData: { status: campaign.status }, afterData: { status: "Cancelled" } })
    return { success: true, campaignId: id }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to cancel campaign"
    return { error: message }
  }
}


export async function getCampaigns(): Promise<CampaignRow[]> {
  try {
    await verifyCommunicationsAccess()

    const campaigns = await prisma.broadcastCampaign.findMany({
      orderBy: { created_at: "desc" },
      include: { _count: { select: { recipients: true } } },
    })

    const regionIds = campaigns.filter(c => c.segment_type === "REGION" && c.segment_value).map(c => c.segment_value as string)
    const pastorateIds = campaigns.filter(c => c.segment_type === "PASTORATE" && c.segment_value).map(c => c.segment_value as string)

    const [regions, pastorates, sentStats] = await Promise.all([
      regionIds.length ? prisma.region.findMany({ where: { id: { in: regionIds } }, select: { id: true, name: true } }) : Promise.resolve([] as { id: string; name: string }[]),
      pastorateIds.length ? prisma.pastorate.findMany({ where: { id: { in: pastorateIds } }, select: { id: true, name: true } }) : Promise.resolve([] as { id: string; name: string }[]),
      prisma.broadcastRecipient.groupBy({ by: ["campaign_id"], where: { sent_at: { not: null } }, _max: { sent_at: true } }),
    ])

    const regionMap = new Map(regions.map(r => [r.id, r.name]))
    const pastorateMap = new Map(pastorates.map(p => [p.id, p.name]))
    const sentAtMap = new Map(sentStats.map(s => [s.campaign_id, s._max.sent_at]))

    const STATIC_LABELS: Record<string, string> = { ALL_PASTORS: "All Pastors", ALL_TREASURERS: "All Treasurers" }

    return campaigns.map(c => {
      let segment_label: string
      if (c.segment_type === "REGION" && c.segment_value) segment_label = "Region: " + (regionMap.get(c.segment_value) ?? "Unknown")
      else if (c.segment_type === "PASTORATE" && c.segment_value) segment_label = "Pastorate: " + (pastorateMap.get(c.segment_value) ?? "Unknown")
      else segment_label = STATIC_LABELS[c.segment_type] ?? c.segment_type

      return {
        id: c.id,
        subject: c.subject,
        segment_type: c.segment_type,
        segment_label,
        status: c.status,
        recipient_count: c._count.recipients,
        sent_at: sentAtMap.get(c.id)?.toISOString() ?? null,
        created_by: c.created_by,
        created_at: c.created_at.toISOString(),
      }
    })
  } catch (error) {
    console.error("Failed to fetch campaigns:", error)
    return []
  }
}


/**
 * Schedule a Draft campaign for future dispatch (Unit 27D, Part B).
 *
 * Draft-only. Lead-time validated against BROADCAST_SCHEDULE_MIN_LEAD_MINUTES
 * so a schedule cannot be set in the past or immediately. The sweep
 * (lib/inngest/functions.ts) flips Scheduled -> Sending when scheduled_at <= now.
 */
export async function scheduleBroadcastCampaign(id: string, scheduledAtISO: string): Promise<CampaignActionResult> {
  try {
    await verifyCommunicationsAccess()
    const campaign = await prisma.broadcastCampaign.findUnique({ where: { id } })
    if (!campaign) return { error: "Campaign not found" }
    if (campaign.status !== "Draft") return { error: "Only Draft campaigns can be scheduled" }

    const scheduledAt = new Date(scheduledAtISO)
    if (Number.isNaN(scheduledAt.getTime())) return { error: "Invalid schedule time" }

    const minLeadMs = BROADCAST_SCHEDULE_MIN_LEAD_MINUTES * 60 * 1000
    if (scheduledAt.getTime() < Date.now() + minLeadMs) {
      return { error: "Scheduled time must be at least " + BROADCAST_SCHEDULE_MIN_LEAD_MINUTES + " minutes in the future" }
    }

    await prisma.broadcastCampaign.update({ where: { id }, data: { status: "Scheduled", scheduled_at: scheduledAt } })
    await logAudit({ action: "BROADCAST_CAMPAIGN_SCHEDULED", entity: "BroadcastCampaign", entityId: id, beforeData: { status: campaign.status }, afterData: { status: "Scheduled", scheduled_at: scheduledAt.toISOString(), subject: campaign.subject, segment_type: campaign.segment_type, segment_value: campaign.segment_value } })
    return { success: true, campaignId: id }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to schedule campaign"
    return { error: message }
  }
}

/**
 * Unschedule a Scheduled campaign: back to Draft, scheduled_at cleared.
 * The unlock path — Drafts are editable again after unscheduling.
 */
export async function unscheduleBroadcastCampaign(id: string): Promise<CampaignActionResult> {
  try {
    await verifyCommunicationsAccess()
    const campaign = await prisma.broadcastCampaign.findUnique({ where: { id } })
    if (!campaign) return { error: "Campaign not found" }
    if (campaign.status !== "Scheduled") return { error: "Only Scheduled campaigns can be unscheduled" }

    await prisma.broadcastCampaign.update({ where: { id }, data: { status: "Draft", scheduled_at: null } })
    await logAudit({ action: "BROADCAST_CAMPAIGN_UNSCHEDULED", entity: "BroadcastCampaign", entityId: id, beforeData: { status: campaign.status, scheduled_at: campaign.scheduled_at?.toISOString() ?? null }, afterData: { status: "Draft", scheduled_at: null } })
    return { success: true, campaignId: id }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to unschedule campaign"
    return { error: message }
  }
}

/**
 * Retry all Failed recipients on a campaign (Unit 27D, Part B).
 *
 * Resets Failed -> Pending with retry_count 0, flips the campaign back to
 * Sending, fires broadcast/queued. Sent / Bounced / Delivered rows are
 * untouched. Refuses on Draft / Scheduled / Cancelled — only dispatched
 * campaigns (Sending, Completed) have retryable history.
 */
export async function retryFailedRecipients(id: string): Promise<CampaignActionResult> {
  try {
    await verifyCommunicationsAccess()
    const campaign = await prisma.broadcastCampaign.findUnique({ where: { id } })
    if (!campaign) return { error: "Campaign not found" }
    if (campaign.status === "Draft" || campaign.status === "Scheduled" || campaign.status === "Cancelled") {
      return { error: "Only dispatched campaigns can retry failed recipients" }
    }

    const failedCount = await prisma.broadcastRecipient.count({ where: { campaign_id: id, status: "Failed" } })
    if (failedCount === 0) return { error: "No failed recipients to retry" }

    await prisma.$transaction(async (tx) => {
      await tx.broadcastRecipient.updateMany({ where: { campaign_id: id, status: "Failed" }, data: { status: "Pending", retry_count: 0, error_message: null, claimed_at: null } })
      await tx.broadcastCampaign.update({ where: { id }, data: { status: "Sending" } })
    }, { timeout: PRISMA_TRANSACTION_TIMEOUT, maxWait: 10000 })

    try {
      await inngest.send({ name: "broadcast/queued", data: { campaignId: id } })
    } catch (err) {
      console.error("Inngest broadcast/queued send failed (will be picked up by sweep):", err)
    }

    await logAudit({ action: "BROADCAST_RECIPIENTS_RETRIED", entity: "BroadcastCampaign", entityId: id, beforeData: { status: campaign.status, failed_count: failedCount }, afterData: { status: "Sending", reset_count: failedCount } })
    return { success: true, campaignId: id, recipientCount: failedCount }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to retry recipients"
    return { error: message }
  }
}

// ─── Template library (Unit 27D, Part B) ──────────────────────────────────────

export type BroadcastTemplateRow = {
  id: string
  name: string
  subject: string
  body_html: string
  updated_at: string
}

/**
 * List templates owned by the current user. Templates are per-creator
 * (schema @@unique([name, created_by])), so the where is scoped to
 * dbUser.email.
 */
export async function listBroadcastTemplates(): Promise<BroadcastTemplateRow[]> {
  try {
    const { dbUser } = await verifyCommunicationsAccess()
    const rows = await prisma.broadcastTemplate.findMany({
      where: { created_by: dbUser.email },
      orderBy: { updated_at: "desc" },
      select: { id: true, name: true, subject: true, body_html: true, updated_at: true },
    })
    return rows.map(r => ({
      id: r.id,
      name: r.name,
      subject: r.subject,
      body_html: r.body_html,
      updated_at: r.updated_at.toISOString(),
    }))
  } catch (error) {
    console.error("listBroadcastTemplates failed:", error)
    return []
  }
}

/**
 * Save a new template from the composer. Subject/body are the composer "s
 * current values (subject/body_html form fields). Body is sanitized server-side.
 */
export async function saveBroadcastTemplate(formData: FormData): Promise<{ success: true; templateId: string } | { error: string }> {
  try {
    const { dbUser } = await verifyCommunicationsAccess()
    const name = String(formData.get("name") ?? "").trim()
    const subject = String(formData.get("subject") ?? "").trim()
    const bodyHtml = String(formData.get("body_html") ?? "").trim()
    if (!name) return { error: "Template name is required" }
    if (name.length > 200) return { error: "Template name is too long (max 200 chars)" }
    if (!subject) return { error: "Subject is required" }
    if (!bodyHtml) return { error: "Message body is required" }

    const sanitized = sanitizeBroadcastHtml(bodyHtml)
    const existing = await prisma.broadcastTemplate.findUnique({ where: { name_created_by: { name, created_by: dbUser.email } } })
    if (existing) return { error: "You already have a template with that name" }

    const row = await prisma.broadcastTemplate.create({
      data: { name, subject, body_html: sanitized, created_by: dbUser.email },
    })
    await logAudit({ action: "BROADCAST_TEMPLATE_CREATED", entity: "BroadcastTemplate", entityId: row.id, beforeData: null, afterData: { name, subject } })
    return { success: true, templateId: row.id }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save template"
    return { error: message }
  }
}

/**
 * Update an existing template (owner only — scoped by created_by).
 */
export async function updateBroadcastTemplate(id: string, formData: FormData): Promise<{ success: true; templateId: string } | { error: string }> {
  try {
    const { dbUser } = await verifyCommunicationsAccess()
    const existing = await prisma.broadcastTemplate.findUnique({ where: { id } })
    if (!existing) return { error: "Template not found" }
    if (existing.created_by !== dbUser.email) return { error: "You can only edit your own templates" }

    const name = String(formData.get("name") ?? existing.name).trim()
    const subject = String(formData.get("subject") ?? existing.subject).trim()
    const bodyHtml = String(formData.get("body_html") ?? existing.body_html).trim()
    if (!name) return { error: "Template name is required" }
    if (name.length > 200) return { error: "Template name is too long (max 200 chars)" }
    if (!subject) return { error: "Subject is required" }
    if (!bodyHtml) return { error: "Message body is required" }

    if (name !== existing.name) {
      const clash = await prisma.broadcastTemplate.findUnique({ where: { name_created_by: { name, created_by: dbUser.email } } })
      if (clash) return { error: "You already have a template with that name" }
    }

    const sanitized = sanitizeBroadcastHtml(bodyHtml)
    const updated = await prisma.broadcastTemplate.update({
      where: { id },
      data: { name, subject, body_html: sanitized },
    })
    await logAudit({ action: "BROADCAST_TEMPLATE_UPDATED", entity: "BroadcastTemplate", entityId: id, beforeData: { name: existing.name, subject: existing.subject }, afterData: { name: updated.name, subject: updated.subject } })
    return { success: true, templateId: id }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update template"
    return { error: message }
  }
}

/**
 * Delete a template (owner only). BroadcastCampaign.template_id uses
 * onDelete: SetNull, so deleting a template never touches any campaign.
 */
export async function deleteBroadcastTemplate(id: string): Promise<{ success: true } | { error: string }> {
  try {
    const { dbUser } = await verifyCommunicationsAccess()
    const existing = await prisma.broadcastTemplate.findUnique({ where: { id } })
    if (!existing) return { error: "Template not found" }
    if (existing.created_by !== dbUser.email) return { error: "You can only delete your own templates" }

    await prisma.broadcastTemplate.delete({ where: { id } })
    await logAudit({ action: "BROADCAST_TEMPLATE_DELETED", entity: "BroadcastTemplate", entityId: id, beforeData: { name: existing.name, subject: existing.subject }, afterData: null })
    return { success: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete template"
    return { error: message }
  }
}


// ─── Attachments (Unit 27D, Part B) ──────────────────────────────────────────

export type BroadcastAttachmentMeta = {
  storage_path: string
  filename: string
  content_type: string
  size: number
  cid: string | null
}

const ATTACHMENT_PATH_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/

function readAttachments(json: unknown): BroadcastAttachmentMeta[] {
  if (!Array.isArray(json)) return []
  return json as unknown as BroadcastAttachmentMeta[]
}

/**
 * Upload an attachment to a Draft campaign (private Supabase bucket).
 * Enforces MIME / per-file size / count / total size server-side via
 * BROADCAST_ATTACHMENT_* constants. Metadata is appended to the campaign's
 * `attachments` JSON inside a $transaction; the storage object is removed
 * again if the transaction fails.
 *
 * Image types (png/jpeg) receive a generated cid — used by the inline-image
 * editor button (`<img src="cid:…">`). PDFs get cid: null.
 */
export async function uploadBroadcastAttachment(
  campaignId: string,
  formData: FormData
): Promise<{ success: true; attachment: BroadcastAttachmentMeta } | { error: string }> {
  try {
    await verifyCommunicationsAccess()
    const campaign = await prisma.broadcastCampaign.findUnique({ where: { id: campaignId } })
    if (!campaign) return { error: "Campaign not found" }
    if (campaign.status !== "Draft") return { error: "Attachments can only be added to Draft campaigns" }

    const file = formData.get("file")
    if (!(file instanceof File)) return { error: "No file provided" }
    if (file.size === 0) return { error: "File is empty" }
    if (!BROADCAST_ATTACHMENT_ALLOWED_MIME.includes(file.type)) {
      return { error: "Unsupported file type. Allowed: PDF, PNG, JPEG." }
    }
    const maxMb = Math.round(BROADCAST_ATTACHMENT_MAX_BYTES / (1024 * 1024))
    const totalMb = Math.round(BROADCAST_ATTACHMENT_TOTAL_MAX_BYTES / (1024 * 1024))
    if (file.size > BROADCAST_ATTACHMENT_MAX_BYTES) {
      return { error: "File exceeds the " + maxMb + " MB limit" }
    }

    const existing = readAttachments(campaign.attachments)
    if (existing.length >= BROADCAST_ATTACHMENT_MAX_COUNT) {
      return { error: "Maximum " + BROADCAST_ATTACHMENT_MAX_COUNT + " attachments per campaign" }
    }
    const existingTotal = existing.reduce((sum, a) => sum + a.size, 0)
    if (existingTotal + file.size > BROADCAST_ATTACHMENT_TOTAL_MAX_BYTES) {
      return { error: "Total attachment size would exceed " + totalMb + " MB" }
    }

    const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120)
    const storagePath = campaignId + "/" + crypto.randomUUID() + "-" + safeName
    const isImage = file.type === "image/png" || file.type === "image/jpeg"
    const meta: BroadcastAttachmentMeta = {
      storage_path: storagePath,
      filename: file.name,
      content_type: file.type,
      size: file.size,
      cid: isImage ? crypto.randomUUID() : null,
    }

    const bytes = Buffer.from(await file.arrayBuffer())
    await uploadObject(storagePath, bytes, file.type)

    try {
      await prisma.$transaction(async (tx) => {
        const fresh = await tx.broadcastCampaign.findUnique({ where: { id: campaignId } })
        if (!fresh) throw new Error("Campaign not found")
        if (fresh.status !== "Draft") throw new Error("Campaign is no longer a Draft")
        const current = readAttachments(fresh.attachments)
        if (current.length >= BROADCAST_ATTACHMENT_MAX_COUNT) {
          throw new Error("Maximum " + BROADCAST_ATTACHMENT_MAX_COUNT + " attachments per campaign")
        }
        const sum = current.reduce((s, a) => s + a.size, 0)
        if (sum + file.size > BROADCAST_ATTACHMENT_TOTAL_MAX_BYTES) {
          throw new Error("Total attachment size would exceed " + totalMb + " MB")
        }
        await tx.broadcastCampaign.update({
          where: { id: campaignId },
          data: { attachments: [...current, meta] },
        })
      }, { timeout: PRISMA_TRANSACTION_TIMEOUT, maxWait: 10000 })
    } catch (err) {
      await removeObject(storagePath).catch(() => {})
      throw err
    }

    return { success: true, attachment: meta }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to upload attachment"
    return { error: message }
  }
}

/** Remove an attachment from a Draft campaign: storage object + metadata. */
export async function removeBroadcastAttachment(
  campaignId: string,
  storagePath: string
): Promise<CampaignActionResult> {
  try {
    await verifyCommunicationsAccess()
    const campaign = await prisma.broadcastCampaign.findUnique({ where: { id: campaignId } })
    if (!campaign) return { error: "Campaign not found" }
    if (campaign.status !== "Draft") return { error: "Attachments can only be removed from Draft campaigns" }
    if (!ATTACHMENT_PATH_RE.test(storagePath)) return { error: "Invalid attachment path" }

    const current = readAttachments(campaign.attachments)
    if (!current.some((a) => a.storage_path === storagePath)) return { error: "Attachment not found" }

    await removeObject(storagePath).catch((err) => {
      console.error("removeBroadcastAttachment: storage remove failed:", err)
    })

    const remaining = current.filter((a) => a.storage_path !== storagePath)
    await prisma.broadcastCampaign.update({
      where: { id: campaignId },
      data: { attachments: remaining },
    })

    return { success: true, campaignId }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to remove attachment"
    return { error: message }
  }
}

/** Short-lived signed URL for composer preview of an inline image. */
export async function getAttachmentSignedUrl(
  storagePath: string
): Promise<{ url: string } | { error: string }> {
  try {
    await verifyCommunicationsAccess()
    if (!ATTACHMENT_PATH_RE.test(storagePath)) return { error: "Invalid attachment path" }
    const url = await createSignedUrl(storagePath)
    return { url }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to sign attachment URL"
    return { error: message }
  }
}