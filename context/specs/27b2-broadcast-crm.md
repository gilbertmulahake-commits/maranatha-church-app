# Unit 27B.2 — Broadcast Email & CRM Segmentation

## Goal

Implement a hierarchy-native CRM segmentation engine and a Broadcast Email system. Authorized national roles (National Secretary, National Overseer, National Treasurer, System Admin, Operations Admin) can build dynamic segments and dispatch broadcast emails via Postmark's Broadcast Message Stream. Delivery is asynchronous, rate-limit aware, respects church hierarchy (titles/salutations), and complies with anti-spam best practices. Zero changes to transactional (receipt/statement) delivery.

## Design

### 1. Church Titles & Salutations

Church communication requires strict respect for titles (e.g., "Rev. Dr.", "Bishop", "Pastor", "Elder").

- Add `title` (String?) to the `User` model.
- Users can self-update their title in `/dashboard/settings/profile` (via `updateUserProfile`).
- Ops Admin can set/override the title during Pre-Provisioning (via `preProvisionUser`).
- The UI uses a plain `<Input>` with an HTML `<datalist>` for standard suggestions — free-text is allowed so combinations like "Bishop Dr." or "Rev. Canon" work.
- Standard suggestions: Pastor, Rev., Reverend, Bishop, Apostle, Elder, Evangelist, Deacon, Deaconess, Canon, Overseer, Chairman, Chairlady, Dr., Prof., Engr., Hon., Mr., Mrs., Ms.
- **Salutation engine (`{{salutation}}`):**
  - If `title` and `first_name` both exist: `"{title} {first_name}"` → e.g., "Rev. Dr. John"
  - If `title` exists and `first_name` is null: `"{title}"` only → e.g., "Rev. Dr."
  - If `title` is null and `role === 'LOCAL_PASTOR'` or `'PASTORATE_PASTOR'` → `"Pastor {first_name}"`
  - If `title` is null and role is finance/admin → `"{first_name}"`
  - If both null → `"Friend"` (defensive fallback)

### 2. CRM Segmentation

Dynamic Prisma queries based on organization structure:

- `ALL_PASTORS` — `role IN ('LOCAL_PASTOR', 'PASTORATE_PASTOR', 'REGIONAL_CHAIRMAN')`
- `ALL_TREASURERS` — `role IN ('CHURCH_TREASURER', 'REGIONAL_TREASURER')`
- `REGION` — filter by `region_id` (requires `segment_value`)
- `PASTORATE` — filter by `pastorate_id` (requires `segment_value`)

Users with `is_active = false` are excluded from every segment. Users whose email exists in `EmailOptOut` are excluded.

### 3. Broadcast Delivery (Invariant 4 & Rate Limits)

- **Campaign creation writes to `BroadcastCampaign` and populates `BroadcastRecipient`** inside a single `$transaction`. Recipients with an `EmailOptOut` entry are skipped.
- **Fan-out via Inngest:** `broadcast/queued` event → `processBroadcastCampaign` → `step.sendEvent` spawns N `broadcast/batch` events (100 recipients each) → `processBroadcastBatch` sends via `postmark.sendEmailBatch` using the `broadcast` Message Stream.
- **Recipient-level tracking:** each `BroadcastRecipient` moves `Pending → Sent | Bounced | Failed`.
- **Stream isolation:** Broadcasts MUST use a dedicated Postmark Message Stream (`broadcast`) — never the `outbound` transactional stream. This protects receipt/statement deliverability.
- **Campaign lifecycle:** Statuses are `Sending → Completed`, or `Failed` if every recipient ends Failed. `Draft` removed — draft-save flow is out of scope.
- **Zero-recipient handling:** When a segment resolves to 0 users, `createBroadcastCampaign` marks the campaign `Completed` immediately and skips the Inngest fire.
- **Completion detection:** `processBroadcastBatch` marks the campaign `Completed` when `BroadcastRecipient.count({ where: { campaign_id, status: 'Pending' } }) === 0` after its recipient updates — idempotent, no separate cron.
- **Rate limiting:** `processBroadcastBatch` uses `concurrency: { limit: 10 }`; both new Inngest functions use `retries: 3`.
- **Sweep safety-net:** `sweepBroadcastCampaigns` cron (every 5 min) re-fires `broadcast/queued` for `Sending` campaigns with `Pending` recipients older than 5 min — mirrors `sweepPendingOutbox`.

### 4. Compliance & Webhooks

- **`EmailOptOut`** table prevents future broadcasts once a user bounces, complains, or unsubscribes. Not consulted for transactional (receipt/statement) emails — those are already legal/financial obligations.
- **`/api/webhooks/postmark`** route receives Postmark bounce/complaint webhooks. Verifies the request via `?token=` query param (Postmark's standard webhook auth). Updates `BroadcastRecipient.status` and inserts to `EmailOptOut`.

## Implementation (including Dependencies)

### Dependencies

- **Packages:** none new (uses existing `inngest`, `postmark`).
- **Postmark (verified 2026-12-18):** Both Message Streams the code uses exist as Postmark's **server defaults** — no creation step needed. The **Default Broadcast Stream** has API ID `broadcast` (code uses `MessageStream: 'broadcast'` for campaign sends); the **Default Transactional Stream** has API ID `outbound` (code already uses `'outbound'` for transactional — verified working in Test 4). The only manual Postmark step is adding a **webhook** — URL `https://<your-domain>/api/webhooks/postmark?token=<POSTMARK_WEBHOOK_SECRET>`, triggers: Bounce + SpamComplaint. Postmark's Test Mode limits delivery to verified sender addresses only (currently `gilbertkangie@maranathafaithassemblies-ke.org`); QA validates the flow under Test Mode — full delivery to any address requires the account out of review.
- **New env var:** `POSTMARK_WEBHOOK_SECRET` — random string used to authenticate inbound webhook POSTs.

### Files to Create / Modify

**1. `prisma/schema.prisma`** — extend `Role` enum, add `title` to `User`, and add three new models:

```prisma
enum Role {
  // ... existing values ...
  NATIONAL_SECRETARY
}

model User {
  // ... existing fields ...
  title String?  // e.g. "Rev. Dr.", "Bishop", "Pastor"
}

model BroadcastCampaign {
  id            String   @id @default(uuid())
  subject       String
  body_html     String   // supports {{salutation}}
  segment_type  String   // "ALL_PASTORS" | "ALL_TREASURERS" | "REGION" | "PASTORATE"
  segment_value String?  // region_id or pastorate_id
  status        String   @default("Sending") // "Sending" | "Completed" | "Failed"
  created_by    String
  created_at    DateTime @default(now())

  recipients BroadcastRecipient[]

  @@index([status])
  @@index([created_at])
}

model BroadcastRecipient {
  id            String    @id @default(uuid())
  campaign_id   String
  campaign      BroadcastCampaign @relation(fields: [campaign_id], references: [id], onDelete: Cascade)
  user_id       String
  email         String
  status        String    @default("Pending") // "Pending" | "Sent" | "Bounced" | "Failed"
  error_message String?
  sent_at       DateTime?

  @@unique([campaign_id, user_id])
  @@index([status])
}

model EmailOptOut {
  email      String   @id
  reason     String   // "Unsubscribed" | "SpamComplaint" | "HardBounce"
  created_at DateTime @default(now())
}
```

**2. `lib/auth/guards.ts`** — add `verifyCommunicationsAccess()` with allowlist `isNationalSecretary(role) || isNationalOverseer(role) || isNationalTreasurer(role) || isOperationsAdmin(role)` (no inline `role === 'SYSTEM_ADMIN'` — `isOperationsAdmin` covers SYSTEM_ADMIN + OPERATIONS_ADMIN). Follow the existing guard pattern — use `getCurrentSession()`; throws on failure, caller catches into `{ error }`. Return shape `{ actorId, actorEmail, actorRole, dbUser }`.

**3. `lib/auth/roles.ts`** — three changes:
   a. Add `'NATIONAL_SECRETARY'` to `NATIONAL_ROLES` array (so `isNationalLevel('NATIONAL_SECRETARY') === true`).
   b. Add `isNationalSecretary(role)` predicate: `role === 'NATIONAL_SECRETARY'`.
   c. Add `isNationalOverseer(role)` predicate: `role === 'NATIONAL_OVERSEER'`.
   Do not inline string checks elsewhere (Unit 27A rule).

**4. `lib/actions/user-actions.ts`** — three small edits:
   - `ProfileSchema` gains `title: z.string().trim().max(40).transform(v => v === '' ? null : v)`.
   - `updateUserProfile` persists `title`, adds `title` to the `identityChanged` check (alongside `first_name` / `last_name` / `phone`) and to `beforeData` / `afterData` in the audit — via the existing `USER_PROFILE_UPDATED` audit action (no new audit action name).
   - `preProvisionUser` accepts `title` from FormData.

**5. `components/settings/personal-info-form.tsx`** — add a `Title` input with `<datalist>` of standard honorifics. Include in the FormData payload sent to `updateUserProfile`.

**6. `components/users/pre-provision-user-dialog.tsx`** — same `Title` input with `<datalist>`. Include in the FormData payload sent to `preProvisionUser`.

**7. `lib/actions/communication-actions.ts`** (new) — server actions:
   - `createBroadcastCampaign(formData)` — Zod-validated (`subject` ≤ 200, `body_html` ≤ 10,000, `segment_type` in enum, `segment_value` required for `REGION` / `PASTORATE`). Inside `$transaction`: create `BroadcastCampaign`, resolve recipient list, filter out `EmailOptOut` emails, insert `BroadcastRecipient` rows, update campaign `status = 'Sending'`. If resolved recipient count is 0, mark `status = 'Completed'` and skip the Inngest fire. Otherwise fire `inngest.send({ name: 'broadcast/queued', data: { campaignId } })`. Returns `{ success: true, campaignId, recipientCount }` or `{ error }`.
   - `getCampaigns()` — reads campaigns for the table, ordered by `created_at desc`.
   - Both gated by `verifyCommunicationsAccess()`.

**8. `lib/inngest/functions.ts`** — add three functions; update `app/api/inngest/route.ts` `serve()` functions array (2 → 5 total: `sweepPendingOutbox`, `processOutboxEvent`, `processBroadcastCampaign`, `processBroadcastBatch`, `sweepBroadcastCampaigns`):
   - `processBroadcastCampaign` — event trigger `broadcast/queued`, `retries: 3`. Fetches `BroadcastRecipient` rows with `status = 'Pending'`, slices into chunks of 100, calls `step.sendEvent('spawn-batches', chunks.map(c => ({ name: 'broadcast/batch', data: { campaignId, recipientIds: c.map(r => r.id) } })))`. If no pending recipients remain, marks campaign `Completed`.
   - `processBroadcastBatch` — event trigger `broadcast/batch`, `retries: 3`, `concurrency: { limit: 10 }`. Loads the specified `BroadcastRecipient` rows + their `User` (for `title`, `first_name`, `role`). Renders `body_html` per recipient (replacing `{{salutation}}` using the salutation engine). Calls `postmark.sendEmailBatch` with the `broadcast` Message Stream; parses per-email response (`ErrorCode`, `Message`, `MessageID`, `To`) to update each recipient's `status` / `error_message` / `sent_at`. After its updates, checks `BroadcastRecipient.count({ where: { campaign_id, status: 'Pending' } }) === 0` — if so, sets campaign `status = 'Completed'`.
   - `sweepBroadcastCampaigns` — cron `*/5 * * * *`. Fetches `BroadcastCampaign` rows with `status = 'Sending'` that have at least one `BroadcastRecipient` with `status = 'Pending'` older than 5 min. Re-fires `broadcast/queued` for each. Mirrors `sweepPendingOutbox` (no explicit `retries`, matching the existing cron pattern).

**9. `app/api/webhooks/postmark/route.ts`** (new) — receives POST from Postmark. Validates `?token=<POSTMARK_WEBHOOK_SECRET>`. Handles event types:
   - `Bounce` (HardBounce / SoftBounce) → find matching `BroadcastRecipient` by email + most recent `Sending` campaign → set `status = 'Bounced'` → insert `EmailOptOut` reason `HardBounce` (skip for SoftBounce).
   - `SpamComplaint` → set recipient `Failed` → insert `EmailOptOut` reason `SpamComplaint`.
   - Always returns 200 (Postmark expects fast acknowledgement).

**10. `app/dashboard/communications/page.tsx`** (new) — Server Component under `<Suspense>` + `await connection()` + `verifyCommunicationsAccess()` gate. Renders `<CampaignTable>` and `<CreateCampaignDialog>`.

**11. `components/communications/campaign-table.tsx`** (new) — Server Component using `<TableShell>`. Columns: Subject, Segment, Status, Recipients, Sent At, Created By. Uses `formatDate` / `formatDateTime` from `lib/utils`.

**12. `components/communications/create-campaign-dialog.tsx`** (new) — Client Component. Fields: Subject, Segment Type (`<Select>` with 4 options), Segment Value (`<Select>` conditional — Region or Pastorate list, only when needed), Message Body (`<Textarea>`), and an inline `<InfoTooltip>` explaining `{{salutation}}`. Submits via `createBroadcastCampaign(formData)` with `toast.success` / `toast.error`.

**13. `components/layout/app-sidebar.tsx`** — add a "Communications" nav item gated by `isNationalSecretary(role) || isNationalOverseer(role) || isNationalTreasurer(role) || isOperationsAdmin(role)` — same predicate as the guard. Do not inline `role === 'SYSTEM_ADMIN'` (`isOperationsAdmin` includes it).

### Architecture documentation amendments (apply alongside this unit)

**`context/architecture.md` § 4 RBAC matrix — `NATIONAL_OVERSEER` row** — currently says "Read-heavy oversight role. Full read access to Payments, Regions, Churches, Reports, Audit Logs. No Reconciliation, no Users, no Deletion Requests, no Mock KCB." Update to:

> "Oversight role with national communications write authority. Full read access to Payments, Regions, Churches, Reports, Audit Logs. Can send national broadcast communications (via `/dashboard/communications`). No Reconciliation, no Users, no Deletion Requests, no Mock KCB."

**`context/architecture.md` § 4 RBAC matrix — `NATIONAL_TREASURER` row** — add `Communications` to the sidebar list (existing Batch F/G grants — Users + Mock KCB — stay).

**`context/architecture.md` § 4 RBAC matrix — new `NATIONAL_SECRETARY` row:**

> | **NATIONAL_SECRETARY** | Dashboard, Regions, Churches, Payments, Reports, Communications, Audit Logs, Settings | Communications-domain authority — builds segments and dispatches broadcast emails. Distinct from `OPERATIONS_ADMIN` (User Lifecycle + Church Registry). |

**`context/architecture.md` § 2 System Boundaries** — add:
- `app/dashboard/communications/` — campaign creation + table
- `lib/actions/communication-actions.ts` — server actions (`createBroadcastCampaign`, `getCampaigns`)
- `lib/inngest/functions.ts` — gains `processBroadcastCampaign`, `processBroadcastBatch`, `sweepBroadcastCampaigns`
- `app/api/webhooks/postmark/route.ts` — bounce/complaint webhook

**`context/progress-tracker.md` → Open Questions** — add the Communications four-eyes deferred item (see tracker delta).

### Step-by-Step Execution Order

Each step is one message. One command or one file per message. Full-file delivery for any file with multiple change blocks.

1. `npx prisma7 migrate dev --name add_broadcast_crm_and_titles` after adding the schema block; confirm the generated SQL drops nothing unexpectedly.
2. `npx prisma7 generate` + `del tsconfig.tsbuildinfo` + restart VS Code TS Server.
3. Create `lib/auth/roles.ts` predicate + `lib/auth/guards.ts` guard.
4. Update `lib/actions/user-actions.ts` (title in profile + pre-provision).
5. Update `components/settings/personal-info-form.tsx` (title input).
6. Update `components/users/pre-provision-user-dialog.tsx` (title input).
7. Create `lib/actions/communication-actions.ts`.
8. Add `processBroadcastCampaign` + `processBroadcastBatch` + `sweepBroadcastCampaigns` to `lib/inngest/functions.ts`; update `app/api/inngest/route.ts` functions array (2 → 5 functions after this unit: `sweepPendingOutbox`, `processOutboxEvent`, `processBroadcastCampaign`, `processBroadcastBatch`, `sweepBroadcastCampaigns`).
9. Create `app/api/webhooks/postmark/route.ts`.
10. Create `app/dashboard/communications/page.tsx` + `components/communications/*`.
11. Update `components/layout/app-sidebar.tsx`.
12. Closing gate: `npx tsc --noEmit`, `npm run lint`, `npm run build` (page count should move 34 → 35 — one new route `/dashboard/communications`).

## Verification Checklist

**Schema & Migration:**
- [ ] `npx prisma7 migrate dev --name add_broadcast_crm_and_titles` succeeds, no drops.
- [ ] `npx prisma7 migrate status` reports the expected count (17 after this unit — was 16; 19c.1, 27A, 27B.1 added three migrations since the 13-count recorded at 20.6b).
- [ ] `BroadcastCampaign`, `BroadcastRecipient`, `EmailOptOut` tables exist; `User.title` column exists; `Role` enum contains 
`NATIONAL_SECRETARY`.
- [ ] Existing users unaffected (title defaults to NULL).

**Title & Salutation:**
- [ ] Profile Settings: update `title` → persists → visible in `User` row.
- [ ] Pre-Provision User: create user with `title = "Rev. Dr."` → row shows title.
- [ ] Salutation engine manual verification (via test email): `title = "Rev. Dr."`, `first_name = "John"` → `"Rev. Dr. John"`.
- [ ] Salutation with no title + `LOCAL_PASTOR` → `"Pastor John"`.
- [ ] Salutation with no title + `NATIONAL_TREASURER` → `"John"`.
- [ ] Salutation with title and no `first_name` → `"{title}"` only (e.g. "Rev. Dr.").
- [ ] Salutation with no title and no `first_name` → `"Friend"`.
- [ ] Updating `title` in Profile Settings generates a `USER_PROFILE_UPDATED` audit log entry.

**CRM Segmentation:**
- [ ] Create campaign `ALL_PASTORS` → `BroadcastRecipient` rows = all active users with those roles, minus `EmailOptOut` emails.
- [ ] Create campaign `REGION` (Region A) → recipients limited to that region.
- [ ] Create campaign `PASTORATE` (Pastorate X) → recipients limited to that pastorate.
- [ ] A user with an `EmailOptOut` entry is excluded.
- [ ] A campaign with a segment that resolves to 0 users is created with `status = 'Completed'` immediately, no `broadcast/queued` fire.

**Inngest Fan-Out:**
- [ ] Inngest dashboard shows `processBroadcastCampaign` triggered by `broadcast/queued`.
- [ ] With > 100 recipients, Inngest dashboard shows multiple `broadcast/batch` runs.
- [ ] `BroadcastCampaign.status` transitions `Sending → Completed` (`Draft` removed; `Failed` on the batch-failure path if all recipients end Failed).
- [ ] Inngest dashboard shows `sweepBroadcastCampaigns` cron running every 5 min.
- [ ] Manual verification: age a `Sending` campaign's `Pending` recipients past 5 min → sweep re-fires `broadcast/queued` → batch processes them → campaign transitions to `Completed`.

**Email Delivery (Postmark):**
- [ ] Campaign emails arrive (Test Mode: only `gilbertkangie@…`). Non-verified addresses show `Failed` retries as expected.
- [ ] Message appears in Postmark under the **broadcast** stream, NOT outbound.

**Webhooks:**
- [ ] Simulate Postmark bounce webhook (`POST /api/webhooks/postmark?token=...`) with a fake bounce payload → `BroadcastRecipient.status = 'Bounced'`, `EmailOptOut` row inserted.
- [ ] Simulate spam complaint webhook → `EmailOptOut` reason `'SpamComplaint'`.
- [ ] Subsequent campaign skips the opted-out email.

**Access Control:**
- [ ] `NATIONAL_SECRETARY` can open `/dashboard/communications`.
- [ ] `NATIONAL_OVERSEER` can open it (write authority for communications — spiritual head of the ministry).
- [ ] `NATIONAL_TREASURER` can open it.
- [ ] `OPERATIONS_ADMIN` can open it (via `isOperationsAdmin`).
- [ ] `SYSTEM_ADMIN` can open it (via `isOperationsAdmin`).
- [ ] `FINANCE_ADMIN` cannot — redirected.
- [ ] `CHURCH_TREASURER` cannot — redirected.
- [ ] `REGIONAL_CHAIRMAN` cannot — redirected.
- [ ] Sidebar Communications link appears only for allowed roles.

**Closing gate:**
- [ ] `npx tsc --noEmit` — clean.
- [ ] `npm run lint` — 0 warnings, 0 errors.
- [ ] `npm run build` — 36/36 routes (was 34; +2 for `/dashboard/communications` + `/api/webhooks/postmark`).
- [ ] No invariant in `architecture.md` violated (Invariant 4 in particular — broadcast must NOT run in request cycle).
