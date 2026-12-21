# Unit 27F: Financial Sync Audit & Dashboard KPI Review

## Goal
Make every KPI on the National Dashboard reconcile exactly with its corresponding report, and deliver an unambiguous enterprise-grade dashboard: strict-bucket FIFO due-date Arrears Aging equal to the Ksh 49,000 net outstanding, an honest current-year Hero with a real obligation target, a correct single-source compliance classification across every surface, accurate range-filtered trend data (Last 7 Days / Last 6 Months / This Year / All Time), labelled metric windows, configurable constants (no hardcoded fees/thresholds/dates), and CTAs that lead to the right surface. No schema changes.

## Design

### Evidence snapshot (production, 2026-12-22, 11 active churches, 43 paid payments)

| Fact | Value | Source |
|---|---|---|
| Lifetime payments = lifetime allocations | 234,010 = 234,010 (Annual 141,500 · Monthly 92,510) | Q1/Q3 SQL — zero allocation defects |
| 2026 cash collections | 233,510 — difference is CH005's one 2025-dated Ksh 500 payment | Q2 SQL |
| Strict-bucket gross outstanding | **49,000** = Annual 21,000 + Monthly 28,000; 8 churches (3 overdue, 5 partial) | Q6 + Arrears Report |
| Per-region outstanding | Northern 2,000 · Eastern 13,000 · Southern 22,000 · Western 12,000 | matches Leaderboard |
| Approved write-offs | 0 (one Rejected 2,500 on CH009) | Q5 SQL |
| Dashboard aging buckets (buggy, now) | 2,500 / 2,000 / 5,000 / 105,500 = **115,000**; 92% in 90+ | `getAgingBuckets('Combined')` — frozen cutoff snapshots + combined cross-bucket netting |
| **Post-fix aging oracle** (now = 2026-12-22) | **0–30: 7,000 · 31–60: 2,000 · 61–90: 2,000 · 90+: 38,000 = 49,000** (90+ 77.6%) | FIFO due-date, computed per church from Q2/Q3 |
| Annual / Monthly gross aging | Annual 21,000 · Monthly 28,000 | per-ledger FIFO |
| Cumulative (to date) expected | 122,000 = Annual 55,000 + Monthly 67,000 | `getExpectedUpToDate` cumulative |
| Current-year expected-to-date | 111,000 | `totalExpectedThisYear` |
| Current targetAmount (buggy) | 121,000 = 11 × 11,000; ignores CH011 Nov creation | `dashboard-actions.ts` |
| **Compliance classification (strict bucket)** | **Paid 3 (CH001,6,7) · Partial 5 (CH002,3,4,5,11) · Overdue 3 (CH008,9,10) · N/A 0** | `isChurchCompliant` per church |
| Churches page `getChurchStats` (buggy) | shows **5 paid / 2 partial / 3 overdue / 1 N/A** — aggregate math, not strict bucket | 27C screenshot — **fix** |
| Collection Trend "This Month" (buggy) | previous 5 months zero — filter only current month; month-name keys collide across years | `dashboard-actions.ts` `monthlyMap` |

### Canonical metric definitions (single source of truth — apply everywhere)

1. **Expected (per ledger)** — `getExpectedUpToDate(church.created_at, now)` cumulative from creation. Never re-derive.
2. **Current-year obligation target** — per church `max(0, getExpectedUpToDate(created, Dec 31 currentYear) − getExpectedUpToDate(created, Dec 31 priorYear))`, summed. Replaces `activeChurchCount × 11,000` (= 111,000 for this snapshot; the flat formula gave 121,000 and ignored CH011's Nov creation).
3. **Collected (cash)** — Σ `Payment.amount_paid` where `payment_date` in the period. Basis for the Hero and the Collection Trend in every range (2026 = 233,510).
4. **Collected (allocated, per ledger)** — Σ `PaymentAllocation.amount` by `allocation_type` across all payments (fallback `payment_type` when no allocations). Basis for the Bucket Health cards only — **cumulative to date**.
5. **Gross outstanding** — per church `grossAnnual = max(0, expectedAnnual − annualPaid)`, `grossMonthly = max(0, expectedMonthly − monthlyPaid)`. Strict Bucket Isolation — never net across buckets.
6. **Net outstanding (canonical "outstanding")** — `getNetOutstanding(grossTotal, sumApprovedWriteOffs)` = `max(0, grossTotal − approvedWriteOffs)` — the Arrears Report Net Recoverable, Leaderboard Arrears, Action Center headline, Arrears Aging chart total.
7. **Composite compliance status** — single helper `getChurchOverallStatus(church, now)` (Decision 7). Paid = both buckets Paid; Overdue = both Overdue; N/A = both expected 0 and both paid 0 (checked **first**); otherwise Partial. Used by the dashboard snapshot, Churches page stats, and every other status surface.
8. **Aging buckets** — FIFO due-date aging of the current unpaid strict-bucket balance (Decision 1). `Annual`/`Monthly` = gross per ledger; `Combined` = bucket-wise sum then FIFO write-off reduction (90+ → 61–90 → 31–60 → 0–30). **Σ Combined = net outstanding by construction.**

### Constants discipline (project rule — `code-standards.md` § Data and Storage)

**Financial constants never inline.** Fee amounts, thresholds, and due-date boundaries live only in `lib/constants.ts` and are imported (`@/lib/constants`) by every consumer.

**Pre-step (before writing the aging algorithm):** open `lib/constants.ts` and enumerate the constants relevant to 27F — `ANNUAL_FEE`, `MONTHLY_FEE`, `ANNUAL_FEE_DUE_THROUGH_MONTH`, `ARREARS_CRITICAL_DAYS` (exists per Unit 23.5), and any existing aging/escalation constant. Decide per item: **reuse** if semantics match, or **add** a named exported constant. Never proceed with a literal when a constant exists.

Constants to use or add for this unit:

| Constant | Use | If absent |
|---|---|---|
| `ANNUAL_FEE` (5,000) | annual obligations in `getAgingBuckets` | exists (20.7) |
| `MONTHLY_FEE` (500) | monthly obligations in `getAgingBuckets` | exists (20.7) |
| `ANNUAL_FEE_DUE_THROUGH_MONTH` (3, 1-indexed) | annual due date = **last day of that month** — `new Date(year, ANNUAL_FEE_DUE_THROUGH_MONTH, 0)` — never literal "March 31" | exists (20.7) |
| `ARREARS_CRITICAL_DAYS` (expected 90) | the 90-day bucket boundary (`90+`) | exists per 23.5 — verify value/semantics; if semantics differ add `ARREARS_AGING_BUCKET_3_DAYS = 90` |
| `ARREARS_AGING_BUCKET_1_DAYS = 30`, `ARREARS_AGING_BUCKET_2_DAYS = 60` | the 0–30 / 31–60 / 61–90 boundaries | **add** to `lib/constants.ts` if absent |
| `ARREARS_90PLUS_ESCALATION_PCT = 25` | the escalation-share threshold in `arrears-aging.tsx` (replaces literal `25`) | **add** if absent |
| `DASHBOARD_TREND_MONTHS = 6`, `DASHBOARD_WEEK_DAYS = 7` | the 6-month rolling trend and 7-day window in `dashboard-actions.ts` | **add** if absent |

Due-date computation (end-of-period — aligned with "due through March"):

- Monthly obligation month `(year, month)` → due date `new Date(year, month + 1, 0)` (last calendar day of that month).
- Annual obligation year `Y` → due date `new Date(Y, ANNUAL_FEE_DUE_THROUGH_MONTH, 0)` (last day of the due-through month).
- Never a literal month/day number in the aging code.

If new constants are added, add read-only rows to `components/settings/system-config-content.tsx` (Unit 23.5 imports `lib/constants.ts` directly — no copy) so they appear on `/dashboard/settings/system` (optional, consistent with the configuration surface).

### Decisions (adopted; override before implementation if the driver disagrees)

1. **Aging semantics — rewrite `getAgingBuckets`** (due dates = **end of period**, consistent with `ANNUAL_FEE_DUE_THROUGH_MONTH = 3` → "due through March" → Mar 31):
   1. **Obligations per ledger** (all amounts from `lib/constants.ts`):
      - *Monthly* — for each calendar month from the church's creation month through the current month inclusive — `MONTHLY_FEE` each; **due date = last calendar day of that month**.
      - *Annual* — creation year if created on/before `ANNUAL_FEE_DUE_THROUGH_MONTH`, then every later year through the current year — `ANNUAL_FEE` each; **due date = last day of month `ANNUAL_FEE_DUE_THROUGH_MONTH`** of that year (computed from the constant — never literal "March 31").
   2. **Paid per ledger** — exactly as `isChurchCompliant` computes: Σ `PaymentAllocation.amount` by `allocation_type` when allocations exist; else Σ `Payment.amount_paid` by `payment_type`. Never mix.
   3. **FIFO settlement** — walk obligations in due-date ascending order; consume the ledger's paid total; the remainder of each obligation is unpaid.
   4. **Age** — `ageDays = floor((now − dueDate) / 86400000)`. Unpaid amount → bucket using constants: `≤ ARREARS_AGING_BUCKET_1_DAYS` (30) → 0–30 (**includes not-yet-due — the current month's obligation** so the total reconciles with `expected − paid`); `≤ ARREARS_AGING_BUCKET_2_DAYS` (60) → 31–60; `≤ ARREARS_CRITICAL_DAYS` (90) → 61–90; else 90+. Labels in `arrears-aging.tsx` derive from the same constants where practical.
   5. **Modes** — `'Annual'` / `'Monthly'` return the per-ledger gross buckets. `'Combined'` = bucket-wise sum of both ledgers, then approved write-offs reduced FIFO from 90+ → 61–90 → 31–60 → 0–30 (capped per bucket). Σ Combined = `max(0, grossTotal − approvedWriteOffs)`.
   6. **Oracle** (verify on 2026-12-22): 0–30 **7,000** · 31–60 **2,000** · 61–90 **2,000** · 90+ **38,000** · total **49,000**; 90+ = 77.6% (escalation warning shows); 8 churches. Per-church checks: **CH004** = 1,000 / 500 / 500 / 10,000 (12,000); **CH008, CH009, CH010** = 1,000 / 500 / 500 / 9,000 (11,000 each); **CH002, CH003** = 1,000 in 0–30; **CH005** = 1,000 all in 90+; **CH011** = 1,000 in 0–30; **CH001, CH006, CH007** = 0.
2. **Window labelling + remove the misleading global range toggle.**
   - Remove the page-header range toggle from `dashboard-view.tsx` (it only drove Hero + Trend but promised page-wide scope).
   - **Hero fixed to current year** — "2026 National Schedule": Collected (2026 cash) 233,510 · Expected-to-Date 111,000 · Year-End Target = actual 2026 obligation **111,000** (not 121,000) · adherence 210.4% with an `InfoTooltip` ("Collected ÷ Expected-to-Date. Includes prepayments — amounts paid ahead for future periods — so it can exceed 100%.").
   - **Collection Trend keeps its own range toggle** — see Decision 9 for labels and data.
   - **Bucket Health cards stay cumulative** — label "Collected (to date)" / "Expected (to date)" and card description suffix "· Cumulative" — ties to the Compliance report (same `getExpectedUpToDate` basis). Never the word "Lifetime".
3. **Action Center "Send Reminders"** — link to `/dashboard/reports/arrears` (the report that shows the same 8 churches and 49,000). Helper: "Opens the Arrears Report — every church with an outstanding balance." No blind SMS from the KPI card.
4. **Leaderboard arrears** — canonical net outstanding (`getNetOutstanding(grossTotal, writtenOff)`) matching `getArrearsReport` Net Recoverable. Replace scoring-actions' annual-first WO deduction with total-level net; keep `grossOutstandingAnnual/Monthly` + `totalWrittenOff` for the Regional Scores report.
5. **Action Center breakdown** — headline = net outstanding; labels "Gross Annual" / "Gross Monthly"; if `totalWrittenOff > 0`, add a "Less approved write-offs" line (additive).
6. **UI scope** — National Dashboard + its report definitions. Regional/Local pages verified against the new `getAgingBuckets` (same helper), not redesigned.
7. **Compliance classification — one source.** Add `getChurchOverallStatus(church, now): 'Paid' | 'Partial' | 'Overdue' | 'N/A'` to `lib/utils/financial.ts`, built on `isChurchCompliant`:
   - N/A **first**: `expectedAnnual === 0 && expectedMonthly === 0 && annualPaid === 0 && monthlyPaid === 0` → `'N/A'`
   - both statuses Paid → `'Paid'`; both Overdue → `'Overdue'`; else `'Partial'`.
   Use it in `dashboard-actions.ts` (replaces the inline logic — **the current N/A branch is dead code because it comes after the Paid check; reorder via the helper**) and in `getChurchStats` (`lib/actions/church-actions.ts`) — which currently returns 5/2/3/1 from aggregate math; must become **3 paid / 5 partial / 3 overdue / 0 N/A**. Check `getChurches` / church-table status badges for the same aggregate leak and align. `getComplianceReport` already uses `isChurchCompliant` — keep.
8. **Label fixes**: Network Coverage — "With obligations" / "No obligation yet" (was "Active" / "N/A (New)"). Bucket cards link → `/dashboard/reports/compliance` (remove dead `?bucket=` params).
9. **Range toggle semantics & accuracy — single control, honest data per range.**

   The Collection Trend toggle is the single range control (page-header toggle removed — Decision 2). It drives **Hero collected + Hero expected + Hero adherence + the Collection Trend chart**. It does **not** window Bucket Health, Compliance Snapshot, Network Coverage, Action Center, Leaderboard, or Recent Payments — those are current-state snapshots and are labelled as such. Add a caption beside the chart toggle: *"Range applies to the Hero and Collection Trend only."*

   Per-range definitions (exact — no silent fallbacks):

   | Range | Button label | Hero collected | Hero expected | Chart series | Subtitle |
   |---|---|---|---|---|---|
   | Last 7 days | **"Last 7 Days"** | Σ `amount_paid`, `payment_date >= now − 7d` (rolling) | **none** — no adherence %, collected only | **chronological 7 points by date** (e.g. "Dec 16" … "Dec 22") — replaces the Mon–Sun weekday profile | "Collections over the last 7 days." |
   | Last 6 months | **"Last 6 Months"** | Σ `amount_paid`, `payment_date >= start of (current month − 5)` | **none** (trend range — no adherence) | 6 monthly points (`YYYY-MM` → "Jul 26" … "Dec 26"), **year-boundary safe** | "6-month rolling view of collections." |
   | This Year | "This Year" | `totalCollectedThisYear` (cash, 2026 = 233,510) | `totalExpectedThisYear` (111,000) — adherence 210.4% with prepayments tooltip | Jan–Dec 2026 `amount_paid` | "Current year collections." |
   | All Time | "All Time" | `totalCollected` (lifetime = 234,010) | `totalExpected` (122,000) — adherence 191.8% with same tooltip | all `YYYY-MM` points | "Lifetime collection history." |

   Rules:
   - **One basis for collected across Hero and chart in every range** — `amount_paid` cash basis (not allocations). Fixes the month-range drift risk; `totalCollectedAnnual/Monthly` (allocations) stay on the Bucket Health cards only.
   - **No "This Month" / "This Week" labels** — they promise calendar scoping the data does not implement; use the honest rolling labels above.
   - **Weekly expected is not modelled** — the Hero for the 7-day view shows collected only (no adherence %, no bar). Do not fabricate a weekly expected.
   - **Month-range expected is dropped from the Hero** (thisMonthExpected includes arrears brought forward and is not a pure month obligation). The monthly obligation-with-arrears remains visible via Action Center / Arrears Report.
   - **7-day chart points by date** — not by weekday — so the series is a true trend; label format short day ("Dec 22").
   - **6-month chart** — ordered array of the last 6 calendar months keyed by `YYYY-MM` (year-aware; handle Dec→Jan rollover); include every payment in the window; labels "MMM YY".
   - **Trend total = Hero collected** — assert in verification for all four ranges.
   - Default on load remains **This Year**.
10. **Constants discipline** — per the Constants discipline section: read `lib/constants.ts` first; reuse `ANNUAL_FEE`, `MONTHLY_FEE`, `ANNUAL_FEE_DUE_THROUGH_MONTH`, `ARREARS_CRITICAL_DAYS`; add `ARREARS_AGING_BUCKET_1_DAYS`, `ARREARS_AGING_BUCKET_2_DAYS`, `ARREARS_90PLUS_ESCALATION_PCT`, `DASHBOARD_TREND_MONTHS`, `DASHBOARD_WEEK_DAYS` if absent; remove the `11000` literal from `targetAmount`; no inline fee/threshold/due-date literals in the aging code or the escalation check.

### UX polish (enterprise-grade, same unit)
- Hero: `InfoTooltip` on adherence %. Year-End Target = actual obligation. Week/Month ranges show collected only (no adherence).
- Arrears Aging: `InfoTooltip` ("Current unpaid balances aged by due date (month-end for Monthly, the due-through month-end for Annual), oldest first. Annual and Monthly aged separately."); footer count stays `overdue + partial`; escalation threshold from `ARREARS_90PLUS_ESCALATION_PCT`.
- Collection Trend: button labels corrected (Decision 9); subtitle strings per the table; caption "Range applies to the Hero and Collection Trend only."
- Inline `formatCurrency` replaced with import from `lib/utils` in every touched component (Global Formatters rule).

### Out of scope
- No schema/migration.
- No change to `getExpectedUpToDate`, `isChurchCompliant`, `getCreditPosition`, `getNetOutstanding` (unless adding the new status helper beside them).
- No SMS sending from the dashboard; no new report pages; no redesign of Regional/Local dashboards.
- No change to the `Arrears Aging` report's GROSS per-ledger disclosure (18.2.2a rule) — its numbers become correct via the rewritten helper.

## Implementation

### Dependencies
- None (no npm packages, no migrations).

### 0. Pre-step — read `lib/constants.ts` and the affected files
Open `lib/constants.ts`; enumerate `ANNUAL_FEE`, `MONTHLY_FEE`, `ANNUAL_FEE_DUE_THROUGH_MONTH`, `ARREARS_CRITICAL_DAYS`, and any aging/escalation constants. Add the missing constants from the Constants discipline table (exported, named) before writing the aging code. Record which were reused vs added in the commit message.
Also read before editing: `lib/actions/church-actions.ts` (`getChurchStats`, `getChurches`), `components/churches/church-dashboard.tsx` / `church-table.tsx` (status badges), `components/dashboard/region-breakdown-dialog.tsx` (field labels).

### 1. `lib/utils/financial.ts`
- Rewrite `getAgingBuckets(church, ledger, now?)` per Decision 1 (obligations list → FIFO consume → age → bucket; Combined = sum then FIFO write-off reduction). Keep signature and return shape. Update the doc comment (remove cutoff-snapshot wording; document that the result sums to the strict-bucket outstanding — gross for Annual/Monthly, net for Combined).
- Add `getChurchOverallStatus(church, now)` per Decision 7 (N/A checked first).
- Import `ANNUAL_FEE`, `MONTHLY_FEE`, `ANNUAL_FEE_DUE_THROUGH_MONTH` and the bucket/escalation constants from `@/lib/constants`. Compute due dates with those constants (`new Date(year, ANNUAL_FEE_DUE_THROUGH_MONTH, 0)`, `new Date(year, month + 1, 0)`). No inline fee/threshold/due-date literals.
- Do not change `isChurchCompliant` / `getExpectedUpToDate` / `getNetOutstanding`.

### 2. `lib/actions/dashboard-actions.ts`
- `targetAmount` → current-year obligation target (Decision 2) — per church `max(0, expectedAt(Dec 31 currentYear) − expectedAt(Dec 31 priorYear))` summed via `getExpectedUpToDate`. Remove the `* 11000` literal.
- Rebuild the trend series with a single shape for all ranges:
  - `last7Days: Array<{ label: string; amount: number }>` — 7 chronological date points (rolling; `amount_paid`; label short day "Dec 22") — window from `DASHBOARD_WEEK_DAYS`.
  - `last6Months: Array<{ label: string; amount: number }>` — 6 chronological months by `YYYY-MM`, label "Jul 26" … "Dec 26", year-boundary safe (no month-name keys) — window from `DASHBOARD_TREND_MONTHS`.
  - `yearlyCollections` — Jan–Dec current-year `amount_paid` (unchanged semantics).
  - `allTimeCollections` — all `YYYY-MM` points sorted (unchanged).
  - Drop `weeklyCollections` (weekday-keyed) and the buggy `monthlyMap` filter.
  - `totalCollectedThisWeek` = Σ last-7-days `amount_paid`; define `last6MonthsTotal` for trendTotal parity. `thisMonthCollections` may remain for other consumers but the Hero month range must not use it.
- Replace inline compliance classification with `getChurchOverallStatus`; counts: Paid 3, Partial 5, Overdue 3, N/A 0 for the snapshot.
- Aging accumulators now from the new `getAgingBuckets(church, 'Combined', today)`.
- Keep `outstanding` = net; `outstandingAnnual/Monthly` gross; `totalWrittenOff`.
- Use `DASHBOARD_TREND_MONTHS` / `DASHBOARD_WEEK_DAYS` constants — no `5`/`7` literals.

### 3. `lib/actions/church-actions.ts` — `getChurchStats` (+ any status badge source)
- Read the function; replace aggregate compliance math with `getChurchOverallStatus` / `isChurchCompliant` — strict bucket. Expected: paid 3 · partial 5 · overdue 3 · N/A 0; compliant 3 / 11 (27.3%). Check `getChurches` / `ChurchDashboard` / `church-table` status badges for the same aggregate leak and align.

### 4. `lib/actions/scoring-actions.ts`
- Per-church outstanding = `getNetOutstanding(grossAnnual + grossMonthly, writtenOff)` (total-level net); `outstandingAmount` += that; keep `grossOutstandingAnnual/Monthly` and `totalWrittenOff` sums; `outstandingAnnual/Monthly` = gross. No compliance/score change.

### 5. Components
- `components/dashboard/hero-kpi.tsx` — accepts `range` (from DashboardView state) but:
  - `week` → collected = rolling-7-day total; no expected/adherence (render collected + "Last 7 Days Collections" label only).
  - `month` → collected = last-6-months total; no expected/adherence (trend range).
  - `year` → collected = `totalCollectedThisYear`, expected = `totalExpectedThisYear`, target = `targetAmount` (111,000), adherence + tooltip.
  - `all` → collected = `totalCollected`, expected = `totalExpected`, adherence + same tooltip.
  - Add `InfoTooltip` on adherence; import `formatCurrency` from `lib/utils`.
- `components/dashboard/dashboard-view.tsx` — remove page-header range toggle + mobile range select; `range` state drives `HeroKpi` and `DashboardCharts` only; default `'year'`.
- `components/dashboard/dashboard-charts.tsx` — toggle button labels: **"Last 7 Days" · "Last 6 Months" · "This Year" · "All Time"**; per-range subtitle strings per the table; render the new `last7Days` / `last6Months` / `yearlyCollections` / `allTimeCollections` props; remove the weekday `weeklyCollections` usage; add the caption "Range applies to the Hero and Collection Trend only."; import `formatCurrency`.
- `components/dashboard/kpi-cards.tsx` — labels "Collected (to date)" / "Expected (to date)"; card description suffix "· Cumulative"; links → `/dashboard/reports/compliance`; Network Coverage labels ("With obligations" / "No obligation yet"); `formatCurrency` import.
- `components/dashboard/action-center.tsx` — link → `/dashboard/reports/arrears`; helper text; "Gross Annual" / "Gross Monthly"; optional write-off line via `totalWrittenOff`; `formatCurrency` import.
- `components/dashboard/arrears-aging.tsx` — `InfoTooltip`; replace `criticalPct > 25` with `criticalPct > ARREARS_90PLUS_ESCALATION_PCT`; labels consistent with bucket constants; `formatCurrency` import.
- `components/dashboard/regional-leaderboard.tsx` — `formatCurrency` import; arrears now canonical net.
- `components/dashboard/region-breakdown-dialog.tsx` — verify labels match gross annual/monthly after scoring change (adjust copy if it says "Net").
- `lib/actions/report-actions.ts` — comment-only refresh (getArrearsAgingReport now correct via the helper).

### 6. Context doc-sync
- `context/code-standards.md` — **retract** the "the three views are intentionally not required to reconcile to each other when payment allocations and amount_paid disagree" note; record the canonical definitions (Design § Canonical metric definitions) and the FIFO due-date aging rule (end-of-month / due-through month-end; Σ Combined = net). Note the new constants in `lib/constants.ts`.
- `context/progress-tracker.md` — 27F session note (SQL evidence: 49,000 truth; 115k root cause; 500 = CH005 2025 payment; target 121k bug; compliance 5/2/3/1 → 3/5/3/0; trend month bug); 27F complete; current branch.
- `context/specs/00-build-plan.md` — 27F entry (after 27E, before 27D).
- `context/architecture.md` § 7 — align any restated metric definition (do not change invariants).

### Files to create / modify
- `context/specs/27f-financial-sync-audit.md` — this spec (new)
- `lib/constants.ts` — add missing aging/escalation/trend constants (exported, named)
- `lib/utils/financial.ts` — rewrite `getAgingBuckets`; add `getChurchOverallStatus`
- `lib/actions/dashboard-actions.ts` — target, trend series (last7Days / last6Months), compliance helper, stats
- `lib/actions/church-actions.ts` — `getChurchStats` (+ any status badge source) → strict bucket
- `lib/actions/scoring-actions.ts` — canonical net outstanding
- `components/dashboard/hero-kpi.tsx`, `dashboard-view.tsx`, `dashboard-charts.tsx`, `kpi-cards.tsx`, `action-center.tsx`, `arrears-aging.tsx`, `regional-leaderboard.tsx`, `region-breakdown-dialog.tsx` (labels)
- `lib/actions/report-actions.ts` (comment only)
- `context/code-standards.md`, `context/progress-tracker.md`, `context/specs/00-build-plan.md`, (`architecture.md` if metric restated)

Zero migrations. Zero protected files.

## Verification Checklist

- [ ] **Aging sync (oracle, verified 2026-12-22):** dashboard Arrears Aging = **0–30 Ksh 7,000 · 31–60 Ksh 2,000 · 61–90 Ksh 2,000 · 90+ Ksh 38,000 · total Ksh 49,000**; 90+ share 77.6% → escalation line still shows; 8 churches follow-up; per-church: CH004 12,000 (1,000/500/500/10,000), CH008/9/10 11,000 each (1,000/500/500/9,000), CH002/CH003 1,000 (0–30), CH005 1,000 (90+), CH011 1,000 (0–30), CH001/6/7 zero.
- [ ] **Per-ledger aging:** `getAgingBuckets('Annual')` sums 21,000; `('Monthly')` sums 28,000; Arrears Aging report rows now aged FIFO (same helper) — totals unchanged 49,000.
- [ ] **Four-surface arrears agreement:** Arrears Report Net Recoverable 49,000 (8 churches) · Action Center headline 49,000 (3 overdue, 5 partial) · Leaderboard sum 49,000 (Northern 2,000 · Eastern 13,000 · Southern 22,000 · Western 12,000) · Arrears Aging 49,000 · Compliance Report net sum 49,000.
- [ ] **Compliance counts agree across surfaces:** Dashboard Compliance Snapshot, Churches page stats, Compliance Report — **Paid 3 · Partial 5 · Overdue 3 · N/A 0** (Compliant 3/11 = 27.3%). No aggregate-paid vs expected math remains; N/A check runs before Paid.
- [ ] **Hero:** Collected (2026 cash) 233,510 · Expected-to-Date 111,000 · Year-End Target 111,000 · adherence 210.4% with tooltip; no page-header range toggle; Hero current-year for `year`; `all` shows 234,010 / 122,000 / 191.8% with the same tooltip.
- [ ] **Bucket Health:** Annual Collected 141,500 · Expected 55,000 · Monthly Collected 92,510 · Expected 67,000; labels "Collected (to date)" / "Expected (to date)" + "Cumulative"; links → `/dashboard/reports/compliance`; no `?bucket=` links remain.
- [ ] **Range toggle — single control:** page-header toggle removed; chart toggle drives both Hero and chart; the caption "Range applies to the Hero and Collection Trend only." is visible; default range on load is This Year.
- [ ] **Range parity:** for each of the four ranges, Hero collected = chart trendTotal. Values: This Year 233,510; All Time 234,010; Last 6 Months / Last 7 Days = sum of the respective series (non-zero across the whole window).
- [ ] **Last 7 Days:** chart shows 7 chronological date points (not Mon–Sun); button label is "Last 7 Days"; subtitle "Collections over the last 7 days."; Hero shows collected only — no adherence %.
- [ ] **Last 6 Months:** chart shows 6 monthly points across the window including previous months (not zeros); year-boundary safe (labels Jul 26 … Dec 26 in the current snapshot); button label "Last 6 Months"; Hero shows collected only.
- [ ] **No "This Week" / "This Month" label anywhere** on the dashboard toggle, chart or Hero for rolling data.
- [ ] **Action Center:** "Send Reminders" lands on `/dashboard/reports/arrears` (8 churches, 49,000); helper text matches; Gross Annual 21,000 / Gross Monthly 28,000.
- [ ] **Net vs gross with write-offs:** code path holds when an Approved write-off exists (no current data) — `getNetOutstanding` total-level used by both report and leaderboard.
- [ ] **Labels / dead links:** Network Coverage labels corrected; `formatCurrency` imported from `lib/utils` in all touched components.
- [ ] **Constants discipline:** `lib/constants.ts` read at pre-step; aging algorithm imports `ANNUAL_FEE`, `MONTHLY_FEE`, `ANNUAL_FEE_DUE_THROUGH_MONTH`, bucket boundary constants, escalation constant — no inline fee/threshold/due-date literals in `getAgingBuckets` / `arrears-aging.tsx` / `dashboard-actions.ts`; due date computed from `ANNUAL_FEE_DUE_THROUGH_MONTH` (not "March 31"); `targetAmount` no longer contains `11000`; trend windows from `DASHBOARD_TREND_MONTHS` / `DASHBOARD_WEEK_DAYS`.
- [ ] If any new constant was added to `lib/constants.ts`, it is exported with a descriptive name and (optional) rendered on `/dashboard/settings/system`.
- [ ] **Doc-sync:** `code-standards.md` retraction + canonical definitions recorded; progress-tracker and build plan updated.
- [ ] `npx tsc --noEmit` — clean
- [ ] `npm run lint` — 0 errors, 0 warnings
- [ ] `npm run build` — 37/37 pages
- [ ] Invariants in `context/architecture.md` hold (#7 improved; #8 FIFO write-offs preserved; #2 scoping untouched)
