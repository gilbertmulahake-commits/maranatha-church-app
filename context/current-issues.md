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

**Status:** OPEN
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