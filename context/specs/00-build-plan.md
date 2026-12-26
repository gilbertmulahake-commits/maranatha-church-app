# Build Plan - Maranatha Church System

This is the ordered list of units we will build. We will write a detailed spec for each unit before building it.

### Phase 1: MVP Foundation (Completed)

1. **Unit 01: Project Initialization & Database Setup** ✅
   - Set up Supabase, connect Prisma, and create the initial database schema (Regions, Churches, Payments, Regional Scores).
2. **Unit 02: Authentication & Role-Based Routing** ✅
   - Set up Supabase Auth. Create login page. Implement middleware to protect routes based on roles.
3. **Unit 03: App Shell & UI Layout** ✅
   - Build the sidebar, topbar, and main layout based on `ui-context.md`.
4. **Unit 04: Church Management (CRUD)** ✅
   - UI and API to add, view, and edit churches. Assign them to regions.
5. **Unit 05: Mock KCB Webhook & Payment Reconciliation** ✅
   - Build the API endpoint to receive mock KCB payments. Implement the logic to match `BillRefNumber` to Church ID.
6. **Unit 06: HQ Dashboard (Real-time KPIs & Charts)** ✅
   - Build the main dashboard for HQ: Total collected, target progress, compliance charts.
7. **Unit 07: Regional Dashboard & Alerts** ✅
   - Build the Regional dashboard showing compliance rates for their specific region.
8. **Unit 08: SMS Integration (Africa's Talking)** ✅
   - Connect the SMS API. Build a background job to send automated reminders.
9. **Unit 09: Incentive Scoring Engine** ✅
   - Build the logic and UI to calculate and display the 40/30/20/10 weighted scores for regions.
10. **Unit 10: Reporting & Export** ✅
    - Build the Daily Cashbook and Arrears Report with CSV/PDF export functionality.
11. **Unit 11: Final Polish & Deployment Prep** ✅
    - Final UI adjustments, error handling, and deployment.

### Phase 2: Enterprise Upgrades (Completed)

12. **Unit 14.5: Payment Allocation Engine** ✅
    - Built strict FIFO priority engine for split payments (Mixed deposits).
13. **Unit 14.6: Enterprise UI Polish & Consistency** ✅
    - Standardized tables, toolbars, exports (CSV/Excel/PDF/Print), KPI sizing, and dialogs.

### Phase 3: Production Go-Live & Infrastructure (Completed)

14. **Unit 15: Deployment Preparation & Infrastructure (Phases 1-5)** ✅
    - Migration baseline repair, environment templates, Bank Adapter Engine, Africa's Talking Live SMS integration, and Profile UI upgrade.
    - Successfully deployed to Vercel Production with Supabase and AT Sandbox wired up.

### Phase 3.5: Post-MVP UI Componentization (Completed)

Not originally planned, but necessary to fix production bugs discovered after deployment and to establish single-source-of-truth components before adding more features. All work is a strict refactor of existing screens — no new user-facing features.

**Merged:**
- **15a. Dashboard Reconciliation** ✅ — Strict Bucket Isolation rewritten in `scoring-actions.ts` to match National KPI compliance definition. Fixed Regional Leaderboard over-counting.
- **15b. Net Credit Label** ✅ — `Network Net Credit` → `All-Time Net Credit` in `kpi-cards.tsx` (KPI uses lifetime, not YTD).
- **15c. Region Edit Action** ✅ — Wired `EditRegionDialog` to previously dead "Edit Region" dropdown item.
- **15d. Responsive Toolbar (PR #29)** ✅ — `TableToolbar` refactored: search `md:w-[300px]` on desktop / `w-full` on mobile, Base UI `<Select>` for period toggle on mobile, icon-only Print/Export below `lg`.
- **15e. Responsive Shadcn Pattern (PR #30)** ✅ — `mx-auto max-w-[1440px]` on dashboard layout (prevents 4K stretch), `@container/main` for container queries, KPI density tuned (p-4 headers/footers, text-xs labels).
- **15f. KPI System Extraction (PR #31)** ✅ — Created `<KpiGrid>` (3-tier responsive grid) and `<KpiValue>` (3-tier responsive typography). Migrated all 15 KPI locations (7 components + 8 Suspense skeletons).
- **15g. Table Components Extracted (PR #32)** ✅ — Created `<TableShell>` (wrapper with `overflow-x-auto` — fixes column-clipping bug) and `<PrintButton>` (icon-only on mobile, custom label support).
- **15h. 7-Table Migration (PR #34, commit `80551c7`)** ✅ — All 7 tables migrated to `<TableShell>` + `<PrintButton>`: `church-table.tsx`, `payments-table.tsx`, `region-table.tsx`, `regional-table.tsx`, `arrears-table.tsx`, `cashbook-table.tsx`, `local-payment-history.tsx`.
  - **Fixes a real bug**: `overflow-hidden` on the old table wrapper silently clipped columns on tablet/mobile. `<TableShell>` uses `overflow-x-auto` so wide tables scroll horizontally instead of hiding data.
  - `TableFooter` (grand/daily totals) preserved **inside** `<TableShell>` in `arrears-table.tsx` and `cashbook-table.tsx`.
  - Verification: `tsc --noEmit` clean, `lint` 0 problems, `build` 18/18 pages, per-file `findstr` gate passed on all 7 files.
- **15i. TableToolbar `<Select>` Standardization (PR #36, commit `7261132`)** ✅ — Replaced all native HTML `<select>` elements in the 5 affected tables with shadcn `<Select>` (Base UI variant). Migrated `onChange` → `onValueChange`, added `if (val)` null guards, kept `h-9 w-full bg-card text-xs` trigger styling. Files: `church-table.tsx`, `payments-table.tsx`, `region-table.tsx`, `regional-table.tsx`, `local-payment-history.tsx`.

### Phase 4: Post-Deployment Enhancement (V2)

**Pre-UAT (Blocking Handover)**
15. **Unit 15.6: SYSTEM_ADMIN Role & Protected User Accounts** ✅ (Merged PR #35)
    - Add `SYSTEM_ADMIN` to Role enum.
    - Create `lib/auth/protected-users.ts`.
    - Enforce protection in `user-actions.ts`.
    - Update `proxy.ts` and sidebar.
    - Vendor creates own SYSTEM_ADMIN account via Supabase Dashboard.

**Immediate — Bugs & Mobile**
16. **Unit 15.7: Critical Bug Fixes & Mobile Responsiveness** ✅ (Merged PR #37)
    - Logout loading state, "Mixed" badge tooltip, Login page mobile stacking, Table toolbar mobile, Sidebar auto-hide, Sidebar minimize toggle.
    - Additional fixes discovered during implementation: Auth Router Cache bug (ghost "Signing in..." state after logout), Base UI Tooltip collapse, legacy native `<select>` in `TableToolbar`.

**Safety — Password Reset & Audit**
17. **Unit 16.1: Password Reset & Email Verification** ✅
    - Forgot Password flow, reset landing page, email verification enforcement.
    - **Critical:** Uses `{{ .TokenHash }}` (not PKCE `?code=`) to avoid Next.js SSR cookie race. Supabase SMTP is Resend (Free Tier rate limits bypassed).
18. **Unit 16.2: User Lifecycle** ✅
    - Soft delete (`is_active` on User), force password reset (`requires_password_reset`), role change with audit trail.
    - Enforced in `app/dashboard/layout.tsx` (redirects inactive users and forced-reset users).
    - `UsersTable` has Status column + Lifecycle actions (Change Role, Force Reset, Deactivate/Reactivate).
19. **Unit 16.3: Audit Log System** ✅
    - New `AuditLog` Prisma model + migration `20261115211407_add_audit_log_system`.
    - `logAudit()` helper in `lib/actions/audit-actions.ts` (never throws — audit failures don't roll back main transactions).
    - Wired: User mutations (6 actions) + Church mutations (3 actions) + Region mutations (2 actions: `REGION_CREATED`, `REGION_UPDATED`) + KCB webhook (`PAYMENT_RECEIVED` with allocations, called AFTER the transaction).
    - `/dashboard/audit-logs` UI page built — search, entity/action filters, column sort, checkbox selection, bulk export, RBAC gate, Forensic Snapshot Dialog.
    - Sidebar "Audit Logs" nav item added under `isNationalLevel` branch.
    - Verification: `tsc` + `lint` + `build` (22/22 pages) all clean.

**Client Admin Roles**
20. **Unit 16.5: Client Admin Roles (FINANCE_ADMIN / OPERATIONS_ADMIN)** ✅
    - Separation of Duties enforced. `FINANCE_ADMIN` handles money; `OPERATIONS_ADMIN` handles registry/users.
    - Migration `20261116013856_add_finance_operations_admin_roles` applied cleanly.
    - RBAC helpers added to `lib/auth/roles.ts`. Server-side guards in `lib/auth/guards.ts`. Applied to all Church, Region, and User mutations.
    - Sidebar conditionally renders "Users" (Operations only) and "Mock KCB" (Finance only).
    - SYSTEM_ADMIN remains the Super Admin. Protected accounts can only be modified by SYSTEM_ADMIN.
    - Verification: `tsc` + `lint` + `build` (22/22 pages) all clean.

**Enhancement — Dashboard Polish**
21. **Unit 15.10: Executive Command Center (Dashboard V2)** ✅ (this session)
    - Overhauled the National Dashboard layout to prioritize executive decision-making over generic data reporting.
    - **Tier 1 (Command Bar):** Hero Card (Expected-to-Date vs Target), Action Center (Arrears count + CTA to SMS).
    - **Tier 2 (Bucket Health):** Isolated Annual and Monthly KPIs, Compliance Snapshot (Counts, not percentages), Network Coverage KPI.
    - **Tier 3 (Analytics):** Arrears Aging Distribution (0-30, 31-60, 61-90, 90+ days) replacing the Doughnut chart.
    - **Tier 4 (Accountability):** Leaderboard with Arrears column + Region Breakdown Dialog, Live Feed moved to right side (5 cols).

> **Note on 15.8 and 15.9:** The original `15.8 (Dashboard Experience Polish)` and `15.9 (Dashboard Mini Tables)` units were **superseded by Unit 15.10 (V2 Dashboard)**. The V2 architecture absorbed the interactive live feed (Tier 4), replaced the doughnut chart with arrears aging (Tier 3), and added the region breakdown modal (Tier 4). Any residual sub-items (e.g., church profile modal on row select, functional "My Profile" link) can be verified during UAT and addressed as micro-fixes if needed.

**Major Features — Reconciliation, Reporting & Payment Flows**
22. **Unit 17: Reconciliation, Manual Entry & Write-Offs** ✅ (Merged — PR #44 + verification fixes)
    - **Migrations:** `20261116034805_add_reconciliation_and_writeoffs` + `add_cheque_payment_method`.
    - **4 New Models:** `UnmatchedPayment`, `ResolutionPattern` (Solutions Bank), `WriteOff`, `PendingPayment`.
    - **2 New Fields:** `Church.is_defunct`, `Payment.source`.
    - **Enum Update:** `PaymentMethod` now includes `Cheque`.
    - **Webhook:** Captures unmatched payments with fuzzy suggestions, returns 200 instead of 404.
    - **Four-Eyes:** KES 20,000 threshold; 90+ arrears always escalate; write-offs always escalate.
    - **Solutions Bank:** Learns from every resolution, checked before Levenshtein.
    - **Defunct handling:** Excluded from compliance %, regional scores, SMS lists, dropdowns.
    - **UI:** 5 pages under `/dashboard/reconciliation`, 7 components, sidebar badge.
    - **Gate:** `tsc` + `lint` + `build` (27/27 pages) clean.
    - **Verification:** All 8 manual tests passed (Test 8 re-run after Solutions Bank precedence fix). Two security issues hardened (four-eyes self-approval). Local Church dashboard write-off awareness added post-handoff.
    - **Deferred:** `?tab=pending` hub card commented out (duplicate of Pending Approvals) — tracked in Unit 17.5.

22.5. **Unit 17.5: System UI Wiring & Polish** (Post-Unit-17 cleanup, pre-Unit-18)
    - Audit and wire any un-wired components from Unit 17 (e.g., `Pending Payments` hub card — currently commented out pending a real `?tab=pending` destination).
    - Layout-collapse sweep: `min-w-0` and grid-wrapper audit across KPI cards and detail pages (some fixed in Local Church dashboard during Unit 17 verification).
    - Label/route mismatches, unused-component wiring, dialog-width consistency.
    - Feeds into Unit 18 so the Reporting Overhaul starts on clean UI ground.

23. **Unit 18: Comprehensive Reporting Overhaul** (NEXT after 17.5)
    - 14+ reports across National/Regional/Local.
    - YoY comparison, Allocation Breakdown, Inactive Church Report.
    - Feeds on new write-off + unmatched data from Unit 17.
    - Replaces the current minimal `/dashboard/reports` page.

23.1. **Unit 18.2.1: Score Axis Instrumentation** (DEFERRED 2026-11-19, pending client clarification)
    - Currently the 40/30/20/10 formula runs on one real axis (`compliancePct`) plus three hardcoded placeholders (`timelinessPct`, `reportingAccuracy`, `leadershipEngagement`).
    - Blocked: client must define each axis (business meaning, formula, data source, 40/30/20/10 weight) before any spec can be authored.
    - Do not schedule until those definitions are recorded in `progress-tracker.md` → `## Open Questions`.

23.2. **Unit 18.2.2: Arrears Aging Drillable + Prepayment / Credit Position** ✅
    - (a) Drillable Arrears Aging — completed 18.2.2a, merged PR #53 (`c9b05b2`).
    - (b) Prepayment / Credit Position — completed 18.2.2b, merged PR #54 (`5200632`).
    - Both read-only, no schema change. Registered as new slugs in `lib/utils/report-registry.ts`; no new page files. Build stayed 28/28.

23.3. **Unit 18.3: Reconciliation Reporting — Payment Intake Health** (NEXT)
    - Three National-only reconciliation health reports over the `UnmatchedPayment` and `Payment` (source='Webhook'|'Resolved') tables.
    - (a) `payment-intake-volume` — webhook flow per day, Straight-Through Rate, manual intervention rate, rejection rate.
    - (b) `payment-unmatched-backlog` — current-state aging snapshot with KES value at risk.
    - (c) `payment-sla-aging` — 72h SLA compliance over actioned items, bucketed by time-to-action.
    - One additive migration: three preventive indexes on `UnmatchedPayment` (`created_at`, `reviewed_at`, `status+created_at`). No model changes.
    - Registered as three new slugs on the existing `[report]` route. Build stays 28/28.


24. **Unit 19: Guided Payment Flow (Pay Now Wizard)**
    - **19a — Schema:** `PaymentIntent` v2 with `channel`, `provider_request_id`, `provider_receipt`, `provider_result_code`, `raw_callback`; composite indexes; extend Invariant 3. No external dependency.
    - **19b — Manual wizard:** 5-step wizard with payment priority (FIFO arrears → current → prepayment), manual instructions for M-Pesa Paybill / KCB app / Equity app, and polling verification against `Payment` / `UnmatchedPayment`. No bank API call. Permanent fallback channel.
    - **19c.1 — Ledger Writer & Adapter Contract:** Credential-independent scaffolding. Single `Payment` write path via `lib/payments/ledger-writer.ts`. Provider interface in `lib/payments/providers/types.ts`. STK callback route stub. `PaymentIntent` unique constraint on `provider_request_id`. Zero new pages.
    - **19c.2 — STK Push (sandbox):** `lib/payments/providers/kcb-buni.ts` and `equity-jenga.ts` behind the shared adapter; `initiateStkPush` server action; Jenga status query fallback; KCB callback-first fallback. Both providers verified in their sandboxes. KCB query 500 → `Pending`, never `Failed`. Jenga truth = IPN, not STK callback. Requires sandbox credentials.
    - **19d (Unit 19.5) — Go-live:** Production credentials, `PAYMENT_PROVIDER_MODE=live`, IP-allowlist callbacks, rate-limit monitoring. Blocked on KCB Go-Live and Equity Live Onboarding approvals.

**Onboarding & Support**
25. **Unit 20: In-App Help & Onboarding**
    - Tooltips, contextual help cards, `react-joyride` tour, `/help` page, help drawer.
    - Status: ✅ COMPLETE. First-party Guided Tour (no react-joyride); Help drawer built on protected Sheet primitive with inline styles bypass.

### Phase 4.5: Post-Unit-20 Enhancements

25.5. **Unit 20.5: Navigation Parity & Cross-Linking** — ✅ COMPLETE
    - Regional table church names become links to `/dashboard/churches/[code]`. National church table gains "View Details" dialog with "Go to Church Page" CTA. `EntityBackButton` (`router.back()` with list-page fallback) replaces hardcoded `<Link>` back buttons on region and church detail pages. Fixes leaderboard → region → Back navigation.
    - No schema change. Build count 29/29.

25.6. **Unit 20.6: Regional Church Deletion Requests** — ✅ COMPLETE (Phase A merged at PR #61, `7083ffa`; Phase B on branch `feat/20.6b-church-deletion-requests`, ready for PR)
    - **20.6a (Phase A) Soft Delete Foundation:** `Church.deleted_at DateTime?` replaces hard delete in `deleteChurch`. Migration `20261121145153_add_church_soft_delete`. Soft-delete filter swept across 13 files. Financial disclosure registers (Write-Off, Defunct) preserve deleted churches with `church_deleted` annotation (IFRS 9 / IPSAS 29). Money-ledger views preserve deleted-church payments via `buildPaymentWhere` (deliberately unfiltered). `deleteChurch` preconditions match Phase B approval path (no Pending staging). Pre-existing "Edit Church" bug in `regional-table.tsx` fixed in-session. Build count 29/29.
    - **20.6b (Phase B) Request Workflow + Approval Queue:** ✅ COMPLETE — 9 server-action exports + `getPendingDeletionsForMyRegion` UX helper in `lib/actions/church-deletion-request-actions.ts`; new guard `verifyChurchDeletionRequestAccess` (Regional-only, region-scoped, Invariant 2); `ChurchDeletionRequest` model (migration `20261123010107_add_church_deletion_request`, follows `WriteOff` String-status precedent); `softDeleteChurchTx` extracted to `lib/church/soft-delete-tx.ts` shared by both deletion paths; domain-specific SLA constants (`CHURCH_DELETION_SLA_YELLOW_DAYS = 3`, `CHURCH_DELETION_SLA_RED_DAYS = 7`) with reconciliation 7/30 untouched; `<SlaBadge>` gains optional `redSuffix` prop. UI: `<RequestChurchDeletionDialog>` on regional table row menu (disabled with tooltip if a Pending request already exists — map-based `getPendingDeletionsForMyRegion`, not per-row queries), `<MyDeletionRequestsTable>` + `<Tabs>` on the regional dashboard (Churches / My Deletion Requests, `keepMounted` preserving sort/pagination across tab switches), National queue at `/dashboard/church-deletion-requests` (`<ChurchDeletionRequestsTable>` + `<ApproveChurchDeletionDialog>` + `<RejectChurchDeletionDialog>`), pending-deletion banner on the church detail page (piggybacked on the existing `findUnique` include, no extra round-trip), sidebar badge gated on `isOperationsAdmin(role) || role === 'NATIONAL_TREASURER'`. Four-eyes enforced server-side on both approve and reject (`proposed_by !== reviewed_by`); the KES 20,000 threshold does NOT gate deletion (registry action, not financial). Approval-time blocking re-checks for Pending `PendingPayment` / `WriteOff` / `UnmatchedPayment` (matches direct `deleteChurch` — precondition consistency). Cancellation path for Pending requests. Audit: four new events (`CHURCH_DELETION_REQUESTED`, `CHURCH_DELETION_CANCELLED`, `CHURCH_DELETION_APPROVED`, `CHURCH_DELETION_REJECTED`), with `CHURCH_DELETED` firing on approval (`metadata.source = 'deletion_request'`, `metadata.request_id`) — two distinct lifecycle events. Gate: `tsc --noEmit` clean, `lint` 0/0, `build` **30/30** (was 29; +1 for `/dashboard/church-deletion-requests`).

25.6.1. **Unit 20.6.1: Regional Dashboard Compliance Alignment** — ✅ COMPLETE + MERGED (PR #61, `31c0122`)
    - `regional-actions.ts` combined-totals compliance replaced with strict-bucket via `isChurchCompliant`. `is_defunct` excluded from counters and denominator; `Defunct` badge added to `regional-table.tsx`. Same fix applied to `region-actions.ts` (`getRegionsWithStats`, `getRegionStats`, `getSingleRegionStats`), which also received the missing Phase A `deleted_at: null` sweep filter (Phase A gap). Three files, zero migrations. Gate 29/29. Commit 2 after Phase A (`7083ffa`).

**Breakthrough — Real Bank Sandbox**
26. **Unit 21: KCB Sandbox Integration** (Blocked on client credentials)
27. **Unit 22: Equity Sandbox Integration** (Blocked on client credentials)

**Polish — As Time Allows**
28. **Unit 23: Profile Settings** — ✅ Spec authored (`context/specs/23-profile-settings.md`)
    - Nested route `/dashboard/settings/profile` replacing the flat `/dashboard/settings` page (which becomes a redirect). Editable bio-data form (`first_name`, `last_name`, `phone`, `bio`, `profile_photo_url`) against the session user's own `User` row. Self-scoped `updateUserProfile` action (no guard wrapper — session-derived actor, follows the `clearPasswordResetFlag` precedent). New `USER_PROFILE_UPDATED` audit event for identity fields only (bio and photo URL are cosmetic and not audited). Sidebar display name and avatar propagate without a hard refresh. No schema change, no migration.

28.1. **Unit 23.5: System Configuration** — ✅ COMPLETE (spec authored `context/specs/23.5-system-configuration.md`; implementation shipped, gate 32/32)
    - Read-only display of `lib/constants.ts` values (`FOUR_EYES_THRESHOLD`, `ARREARS_CRITICAL_DAYS`, `PAYMENT_INTENT_AMOUNT_CEILING`, both reconciliation SLA pairs, deletion SLA pairs, `PAYMENT_INTENT_EXPIRY_MINUTES`) and `BANK_ADAPTER_MODE`. Role-gated management link-outs (Users, Regions, Churches, Reconciliation, Reports, Audit Logs) for national roles. National-only tab; all other roles see the Profile tab only.
    - **No editable persistence** in 23.5 — editing org-level config requires a `SystemConfig` model, which is a schema unit and will be scheduled separately.
    - **Two exclusions from the old item 28:** *Users* tab stays its own operational surface (`/dashboard/users`) — folding it in would dilute the Unit 16.5 separation of duties; *SMS Templates* requires a `SmsTemplate` model — a schema unit, deferred.
    - **Fee amounts:** extracted in Unit 20.7. `ANNUAL_FEE` (5,000), `MONTHLY_FEE` (500), and `ANNUAL_FEE_DUE_THROUGH_MONTH` (3 — March) live in `lib/constants.ts`. Card 1 "Financial Controls" now renders the two fee rows at the top.
28.2. **Unit 23.6: Profile Photo Upload** — ✅ COMPLETE (gate 32/32)
    - Implements binary storage exception in Supabase Storage (`avatars` bucket). Adds self-scoped `uploadProfilePhoto` server action with 2MB limit and MIME validation. Replaces initials with uploaded avatars in the Settings profile card and sidebar navigation.
29. **Unit 24: 2FA for National HQ + SYSTEM_ADMIN**
30. **Unit 25: Dynamic Fund Architecture** (Migrate `PaymentType` enum → `Fund` table)
31. **Unit 26 / 27C: Pastorate Layer Activation** — ✅ **COMPLETE** (2026-12-19). Client decision 2026-12-18: "handle it once and for all". 10 code steps shipped across branch `feat/27c-pastorate-activation`: (1) `isPastorateLevel` predicate + `PASTORATE_ROLES` in `roles.ts`; (2) `buildChurchWhere` / `buildPaymentWhere` pastorate branches scoped to `dbUser.pastorate_id` with `FAIL_CLOSED_ID` fallback (Invariant 2) + inline-string-to-predicate cleanup; (3) `/dashboard` redirect with misconfigured-user error guard; (4) sidebar pastorate branch; (5) Context Switcher N-view extension; (6) `/dashboard/pastorate` tier dashboard (action + page + 3 components); (7) Regional Chairman → Pastorate Pastors tab + `sendPastorateReminder`; (8) pre-provision dialog re-enabled (`PASTORATE_PASTOR` + required `pastorate_id`); (9) National pastorate management (`createPastorate` / `updatePastorate` + list + create dialog + region detail section); (10) church ↔ pastorate assignment UI (dialog selectors + Pastorate columns on church-table and regional-table + server-side `region_id` match validation). Guard audit passed — all 4 spec-named guards deny `PASTORATE_PASTOR` cleanly (oversight tier). Gate: `tsc` clean, `lint` 0/0, `build` **37/37** pages (was 36; +1 for `/dashboard/pastorate`). Zero migrations. Zero protected files. Spec: `context/specs/27c-pastorate-activation.md`.
32. **Unit 27: Google Workspace Identity, Matrix Roles & Enterprise Communications**
    - **Phase A (Identity & Matrix Roles)** — ✅ COMPLETE (2026-12-17). Google OAuth on `@maranathafaithassemblies-ke.org`; `PASTORATE_PASTOR` role in enum; `User` schema with `pastorate_id`, `google_workspace_id`; Context Switcher for dual-role users; pre-provisioning onboarding for Ops Admin; OAuth callback route.
    - **Phase B.1 (Transactional Email & Outbox)** — ✅ COMPLETE (2026-12-17). Postmark `outbound` stream + `NotificationOutbox` + Inngest worker (`processOutboxEvent`, `sweepPendingOutbox`); HTML receipt + statement templates; `queueReceiptNotifications` writes SMS + EMAIL inside payment transaction.
    - **Phase B.2 (Broadcast Email & CRM Segmentation)** — ✅ COMPLETE + QA GREEN (2026-12-19). `BroadcastCampaign` / `BroadcastRecipient` / `EmailOptOut` models; `User.title` field; `NATIONAL_SECRETARY` role + `isNationalSecretary` / `isNationalOverseer` predicates; `verifyCommunicationsAccess()` guard; Inngest fan-out (`processBroadcastCampaign` → `processBroadcastBatch`, 100-recipient chunks, `broadcast` stream); `sweepBroadcastCampaigns` cron; `/api/webhooks/postmark` (bounce/complaint → `EmailOptOut`); `/dashboard/communications` UI.
    - **Phase B.2.1 (Finance Admin four-eyes for broadcasts)** — DEFERRED. Brief specified Finance Admin drafts with National Treasurer approval. Add `status = 'PendingApproval'`, `proposed_by`, approval/reject actions mirroring `PendingPayment`. Trigger: client requests.
    - **Phase B.2.2 (Sweep race fix — Issue 5)** — DEFERRED. Add `retry_count` to `BroadcastRecipient` + claim-on-update before Postmark send. Trigger: any observed duplicate email OR next broadcast-adjacent schema unit.
    - **Phase B.3 / 27D (Communications UX upgrade — enterprise broadcast)** — ✅ **COMPLETE (2026-12-26).** Branch `feat/27d-communications-ux`; Part A `ed1874b`; Part B this commit — migration 18 `20261226102221_add_broadcast_enterprise_fields`. **Part A:** full-page TipTap composer, sanitize allowlist (`sanitize-html`), `{{salutation}}` insert + rendered preview + test send, audience preview with opt-out visibility, RFC 8058 unsubscribe (`/api/unsubscribe`) + `List-Unsubscribe` headers, per-stream From (`POSTMARK_BROADCAST_FROM_EMAIL`, fail-closed), draft/send/cancel lifecycle, campaign detail page with per-recipient status + export, Postmark `Delivery` → `Delivered`. **Part B:** claim-based dispatch fixing Issue 5 (`lib/email/broadcast-dispatch.ts`, Pending→Sending+claimed_at, transient/permanent taxonomy, stale-claim sweep), scheduling/unscheduling, per-campaign Reply-To, retry-failed, attachments + inline images via private Supabase bucket `broadcast-attachments` (service-role admin client), template library (`BroadcastTemplate`, load/save/manage). Gate: `tsc` clean, `lint` 0/0, `build` 41/41. **Out of scope (deferred):** notification centre, open/click tracking, bounce-rate auto-pause, Finance-Admin four-eyes (27B.2.1).
    - **Phase B.4 / 27E (Email alias + Workspace admin setup)** — **✅ COMPLETE (2026-12-21).** Google Workspace Group `receipts@maranathafaithassemblies-ke.org` created (Owner: Gilbert; Treasurer Workspace user deferred — paid licence); `POSTMARK_FROM_EMAIL` switched on Vercel + local `.env` + `.env.example`; Postmark webhook URL re-registered to `https://maranatha-church-app.vercel.app/api/webhooks/postmark?token=…` (Verified); decision 8 — hardcoded fallback sender removed → fail-closed `getPostmarkFromEmail()` (`lib/email/postmark.ts` + 2 call sites in `lib/inngest/functions.ts`); decision 9 — two stale `maranatha.org` UI strings fixed (`app/login/page.tsx`, `components/layout/app-sidebar.tsx`); Inngest Free plan concurrency fix (`process-broadcast-batch` 10→5); Vercel Deployment Protection bypass secret pasted into Inngest integration. Verification: transactional + broadcast receipts From `receipts@…` (`outbound` + `broadcast` streams). **Per-stream From separation (`POSTMARK_BROADCAST_FROM_EMAIL`) deferred to 27D.** W5 follow-up: re-register webhook against the `app.` subdomain after cutover.
    - **Unit 27F (Financial Sync Audit & Dashboard KPI Review)** — ✅ **COMPLETE (2026-12-22).** Rewrote `getAgingBuckets` as FIFO due-date aging (Σ Combined = net outstanding by construction: 7,000 / 2,000 / 2,000 / 38,000 = 49,000); added `getChurchOverallStatus` and synced every overall-status surface (Paid 3 · Partial 5 · Overdue 3 · N/A 0); Honest Hero (Expected-to-Date 111,000 · Target 111,000 · 2026 cash 233,510); chart-local range toggle Last 7 Days / Last 6 Months / This Year / All Time with Hero parity; Decision 11 complete-surface sync (status:'Paid' filters, strict-bucket outstanding in pastorate/regional/region actions, real allocations to isChurchCompliant, ComplianceRow.compliant, per-bucket net credit, count-free subtitles); 6 new constants in lib/constants.ts. Zero migrations.

    ### Deferred workstreams (W1–W7) — see `progress-tracker.md` → `## Deferred Workstreams`
W1 QA mock-data cleanup · W2 bulk onboarding 1,600+ users · W3 complete system documentation · W4 training presentation · W5 marketing site + system subdomain + email aliases · W6 Pre-Provision dialog field completeness (RESOLVED in 27B.2) · W7 Pastorate View (now 27C)

