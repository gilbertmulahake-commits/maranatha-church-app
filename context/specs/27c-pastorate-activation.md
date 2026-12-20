# Unit 27C — Pastorate Activation

## Goal

Fully activate the Pastorate layer: add scope predicates and scope helpers for `PASTORATE_PASTOR`, build the `/dashboard/pastorate` dashboard, extend the Context Switcher to N-view, expose Pastorates to National operations, add Regional Chairman → Pastorate Pastor view/SMS, re-enable `PASTORATE_PASTOR` in the pre-provision dialog, and audit the four guards. **Closes the Invariant 2 exposure** where `PASTORATE_PASTOR` falls through to National content in `app/dashboard/page.tsx`. Adds a **defensive guard** so a misconfigured `PASTORATE_PASTOR` (missing `pastorate_id`) never silently falls through. Zero schema migration — `Pastorate` model, `Church.pastorate_id`, `User.pastorate_id`, and the `PASTORATE_PASTOR` role all exist since Unit 15 Phase 1 + 27A. Single unit (not split) — the Invariant 2 fix and the role re-enable must land together, otherwise re-enabling would produce a 404 on `/dashboard/pastorate`.

## Design

### 1. Role predicates — `lib/auth/roles.ts`

- Add `export const PASTORATE_ROLES: Role[] = ['PASTORATE_PASTOR']`
- Add `export function isPastorateLevel(role): boolean` — mirror `isRegionalLevel` shape:
  ```typescript
  export function isPastorateLevel(role: Role | string | null | undefined): boolean {
    return !!role && PASTORATE_ROLES.includes(role as Role)
  }
  ```
- Do **not** add `PASTORATE_PASTOR` to `NATIONAL_ROLES` / `REGIONAL_ROLES` / `LOCAL_ROLES`.
- `toReportRole(PASTORATE_PASTOR)` continues to return `'LOCAL'` (existing fallback) — **decision confirmed, minimum change** (see §12).

### 2. Scope helpers — `lib/utils/report-scope.ts`

**Pre-flight confirmed (Step 0):** the existing tier branches all use `FAIL_CLOSED_ID` (a valid-but-impossible UUID, `00000000-0000-0000-0000-000000000000`) as the defensive fallback — `region_id ?? FAIL_CLOSED_ID`, `church_id ?? FAIL_CLOSED_ID`. The pastorate branch uses the same idiom.

**Import** — extend the existing `isNationalLevel` import with `isRegionalLevel`, `isLocalLevel`, `isPastorateLevel` from `@/lib/auth/roles`.

- `buildChurchWhere(dbUser)` — add a `isPastorateLevel(dbUser.role)` branch, placed before the fail-closed fallback:
  ```typescript
  if (isPastorateLevel(dbUser.role)) {
    return { pastorate_id: dbUser.pastorate_id ?? FAIL_CLOSED_ID, deleted_at: null }
  }
  ```

- `buildPaymentWhere(dbUser, regionId?)` — add a pastorate branch:
  ```typescript
  if (isPastorateLevel(dbUser.role)) {
    return { church: { pastorate_id: dbUser.pastorate_id ?? FAIL_CLOSED_ID } }
  }
  ```
  **Do NOT** add `deleted_at: null` to the church filter — money-ledger views preserve deleted churches per Unit 20.6a. Same deliberate design as the existing branches.

- `scopeByRole(sortedRows, dbUser)` — unchanged in behaviour. `PASTORATE_PASTOR` continues to return `[]` (they don't see Regional Scores) via the existing fallthrough.

**Fold-in (in-scope cleanup — this file is being edited anyway):** the existing inline string comparisons in `buildChurchWhere`, `buildPaymentWhere`, and `scopeByRole`:
- `dbUser.role === 'REGIONAL_CHAIRMAN' || dbUser.role === 'REGIONAL_TREASURER'` → `isRegionalLevel(dbUser.role)`
- `dbUser.role === 'LOCAL_PASTOR' || dbUser.role === 'CHURCH_TREASURER'` → `isLocalLevel(dbUser.role)`

Matches the Modular Role Predicates rule (Unit 27A); `report-scope.ts` was missed by the Issue 3 sweep. Same behaviour — `REGIONAL_ROLES` / `LOCAL_ROLES` contain exactly those pairs.

### 3. `/dashboard` redirect — Invariant 2 fix (primary)

`app/dashboard/page.tsx` — add before rendering the National dashboard:

```typescript
if (isPastorateLevel(dbUser.role)) {
  if (!dbUser.pastorate_id) {
    return <ErrorState message="No pastorate assigned. Contact National HQ." />
  }
  redirect('/dashboard/pastorate')
}
```

`<ErrorState>` may be inline JSX (no new page required) — matching `/dashboard/local`'s "No church assigned to this user." empty-state pattern.

### 4. Sidebar — `components/layout/app-sidebar.tsx`

Add an `isPastorateLevel(role)` branch before the `else` LOCAL branch:

```typescript
} else if (isPastorateLevel(role)) {
  navMain = [
    { title: 'Pastorate Dashboard', url: '/dashboard/pastorate', icon: IconLayoutDashboard },
    { title: 'Pastorate Payments', url: '/dashboard/payments', icon: IconCreditCard },
    { title: 'Reports', url: '/dashboard/reports', icon: IconFileText },
  ]
}
```

`/dashboard/payments` is shared across tiers — scoped by `buildPaymentWhere(dbUser)` after the §2 branch lands.

### 5. Context Switcher — N-view extension

`components/layout/site-header.tsx` + `app/dashboard/layout.tsx`:

- Layout passes two new props to `<SiteHeader>`: `hasPastorateAssignment` (`!!dbUser.pastorate_id`). `hasChurchAssignment` already exists.
- Switcher derives the view list:
  - Primary route by role: National → `/dashboard`, Regional → `/dashboard/regional`, Pastorate → `/dashboard/pastorate`, Local → `/dashboard/local`
  - Additional view **Local** if `hasChurchAssignment` AND primary is not Local
  - Additional view **Pastorate** if `hasPastorateAssignment` AND primary is not Pastorate
- Switcher renders when at least one additional view exists. `primary` value points to the derived primary route.
- New option value: `pastorate` → `/dashboard/pastorate`.
- **Layout change blast radius:** `app/dashboard/layout.tsx` is the top-level shell — a bug here breaks every dashboard page. Verification item added.

### 6. Pastorate Dashboard — new route

- `app/dashboard/pastorate/page.tsx` — Server Component under `<Suspense>` + `await connection()`; self-scopes via `getCurrentDbUser()`.
- `lib/actions/pastorate-actions.ts` — `getPastorateDashboardData()`, `getPastorateChurches()`, both scoped via `getCurrentDbUser().pastorate_id`. No new guard (self-scoped by `getCurrentDbUser()`; if no `pastorate_id`, returns empty state).
- **Pre-flight confirmed (Step 0):** `getCurrentDbUser()` returns bare `User` (no relations). Fetch the pastorate name separately in `getPastorateDashboardData()`:
  ```typescript
  const pastorate = await prisma.pastorate.findUnique({
    where: { id: dbUser.pastorate_id! },
    select: { name: true },
  })
  ```
  **No change to `current-user.ts`** — the helper is `cache()`-wrapped and consumed by every guard/page/action; adding an `include` would ripple. One extra PK-indexed query in the action is the correct trade-off.
- Components: `pastorate-dashboard-client.tsx`, `pastorate-kpi-cards.tsx`, `pastorate-table.tsx` — mirror the regional equivalents. Row actions reuse `SendReminderButton` with `senderRole='PASTORATE'` (see §7 sender-role note).
- Page content: "Pastorate Dashboard" header + pastorate name subtitle, KPI cards, church list table, send-reminder per row.

### 7. Regional Chairman → Pastorate Pastor view/SMS

- **Pre-flight confirmed (Step 0):** `SendReminderButton` takes `phone: string` as a caller-supplied prop — the caller decides `church.contact_phone` vs `church.pastor_phone`. Match the regional table's existing convention for consistency. The `churchId` prop receives `church.church_code` (pre-existing papercut — works; do not fix in 27C).
- **Sender-role extension (new gap surfaced by Step 0):** the `sendReminder` action's `SenderRole` union is `'NATIONAL' | 'REGIONAL'` — a `PASTORATE_PASTOR` sender cannot be represented. Extend:
  - `lib/actions/sms-actions.ts` — `type SenderRole = 'NATIONAL' | 'REGIONAL' | 'PASTORATE'` + add `'PASTORATE'` case in `getSenderLabel` → `"the Maranatha Pastorate Office"`
  - `components/dashboard/send-reminder-button.tsx` — widen the `senderRole` prop type the same way
  - All existing callers pass `'NATIONAL'` or `'REGIONAL'` — unchanged. Only the new pastorate call site uses `'PASTORATE'`.
- `components/regional/regional-dashboard-client.tsx` — add a **"Pastorates"** tab alongside `Churches` and `My Deletion Requests` (per 20.6.2 unified-header pattern — explicit `flex flex-col` on `<Tabs>`, default pill-track variant). **`keepMounted` only on the churches panel** (existing sort/pagination state) — no `keepMounted` on the new tab (no state to preserve).
- Tab content: list of pastorates in the region. Columns: pastorate name, pastor name (`User.role='PASTORATE_PASTOR'` joined via `User.pastorate_id`), pastor phone, church count, aggregate outstanding, "Send SMS" action.
- `lib/actions/regional-actions.ts`:
  - `getPastoratesForRegion()` — returns pastorates + aggregate per pastorate + assigned pastor user (name, phone). Region-scoped via `getCurrentDbUser().region_id`.
  - `sendPastorateReminder(pastorateId, message)` — sends SMS to the pastor user's phone via existing `sendSms` (direct call pattern — consistent with `sendChairmanReminder`). Region-scoped guard — refuse if `pastorate.region_id !== dbUser.region_id`.

### 8. Pre-provision re-enable — `components/users/pre-provision-user-dialog.tsx`

- Restore `PASTORATE_PASTOR` to the role `<Select>` (undo commit `c770b1a`).
- When role = `PASTORATE_PASTOR`, the `pastorate_id` selector (already exists per 27A) becomes **required** — validated both client-side (submit button disabled until selected) and server-side (`preProvisionUser` already validates; confirm no change needed).
- **Confirmed:** `preProvisionUser` in `lib/actions/user-actions.ts` accepts `pastorate_id` (added in 27A). No new validation code needed — verification item only.

### 9. Pastorate management (National)

- `app/dashboard/regions/[slug]/page.tsx` — add a Pastorates section (list + "Add Pastorate").
- `components/pastorates/pastorates-list.tsx` — list view of pastorates in the region.
- `components/pastorates/create-pastorate-dialog.tsx` — name + region_id (locked to slug) + optional `overseer_name`, `contact_phone`.
- `lib/actions/pastorate-actions.ts` (extend):
  - `createPastorate(formData)` — Zod-validated (`name` ≤ 100, `region_id` required, `overseer_name`/`contact_phone` optional). Guard: `verifyOperationsAccess()`. Audit: new `PASTORATE_CREATED` event. `revalidatePath('/dashboard/regions/[slug]')`.
  - `updatePastorate(pastorateId, formData)` — same guard + audit `PASTORATE_UPDATED`.
  - **`deletePastorate` NOT in scope** — precondition check would need `Church.pastorate_id` reassignment on delete (mirrors `deleteChurch` 20.6a preconditions). Deferred → `progress-tracker.md` Open Questions.
- `components/churches/create-church-dialog.tsx` + `edit-church-dialog.tsx` — add a Pastorate `<Select>`, options filtered by selected `region_id` (pastorates fetched when region changes). `church.pastorate_id` nullable.
- `components/churches/church-table.tsx` and `components/regional/regional-table.tsx` — show a "Pastorate" column with the value (or "—" if null).

### 10. Guard audit — no changes, verify only

Each of the four guards handles `PASTORATE_PASTOR` gracefully:

| Guard | `PASTORATE_PASTOR` result | Notes |
|---|---|---|
| `verifyChurchPaymentAccess` | **Denied** | Oversight tier — matches `REGIONAL_CHAIRMAN` and `NATIONAL_TREASURER`. Not an initiator role. Confirmed; no code change. |
| `verifyChurchDeletionRequestAccess` | **Denied** | Regional-only. Pastorate Pastor doesn't propose deletion. No code change. |
| `verifyCommunicationsAccess` | **Denied** | National-only (Secretary / Overseer / Treasurer / Ops Admin). No code change. |
| `verifyReportsAccess` | **Allowed** | Authenticated; scoping via `buildChurchWhere` / `buildPaymentWhere` after §2. No guard change. |

Each guard must return cleanly (redirect or `{ error: 'Forbidden' }`), never crash.

### 11. S2 — Users table pastorate display deferred

`components/users/users-table.tsx` currently shows Region OR Church in the Assignment column. Adding a Pastorate column for pastorate-tier users is **out of scope** — deferred to a follow-up. Reason: `SystemUser` type would gain `pastorateName`, `getSystemUsers()` would need the join, and every consumer would need review. Not blocking for 27C's core purpose (pastorate activation).

### 12. Report visibility decision (G5)

`toReportRole(PASTORATE_PASTOR)` returns `'LOCAL'` — existing fallback.

**This is correct because:** the report registry's `visibleTo` arrays control *which report types* are shown; `buildChurchWhere` / `buildPaymentWhere` control *what data* is included. A pastorate pastor seeing the LOCAL-tier report list (Compliance, Arrears, etc.) but scoped to *their pastorate's churches* is exactly the intended behaviour.

**If the ministry later requests a wider report set** for the pastorate tier (e.g., Reports only given to Regional Chairman), a new `'PASTORATE'` bucket can be added to `lib/auth/roles.ts` `toReportRole` + `visibleTo` arrays across 11 reports — logged as future candidate in `progress-tracker.md` Open Questions.

### 13. Docs

- `context/architecture.md` § 4 — add `PASTORATE_PASTOR` row to RBAC matrix.
- `context/architecture.md` § 2 — System Boundaries — add `/dashboard/pastorate`, `components/pastorate/`, `components/pastorates/`, `lib/actions/pastorate-actions.ts`.
- `context/progress-tracker.md` → Open Questions — "Pastorate Adoption" → **RESOLVED** (2026-12-19). Add new Open Questions: (a) `deletePastorate` deferred; (b) `PASTORATE_PASTOR` wider report bucket candidate; (c) Users table pastorate column deferred.
- `context/progress-tracker.md` → Session Notes — 27C entry.
- `context/specs/00-build-plan.md` — mark 27C complete.

## Implementation (including Dependencies)

### Dependencies

- **Schema:** zero migration. `Pastorate` model, `Church.pastorate_id`, `User.pastorate_id`, `PASTORATE_PASTOR` enum value — all exist.
- **Packages:** none new. Icons (`IconLayoutDashboard`, `IconCreditCard`, `IconFileText`) already imported in `app-sidebar.tsx`.
- **Env vars:** none new.

### Step 0 — Pre-flight reads (COMPLETED 2026-12-19)

Reads complete. Findings locked in:

1. **`lib/auth/current-user.ts`** — `getCurrentDbUser(): Promise<User | null>` — bare `User`, no relations. `findFirst` with OR across `id` / `google_workspace_id` / `email`, `cache()`-wrapped. **No change to helper.** Pastorate name fetched separately in the action.
2. **`lib/utils/report-scope.ts`** — `FAIL_CLOSED_ID` (`00000000-0000-0000-0000-000000000000`) is the defensive fallback idiom. Inline string comparisons (`dbUser.role === 'REGIONAL_CHAIRMAN' || ...`) present in three functions — folded into the §2 cleanup. Return clause shapes as assumed (`{ deleted_at: null }` at National, `{ church: { region_id } }` at Regional, `{ church_id }` at Local).
3. **`components/dashboard/send-reminder-button.tsx`** — `phone` is caller-supplied (caller picks `contact_phone` vs `pastor_phone`); `churchId` prop receives `church.church_code` (papercut — leave). **New gap surfaced:** `senderRole` union is `'NATIONAL' | 'REGIONAL'` — extended per §7.

### Files to create

1. `app/dashboard/pastorate/page.tsx`
2. `lib/actions/pastorate-actions.ts`
3. `components/pastorate/pastorate-dashboard-client.tsx`
4. `components/pastorate/pastorate-kpi-cards.tsx`
5. `components/pastorate/pastorate-table.tsx`
6. `components/pastorates/pastorates-list.tsx`
7. `components/pastorates/create-pastorate-dialog.tsx`

### Files to modify

1. `lib/auth/roles.ts` — `PASTORATE_ROLES` + `isPastorateLevel`
2. `lib/actions/sms-actions.ts` — `SenderRole` union extended with `'PASTORATE'` + `getSenderLabel` case
3. `components/dashboard/send-reminder-button.tsx` — widen `senderRole` prop type
4. `lib/utils/report-scope.ts` — `buildChurchWhere` + `buildPaymentWhere` pastorate branches + inline-string-to-predicate fold-in
5. `app/dashboard/page.tsx` — redirect + error-state guard
6. `components/layout/app-sidebar.tsx` — sidebar branch
7. `components/layout/site-header.tsx` — N-view Context Switcher
8. `app/dashboard/layout.tsx` — pass `hasPastorateAssignment` prop
9. `components/regional/regional-dashboard-client.tsx` — Pastorates tab
10. `lib/actions/regional-actions.ts` — `getPastoratesForRegion`, `sendPastorateReminder`
11. `components/users/pre-provision-user-dialog.tsx` — re-enable PASTORATE_PASTOR
12. `app/dashboard/regions/[slug]/page.tsx` — Pastorates section
13. `components/churches/create-church-dialog.tsx` — Pastorate selector
14. `components/churches/edit-church-dialog.tsx` — Pastorate selector
15. `components/churches/church-table.tsx` — Pastorate column
16. `components/regional/regional-table.tsx` — Pastorate column
17. `context/architecture.md`, `context/progress-tracker.md`, `context/specs/00-build-plan.md`

### Step-by-step execution order

Each step is one message. One command or one file per message. Full-file delivery for files with >1 change block. One verification per command. Nothing runs automatically.

0. ~~Pre-flight reads~~ — **COMPLETE** (findings locked into §"Step 0" above).
1. `lib/auth/roles.ts` — predicate + `PASTORATE_ROLES`. **Fold-in:** `lib/actions/sms-actions.ts` — `SenderRole` union + `getSenderLabel` case; `components/dashboard/send-reminder-button.tsx` — prop type widen. Verify `npx tsc --noEmit`.
2. `lib/utils/report-scope.ts` — pastorate branches (per §2 with `FAIL_CLOSED_ID`) + inline-string-to-predicate fold-in. Verify `git grep -n "isPastorateLevel" lib/utils/report-scope.ts` returns 2 hits.
3. `app/dashboard/page.tsx` — redirect + error guard. Verify `git grep -n "/dashboard/pastorate" app/dashboard/page.tsx` returns 1 hit.
4. `components/layout/app-sidebar.tsx` — sidebar branch.
5. `components/layout/site-header.tsx` + `app/dashboard/layout.tsx` — Context Switcher N-view.
6. `lib/actions/pastorate-actions.ts` + `app/dashboard/pastorate/page.tsx` + three components — Pastorate Dashboard (may split into 2 messages — the page + actions in one, components in another, to keep message size manageable).
7. `components/regional/regional-dashboard-client.tsx` + `lib/actions/regional-actions.ts` — Pastorates tab + actions.
8. `components/users/pre-provision-user-dialog.tsx` — re-enable `PASTORATE_PASTOR`.
9. `lib/actions/pastorate-actions.ts` (extend) + `components/pastorates/*` + `app/dashboard/regions/[slug]/page.tsx` — pastorate management.
10. `components/churches/create-church-dialog.tsx` + `edit-church-dialog.tsx` + `church-table.tsx` + `regional-table.tsx` — pastorship assignment UI.
11. Guard audit — verify four guards handle `PASTORATE_PASTOR` cleanly (no code change expected).
12. Docs — `architecture.md`, `progress-tracker.md`, `00-build-plan.md`.
13. Closing gate — `npx tsc --noEmit`, `npm run lint`, `npm run build`.

**Commit cadence:** commits per step group, not one big commit — e.g., `feat(27c): role predicate + SenderRole + scope helpers`, `feat(27c): pastorate dashboard`, `feat(27c): regional pastorates tab`. Step 13 gate must pass before final push.

## Verification Checklist

**Predicate & scope:**
- [ ] `isPastorateLevel('PASTORATE_PASTOR')` → `true`; `isPastorateLevel('LOCAL_PASTOR')` → `false`; `isPastorateLevel(null)` → `false`
- [ ] `buildChurchWhere(pastorateUser)` returns `{ pastorate_id: dbUser.pastorate_id, deleted_at: null }`
- [ ] `buildPaymentWhere(pastorateUser)` returns `{ church: { pastorate_id: dbUser.pastorate_id } }` — no `deleted_at` filter on the church relation
- [ ] **G3 defensive:** `buildChurchWhere({ role: 'PASTORATE_PASTOR', pastorate_id: null })` returns `{ pastorate_id: FAIL_CLOSED_ID, deleted_at: null }` — never falls through to National
- [ ] **G3 defensive:** `buildPaymentWhere({ role: 'PASTORATE_PASTOR', pastorate_id: null })` returns `{ church: { pastorate_id: FAIL_CLOSED_ID } }`
- [ ] A National user sees all churches; a Regional user sees region churches; a `PASTORATE_PASTOR` sees pastorate churches; a `LOCAL_PASTOR` sees only their church
- [ ] Inline string checks in `report-scope.ts` converted — `git grep -n "role === 'REGIONAL_CHAIRMAN'" lib/utils/report-scope.ts` returns 0 hits
- [ ] `SenderRole` union widened — `git grep -n "'PASTORATE'" lib/actions/sms-actions.ts` returns the union + `getSenderLabel` case

**Invariant 2 (main fix):**
- [ ] A `PASTORATE_PASTOR` (with `pastorate_id` set) hitting `/dashboard` is redirected to `/dashboard/pastorate` — no National content rendered
- [ ] A `PASTORATE_PASTOR` with `pastorate_id: null` hitting `/dashboard` sees the inline error state ("No pastorate assigned. Contact National HQ.") — never National content
- [ ] Every report visible to `PASTORATE_PASTOR` returns only their pastorate's data — verify on Arrears + Compliance + Cashbook
- [ ] A `PASTORATE_PASTOR` cannot access `/dashboard/users` (redirects), `/dashboard/audit-logs` (redirects), `/dashboard/communications` (redirects), `/dashboard/mock-kcb` (redirects)

**Pastorate Dashboard:**
- [ ] `/dashboard/pastorate` renders for a `PASTORATE_PASTOR` with `pastorate_id` set
- [ ] KPI cards show correct totals for the pastorate's churches
- [ ] Church table lists only churches with `pastorate_id = dbUser.pastorate_id`
- [ ] Send Reminder per row fires SMS to the church's phone (caller-supplied prop — matches regional table convention) with `senderRole='PASTORATE'` → SMS body reads "from the Maranatha Pastorate Office"
- [ ] Sidebar shows "Pastorate Dashboard", "Pastorate Payments", "Reports" only
- [ ] Header displays the pastorate name (fetched via `prisma.pastorate.findUnique` in `getPastorateDashboardData` — not via `dbUser.pastorate` which doesn't exist on bare User)

**Context Switcher:**
- [ ] For a `NATIONAL_TREASURER` with `pastorate_id` set — switcher shows National + Pastorate options
- [ ] For a `PASTORATE_PASTOR` with `church_id` set — switcher shows Pastorate + Local Church options
- [ ] For a `PASTORATE_PASTOR` with both `pastorate_id` AND `church_id` — switcher shows Pastorate + Local Church (3 total when combined with primary → 2 additional)
- [ ] For a `PASTORATE_PASTOR` with no `church_id` — switcher hidden (primary is Pastorate only)
- [ ] For a `REGIONAL_CHAIRMAN` with no `pastorate_id` / no `church_id` — switcher hidden (existing behaviour)

**Regional Chairman → Pastorate:**
- [ ] Pastorates tab renders on `/dashboard/regional` for a `REGIONAL_CHAIRMAN`
- [ ] Lists only pastorates in `dbUser.region_id`
- [ ] Each row shows pastor name from `User` (`role='PASTORATE_PASTOR'`, `pastorate_id=X`)
- [ ] "Send SMS" button sends to the pastor's `User.phone`
- [ ] Sending to a pastorate in another region — refused (region-scoped guard in `sendPastorateReminder`)

**Pre-provision:**
- [ ] `PASTORATE_PASTOR` appears in the role dropdown (re-enabled)
- [ ] Selecting `PASTORATE_PASTOR` shows the Pastorate selector and Submit disabled until selected
- [ ] Creating a `PASTORATE_PASTOR` user succeeds with `pastorate_id` populated

**Pastorate management:**
- [ ] "Add Pastorate" dialog on `/dashboard/regions/[slug]` creates a new Pastorate row
- [ ] Church edit dialog shows a Pastorate selector filtered by region
- [ ] Changing a church's pastorate persists — after change, the church appears in the new pastorate's dashboard
- [ ] Church table (National + Regional) shows a "Pastorate" column with correct values

**Access Control (audit):**
- [ ] `verifyChurchPaymentAccess` — `PASTORATE_PASTOR` blocked (confirmed, no code change)
- [ ] `verifyChurchDeletionRequestAccess` — `PASTORATE_PASTOR` blocked (confirmed, no code change)
- [ ] `verifyCommunicationsAccess` — `PASTORATE_PASTOR` blocked (confirmed, no code change)
- [ ] `verifyReportsAccess` — `PASTORATE_PASTOR` allowed; reports scoped via `buildChurchWhere` / `buildPaymentWhere`

**Layout blast radius (Step 5):**
- [ ] After the `app/dashboard/layout.tsx` change (adding `hasPastorateAssignment`), every page under `/dashboard` still renders — spot-check `/dashboard`, `/dashboard/regional`, `/dashboard/local`, `/dashboard/payments`, `/dashboard/reports`, `/dashboard/settings/profile`
- [ ] Any user with no `pastorate_id` — switcher does not appear (behaviour preserved)

**Regional Tabs (keepMounted):**
- [ ] Switching from Churches to Pastorates and back — church list sort/pagination preserved (existing `keepMounted` on churches panel)
- [ ] Pastorates tab does not require `keepMounted` — no state loss on switch

**Closing gate:**
- [ ] `npx tsc --noEmit` — clean
- [ ] `npm run lint` — 0 warnings, 0 errors
- [ ] `npm run build` — **37/37 pages** (was 36; +1 for `/dashboard/pastorate`)
- [ ] No invariant in `architecture.md` violated — Invariant 2 specifically now properly enforced for `PASTORATE_PASTOR`, including the misconfigured-user defensive guard
- [ ] `context/progress-tracker.md` — "Pastorate Adoption" Open Question → **RESOLVED** (2026-12-19); three new Open Questions added (`deletePastorate` deferred, `PASTORATE_PASTOR` wider report bucket candidate, Users table pastorate column deferred)
- [ ] `context/architecture.md` § 4 RBAC matrix — `PASTORATE_PASTOR` row added
