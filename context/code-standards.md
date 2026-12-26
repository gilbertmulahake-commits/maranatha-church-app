# Code Standards

## General
- Keep modules small and single-purpose.
- Fix root causes, do not layer workarounds.
- Do not mix unrelated concerns in one component or route.

## TypeScript
- Strict mode is required throughout the project.
- Avoid `any` — use explicit interfaces, narrowly scoped types, or `unknown` + narrowing.
- Validate unknown external input (especially webhooks) at system boundaries before trusting it.

## Framework (Next.js)
- Default to server components.
- Add `use client` only when browser interactivity requires it.
- Keep route handlers focused on a single responsibility.

## Styling
- Use CSS custom property tokens — no hardcoded hex values.
- Use `tabular-nums` for all financial figures.
- Use `components/ui/*` for standard elements (buttons, inputs). Do not modify them directly. *(Exception: `ui/dialog.tsx`, `ui/alert-dialog.tsx`, and `ui/table-toolbar.tsx` have been globally customized for enterprise standards).*
- **Tailwind Merge:** `lib/utils.ts` is configured to protect custom Figma tokens (e.g., `text-heading-1`). Do not reset `twMerge` to default.

## API Routes, Webhooks & Exports
- Validate and parse all incoming request bodies using **Zod** schemas before any business logic runs.
- Verify webhook signatures immediately upon receiving a request.
- Enforce auth and ownership before any mutation.
- Return consistent, predictable response shapes.
- **Idempotency:** Always query the database to check if a `transaction_id` already exists before inserting a new payment. Ignore duplicates gracefully. **Unit 17:** Idempotency checks BOTH `Payment.transaction_id` AND `UnmatchedPayment.bank_reference` in the KCB webhook. **Unit 19:** STK Push callbacks and status queries extend idempotency to `PaymentIntent.provider_request_id` and `PaymentIntent.provider_receipt`. A payment confirmed via STK Push and also via C2B webhook must produce exactly one `Payment` row. Enforce via database unique constraints, not application check-then-insert.
- **Exports:** All export functionality must go through `lib/utils/export-advanced.ts` (supporting CSV, Excel, and branded PDFs). Do not use raw `Blob` or `URL.createObjectURL` directly in components.
- **Exports (Print):** The PDF export engine supports an `autoPrint` argument which triggers the browser print dialog.
- **Unmatched capture (Unit 17):** When a webhook cannot find its target church, do NOT return 404. Capture it in `UnmatchedPayment` with the top fuzzy suggestion, log `UNMATCHED_PAYMENT_CAPTURED`, and return HTTP 200 so the bank stops retrying.
- **Payload Types:** Server Actions that handle forms (like `createManualEntry`, `proposeWriteOff`, or `updateUserProfile`) MUST accept `FormData` and use `formData.get()`. Do not pass raw objects directly from the client to these specific actions.

## Data and Storage
- Use Prisma ORM for all database queries.
- Metadata and relational data belong in Supabase (PostgreSQL).
- **Financial constants:** Fee amounts, thresholds, and due-date boundaries live only in `lib/constants.ts`. Never inline these values in a server action, report, script, or UI string — import from `@/lib/constants`. Canonical examples: `ANNUAL_FEE`, `MONTHLY_FEE`, `ANNUAL_FEE_DUE_THROUGH_MONTH`, `FOUR_EYES_THRESHOLD`. **Unit 27F additions:** `ARREARS_AGING_BUCKET_1_DAYS` (30), `ARREARS_AGING_BUCKET_2_DAYS` (60), `ARREARS_AGING_BUCKET_3_DAYS` (90), `ARREARS_90PLUS_ESCALATION_PCT` (25), `DASHBOARD_TREND_MONTHS` (6), `DASHBOARD_WEEK_DAYS` (7). `ARREARS_CRITICAL_DAYS` (90) is NOT reused for aging — same value, different semantic (four-eyes critical-arrears threshold, consumed by reconciliation-actions); do not alias. **Exception:** `scripts/` may use relative imports (`../lib/constants`) because scripts run under `ts-node` / `node`, which do not resolve the `@/` alias.
- **Atomic Transactions:** When a single action updates multiple tables (e.g., creating a payment record and updating a church status), use `prisma.$transaction` to ensure all changes succeed or fail together.
- **Shared Types - Enumerate Producers Before Extending:** Types consumed by more than one server action frequently have two independent constructors. Adding a required field to such a type compiles on one producer and breaks the other at `tsc` time. Before extending a shared type, run `findstr /S /C:"<TypeName>" lib\actions\ components\ app\` and enumerate every producer. Precedent: `LocalChurchStats` (Unit 19), `RegionalChurchData` (Unit 20.6.1).

## File Organisation
- `app/` — routes, layouts, page-level composition.
- `components/` — reusable UI components.
  - `components/reports/analytics/` — Unit 18.2 analytics report tables (Collections Summary, Compliance, Regional Scores, YoY Comparison view + chart, Allocation Breakdown, Source/Method).
- `lib/` — server helpers, data access, Prisma client, API integrations.
  - `lib/actions/report-actions.ts` — Read-only report server actions (18.1 core + 18.2 analytics).
  - `lib/utils/export-advanced.ts` — Enterprise export engine (CSV, Excel, PDF).
  - `lib/utils/matching.ts` — Unit 17 Solutions Bank (Levenshtein + pattern learning).
  - `lib/utils/financial.ts` — Cumulative ledger helpers + `isChurchCompliant` (Unit 18.2 compliance single source of truth).
  - `lib/utils/report-scope.ts` — `buildChurchWhere`, `buildPaymentWhere`, `scopeByRole` (Unit 18.1 + 18.2).
  - `lib/utils/report-registry.ts` — Report slug/title/description/group/role visibility (Unit 18.2 single source of truth).
  - `lib/church/soft-delete-tx.ts` — `softDeleteChurchTx` — the single soft-delete helper for `Church`, shared by both the direct `deleteChurch` path (Phase A) and `approveChurchDeletionRequest` (Phase B, Unit 20.6b). Must be called inside `prisma.$transaction`; does **not** log audit (callers log after commit, per `architecture.md` § 8 AuditLog).
  - `lib/auth/guards.ts` — Centralized RBAC verification helpers.
  - `lib/auth/roles.ts` — Role predicates + `toReportRole`.
- `prisma/` — schema and migrations.
- `context/` — the six context files and specs.

## Database Migrations
- **NEVER** run `prisma db push`. It skips the migration history and creates drift.
- **ALWAYS** use `prisma7 migrate dev --name <descriptive-name>` for local schema changes.
- **ALWAYS** run `npx prisma7 generate` after any migration to refresh the TypeScript client.
- **ALWAYS** commit the generated migration folder to Git.
- **For production:** use `prisma7 migrate deploy` (applies pending migrations without prompting).
- **NEVER** run `prisma7 migrate reset` against any database containing real data — it drops the entire schema.
- **Backup before migrating** any database that holds live data. Use `pg_dump` locally (Supabase Free Plan has no scheduled backups).
- **If drift is detected:** do NOT reset. Diagnose with `prisma7 migrate status` and follow the baseline-repair procedure.
- **Backfill discipline:** When adding a new field with a default (e.g., `Payment.source`), always document the required production backfill query in the migration folder or handoff doc. Never deploy without applying it.
- **Cold-cache `tsc`:** On a fresh clone, `tsc --noEmit` alone cannot resolve Next.js's generated `LayoutProps<"/">`. Run `npx next typegen` (or `npm run build`) first to populate `.next/types/routes.d.ts`.
- **Stale `tsc` after `prisma7 generate`:** Adding a new delegate (e.g. `PaymentIntent` in Unit 19) is invisible to `tsc` if `tsconfig.tsbuildinfo` from before the generate is still on disk — the incremental cache serves the pre-generate `PrismaClient` type. Symptom: `Property 'X' does not exist on type 'PrismaClient'` on the first file that references the new delegate, while `findstr` against `node_modules\.prisma\client\index.d.ts` shows the delegate is present. **Fix:** `del tsconfig.tsbuildinfo` (or `npx tsc --noEmit --incremental false` to confirm the diagnosis without deleting). Do **not** run `prisma7 generate` again — the client is already correct; the cache is the problem.
- **Runtime Prisma validation errors in dev (`Unknown field X` for an `include`/`select`):** Even if `tsc` and `build` pass, the local Next.js dev server can crash if Turbopack holds a stale chunk of the Prisma runtime. **Fix:** Stop the dev server (`Ctrl+C`), run `npx prisma7 generate` (to update the actual `.js` files in `node_modules`), delete `.next` and `tsconfig.tsbuildinfo`, then restart. (Note: `rmdir /s /q .next` will fail with "Access is denied" if the dev server is still running and locking files.)

## Authentication & Protected Accounts
- **SYSTEM_ADMIN role is reserved for the vendor/platform owner.** It has the same capabilities as National Treasurer, plus protection from UI-level deletion/deactivation by other users.
- **Protected User IDs** are stored in `lib/auth/protected-users.ts` as a hardcoded array. Any server action that mutates users MUST check this list and reject operations on protected IDs.
- **Protected users are hidden** from the `/dashboard/users` list unless the viewer is also SYSTEM_ADMIN.
- **Never auto-create SYSTEM_ADMIN accounts** via inviteUser. They must be created manually via the Supabase dashboard or a one-off seed script.
- **Client handover checklist:** Before handing credentials to the client, verify that (a) at least one SYSTEM_ADMIN account exists and is protected, (b) the client's National Treasurer account is separate, (c) the client CANNOT see the SYSTEM_ADMIN account in their Users list.

### Current-user resolution (Issue 3 fix, 2026-12-17)
Never call `prisma.user.findUnique({ where: { id: user.id } })` for the authenticated user. Always call `getCurrentDbUser()` (or `getCurrentSession()` when both the Supabase identity and Prisma row are needed) from `lib/auth/current-user.ts`. The helper is `cache()`-wrapped for one-resolution-per-request, resolves by `id` → `google_workspace_id` → `email`, and handles both invite-flow and OAuth pre-provisioned users. See `architecture.md` § "Architecture Decisions" and `progress-tracker.md` § "Architecture Decisions".

## RBAC Guard Pattern (Unit 16.5 / 18.1)
- **All mutations** must call the appropriate guard at the top of the `try` block:
  - `verifyOperationsAccess()` — Church/Region/User mutations (Operations Admin or Treasurer)
  - `verifyFinanceAccess()` — Payment mutations (Finance Admin or Treasurer)
  - `verifyReconciliationAccess()` — Reconciliation reads/resolutions (Finance Admin, Treasurer, or System Admin)
  - `verifyTreasurerAuthority()` — Approvals and write-offs (Treasurer or System Admin only)
  - `verifyReportsAccess()` — All report reads (any authenticated role; scoping via `buildChurchWhere` / `buildPaymentWhere` / `scopeByRole` — Invariant 2)
  - `verifyChurchPaymentAccess(churchId)` — **Unit 19.** Guided payment flow (Pay Now wizard). Finance-level roles may act on any church (assist-by-phone); church-scoped roles may only act on their own church.
  - `verifyCommunicationsAccess()` — **Unit 27B.2.** Broadcast Email & CRM. Allowlist: `isNationalSecretary(role) || isNationalOverseer(role) || isNationalTreasurer(role) || isOperationsAdmin(role)`. Returns `{ actorId, actorEmail, actorRole, dbUser }`.
- If the caller lacks permission, the guard throws — the `catch` block converts this into a `{ error: 'Forbidden' }` return shape.
- **Self-scoped mutations — no guard wrapper (Unit 23):** Server actions that mutate only the acting user's own row do not need a guard function. They read `session.user.id` from Supabase and use it as the target ID — self-scope is enforced by construction (the action accepts no user-id argument). Three current instances, all in `lib/actions/user-actions.ts`: `clearPasswordResetFlag`, `updatePasswordAndClearFlag`, and `updateUserProfile`. A `verifySelfProfileUpdate()` guard was considered for Unit 23 and deliberately rejected: adding a guard to a self-scoped action invites a future caller to pass a user id "for consistency," at which point the guard becomes the only thing preventing cross-user edits. Keeping the signature argument-free makes the safety property structural, not defensive.
- **Separation of Duties:** `FINANCE_ADMIN` handles money; `OPERATIONS_ADMIN` handles registry/users. Neither can do the other's job. `SYSTEM_ADMIN` can do both. `NATIONAL_TREASURER` has finance authority plus approval rights, and (2026-12-17 client decision) Operations-domain authority — registry + deletion approvals + Users management — via `isOperationsAdmin` including `NATIONAL_TREASURER`. **Mock KCB also granted to Treasurer 2026-12-17** — sidebar, page guard, and dashboard button all use `isFinanceAdmin(role) || isNationalTreasurer(role)`. **Registry deletion requests follow registry authority** — proposed by Regional, approved by Operations-domain National (see `architecture.md` § 4 Separation of Duties for the full distinction from financial write-off authority).

- **Current predicates in `lib/auth/roles.ts`** (each `(role: Role | string | null | undefined): boolean`): `isSystemAdmin`, `isNationalLevel`, `isRegionalLevel`, `isLocalLevel`, `isFinanceAdmin`, `isOperationsAdmin` (includes `SYSTEM_ADMIN` + `NATIONAL_TREASURER`), `isNationalTreasurer`, `isNationalSecretary`, `isNationalOverseer`, `toReportRole`. Never inline a string comparison — extend the predicates or add a new one.

## Known ESLint Configuration Gaps
- **`argsIgnorePattern` is NOT set.** Underscore-prefixed parameters (e.g., `_options`) are still flagged as unused. Use `void` to mark intentionally unused parameters, or remove them entirely.
- **`@typescript-eslint/no-explicit-any` is enforced.** Never use `any`. Use `unknown` + narrowing, or define an explicit type.
- **`react/no-unescaped-entities` is enforced.** Quote, apostrophe, and angle-bracket characters in JSX text must be escaped (`&quot;`, `&apos;`, `&lt;`, `&gt;`) or wrapped in `{}` expressions.
- **`react-hooks/set-state-in-effect` is enforced.** Never call `setState()` synchronously inside `useEffect`. Move state resets to event handlers. Effects should only do: `async fetch → setState in callback`. When the effect's data is scoped to a specific entity (a selected ID, a target row), wrap state in `{ identity: string; data: T }` and **derive** the "current" value by comparing `identity` to the current entity — this avoids needing a sync `setState(null)` reset when the entity changes.

## SMS Actions API
- **`sendBulkReminders(recipients, senderRole)`** takes exactly **2 arguments**.
  - `recipients` — an array of recipient records (each with `phone` and context data).
  - `senderRole` — `'NATIONAL' | 'REGIONAL'`.
- **Do NOT reintroduce a third `periodView` argument.** The previous signature was simplified during Phase 1 lint cleanup because `periodView` was unused. If a future feature genuinely needs period context, add it explicitly in a new spec and update this rule.

## Frontend Behavior Rules

### Auth Redirects — Always Hard Reload
- **Login and Logout MUST use `window.location.replace()`**, never `router.push()`.
- Reason: `router.push()` retains the Next.js Router Cache, which can resurrect stale React state (spinners, form values) and cause "ghost signing-in" bugs.
- Files affected: `login/page.tsx`, `components/layout/nav-user.tsx`, `components/layout/topbar.tsx`.

### Base UI Primitives — Critical Rules

**`<Select>` nullability:**
- Base UI's `<Select onValueChange>` passes `string | null` (not `string`).
- **Never cast** with `as string`. Always guard: `if (val) { ... }`, or widen the handler to accept `string | null`.
- Files: `region-table.tsx`, `regional-table.tsx`, `local-payment-history.tsx`, `resolve-dialog.tsx`, `manual-entry-form.tsx`, `propose-writeoff-dialog.tsx`, `collections-summary-table.tsx`, `allocation-breakdown-table.tsx`, `yoy-comparison-view.tsx`, `source-method-view.tsx` (all pattern `handleStatusFilterChange` / `handleChurchChange` / `handleRegionChange`).

**`<SelectValue>` UUID rendering bug:**
- When a `<Select>` holds a database ID, Base UI will display the raw UUID (e.g., `fc224644...`) instead of the human-readable name.
- You MUST explicitly pass the display string as a child of `<SelectValue>`:
  ```tsx
  <SelectValue placeholder="Select a church...">
    {selectedChurch ? `${selectedChurch.church_code} — ${selectedChurch.church_name}` : undefined}
  </SelectValue>
  ```

**`<TooltipTrigger>` context requirement:**
- Every `<TooltipTrigger>` MUST be a child of `<Tooltip.Root>`.
- Never conditionally return a `<TooltipTrigger>` outside its `<Tooltip.Root>` — Base UI throws a runtime error.
- Base tooltip styling in `components/ui/tooltip.tsx` uses `w-max !min-w-max whitespace-normal break-words max-w-[300px]`. Never add `whitespace-nowrap` or `flex` to `TooltipPopup` — it collapses the content vertically.

**`<Tabs>` from `@base-ui/react/tabs` — two framework traps (Unit 20.6.2):**
- **`flex-row` stretch bug:** `<TabsPrimitive.Root>` renders `flex-row` by default. The `data-horizontal:flex-col` utility in `components/ui/tabs.tsx` only fires when `data-orientation="horizontal"` is present AND the Tailwind build matches that data-attribute selector — which it often does not in practice. Symptom: the tab strip stretches vertically and pushes the content area right, especially on sidebar-adjacent pages. **Fix:** always add `flex flex-col` explicitly to `<Tabs>` at the call site — never rely on the `data-horizontal:flex-col` default. Do not patch `tabs.tsx`; it is protected.
- **`variant="line"` hides the pill track:** The `bg-muted` track is only present under the `default` variant. `variant="line"` replaces it with a `bg-transparent` container plus a `after:bottom-[-5px]` underline that gets clipped against a white page background — the tabs look like plain text links. **Rule:** use the default variant unless the design explicitly requires underline tabs against a non-white background, and verify visually if you do opt for `line`. First bug report was 20.6b's Regional dashboard; reverted in 20.6.2.
- **Layout pattern for tabbed pages:** KPI cards and other page-level context render **above** `<Tabs>`, never inside a `<TabsContent>` — otherwise they unmount on tab switch. Title/subtitle/tab-triggers live in a **unified header** (`flex flex-col sm:flex-row sm:items-end sm:justify-between border-b pb-4`). Full pattern documented in `progress-tracker.md` → Architecture Decisions (Unit 20.6.2).

### Standardized Dialog Widths (Preventing Flexbox Collapse)
- Never leave `DialogContent` without explicit width constraints, or it will collapse to a 40px vertical sliver inside a flex parent.
- **Standard:** `w-[95vw] sm:w-full sm:max-w-[500px] p-6 max-h-[90vh] overflow-y-auto`
- **Wide:** `w-[95vw] sm:w-full sm:max-w-[600px] p-6` (Use only for complex forms like the Resolve Unmatched dialog).
- Always apply `flex-col-reverse sm:flex-row gap-2` to `<DialogFooter>` for responsive button stacking.

### `<Textarea>` Component
- Official shadcn `<Textarea>` from `components/ui/textarea.tsx` (added in Unit 17 via `npx shadcn@latest add textarea`).
- Always type the change handler: `(e: ChangeEvent<HTMLTextAreaElement>) => ...` — never rely on implicit typing.

### Supabase Auth — Email Template Requirement
- **Reset password, magic link, and invite flows MUST use `{{ .TokenHash }}`** (not the PKCE `?code=` flow).
- Use `supabase.auth.verifyOtp({ type: 'recovery', token_hash })` on the landing page.
- Reason: `@supabase/ssr` auto-exchanges PKCE codes in the middleware, racing with manual exchange and causing intermittent auth failures.
- Update Supabase Dashboard → Auth → Email Templates accordingly.

### Component Reuse (Single Source of Truth)
Never re-implement these — always use the component:
| Pattern | Component | Location |
| :--- | :--- | :--- |
| KPI grid layout | `<KpiGrid>` | `components/ui/kpi-grid.tsx` |
| KPI number typography | `<KpiValue>` | `components/ui/kpi-value.tsx` |
| Table wrapper (with `overflow-x-auto`) | `<TableShell>` | `components/ui/table-shell.tsx` |
| Print button (icon-only on mobile) | `<PrintButton>` | `components/ui/print-button.tsx` |
| Export dropdown (icon-only on mobile) | `<ExportDropdown>` | `components/ui/export-dropdown.tsx` |
| Table toolbar (search + filters + bulk) | `<TableToolbar>` | `components/ui/table-toolbar.tsx` |
| SLA age badge (green/yellow/red) | `<SlaBadge>` | `components/reconciliation/sla-badge.tsx` |
| Readable Payment Methods | `getReadableMethod()` | `components/payments/payments-table.tsx` (Maps `M_Pesa` → `M-Pesa`, `Cheque` → `Cheque`) |
| Report slug/title/description/visibleTo | `getReportBySlug` / `getReportsForRole` | `lib/utils/report-registry.ts` |
| Role → report visibility bucket | `toReportRole` | `lib/auth/roles.ts` |
| Compliance rule (Strict Bucket Isolation) | `isChurchCompliant` | `lib/utils/financial.ts` |
| Overall compliance status (all surfaces) | `getChurchOverallStatus` | `lib/utils/financial.ts` |
| Arrears aging (FIFO due-date) | `getAgingBuckets` | `lib/utils/financial.ts` |

If a pattern appears in 3+ files and a component exists for it, use the component. Never re-inline.

**Candidates for extraction (not yet at the 3+ threshold, logged for a future cleanup unit):**
- `formatRole()` — duplicated in `components/layout/nav-user.tsx` and `components/settings/profile-card.tsx` (2 files as of Unit 23). Extract only when a third consumer appears, or when either file is substantially rewritten.
- `verifyOperationsAdmin()` — local helper in `lib/actions/user-actions.ts`, duplicates the role-check portion of `verifyOperationsAccess()` in `lib/auth/guards.ts`. Pre-existing pattern split, out of scope for Unit 23.

### Base UI `Sheet` Collapse Bug
- The protected `components/ui/sheet.tsx` primitive lacks default width/background classes for its right-side variant. When building a drawer that must be forced open, apply inline styles (`style={{ width: '100%', maxWidth: '400px', backgroundColor: 'var(--background)' }}`) to guarantee the panel does not collapse to a sliver. Do not modify the primitive itself.

### InfoTooltip Parent-Link Guard
- When placing an `<InfoTooltip>` inside a clickable parent (like a KPI `<Link>`), you must use the wrapper from `components/help/info-tooltip.tsx`. It applies `e.preventDefault()` and `e.stopPropagation()` to a wrapping `<span>`. Base UI's `TooltipTrigger.render` intercepts events on the inner `<button>`, so an `onClick` placed directly on the button will not stop the link navigation.

## SMS Safety Invariant (Preserve During Refactors)
- `safeLogSms()` in `lib/actions/sms-actions.ts` swallows `SmsLog` DB write failures so that a **successful Africa's Talking send always returns `{ success: true }`**.
- Never change this: **DB log failure must not surface as SMS-send failure**. If it does, the UI retries and sends duplicate messages to the pastor.
- Africa's Talking phone format is **E.164** (`+254...`), NOT local (`0...`). `normalizeKenyanPhone()` handles conversion — never call the AT API with a raw DB phone value.
- **Never send `from: 'sandbox'`** — AT returns `InvalidSenderId`. Omit `from` entirely.

## Reconciliation Patterns (Unit 17)

### Four-Eyes Threshold
- **KES 20,000** (`FOUR_EYES_THRESHOLD` exported from `lib/constants.ts` — single source of truth).
- Above threshold OR 90+ day arrears → route to `PendingPayment` staging (never create `Payment` directly).
- **Write-offs ALWAYS require Treasurer approval** regardless of amount (absolute four-eyes — prevents fraud from hiding behind "write-off" labels).

### Separation of Duties (Four-Eyes Hardening)
- **Server-Side Enforcement:** Both `approvePendingPayment` and `approveWriteOff` MUST check `if (proposerId === actorId)` and throw an error.
- **Never trust the UI:** Even if the UI hides the approve button, the server action must explicitly block a user from approving their own proposal.
- **Applies to:** Unmatched resolutions (>20K), Manual Entries (>20K), ALL Write-Offs (regardless of amount), and **Unit 20.6b: `approveChurchDeletionRequest` / `rejectChurchDeletionRequest`**.
- **Unit 20.6b clarification — registry vs finance:** The "proposer ≠ approver" backstop applies uniformly to **every** approval flow, financial or registry. However the **`KES 20,000` threshold is a financial concept and does NOT gate church deletion requests** — church deletion is a registry action (it removes a church from active operational views, not from financial history). Only the "proposer ≠ approver" invariant applies to the deletion-request workflow. Do not introduce a threshold gate where the spec doesn't ask for one.

### Solutions Bank
- Every successful `resolveUnmatched` calls `recordResolution()` — upserts a `ResolutionPattern` row keyed by `(raw_reference_pattern, resolved_church_code)`.
- Confidence formula: `min(100, 50 + hit_count * 10)` — 1 hit = 60%, 2 = 70%, 3 = 80%, 4 = 90%, 5+ = 100%.
- `suggestMatches()` checks patterns BEFORE running Levenshtein.
- **Never auto-commits a resolution** — surfaces suggestions only; human confirmation is required.

### PendingPayment Staging
- High-value manual entries / resolutions create a `PendingPayment` row — **NEVER a `Payment` directly**.
- Only after Treasurer approval does the real `Payment` get created (inside a single `$transaction` that also updates `PendingPayment.status = 'Approved'` and links `resulting_payment_id`).
- The immutable bank ledger never sees a "pending" state.

### Hybrid Allocation
- Server computes FIFO allocations via `computeExpectedPeriods` + `calculateAllocations` (same logic as KCB webhook Auto mode).
- Client receives the preview and can override each row before submission.
- Only after confirmation does a real `Payment` + `PaymentAllocation[]` get created.

### Write-Off Accounting (IFRS 9 / IPSAS 29)
- Obligation is **never reduced** from `getExpectedUpToDate()` — the debt truly existed.
- Write-offs are subtracted from `outstanding` via `sumApprovedWriteOffs()` + `getNetOutstanding()`.
- Aging buckets reduced **FIFO** (oldest debt written off first) — so 90+ bucket shrinks before 0-30 bucket.
- Reports must show the full reconciliation.

## Reporting Patterns (Unit 18.2)

### Report Action House Style
- All report reads use `'use server'` + `verifyReportsAccess()` at the top of the `try` block.
- Use `buildChurchWhere(dbUser)` / `buildPaymentWhere(dbUser, regionId?)` for scoping — never inline role checks.
- Return `Promise<TypedRow[]>`. On error: `catch → console.error → return []`. Empty array means "no data **or** query failed" — a known limitation tracked for future hardening (a discriminated `{ data } | { error }` result is a candidate).
- Row types exported at the top of `lib/actions/report-actions.ts`.

### Report Registry — Single Source of Truth
- Every report slug, title, description, group, and `visibleTo` lives in `lib/utils/report-registry.ts`.
- Three consumers: hub (`app/dashboard/reports/page.tsx`), dynamic resolver (`app/dashboard/reports/[report]/page.tsx`), and `<ReportSelector>` (`components/reports/report-selector.tsx`).
- **Never** duplicate a slug, title, or description in a component. Use `getReportBySlug(slug)` or `getReportsForRole(actorRole)`.
- Role mapping: `toReportRole(role)` in `lib/auth/roles.ts` — never re-derive role → bucket logic elsewhere.
- Adding a report = one new entry in `REPORTS` + one new `else if` branch in the `[report]` page + one new table component. No other file changes.

### Compliance Rule — Single Implementation
- The Strict Bucket Isolation compliance rule (`annualStatus === 'Paid' && monthlyStatus === 'Paid'`) lives in `lib/utils/financial.ts` → `isChurchCompliant(church, now)`.
- Called by `scoring-actions.ts` **and** `getComplianceReport()`. **Never re-implement in a new report.**

### Region Narrowing
- For National-role region filters, extend `buildPaymentWhere(dbUser, regionId?)` — do not merge `region_id` filters manually per-report.
- Regional / Local callers ignore `regionId`; the scope helper already fails closed for them.

### Rank-Preserving Scoping
- When a report returns a ranked list (e.g., Regional Scores), apply `scopeByRole(sortedRows, dbUser)` from `lib/utils/report-scope.ts`.
- Rank is computed **before** filtering, so a Regional viewer sees their region's true global rank — not "Rank 1 of 1".

### Bucket Isolation in Reports
- Annual and Monthly always occupy **separate columns**. Never render a combined "Total Collected" cell.
- Written-off amounts appear as a distinct "Less Written Off" column, never silently netted into "Collected".

### YoY Basis
- Year-over-year comparison is **cash received — calendar year of `payment_date`**, not `billing_year` attribution. Prepayments count in the year cash arrived. The page subtitle states this so readers don't confuse it with obligation satisfaction.

### Allocation Reconciliation Column
- Allocation Breakdown always carries a mandatory discrepancy column: Σ `PaymentAllocation.amount` must equal Σ `Payment.amount` in scope. Nonzero → `text-destructive` + `<AlertTriangle>` icon. Purpose: surface silent allocation defects at report time, not in a later audit.

### Score Placeholder Disclosure
- The 40/30/20/10 Regional Incentive Score has one real axis (`compliancePct`) and three placeholder axes (`timelinessPct`, `reportingAccuracy`, `leadershipEngagement`).
- Until Unit 18.2.1 instruments the placeholder axes, **never render them as measurements** in a report table. The dashboard leaderboard Score column header carries a `<Tooltip>` disclosing the limitation.

### Canonical Financial Metric Definitions (Unit 27F)
Single source of truth — apply everywhere; never re-derive in a report or component.
1. **Expected (per ledger)** — `getExpectedUpToDate(church.created_at, now)` cumulative from creation. Never re-derive.
2. **Current-year obligation target** — per church `max(0, getExpectedUpToDate(created, Dec 31 currentYear) - getExpectedUpToDate(created, Dec 31 priorYear))`, summed. Replaces the flat `activeChurchCount x 11000` formula (which ignored mid-year creations).
3. **Collected (cash)** — sum of `Payment.amount_paid` where `payment_date` is in the period. Basis for the Hero and the Collection Trend in every range.
4. **Collected (allocated, per ledger)** — sum of `PaymentAllocation.amount` by `allocation_type` across all payments (fallback `payment_type` when no allocations). Basis for the Bucket Health cards only — cumulative to date.
5. **Gross outstanding** — per church `grossAnnual = max(0, expectedAnnual - annualPaid)`, `grossMonthly = max(0, expectedMonthly - monthlyPaid)`. Strict Bucket Isolation — never net across buckets.
6. **Net outstanding (canonical outstanding)** — `getNetOutstanding(grossTotal, sumApprovedWriteOffs)` = `max(0, grossTotal - approvedWriteOffs)`. The Arrears Report Net Recoverable, Leaderboard Arrears, Action Center headline, Arrears Aging chart total.
7. **Composite compliance status** — `getChurchOverallStatus(church, now)` (see Compliance — Overall Status below).
8. **Aging buckets** — FIFO due-date aging of the current unpaid strict-bucket balance (see Arrears Aging below). Sum of Combined = net outstanding by construction.

### Arrears Aging — Single Implementation
- `getAgingBuckets(church, ledger, now?)` in `lib/utils/financial.ts` is the **only** implementation of arrears aging (0-30 / 31-60 / 61-90 / 90+ day buckets).
- **Semantics (Unit 27F, Decision 1):** FIFO due-date aging of the current unpaid strict-bucket balance. Obligations are generated per ledger from creation through the current month — Monthly: `MONTHLY_FEE` each month, due on the **last calendar day** of that month; Annual: `ANNUAL_FEE` per year (creation year only if created on/before `ANNUAL_FEE_DUE_THROUGH_MONTH`), due on the **last day of `ANNUAL_FEE_DUE_THROUGH_MONTH`**. Paid totals are consumed oldest-due-first; each unpaid remainder is bucketed by ageDays = floor((now - dueDate) / 86400000) using `ARREARS_AGING_BUCKET_1/2/3_DAYS`. The current month obligation is not yet due and lands in 0–30, so **sum of buckets = expected - paid**.
- `Annual` / `Monthly` return GROSS per-ledger buckets (no write-off reduction — `WriteOff` has no ledger attribution). `Combined` = bucket-wise sum then approved write-offs reduced FIFO (90+ to 61–90 to 31–60 to 0–30); **sum of Combined = net outstanding by construction** (`getNetOutstanding`).
- Called by `dashboard-actions.ts` (`Combined`), `getPastoratesForRegion` / region actions, and `report-actions.ts` → `getArrearsAgingReport` (`Annual` / `Monthly`).
- Do not re-implement bucket math in a new report. Extend `getAgingBuckets` if a new ledger mode is needed, but never inline.

### Compliance — Overall Status (Unit 27F, Decision 7/11)
- `getChurchOverallStatus(church, now): Paid | Partial | Overdue | N/A` in `lib/utils/financial.ts` is the **single source** for overall compliance classification on every status surface (dashboard snapshot, `getChurchStats`, `getChurches`, local / pastorate / regional / single-region actions, church detail page).
- Built on `isChurchCompliant`. **N/A is checked FIRST** (expectedAnnual === 0 && expectedMonthly === 0 && annualPaid === 0 && monthlyPaid === 0) — never after the Paid check. Paid = both buckets Paid; Overdue = both Overdue; otherwise Partial.
- The conjunction annualStatus === Paid && monthlyStatus === Paid exists only inside `lib/utils/financial.ts`.

### Email — Transactional (Postmark, `outbound` stream, Unit 27B.1)
- **Recipient resolution (`queueReceiptNotifications`):** fetch all `is_active` users attached to the church (`church_id`), pick in JS — **CHURCH_TREASURER → LOCAL_PASTOR → any other attached user** (deterministic, ordered by `created_at asc`). Matrix-role aware — a National role who is also the church's pastor receives the receipt.
- SMS + EMAIL are queued **inside the payment `$transaction`** — `NotificationOutbox` rows created atomically with the `Payment`.
- Worker: `processOutboxEvent` (`notification/queued`, `retries: 3`) → `processOne` → Postmark `sendEmail` with `MessageStream: 'outbound'`. 5 retries → `Failed`. `sweepPendingOutbox` cron (`*/5 * * * *`) safety-net.
- Never use `broadcast` stream for transactional email — and vice versa.

### Email — Broadcast (Postmark, `broadcast` stream, Unit 27B.2; rewritten Unit 27D)

- **Stream isolation:** broadcasts MUST use `MessageStream: 'broadcast'` — never `outbound`.
- **Per-stream From (Unit 27D):** broadcast sends use `getBroadcastFromEmail()` reading `POSTMARK_BROADCAST_FROM_EMAIL` — **fail-closed**, never falls back to `POSTMARK_FROM_EMAIL`. Transactional keeps `getPostmarkFromEmail()` (`outbound`).
- **Lifecycle:** `BroadcastCampaign.status` is a String (no Prisma enum) with values `Draft | Scheduled | Sending | Completed | Failed | Cancelled`. **Editable only in Draft** — `saveBroadcastDraft` rejects any other status; `Scheduled` and `Sending` content is frozen server-side. Recipients are resolved **at dispatch time**, not at draft/schedule time — opt-outs between draft and send are respected. `Draft` and `Scheduled` have no `BroadcastRecipient` rows.
- **Claim-based dispatch (Unit 27D, fixes Issue 5):** `processBroadcastCampaign` (`broadcast/queued`, `retries: 3`) loops: `claimPendingRecipients(campaignId, 100)` → build payloads → `postmark.sendEmailBatch` → map responses → release claims. **Claim = `updateMany WHERE id IN (…) AND status='Pending' SET status='Sending', claimed_at=now()`** — concurrent invocations cannot double-claim. Single implementation of the claim/release primitives: `lib/email/broadcast-dispatch.ts` (`claimPendingRecipients`, `releaseClaimSent`, `releaseClaimPermanent`, `releaseClaimTransient`, `reclaimStale`, `maybeCompleteCampaign`, `ensureRecipientsExist`, `isTransientPostmarkError`). No `broadcast/batch` event, no `processBroadcastBatch` — the fan-out is a loop inside `processBroadcastCampaign`.
- **Release taxonomy:** success → `Sent` + `sent_at`. Transient (429, 5xx, network) → back to `Pending` with `retry_count + 1` while `retry_count < BROADCAST_MAX_RETRIES` (3), else `Failed`. Permanent (4xx non-429) → `Failed` + `error_message`. A batch-level throw releases its claims transiently and rethrows so Inngest retries.
- **Cancel-in-flight:** before each batch the function re-reads campaign status; if not `Sending`, claimed rows are released as `Failed` and the loop stops. `cancelBroadcastCampaign` accepts `Sending` or `Scheduled` → `Cancelled`.
- **Sweep (`sweepBroadcastCampaigns`, cron `*/5 * * * *`):** (a) due schedules — `Scheduled` with `scheduled_at <= now` flip to `Sending` via `updateMany` guard + fire `broadcast/queued`; (b) stale claims — `Sending` rows with `claimed_at < now − BROADCAST_CLAIM_STALE_MINUTES` (10) revert via `reclaimStale` (Pending + retry_count++ or Failed when exhausted) and re-fire `broadcast/queued`; (c) no Pending/Sending rows remain → `maybeCompleteCampaign` (Completed + `sent_at`). The 27B.2 `campaign.created_at` age proxy is removed.
- **Response mapping:** PRIMARY — index-zip between `payloads[]` and `payloadRecipientIds[]` (deterministic; doesn't depend on Postmark's optional `To`). FALLBACK — `To`-address lookup only on length divergence. Counters `sent` / `failed` / `unmapped` / `orphans` in the Inngest return payload.
- **Retry failed:** `retryFailedRecipients(id)` resets only `Failed` → `Pending`, `retry_count = 0`, flips campaign → `Sending`, fires `broadcast/queued`, audits `BROADCAST_RECIPIENTS_RETRIED`. Sent/Bounced/Delivered untouched. Refused on Draft/Scheduled/Cancelled.
- **`{{salutation}}`:** single source `lib/email/salutation.ts` — `buildSalutation(user)` + `interpolateSalutation(html, salutation)`. Rules: `{title} {first_name}` if both → `{title}` if only title → `Pastor {first_name}` for `LOCAL_PASTOR` / `PASTORATE_PASTOR` → `{first_name}` for other roles → `Friend`. **HTML-escape the salutation** before interpolating; `body_html` itself is user-authored HTML and must NOT be escaped. Consumed by the dispatch worker, composer preview, and test send.
- **Segment resolution:** single source `lib/email/segment.ts` — `resolveSegmentUsers` (all matching active users) + `resolveRecipients` (after `EmailOptOut` filter). The `EmailOptOut` filter lives here and is never consulted for transactional email.
- **Sanitize allowlist:** `lib/email/sanitize.ts` → `sanitizeBroadcastHtml` — `sanitize-html`; tags `p br strong b em i u s a ul ol li h2 h3 blockquote hr span div img`; attrs `a[href,title,target,rel]`, `img[src,alt,width,height,cid]`; schemes `http, https, mailto`; `img[src]` additionally allows `cid:` (inline images, Unit 27D). The literal `{{salutation}}` is plain text and survives. Applied **on save** (draft create/update, template save); never re-authored at dispatch.
- **Unsubscribe (RFC 8058, Unit 27D):** `lib/email/unsubscribe-token.ts` — HMAC-SHA256 hex over `` `${campaignId}:${email}` `` with `BROADCAST_UNSUBSCRIBE_SECRET` (**fail-closed** — missing secret fails dispatch), timing-safe compare. URL `${APP_URL}/api/unsubscribe?c=…&e=…&t=…`. Every broadcast email gets `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers and a visible footer link — appended by the dispatch worker, never authored by the user. `/api/unsubscribe` is a public path in `proxy.ts`: `GET` → confirm page (400 on invalid token), `POST` → `EmailOptOut.upsert({ reason: 'Unsubscribed' }, update: {})` → 200, idempotent. No `logAudit` (no authenticated actor — the `EmailOptOut` row is the durable record).
- **Webhook `/api/webhooks/postmark?token=<POSTMARK_WEBHOOK_SECRET>`:** timing-safe `node:crypto` `timingSafeEqual`; **fail-closed** — 500 if `POSTMARK_WEBHOOK_SECRET` unset; 403 on invalid token. Zod body. On Prisma `P1001` / `P1017` / `P2024` (transient DB) → **return 500 so Postmark retries**; otherwise 200 ack. Handles `HardBounce` (→ `Bounced` + `EmailOptOut` HardBounce), `SoftBounce` (→ `Bounced` only), `SpamComplaint` (→ `Failed` / `SpamComplaint` + `EmailOptOut` SpamComplaint), and **`Delivery` (Unit 27D)** — broadcast sends carry `Metadata: { campaign_id }`; Delivery matches `campaign_id + email` and flips `Sent → Delivered` via `updateMany` (`status = 'Sent'`-only, idempotent). Not audited (no actor). Idempotent via `EmailOptOut.upsert(update: {})` and `status = 'Sent'`-only matching.
- **Attachments + inline images (Unit 27D):** private Supabase Storage bucket `broadcast-attachments` (not public), path `{campaignId}/{uuid}-{filename}`. `lib/storage/broadcast-attachments.ts` (`uploadObject`, `removeObject`, `createSignedUrl`, `downloadObject`) uses `lib/supabase/admin.ts` → `createAdminClient()` (service-role — bypasses RLS; fail-closed if env missing; **never import from a Client Component**). Metadata `{ storage_path, filename, content_type, size, cid }` stored in `BroadcastCampaign.attachments` JSON. `uploadBroadcastAttachment` validates MIME (`BROADCAST_ATTACHMENT_ALLOWED_MIME`: pdf/png/jpeg), per-file `BROADCAST_ATTACHMENT_MAX_BYTES` (5 MB), count `BROADCAST_ATTACHMENT_MAX_COUNT` (5), total `BROADCAST_ATTACHMENT_TOTAL_MAX_BYTES` (15 MB) server-side; uploads the object first, then appends metadata in a `$transaction` (removes the object if the tx fails). Draft-only. `removeBroadcastAttachment` deletes both object + metadata; `getAttachmentSignedUrl` gives a short-lived preview URL. Dispatch downloads objects server-side and sends Postmark `Attachments: [{ Name, Content (base64), ContentType, ContentID }]` — **`ContentID` is `string | null`** (Postmark type; `null` for non-inline files). Inline images: editor inserts `cid:<uuid>`; composer preview swaps `cid:` → signed URL.
- **Templates (Unit 27D):** `BroadcastTemplate { id, name, subject, body_html, created_by, created_at, updated_at }`, `@@unique([name, created_by])` — per-creator. `BroadcastCampaign.template_id String?` FK `onDelete: SetNull`. Actions `listBroadcastTemplates`, `saveBroadcastTemplate`, `updateBroadcastTemplate`, `deleteBroadcastTemplate` — all via `verifyCommunicationsAccess()`; body sanitized via `sanitizeBroadcastHtml`; audit `BROADCAST_TEMPLATE_CREATED` / `UPDATED` / `DELETED`. Deletion never touches campaigns.
- **Zero-recipient campaigns** → `dispatchBroadcastCampaign` marks `Completed` immediately and skips the Inngest fire. Scheduled campaigns that resolve to zero: `ensureRecipientsExist` returns 0, the claim loop breaks, `maybeCompleteCampaign` flips `Sending → Completed` + `sent_at`.
- **Audit events (all post-commit):** `BROADCAST_CAMPAIGN_CREATED` · `UPDATED` · `DISPATCHED` (includes `body_hash` sha256) · `SCHEDULED` · `UNSCHEDULED` · `CANCELLED` · `DELETED` · `TEST_SENT` · `RECIPIENTS_RETRIED` · `TEMPLATE_CREATED` / `UPDATED` / `DELETED`.
- **Per-campaign Reply-To:** `saveBroadcastDraft` persists `reply_to` (Zod email, optional). Dispatch uses `campaign.reply_to || getBroadcastReplyTo()` — per-campaign wins, blank falls back to `POSTMARK_BROADCAST_REPLY_TO`, both blank → no Reply-To header. Test send mirrors the same precedence.
- **Issue 5 — RESOLVED (Unit 27D Part B):** the sweep double-send race is closed by claim-on-update + `claimed_at` + `retry_count` + stale-claim recovery. Do not reintroduce a Pending-count-only sweep or a `broadcast/batch` fan-out.
- **Upload size limit (`next.config.ts`, Unit 27D):** `experimental.serverActions.bodySizeLimit: "10mb"` is required — Next.js's 1 MB default rejects attachment uploads > 1 MB before the action runs ("An unexpected response was received from the server"). 10 MB covers a 5 MB file + multipart overhead; the per-file cap remains `BROADCAST_ATTACHMENT_MAX_BYTES` in the action. Do not remove. Dev-server restart is required after changing it.

### After adding a new role tier (Unit 27C lesson)

Any new role tier (e.g. `PASTORATE_PASTOR`) is a scoping risk — pre-existing National-tier pages may have no gate, and any unscoped query leaks.

**Required checks before considering the tier "live":**

1. `git grep -n "isNationalLevel" app/dashboard` — enumerate every gate; confirm every National-tier page checks the new predicate
2. `git grep -n "isRegionalLevel\|isLocalLevel\|isPastorateLevel" app/dashboard` — confirm every tier's pages are gated
3. `git grep -n "prisma.church.findUnique\|prisma.payment.findMany\|prisma.church.findMany" app/dashboard lib/actions` — confirm each has a role scope (via `buildChurchWhere`/`buildPaymentWhere` or explicit check) or is genuinely self-scoped
4. Enumerate the sidebar's National-tier items — every route in `app-sidebar.tsx` under `isNationalLevel(role)` must have a page-level gate (sidebar is UX, not the control)
5. Route every unscoped query through `buildChurchWhere`/`buildPaymentWhere` — single source of truth (report-scope.ts)

**Precedent:** 27C post-merge QA found 5 leaks — `/dashboard/payments`, `/dashboard/churches`, `/dashboard/regions`, `/dashboard/churches/[code]`, `/dashboard/regions/[slug]` — all pre-existing, all pre-dating the new tier. The sidebar was correctly gated (PASTORATE_PASTOR's sidebar showed 3 items only) — but typing URLs worked. Sidebar hides, page gates are the control.