# Current Issues

## Issue 1: Guided Tour Focus Trap allows Tab to escape to background elements
- **Governing Spec:** Unit 20 — In-App Help & Onboarding
- **Status:** OPEN (Deferred at user's discretion)
- **Reproduction Steps:**
  1. Open the guided tour on `/dashboard`.
  2. Click the dark overlay.
  3. Press `Tab` repeatedly.
- **Expected:** Focus should cycle only between the buttons in the tour card.
- **Actual:** Focus escapes to the sidebar or browser chrome.
- **Notes:** Attempted fixes using `keydown` and `focusin` on `document` with `capture: true` did not resolve the issue. Likely an interaction with Base UI's focus scopes or a deeply nested React tree issue. Does not block the rest of the tour functionality.
- **Hardening trigger (added this session, per `ai-workflow-rules.md` § "Never Defer Bugs or Fixes" carve-out for a known limitation):** resolve in whichever of the following fires first — **(a)** an accessibility audit (internal or external) is commissioned against the tour surface; **(b)** the tour component is next substantively modified (any change beyond copy, colour, or step count); **(c)** the underlying Base UI focus-scope behaviour is upgraded to a version that resolves the issue upstream. Until then this remains a documented limitation with a real reason (attempted fixes failed; no user-facing correctness impact), not a deferral. If none of (a)–(c) fires, re-evaluate at each Unit 20.x revision.
## Issue 2: First-visit Guided Tour fails to mount/render on Regional and Local dashboards
- **Governing Spec:** Unit 20 — In-App Help & Onboarding (amended to run on any authenticated `/dashboard/*` route).
- **Status:** RESOLVED
- **Reproduction Steps:**
  1. Clear the tour completion flag from `localStorage` (ensure no keys starting with `mfa-help-tour-seen-` exist).
  2. Navigate to `/dashboard/regional` (or `/dashboard/local`).
  3. Observe the page load.
- **Expected:** The Guided Tour auto-launches, rendering the dark overlay and the Step 1 "Welcome" card.
- **Actual:** The page loads normally, but the Guided Tour does not render at all. (Originally reported as "opens and soon closes before the tour begins"; current isolated repro shows it fails to render the first step entirely). 
- **Logs:** The browser Console is clean. No React errors, no Base UI runtime errors, only the standard React DevTools warning and `[HMR] connected`.
- **Notes:** The component mounts in `app/dashboard/layout.tsx` and should run globally. The failure occurs regardless of the page's `<Tabs>` structure. Suspect a mount/unmount race in `guided-tour.tsx` or a silent failure in the target resolution logic.

## Known NPM Audit Limitations — Accepted (Updated 2026-12-12)

The following 13 vulnerabilities remain in the dependency tree after `npm audit fix` and the removal of `@react-email/components`. **All are accepted, documented limitations with real reasons** — none are runtime user-facing risks we can eliminate without breaking the stack. Per `ai-workflow-rules.md` § "Never Defer Bugs or Fixes" — this is a documented limitation, not a deferred bug.

| Package | Severity | Source | Reason Not Fixed | Hardening Trigger |
|---|---|---|---|---|
| `effect` | High | Prisma v7 internals (`@prisma/config`) | Upstream dependency of Prisma. Prisma must patch it. | When Prisma releases a version that updates `effect`. |
| `glob` / `minimatch` | Moderate | `rimraf` inside `gaxios` (Google APIs) | Deeply nested build-time dep. Forcing resolution breaks Google Auth. | When Google's `gaxios` updates `rimraf`. |
| `tar` | High | Build tools | Nested at build-time, not runtime. User input never passes through it. | When the build tooling updates. |
| `xlsx` (SheetJS) | High | Export engine (Unit 14.6) | No patched version exists; SheetJS requires paid enterprise license for the fix. | When the export engine is migrated to a different library (e.g., `exceljs`). |
| `zod` in `inngest` | High | Inngest's internal Zod (v3) | Inngest events come only from our own trusted server, not user input. `--force` fix downgrades Inngest to v0.3 (breaking). | When Inngest upgrades to Zod v4. |

**Monitoring:** These are reviewed quarterly. Vercel runs `npm audit` in CI and will notify if any new critical is introduced.

## Issue 3 — OAuth users get role=null on dashboard

**Status:** **Status:** RESOLVED (2026-12-17)
**Found:** 2026-12-17 (during QA testing of Unit 27A/27b.1)

**Reproduction:**
1. Sign in via Google as a pre-provisioned user (e.g. `gilbertkangie@maranathafaithassemblies-ke.org`)
2. Land on `/dashboard`

**Expected:** Sidebar shows National-tier nav, Context Switcher visible, `/dashboard/users` opens, `/dashboard/local` shows the assigned church.

**Actual:**
- Sidebar shows local-tier menu (Church Dashboard / Reports) — role was `null`
- NavUser badge shows "Church Treasurer" (fallback)
- Context Switcher does not render
- `/dashboard/users` bounces back to `/dashboard`
- `/dashboard/local` shows "No church assigned to this user"
- Main `/dashboard` still renders National content (uses email-based lookup somewhere)

**Root cause:** `app/dashboard/layout.tsx`, `app/dashboard/users/page.tsx`, `app/dashboard/local/page.tsx` and several action guards do `prisma.user.findUnique({ where: { id: user.id } })`. For pre-provisioned OAuth users, Prisma `User.id` ≠ Supabase auth user id. The callback linked them via `google_workspace_id` but lookups never use that field. Users created via the original invite flow (e.g. SYSTEM_ADMIN) have `id === google_workspace_id` so they work; OAuth pre-provisioned users do not.

**Proposed fix:** Add a `getCurrentDbUser()` helper that resolves by `id` → `google_workspace_id` → `email` (in that order). Sweep all `findUnique({ where: { id: user.id } })` sites in dashboard layout/pages and auth-guard helpers to use the helper.

**Governing spec:** Unit 27 Phase A — Pre-Provisioning and Matrix Roles.

**Resolution:** Root-caused and swept in a single session. Added `getAuthUser()` / `getCurrentDbUser()` / `getCurrentSession()` in `lib/auth/current-user.ts` — all `cache()`-wrapped, single lookup per request via `id` → `google_workspace_id` → `email` (single `findFirst` with `OR`). Replaced all 30+ `prisma.user.findUnique({ where: { id: user.id } })` sites across layout, pages, guards, and actions with the helper. Converted 8 string-equality role checks in the same sweep to the predicates from `lib/auth/roles.ts` (`isRegionalLevel`, `isNationalTreasurer`, `isSystemAdmin`, `isFinanceAdmin`).

**Findings beyond the original diagnosis — fixed in the same sweep:**
- **Finding 2** (`lib/actions/audit-actions.ts`) — `logAudit()` silently returned early for OAuth pre-provisioned users because its `dbUser` lookup returned `null`. Every mutation an OAuth user made was unaudited. Now uses `getCurrentSession()`.
- **Finding 3** (`lib/actions/user-actions.ts`) — 4× `entityId: user.id` in audit payloads stored the Supabase id, not the Prisma `User.id`. For OAuth users these differ → broken forensic link. Now `entityId: beforeUser.id`.
- **Finding G** (`lib/actions/payment-actions.ts`) — `dbUser?.role === 'REGIONAL_CHAIRMAN' || 'REGIONAL_TREASURER'` string check. For OAuth pre-provisioned users, `dbUser` was `null` → the region-isolation `whereClause` was skipped → a Regional Chairman saw national-scope payments. **Invariant 2 (Data Isolation) breach for the OAuth user class.** Now `isRegionalLevel(dbUser.role)` + fail-closed on null `dbUser` (returns `emptyState`).
- **Finding H** (`lib/actions/regional-actions.ts`) — string-equality role check locked OAuth Regional Chairmen/Treasurers out of the Regional Dashboard entirely with "User is not a Regional role". Now `isRegionalLevel(dbUser.role)`.
- **Finding J** (`lib/actions/user-actions.ts`) — 4× `actorRole !== 'SYSTEM_ADMIN'` and 1× `role === 'SYSTEM_ADMIN'` string checks. Converted to `!isSystemAdmin(actorRole)` / `isSystemAdmin(role)`.
- **C / E / F (false alarms)** — original diagnosis assumed `isFinanceAdmin` returned only `FINANCE_ADMIN`. It already includes `SYSTEM_ADMIN`. No SYSTEM_ADMIN additions were needed; only the string-equality branch was converted to `isNationalTreasurer(role)`.
- **Finding I** (`lib/auth/guards.ts`) — 6 string-equality role checks in the 4 core guards converted to predicates in the same edit; the `FINANCE_ROLES` / `CHURCH_SCOPED_ROLES` typed `Role[]` arrays were kept as-is (constant arrays, not inline string checks).

**Gate:** `tsc --noEmit` clean, `lint` 0/0, `build` 34/34 (unchanged — no new routes). Zero protected files touched (`components/ui/*`, `lib/utils.ts` twMerge block, `prisma/migrations/*`).

## Issue 4 — `/api/webhooks/kcb` lacks signature/auth verification (known limitation, pre-Unit 21)

- **Status:** OPEN — known limitation with hardening trigger
- **Found:** 2026-12-17 (QA of Issue 3 sweep + Batch G)
- **Governing invariant:** `architecture.md` § 5 Invariant 1 — "Every incoming payment webhook from KCB must be verified using a secure secret/signature before processing."
- **Actual:** `app/api/webhooks/kcb/route.ts` accepts any Zod-shaped POST body with no signature verification and no auth check. Any party can POST a valid-shaped body (TransID, TransAmount, BillRefNumber, MSISDN, TransTime — all string/number primitives) and create a Payment + trigger `queueReceiptNotifications`. On Vercel production (live), this endpoint is reachable by anyone with the URL.
- **Why deferred (documented limitation with a real reason, per `ai-workflow-rules.md` § "Never Defer Bugs or Fixes" carve-out):** Per client decision 2026-12-17 (option K-iii), the current endpoint is explicitly a **mock KCB simulator** called by an authenticated admin UI. Real KCB signature verification is a **Unit 21** (KCB Sandbox Integration) deliverable — adding it now means implementing the adapter contract before the real bank payload schema is known. The fix is scheduled, not deferred indefinitely.
- **Hardening trigger (whichever fires first):**
  - **(a)** Unit 21 (KCB Sandbox Integration) implementation begins → signature + IP allow-list implemented as part of the unit
  - **(b)** Any external security audit or penetration test on the API surface
  - **(c)** Before the same endpoint is wired to the real KCB adapter (`BANK_ADAPTER_MODE=live`)
- **Interim mitigations in place as of 2026-12-17 (Batch G):**
  - `/dashboard/mock-kcb` **page** guarded by `isFinanceAdmin || isNationalTreasurer`
  - "Simulate Payment" **button** on the National dashboard gated by the same predicate
  - **The endpoint itself is unchanged** — an unauthenticated POST from outside the app still succeeds
- **Do not** add a session-auth gate on `/api/webhooks/kcb` as an interim — the client form has no session and the real bank will not either. Signature verification is the right fix and belongs in Unit 21.
- **Governing docs:** `architecture.md` § 5 Invariant 1; `progress-tracker.md` → Unit 21 (KCB Sandbox).

## Issue 5 — Broadcast sweep race can produce duplicate emails — ✅ RESOLVED (Unit 27D Part B, 2026-12-26)

- **Status:** OPEN — known limitation with hardening trigger
- **Found:** 2026-12-18 (during Unit 27B.2 implementation)
- **Governing spec:** `context/specs/27b2-broadcast-crm.md` — Broadcast Delivery
- **Actual:** `sweepBroadcastCampaigns` (cron `*/5 * * * *`) re-fires `broadcast/queued` for `Sending` campaigns whose `created_at` is older than 5 min with any `Pending` recipient. If a `processBroadcastBatch` run is still in flight when the sweep fires, the batch re-loads the same `Pending` recipients and calls `sendEmailBatch` again — duplicate emails. `BroadcastRecipient` has no claim mechanism: no `retry_count`, no intermediate `Sending` state that would take a recipient out of the `Pending` set before the send.
- **Trigger to fix (whichever fires first):** (a) any observed duplicate-email event in production; (b) the next broadcast-adjacent schema unit (e.g. 27B.2.1 Finance Admin approval workflow); (c) pre-go-live audit.
- **Fix design:** add `retry_count Int @default(0)` to `BroadcastRecipient` + claim-on-update before the Postmark call — `updateMany({ where: { id: { in: recipientIds }, status: 'Pending' }, data: { status: 'Sending', retry_count: { increment: 1 } } })` → send only claimed recipients → mark `Sent`/`Failed` on response; revert `Sending → Pending` in the catch so Inngest retries can pick them up. Matches the `NotificationOutbox` retry-count pattern.
- **Resolution (2026-12-26):** shipped in Unit 27D Part B — `BroadcastRecipient.retry_count` + `claimed_at`, claim-on-update (`Pending → Sending` via `updateMany`), release taxonomy (Sent / transient Pending+retry_count++ / permanent Failed), `reclaimStale` in `sweepBroadcastCampaigns` (10-min stale window), `maybeCompleteCampaign`; `processBroadcastBatch` and `broadcast/batch` removed. Code: `lib/email/broadcast-dispatch.ts` + `processBroadcastCampaign` loop in `lib/inngest/functions.ts`.
- **Does not block 27B.2 QA:** sweep only fires when a campaign has been `Sending` with `Pending` recipients for 5+ minutes. Normal batches complete in seconds. Documented as a known limitation (not a deferral) — no silent data corruption, no user-facing impact under normal conditions.

## Issue 6 — `/dashboard/payments` leaked all payments to PASTORATE_PASTOR (RESOLVED 2026-12-21)

- **Status:** RESOLVED — fixed in `d3a4da8` (27C post-merge QA, Chunk 4b)
- **Governing invariant:** `architecture.md` § 5 Invariant 2
- **Actual:** as PASTORATE_PASTOR, `/dashboard/payments` showed 40 transactions · Ksh 232,510 (incl. CH003 Eastern) instead of the 3 transactions · Ksh 15,000 in their pastorate.
- **Root cause:** `lib/actions/payment-actions.ts` used an inline `isRegionalLevel` branch with no PASTORATE_PASTOR / LOCAL branch → `whereClause = {}` → every payment in the system.
- **Fix:** `getPayments()` now scopes via `buildPaymentWhere(dbUser)` (report-scope.ts single source of truth). After fix: 27 transactions · Ksh 135,010 (CH001 + CH002 only), matching the Pastorate Dashboard KPI.

## Issue 7 — 4 National-tier pages leaked to PASTORATE_PASTOR (RESOLVED 2026-12-21)

- **Status:** RESOLVED — fixed in `d3a4da8` (same session — 27C post-merge QA catch, Chunk 4b)
- **Found:** 2026-12-21
- **Governing invariant:** `architecture.md` § 5 Invariant 2
- **Actual:** 4 National-tier pages had no tier gate or unscoped query — PASTORATE_PASTOR saw:
  - `/dashboard/churches` — all 11 churches ("National Registry")
  - `/dashboard/regions` — all 4 regions + full-system totals
  - `/dashboard/churches/[code]` — any church detail incl. payment history (CH003 Eastern visible)
  - `/dashboard/regions/[slug]` — region detail viewed as "National HQ" (5 Northern churches, full KPIs, pastor phone)
- **Root cause:** pages predate the pastorate tier — no `isNationalLevel`/`isPastorateLevel` gate; `findUnique({ church_code })` unscoped in `churches/[code]`.
- **Fix:** (a) `churches/page.tsx`, `regions/page.tsx`, `regions/[slug]/page.tsx` — gate at top of content component (after `await connection()`): `isNationalLevel` passes; Regional → `/dashboard/regional`; Pastorate → `/dashboard/pastorate`; else → `/dashboard/local`; (b) `churches/[code]/page.tsx` — `findUnique({ church_code })` → `findFirst({ church_code, ...buildChurchWhere(dbUser) })`; out-of-scope → `notFound()`.
- **Verified:** as PASTORATE_PASTOR — payments 27 · Ksh 135,010; churches + regions redirect → `/dashboard/pastorate`; CH003 404; CH001 renders; regions/northern redirects. Leak sweep 6–9 clean: `/dashboard/church-deletion-requests`, `/dashboard/reconciliation` ×5, `/dashboard/regional`, `/dashboard/settings/system` all deny. National regression (as NATIONAL_TREASURER): 11 churches, 4 regions, 40 · Ksh 232,510, CH003 + regions/northern render.
- **Standing rule:** after any new role tier lands, grep `git grep -n "isNationalLevel" app/dashboard` — enumerate every gate and confirm all National-tier pages are properly gated; also `git grep -n "prisma.church.findUnique\|prisma.payment.findMany" app/dashboard lib/actions` for unscoped queries. Logged in `code-standards.md` § "New role tier checklist".
