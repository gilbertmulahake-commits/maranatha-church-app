# Unit 27D: Communications UX Upgrade — Enterprise Broadcast

## Goal

Transform the broadcast email unit (27B.2) into an enterprise-grade communications system: a full-page rich-text composer with merge-field insertion, rendered preview, and test send; audience preview with opt-out visibility before dispatch; recipient-facing one-click unsubscribe (RFC 8058) with `List-Unsubscribe` headers; draft / send-now / schedule / cancel lifecycle; claim-based reliable dispatch that fixes the sweep double-send race (Issue 5); a campaign detail page with per-recipient status (incl. confirmed Delivery), retry, and export; a template library; and attachment + inline-image support stored privately in Supabase Storage. **Part A ships with zero migrations; Part B ships one migration** (`add_broadcast_enterprise_fields`).

## Design

### Scope split and implementation discipline
- One spec, two parts. **Part A** = authoring, consent, dispatch control (zero migrations). **Part B** = reliability, scheduling, attachments (one migration).
- `ai-workflow-rules.md` forbids combining UI and database changes in a single implementation step. Commit Part A (one or more commits) then Part B, each passing the full gate. Migration count 17 → 18.
- Page-count expectation: current 37/37 → **Part A 41/41** (+ `/dashboard/communications/new`, `/dashboard/communications/[id]`, `/dashboard/communications/[id]/edit`, `/api/unsubscribe`); **Part B 41/41** (no new routes; signed attachment URLs via a server action).

### What enterprise grade means here (six pillars)

| Pillar | Before (27B.2) | After (27D) |
|---|---|---|
| 1. Authoring and preview | Raw HTML textarea, 600px dialog, static salutation help text | Full-page TipTap composer, merge-field insert button, rendered preview (sandboxed iframe) with a real sample salutation, test send to self, server-side sanitize allowlist |
| 2. Audience and consent | 4 hardcoded segments, count only after send, no opt-out visibility | Audience preview before send: eligible count, excluded-by-opt-out count, sample salutations; **unsubscribe link in every email** + `List-Unsubscribe` / `List-Unsubscribe-Post` (RFC 8058) headers; tokenized public unsubscribe route writing `EmailOptOut` (`Unsubscribed`) |
| 3. Dispatch control | Create and Send = immediate, irreversible, no draft, no test | **Draft** (nothing sends until you say so), send now, **schedule** (Part B), **cancel in-flight**, test send, per-stream From, Reply-To, confirmation for large audiences |
| 4. Delivery reliability | Issue 5: sweep can double-send; no retry; no claim | **Claim-on-update** (`Pending → Sending` with `claimed_at`, `retry_count`), stale-claim recovery, **retry transient failures only**, permanent-failure taxonomy, campaign-level completion |
| 5. Observability and audit | Campaign row + derived `sent_at`; one audit event at creation | Campaign detail page (per-recipient status, error, sent time, filter, export), delivery funnel counts, audit on every state transition (`BROADCAST_CAMPAIGN_CREATED`, `BROADCAST_CAMPAIGN_UPDATED`, `BROADCAST_CAMPAIGN_DISPATCHED`, `BROADCAST_CAMPAIGN_SCHEDULED`, `BROADCAST_CAMPAIGN_CANCELLED`, `BROADCAST_CAMPAIGN_DELETED`, `BROADCAST_TEST_SENT`) |
| 6. Safety and compliance | User HTML stored verbatim; attachments unbounded (none today) | Server-side HTML sanitize allowlist on save, attachment MIME/size/count caps, private storage bucket fetched server-side into Postmark, immutable-once-dispatched content |

### Status machine (no Prisma enum — String precedent from 27B.2)

`BroadcastCampaign.status` values:
- `Draft` — being composed; **no recipient rows**; editable; deletable; recipients resolved at dispatch time (so opt-outs between draft and send are respected).
- `Scheduled` — Part B. Validated draft with `scheduled_at` in the future; immutable except cancel or unschedule.
- `Sending` — dispatched; subject/body immutable; batches in flight.
- `Completed` — all recipients terminal (Sent / Failed / Bounced). Zero-recipient dispatch goes straight to Completed (27B.2 precedent).
- `Failed` — dispatch could not start (reserved; dispatch errors return `{ error }` and leave the campaign Draft).
- `Cancelled` — operator cancelled; remaining Pending rows are never sent.

Transitions: `Draft → Sending` (send now) | `Draft → Scheduled` (Part B) | Draft deleted; `Scheduled → Sending` (time due) | `Scheduled → Cancelled` | `Scheduled → Draft` (unschedule, Part B); `Sending → Completed` | `Sending → Cancelled`.

**Editable only in Draft.** Once Scheduled or Sending, subject/body/segment are frozen server-side (actions reject) and in the UI. Unschedule (Part B) is the unlock path.

`BroadcastRecipient.status` values: `Pending | Sending | Sent | Bounced | Failed` (`Sending` starts being used in Part B).

**Delivery confirmation (Part A):** `Sent` means Postmark accepted the message. The Postmark `Delivery` webhook event flips `Sent → Delivered` (from `Sent` only; idempotent via `status = Sent`-only matching, same pattern as the existing bounce handling). The detail page funnel shows Delivered so "delivered vs not" is answered truthfully.


### Routes and navigation
- `/dashboard/communications` — campaign history (existing). Changes: the New Campaign button navigates to `/dashboard/communications/new` (the dialog is removed); the subject links to the detail page; Draft rows expose Edit + Delete; status badges add Draft, Scheduled, Cancelled.
- `/dashboard/communications/new` — full-page composer (Server Component gate + `await connection()` + `<ComposerClient>` island).
- `/dashboard/communications/[id]` — campaign detail: header, funnel counts, actions, per-recipient table (filter by status, search by email, export). Visible in Part A.
- `/dashboard/communications/[id]/edit` — edit a Draft in the same composer component (redirects to detail if not Draft).
- `/api/unsubscribe` — public GET (confirm page) + POST (RFC 8058 one-click) → `EmailOptOut` (`Unsubscribed`). Must be added to the public paths in `proxy.ts`.
- All mutations stay in `lib/actions/communication-actions.ts` and are gated by `verifyCommunicationsAccess()`.

### Composer UX (Part A)
- Two-column layout at ` @[1100px]` inside a ` @container`: left = editor card (Subject; Segment Type + Region/Pastorate selects with explicit `<SelectValue>` children; read-only From showing the broadcast stream sender; TipTap editor with toolbar: Bold, Italic, Underline, H2, H3, Bullet list, Numbered list, Blockquote, Link, Undo, Redo, **Insert {{salutation}}**; character counter). Right = Preview card (sandboxed `<iframe srcDoc>` — `sandbox=""` — with a Preview-as select over the first 3 eligible recipients + a generic sample; merge fields replaced with that sample's real salutation) and Audience card (eligible count, excluded-by-opt-out count).
- Actions: **Save draft** (explicit; toast), **Send test** (to the signed-in user's email; `[TEST]` subject prefix; no recipient rows; audit `BROADCAST_TEST_SENT`), **Send now** (typed confirmation — type `SEND` — when eligible > `BROADCAST_LARGE_AUDIENCE_CONFIRM`), **Schedule** (Part B).
- `body_html` is stored as sanitized HTML. Save/update is a server action `saveBroadcastDraft(id?, formData)`; creates a `Draft` or updates an existing `Draft` only.
- The 27B.2 dialog's Create & Send immediate path is replaced — dispatch is now an explicit action `dispatchBroadcastCampaign(id)`.

### Audience preview
- Server action `previewAudience(segmentType, segmentValue)` → `{ eligible, excludedOptOut, samples: [{ email, name, salutation }] }`.
- Extract two shared modules: `lib/email/segment.ts` (`resolveSegmentUsers(segmentType, segmentValue)` — the single recipient-resolution implementation, replacing the local helper in `communication-actions.ts`) and `lib/email/salutation.ts` (`buildSalutation(user)` — moved from `lib/inngest/functions.ts`, single source for Inngest dispatch, preview, and test send).

### Unsubscribe (Part A — RFC 8058)
- `lib/email/unsubscribe-token.ts`: `signUnsubscribeToken(campaignId, email)` / `verifyUnsubscribeToken(campaignId, email, token)` — HMAC-SHA256 hex over `${campaignId}:${email}` with `BROADCAST_UNSUBSCRIBE_SECRET` (new env, **fail-closed**: missing secret fails dispatch with `{ error }`, consistent with 27E decision 8); timing-safe compare.
- URL: `${APP_URL}/api/unsubscribe?c=<campaignId>&e=<urlencoded email>&t=<token>` (use the existing app-URL env; add to `.env.example` if missing).
- Every broadcast email gets (a) `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers and (b) a visible HTML footer link with the same URL — appended by the dispatch worker, never authored by the user.
- `GET /api/unsubscribe`: verify → minimal confirm page (POST form button); invalid token → 400. `POST`: verify → `emailOptOut.upsert({ where: { email }, create: { email, reason: Unsubscribed }, update: {} })` → 200. No `logAudit` (no authenticated actor; the `EmailOptOut` row is the durable record).

### Sanitize allowlist (Part A)
- `lib/email/sanitize.ts` → `sanitizeBroadcastHtml(html)` using `sanitize-html`: tags `p br strong b em i u s a ul ol li h2 h3 blockquote hr span div img`; attrs: `a[href,title,target,rel]`, `img[src,alt,width,height,cid]`; schemes `http, https, mailto` (Part B adds `cid:` for `img[src]`). The literal `{{salutation}}` is plain text and survives; the salutation value is HTML-escaped at interpolation (existing behaviour). Applied on save; never re-authored at dispatch.

### Part B design — reliability, scheduling, attachments
- **Migration `add_broadcast_enterprise_fields`:** `BroadcastCampaign` += `scheduled_at DateTime?`, `reply_to String?`, `attachments Json?`, `sent_at DateTime?`, `updated_at DateTime @updatedAt`; `status` default becomes `Draft`. `BroadcastRecipient` += `retry_count Int @default(0)`, `claimed_at DateTime?`, ``index([campaign_id, status])`. **New model** `BroadcastTemplate { id, name, subject, body_html, created_by, created_at, updated_at }`; `BroadcastCampaign.template_id String?` (FK `onDelete: SetNull`).
- **New constants (`lib/constants.ts`):** `BROADCAST_MAX_RETRIES = 3`, `BROADCAST_CLAIM_STALE_MINUTES = 10`, `BROADCAST_LARGE_AUDIENCE_CONFIRM = 100`, `BROADCAST_SCHEDULE_MIN_LEAD_MINUTES = 5`, `BROADCAST_ATTACHMENT_MAX_BYTES = 5242880`, `BROADCAST_ATTACHMENT_MAX_COUNT = 5`, `BROADCAST_ATTACHMENT_TOTAL_MAX_BYTES = 15728640`, `BROADCAST_ATTACHMENT_ALLOWED_MIME = [application/pdf, image/png, image/jpeg]`.
- **Claim-based dispatch (fixes Issue 5):** `processBroadcastCampaign` claims `Pending → Sending` with `claimed_at = now()` via `updateMany` (where campaign status is `Sending`), loads only claimed rows, slices 100 per batch. Transient failures (5xx / 429 / network) revert to `Pending` with `retry_count + 1` while `retry_count < BROADCAST_MAX_RETRIES`, else `Failed`; permanent (4xx non-429) → `Failed` with `error_message`. Campaign `Completed` + `sent_at` when no `Pending`/`Sending` rows remain.
- **Sweep rewrite (`sweepBroadcastCampaigns`):** (a) stale claims — `Sending` rows with `claimed_at < now − BROADCAST_CLAIM_STALE_MINUTES` revert to `Pending` (or `Failed` when retries exhausted) and re-fire `broadcast/queued`; the 27B.2 `campaign.created_at` age proxy is removed; (b) due schedules — `Scheduled` campaigns with `scheduled_at <= now` flip to `Sending` and fire `broadcast/queued`.
- **Actions:** `scheduleBroadcastCampaign(id, scheduledAt)`, `unscheduleBroadcastCampaign(id)`, `cancelBroadcastCampaign(id)` (Sending/Scheduled → Cancelled; batch re-checks campaign status before each send), `retryFailedRecipients(id)` (reset `Failed` → `Pending`, `retry_count 0`, campaign → `Sending`, fire queued), `deleteBroadcastDraft(id)` (Draft only), `saveBroadcastDraft` accepts `reply_to` (validated email, optional). Every transition audited.
- **Attachments:** private Supabase Storage bucket `broadcast-attachments`; path `{campaignId}/{uuid}-{filename}`. `uploadBroadcastAttachment(campaignId, formData)` (validate MIME/size/count/total server-side; append metadata `{ storage_path, filename, content_type, size, cid? }` to `attachments` inside a `$transaction`), `removeBroadcastAttachment(campaignId, storagePath)`, `getAttachmentSignedUrl(storagePath)` (short-lived signed URL for preview). Dispatch worker downloads each object server-side and sends Postmark `Attachments: [{ Name, Content (base64), ContentType, ContentID? }]`. Inline images: editor image button uploads and inserts `cid:{id}` — preview renders via signed URL.
- **Composer Part B:** Schedule datetime field (min lead `BROADCAST_SCHEDULE_MIN_LEAD_MINUTES`), Reply-To field, attachment list with upload/remove, inline image insert, Schedule and Unschedule/Cancel buttons on the detail page, Retry failed action with count.

### Audit events
- `BROADCAST_CAMPAIGN_CREATED` (existing) · `BROADCAST_CAMPAIGN_UPDATED` (draft save) · `BROADCAST_CAMPAIGN_DISPATCHED` (send now) · `BROADCAST_CAMPAIGN_SCHEDULED` · `BROADCAST_CAMPAIGN_UNSCHEDULED` · `BROADCAST_CAMPAIGN_CANCELLED` · `BROADCAST_CAMPAIGN_DELETED` · `BROADCAST_TEST_SENT` · `BROADCAST_RECIPIENTS_RETRIED` · `BROADCAST_TEMPLATE_CREATED` / `UPDATED` / `DELETED`. (The Postmark `Delivery` webhook is NOT audited — no authenticated actor; the `BroadcastRecipient.status = Delivered` row is the durable record, same precedent as bounce handling.) Post-commit per `architecture.md` § 8. Include `subject`, `segment_type`, `segment_value`, `recipient_count` and — for `DISPATCHED` — `body_hash` (sha256 of the sanitized body) as the forensic snapshot.

### Out of scope (explicit)
- Notification centre (undefined in the build plan — needs its own brief; delivery visibility is answered by the campaign detail page + confirmed Delivery status, not an inbox).
- Open/click tracking (Postmark stream settings + event ingestion → its own unit).
- Finance-Admin four-eyes for broadcasts (27B.2.1 — trigger not met).
- Bounce-rate auto-pause (product rule needing a client-agreed threshold; the detail page shows a deliverability warning banner only).
- No schema change in Part A. Part B is the only migration (18 total).

## Implementation

### Dependencies
- `@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/extension-link`, `@tiptap/extension-image`, `@tiptap/extension-placeholder`, `@tiptap/extension-underline` — rich-text composer (Part A). StarterKit covers Bold/Italic/H2/H3/lists/blockquote/hr/undo.
- `sanitize-html` + `@types/sanitize-html` — server-side HTML allowlist on save (Part A).
- No other packages. Part B uses existing dependencies (`@prisma/client`, Supabase Storage client already used by 23.6, Postmark client in `lib/email/postmark.ts`).

### Part A — authoring, consent, dispatch control (zero migrations)

#### A1. Shared email modules
- `lib/email/salutation.ts` — move `buildSalutation` from `lib/inngest/functions.ts`; export `buildSalutation(user: { title?: string | null; first_name?: string | null; last_name?: string | null; role?: string | null }): string`. Inngest imports it (remove the local copy).
- `lib/email/segment.ts` — move `resolveRecipients` from `communication-actions.ts`; export `resolveSegmentUsers(segmentType, segmentValue)` → all matching active users (before opt-out) and `resolveRecipients` → the filtered `{ id, email }[]` (keep `EmailOptOut` filter here, single source).
- `lib/email/unsubscribe-token.ts` — `signUnsubscribeToken` / `verifyUnsubscribeToken` / `buildUnsubscribeUrl(campaignId, email)`; `BROADCAST_UNSUBSCRIBE_SECRET` + `APP_URL` (or `NEXT_PUBLIC_APP_URL` — use whichever exists; document the env in `.env.example`).
- `lib/email/sanitize.ts` — `sanitizeBroadcastHtml` per the allowlist above.
- `lib/email/postmark.ts` — add `getBroadcastFromEmail()` (reads `POSTMARK_BROADCAST_FROM_EMAIL`, **fail-closed** like `getPostmarkFromEmail`) and `getBroadcastReplyTo()` (optional `POSTMARK_BROADCAST_REPLY_TO`; returns `undefined` when unset). `.env.example` gains both + `BROADCAST_UNSUBSCRIBE_SECRET`.

#### A2. Schema-free status + actions (`lib/actions/communication-actions.ts`)
- `saveBroadcastDraft(id: string | null, formData: FormData)` — Zod-validate subject/body_html/segment_type/segment_value; sanitize body; create `Draft` (no recipients) or update existing `Draft` only (reject if status ≠ Draft); audit `BROADCAST_CAMPAIGN_CREATED` / `UPDATED`.
- `dispatchBroadcastCampaign(id: string)` — campaign must be `Draft`; resolve recipients via `resolveSegmentUsers` (opt-out filter at dispatch time); zero recipients → mark `Completed` (27B.2 precedent); else `$transaction` create recipients + set `Sending`, fire `broadcast/queued`, audit `BROADCAST_CAMPAIGN_DISPATCHED` with `body_hash`.
- `sendTestBroadcast(id: string)` — send the sanitized body to the signed-in user's email via `sendEmail` (no recipient rows); `[TEST]` prefix; audit `BROADCAST_TEST_SENT`.
- `previewAudience(segmentType, segmentValue)` — returns counts + first 3 samples with built salutations.
- `deleteBroadcastDraft(id: string)` — Draft only; audit `BROADCAST_CAMPAIGN_DELETED`.
- `getCampaignById(id: string)` — detail payload: campaign fields, funnel counts (`groupBy` status), recipients list (`email, status, error_message, sent_at`), segment label.
- `cancelBroadcastCampaign(id: string)` — `Sending`/@ @Scheduled` → `Cancelled`; audit. (Part A handles Sending only; Part B adds Scheduled.)
- `getCampaigns()` — extend `CampaignRow` with `status` values Draft/Scheduled/Cancelled; keep existing shape.


#### A3. Composer, detail, and routes (Part A)
- `components/communications/composer.tsx` (`'use client'`) — TipTap editor (`useEditor`, StarterKit, Link, Underline, Image, Placeholder), toolbar, merge-field insert (`editor.chain().focus().insertContent('{{salutation}}').run()`), Preview iframe (`srcDoc` with `sandbox=""`), Audience card, actions (Save draft / Send test / Send now / Schedule-later disabled in Part A), typed `SEND` confirm dialog when eligible > threshold.
- `components/communications/audience-preview.tsx` — eligible/excluded counts + sample salutation list.
- `components/communications/campaign-detail.tsx` (Server Component) + `campaign-recipients-table.tsx` (client) — funnel cards (Sent/Failed/Bounced/Pending), per-recipient table with status filter + email search + export, action buttons (Edit/Delete for Draft; Cancel for Sending; Send test).
- `components/communications/campaign-table.tsx` — remove the inline `CreateCampaignDialog`; New Campaign = `<Link href="/dashboard/communications/new">`; subject links to `/dashboard/communications/[id]`; add Draft/Scheduled/Cancelled badge styles; Draft row actions (Edit/Delete).
- `app/dashboard/communications/new/page.tsx`, `app/dashboard/communications/[id]/page.tsx`, `app/dashboard/communications/[id]/edit/page.tsx` — Server Components: `await connection()`, `verifyCommunicationsAccess()`-equivalent gate (the page calls `getCurrentDbUser` + role predicate, redirect on failure per 27C gate pattern), `<Suspense>` skeleton.
- `app/dashboard/communications/page.tsx` — unchanged gate; passes regions/pastorates as today.
- Remove `components/communications/create-campaign-dialog.tsx` (replaced by the composer).

#### A4. Unsubscribe + headers (Part A)
- `app/api/unsubscribe/route.ts` — `GET` (verify → confirm page HTML; invalid → 400), `POST` (verify → `EmailOptOut.upsert` → 200). Public path in `proxy.ts`.
- `lib/inngest/functions.ts` — in `processBroadcastBatch`: per recipient, append the unsubscribe footer to `body_html` (after salutation interpolation), set `Headers` `List-Unsubscribe` / `List-Unsubscribe-Post`, use `getBroadcastFromEmail()` and `getBroadcastReplyTo()`; fail the batch with a clear error if the secret is missing (fail-closed).
- `lib/inngest/functions.ts` — remove the local `buildSalutation` (import from `lib/email/salutation.ts`).
- `app/api/webhooks/postmark/route.ts` — add a `Delivery` event branch: match `BroadcastRecipient` by `email + campaign` (Postmark Metadata carries campaign_id — include `Metadata: { campaign_id }` on broadcast sends), then `updateMany({ where: { campaign_id, email, status: Sent }, data: { status: Delivered } })` (idempotent; `Sent`-only). No audit (no actor). Unknown event types keep the existing 200 ack.

### Part B — reliability, scheduling, attachments (one migration)

#### B1. Migration + constants
- `prisma/schema.prisma` — `BroadcastCampaign`: add `scheduled_at DateTime?`, `reply_to String?`, `attachments Json?`, `sent_at DateTime?`, `updated_at DateTime @updatedAt`; change `status` default to `"Draft"`. `BroadcastRecipient`: add `retry_count Int @default(0)`, `claimed_at DateTime?`, ``index([campaign_id, status])`.
- Run `npx prisma7 migrate dev --name add_broadcast_enterprise_fields` then `npx prisma7 generate`. Migration count 18. **Delete `tsconfig.tsbuildinfo` after generate** (documented symptom in code-standards).
- `lib/constants.ts` — the eight `BROADCAST_*` constants listed in Design. Never inline thresholds.

#### B2. Dispatch reliability (`lib/inngest/functions.ts` + new `lib/email/broadcast-dispatch.ts`)
- Extract the claim loop into `lib/email/broadcast-dispatch.ts` so it is unit-reasoned and shared: `claimPendingRecipients(campaignId, limit)` (updateMany Pending → Sending + claimed_at, return claimed rows), `releaseClaim(ids, outcome)` (transient: back to Pending + retry_count++; permanent: Failed + error_message), `reclaimStale(campaignId)`.
- `processBroadcastCampaign` — loop: claim 100 → build payloads (salutation, unsubscribe footer/headers, From/Reply-To, attachments) → `postmark.sendEmailBatch` → map responses (keep the existing index-zip PRIMARY + To FALLBACK mapping) → release claims; finish when no Pending/Sending remain → campaign `Completed` + `sent_at`.
- `sweepBroadcastCampaigns` — stale-claim recovery + due-schedule dispatch per Design; remove the `created_at` age proxy.
- `retryFailedRecipients` flow — reset Failed → Pending, retry_count 0, campaign → Sending, fire queued.

#### B3. Scheduling + reply-to + cancel + delete actions
- `scheduleBroadcastCampaign(id, scheduledAtISO)` — Draft only; validate ISO + lead >= `BROADCAST_SCHEDULE_MIN_LEAD_MINUTES`; status → `Scheduled`; audit `BROADCAST_CAMPAIGN_SCHEDULED`.
- `unscheduleBroadcastCampaign(id)` — Scheduled → Draft; `scheduled_at = null`; audit `UNSCHEDULED`.
- `cancelBroadcastCampaign(id)` — Sending or Scheduled → Cancelled; batch checks campaign status before each send; audit `CANCELLED`.
- `saveBroadcastDraft` — accept `reply_to` (Zod email optional); `schedule`/`unschedule` actions reject on non-Draft/@ @Scheduled`.

#### B4. Attachments (Supabase Storage, private bucket)
- Create the private bucket `broadcast-attachments` (document the manual step in the migration folder note + `.env.example`). Helper `lib/storage/broadcast-attachments.ts`: `uploadObject(path, file)`, `removeObject(path)`, `createSignedUrl(path)` (Supabase service client — same pattern as 23.6 avatars).
- `lib/actions/communication-actions.ts` — `uploadBroadcastAttachment(campaignId, formData)` (Draft only; enforce MIME/size/count/total via constants; write metadata to `attachments` JSON in a `$transaction`), `removeBroadcastAttachment(campaignId, storagePath)`, `getAttachmentSignedUrl(storagePath)` (for preview only).
- Dispatch builds Postmark `Attachments` from the JSON metadata + storage objects (base64 `Content`, `ContentType`, `ContentID` when `cid` present).
- Composer Part B UI: `components/communications/attachment-list.tsx` (upload/remove, shows filename + size), `components/communications/image-upload-button.tsx` (TipTap image insert → uploads, inserts `cid:<uuid>` img, preview via signed URL).

### B5. Template library (Part B — same migration)

- **Purpose:** reusable subject + sanitized body for recurring broadcasts (e.g. monthly statement cover note, convention notice). Stored once, loaded into any Draft, and never affecting sent campaigns.
- **Model (in the single Part B migration):** `BroadcastTemplate { id, name, subject, body_html, created_by, created_at, updated_at }` — `name` unique per creator (simple uniqueness, no folders). `BroadcastCampaign.template_id String?` FK `onDelete: SetNull` (deleting a template never touches campaigns).
- **Actions (`lib/actions/communication-actions.ts`, all via `verifyCommunicationsAccess()`):** `listBroadcastTemplates()`; `saveBroadcastTemplate(formData)` (from composer — Zod-validated, body sanitized via `sanitizeBroadcastHtml`); `updateBroadcastTemplate(id, formData)`; `deleteBroadcastTemplate(id)`. Audit: `BROADCAST_TEMPLATE_CREATED` / `UPDATED` / `DELETED`.
- **Composer UI:** a **Load template** Select (fills subject + body; switching templates over unsaved content asks for confirmation), a **Save as template** dialog (name; saves current subject + body), and a **Manage templates** dialog (list, rename, delete). Template loading copies values into the Draft — the campaign does not stay linked beyond storing `template_id` for provenance.
- **Explicitly not in lean scope:** folders/categories, version history, per-template previews, template variables beyond `{{salutation}}`.


### Files to create / modify
- `context/specs/27d-communications-ux.md` — this spec
- `lib/email/salutation.ts` (new), `lib/email/segment.ts` (new), `lib/email/unsubscribe-token.ts` (new), `lib/email/sanitize.ts` (new), `lib/email/broadcast-dispatch.ts` (new, Part B), `lib/storage/broadcast-attachments.ts` (new, Part B)
- `lib/email/postmark.ts` — `getBroadcastFromEmail` / `getBroadcastReplyTo`
- `lib/actions/communication-actions.ts` — composer actions, dispatch, test, audience preview, detail, draft delete, cancel (A); schedule, unschedule, retry, attachments, template library (B)
- `lib/inngest/functions.ts` — claim-based batch, unsubscribe footer/headers, broadcast From/Reply-To, sweep rewrite, import salutation
- `lib/constants.ts` — `BROADCAST_*` constants (B)
- `app/api/unsubscribe/route.ts` (new), `proxy.ts` (public path), `app/api/webhooks/postmark/route.ts` (Delivery event, Part A)
- `app/dashboard/communications/new/page.tsx` (new), `app/dashboard/communications/[id]/page.tsx` (new), `app/dashboard/communications/[id]/edit/page.tsx` (new), `app/dashboard/communications/page.tsx` (adjust)
- `components/communications/composer.tsx` (new), `audience-preview.tsx` (new), `campaign-detail.tsx` (new), `campaign-recipients-table.tsx` (new), `attachment-list.tsx` (new, B), `image-upload-button.tsx` (new, B), `template-picker.tsx` (new, B), `template-manage-dialog.tsx` (new, B), `campaign-table.tsx` (edit), `create-campaign-dialog.tsx` (remove)
- `prisma/schema.prisma` + migration `add_broadcast_enterprise_fields` (B — campaign/recipient fields + `BroadcastTemplate` model), `.env.example` (new envs), `package.json` (deps)
- `context/code-standards.md` (broadcast dispatch rules: claim, unsubscribe, sanitize, attachment caps, stream isolation)
- `context/architecture.md` § 2 (new routes/libs) and § 8 (migration + model fields)
- `context/progress-tracker.md` (session note, decisions, open questions)
- `context/specs/00-build-plan.md` (27D status)
- `context/ui-context.md` if the composer layout adds a reusable standard (only if needed)

Zero protected files (no `components/ui/*`, no `lib/utils.ts` edits; `sanitize-html` and TipTap are new deps, not primitive changes).


## Verification Checklist

### Part A
- [ ] **Composer** — `/dashboard/communications/new` opens a full-page two-column composer; TipTap toolbar renders (Bold/Italic/Underline/H2/H3/lists/blockquote/link/undo/redo/Insert salutation); the dialog is gone from the history page.
- [ ] **Sanitize** — saving `<script>alert(1)</script><p onclick="x">Hi {{salutation}}</p>` stores `<p>Hi {{salutation}}</p>` (allowlist applied server-side); `{{salutation}}` survives verbatim.
- [ ] **Salutation preview** — the Preview card shows the body with `{{salutation}}` replaced by a real sample salutation (e.g. `Rev. Dr. Gilbert`); changing Preview-as changes the rendered salutation; iframe has `sandbox=""`.
- [ ] **Audience preview** — choosing a segment shows eligible count + excluded-by-opt-out count + 3 sample recipients; `ALL_PASTORS`/`ALL_TREASURERS`/`REGION`/`PASTORATE` all resolve; a segment with all recipients opted out shows eligible 0 and the zero-recipient path is used at dispatch.
- [ ] **Draft lifecycle** — Save draft creates a `Draft` with **no** `BroadcastRecipient` rows; re-saving updates the same row; the history table shows Draft with Edit/Delete; Edit opens `/dashboard/communications/[id]/edit`; non-Draft ids redirect to detail.
- [ ] **Send now** — requires typed `SEND` confirmation when eligible > `BROADCAST_LARGE_AUDIENCE_CONFIRM`; creates recipient rows in a `$transaction` and sets `Sending`; `BROADCAST_CAMPAIGN_DISPATCHED` audit row contains `body_hash`; after dispatch, `saveBroadcastDraft` on that id returns `{ error }`.
- [ ] **Send test** — sends only to the signed-in user's email with a `[TEST]` subject prefix; no `BroadcastRecipient` rows created; `BROADCAST_TEST_SENT` audit row.
- [ ] **Unsubscribe headers** — a delivered broadcast email carries `List-Unsubscribe` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers; the visible footer link opens `/api/unsubscribe`.
- [ ] **Unsubscribe flow** — `GET /api/unsubscribe?c=…&e=…&t=…` shows a confirm page; `POST` (one-click) writes `EmailOptOut` with `reason = Unsubscribed` (idempotent on repeat); invalid/missing token → 400; `/api/unsubscribe` is reachable without auth (proxy public path).
- [ ] **Opt-out respected** — after unsubscribe, the next dispatch to the same segment excludes that email (`excludedOptOut` increments; no `BroadcastRecipient` row).
- [ ] **Per-stream From** — broadcast emails are sent from `POSTMARK_BROADCAST_FROM_EMAIL` (when set) and transactional receipts still use `POSTMARK_FROM_EMAIL`; missing `POSTMARK_BROADCAST_FROM_EMAIL` → dispatch returns `{ error }` (fail-closed, no fallback).
- [ ] **Detail page** — `/dashboard/communications/[id]` shows funnel counts (Sent/Failed/Bounced/Pending), the per-recipient table with status filter + email search + export, and the action buttons valid for the current status.
- [ ] **Confirmed delivery** — a Postmark `Delivery` event flips the matching recipient `Sent → Delivered` (idempotent); the funnel shows Delivered; a `Delivery` for an already-Bounced recipient is a no-op.
- [ ] **Cancel (Sending)** — cancelling a sending campaign sets `Cancelled`; `BROADCAST_CAMPAIGN_CANCELLED` audited; batch stops sending remaining rows.


### Part B
- [ ] **Migration** — `add_broadcast_enterprise_fields` applied locally; `npx prisma7 migrate status` shows 18 migrations up to date; new fields present (`scheduled_at`, `reply_to`, `attachments`, `sent_at`, `updated_at` on campaign; `retry_count`, `claimed_at` on recipient; `status` default `Draft`); `tsconfig.tsbuildinfo` deleted after generate.
- [ ] **Claim-based dispatch (Issue 5)** — with two concurrent `processBroadcastCampaign` invocations for the same campaign, each recipient is sent at most once (`updateMany` claim Pending → Sending); a stale `Sending` row (claimed_at older than `BROADCAST_CLAIM_STALE_MINUTES`) is reverted by the sweep and retried.
- [ ] **Retry taxonomy** — a transient failure (5xx/429) returns the recipient to `Pending` with `retry_count + 1` and retries until `BROADCAST_MAX_RETRIES`, then `Failed`; a permanent 4xx (non-429) goes straight to `Failed` with `error_message`; campaign `Completed` + `sent_at` when no Pending/Sending rows remain.
- [ ] **Sweep** — due `Scheduled` campaigns flip to `Sending` and fire `broadcast/queued`; the 27B.2 `campaign.created_at` age proxy is gone.
- [ ] **Schedule / unschedule** — scheduling requires ISO time ≥ now + `BROADCAST_SCHEDULE_MIN_LEAD_MINUTES`; status → `Scheduled`; scheduled campaigns are immutable (save returns `{ error }`); unschedule returns to `Draft` and clears `scheduled_at`; `BROADCAST_CAMPAIGN_SCHEDULED` / `UNSCHEDULED` audited.
- [ ] **Reply-To** — a campaign with `reply_to` sends `ReplyTo` in Postmark; blank falls back to `POSTMARK_BROADCAST_REPLY_TO` or none; invalid email rejected by Zod.
- [ ] **Retry failed** — the detail page action resets only `Failed` rows to `Pending`, `retry_count = 0`, campaign → `Sending`, fires queued, audits `BROADCAST_RECIPIENTS_RETRIED`; Sent/Bounced rows untouched.
- [ ] **Attachments** — uploading enforces MIME (`application/pdf`, `image/png`, `image/jpeg`), per-file `BROADCAST_ATTACHMENT_MAX_BYTES`, count `BROADCAST_ATTACHMENT_MAX_COUNT`, total `BROADCAST_ATTACHMENT_TOTAL_MAX_BYTES` server-side; metadata appended to `attachments` JSON in a `$transaction`; remove deletes the storage object + metadata; objects live in the private `broadcast-attachments` bucket (not public).
- [ ] **Inline images** — the editor inserts an uploaded image as `cid:<uuid>`; preview renders it via a short-lived signed URL; dispatch sends it as a Postmark attachment with `ContentID` and `<img src="cid:…">` resolves in the delivered email.
- [ ] **Dispatch builds attachments** — Postmark payload `Attachments` contains `Name/Content/ContentType/ContentID` from the stored metadata; Content is base64 fetched server-side.
- [ ] **Templates** — Save as template stores `name/subject/body_html` (sanitized); Load template fills the composer; Manage templates lists, renames, deletes; deleting a template does not affect any campaign (template_id SetNull); `BROADCAST_TEMPLATE_CREATED/UPDATED/DELETED` audited.


### Gate
- [ ] `npx tsc --noEmit` — clean
- [ ] `npm run lint` — 0 errors, 0 warnings
- [ ] `npm run build` — Part A 41/41 pages; Part B 41/41 (no new routes)
- [ ] Invariants in `context/architecture.md` hold — #1 webhook untouched; #2 scoping untouched (composer/detail gate via verifyCommunicationsAccess); #6 `$transaction` for draft-recipient creation + attachment metadata; #8 untouched
- [ ] `.env.example` documents `POSTMARK_BROADCAST_FROM_EMAIL`, `POSTMARK_BROADCAST_REPLY_TO`, `BROADCAST_UNSUBSCRIBE_SECRET`
- [ ] Doc-sync: `code-standards.md` (broadcast dispatch rules), `architecture.md` (§2 routes/libs, §8 migration), `progress-tracker.md` (session note + open questions), `00-build-plan.md` (27D status)
- [ ] No protected files touched; no `any`; `formatCurrency`/`formatDateTime` from `lib/utils`

