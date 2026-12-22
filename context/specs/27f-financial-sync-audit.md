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
| Churches page KPI cards (Annual view) | 5 paid / 2 partial / 3 overdue / 1 N/A — **per-ledger Annual view, correct by design** | `ChurchKpiCards` ← `church.annualStatus` (`computePeriodStats`) |
| `getChurchStats` (server) | overall 3/5/3/0 via inline math (dead N/A ordering; `na` hard-coded 0) | `church-actions.ts` — route through helper |
| Collection Trend "This Month" (buggy) | previous 5 months zero — filter only current month; month-name keys collide across years | `dashboard-actions.ts` `monthlyMap` |

**Premise correction (2026-12-22):** the "5/2/3/1" on the Churches page is the per-ledger Annual view and is correct by design (Strict Bucket Isolation). `getChurchStats` already computes the overall 3/5/3/0; it must route through the helper and return the real `na` count. **Do not change `ChurchKpiCards` to 3/5/3/0.**

### Canonical metric definitions (single source of truth — apply everywhere)

1. **Expected (per ledger)** — `getExpectedUpToDate(church.created_at, now)` cumulative from creation. Never re-derive.
2. **Current-year obligation target** — per church `max(0, getExpectedUpToDate(created, Dec 31 currentYear) − getExpectedUpToDate(created, Dec 31 priorYear))`, summed. Replaces `activeChurchCount × 11,000` (= 111,000 for this snapshot; the flat formula gave 121,000 and ignored CH011's Nov creation).
3. **Collected (cash)** — Σ `Payment.amount_paid` where `payment_date` in the period. Basis for the Hero and the Collection Trend in every range (2026 = 233,510).
4. **Collected (allocated, per ledger)** — Σ `PaymentAllocation.amount` by `allocation_type` across all payments (fallback `payment_type` when no allocations). Basis for the Bucket Health cards only — **cumulative to date**.
5. **Gross outstanding** — per church `grossAnnual = max(0, expectedAnnual − annualPaid)`, `grossMonthly = max(0, expectedMonthly − monthlyPaid)`. Strict Bucket Isolation — never net across buckets.
6. **Net outstanding (canonical "outstanding")** — `getNetOutstanding(grossTotal, sumApprovedWriteOffs)` = `max(0, grossTotal − approvedWriteOffs)` — the Arrears Report Net Recoverable, Leaderboard Arrears, Action Center headline, Arrears Aging chart total.
7. **Composite compliance status** — single helper `getChurchOverallStatus(church, now)` (Decision 7). Paid = both buckets Paid; Overdue = both Overdue; N/A = both expected 0 and both paid 0 (checked **first**); otherwise Partial. Used by the dashboard snapshot, Churches page stats, and every other status surface (Decision 11).
8. **Aging buckets** — FIFO due-date aging of the current unpaid strict-bucket balance (Decision 1). `Annual`/`Monthly` = gross per ledger; `Combined` = bucket-wise sum then FIFO write-off reduction (90+ → 61–90 → 31–60 → 0–30). **Σ Combined = net outstanding by construction.**

### Constants discipline (project rule — `code-standards.md` § Data and Storage)

**Financial constants never inline.** Fee amounts, thresholds, and due-date boundaries live only in `lib/constants.ts` and are imported (`@/lib/constants`) by every consumer.

**Pre-step (completed 2026-12-22):** `lib/constants.ts` read. **Reused:** `ANNUAL_FEE`, `MONTHLY_FEE`, `ANNUAL_FEE_DUE_THROUGH_MONTH`. **Added (already in the working tree):** `ARREARS_AGING_BUCKET_1_DAYS = 30`, `ARREARS_AGING_BUCKET_2_DAYS = 60`, `ARREARS_AGING_BUCKET_3_DAYS = 90`, `ARREARS_90PLUS_ESCALATION_PCT = 25`, `DASHBOARD_TREND_MONTHS = 6`, `DASHBOARD_WEEK_DAYS = 7`. **`ARREARS_CRITICAL_DAYS` deliberately NOT reused** — per Unit 20.7 ruling: same value (90), different semantic (four-eyes critical-arrears threshold, consumed by `reconciliation-actions.ts`); do not alias.

Due-date computation (end-of-period — aligned with "due through March"):

- Monthly obligation month `(year, month)` → due date `new Date(year, month + 1, 0)` (last calendar day of that month).
- Annual obligation year `Y` → due date `new Date(Y, ANNUAL_FEE_DUE_THROUGH_MONTH, 0)` (last day of the due-through month).
- Never a literal month/day number in the aging code.

Optional: add read-only rows for the new constants to `components/settings/system-config-content.tsx` (Unit 23.5 imports `lib/constants.ts` directly — no copy).

### Decisions (adopted)

1. **Aging semantics — rewrite `getAgingBuckets`** (due dates = **end of period**, consistent with `ANNUAL_FEE_DUE_THROUGH_MONTH = 3` → "due through March" → Mar 31):
   1. **Obligations per ledger** (all amounts from `lib/constants.ts`):
      - *Monthly* — for each calendar month from the church's creation month through the current month inclusive — `MONTHLY_FEE` each; **due date = last calendar day of that month**.
      - *Annual* — creation year if created on/before `ANNUAL_FEE_DUE_THROUGH_MONTH`, then every later year through the current year — `ANNUAL_FEE` each; **due date = last day of month `ANNUAL_FEE_DUE_THROUGH_MONTH`** of that year (computed from the constant — never literal "March 31").
   2. **Paid per ledger** — exactly as `isChurchCompliant` computes: Σ `PaymentAllocation.amount` by `allocation_type` when allocations exist; else Σ `Payment.amount_paid` by `payment_type`. Never mix.
   3. **FIFO settlement** — walk obligations in due-date ascending order; consume the ledger's paid total; the remainder of each obligation is unpaid.
   4. **Age** — `ageDays = floor((now − dueDate) / 86400000)`. Unpaid amount → bucket using constants: `≤ ARREARS_AGING_BUCKET_1_DAYS` (30) → 0–30 (**includes not-yet-due — the current month's obligation** so the total reconciles with `expected − paid`); `≤ ARREARS_AGING_BUCKET_2_DAYS` (60) → 31–60; `≤ ARREARS_AGING_BUCKET_3_DAYS` (90) → 61–90; else 90+. Labels in `arrears-aging.tsx` derive from the same constants where practical.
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
6. **UI scope** — National Dashboard + its report definitions. Regional/Local pages verified against the new `getAgingBuckets` (same helper), not redesigned — **plus the Decision 11 complete-surface sync**.
7. **Compliance classification — one source.** Add `getChurchOverallStatus(church, now): 'Paid' | 'Partial' | 'Overdue' | 'N/A'` to `lib/utils/financial.ts`, built on `isChurchCompliant`:
   - N/A **first**: `expectedAnnual === 0 && expectedMonthly === 0 && annualPaid === 0 && monthlyPaid === 0` → `'N/A'`
   - both statuses Paid → `'Paid'`; both Overdue → `'Overdue'`; else `'Partial'`.
   Use it in `dashboard-actions.ts` (replaces the inline logic — **the current N/A branch is dead code because it comes after the Paid check; reorder via the helper**) and in `getChurchStats` (`lib/actions/church-actions.ts`) — which currently computes overall 3/5/3/0 inline with `na: 0` hard-coded; route through the helper and return the real `na` count (0). Check `getChurches` / church-table status badges for the same aggregate leak and align — **and every other surface: see Decision 11.** `getComplianceReport` already uses `isChurchCompliant` — keep.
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
   - **One basis for collected across Hero and chart in every range** — `amount_paid` cash basis (not allocations). `totalCollectedAnnual/Monthly` (allocations) stay on the Bucket Health cards only.
   - **No "This Month" / "This Week" labels** — use the honest rolling labels above.
   - **Weekly expected is not modelled** — the Hero for the 7-day view shows collected only. Do not fabricate a weekly expected.
   - **Month-range expected is dropped from the Hero**.
   - **7-day chart points by date** — not by weekday; label format short day ("Dec 22").
   - **6-month chart** — ordered array of the last 6 calendar months keyed by `YYYY-MM` (year-aware; handle Dec→Jan rollover); include every payment in the window; labels "MMM YY".
   - **Trend total = Hero collected** — assert in verification for all four ranges.
   - Default on load remains **This Year**.
10. **Constants discipline** — read `lib/constants.ts` first; reuse `ANNUAL_FEE`, `MONTHLY_FEE`, `ANNUAL_FEE_DUE_THROUGH_MONTH`; add the bucket/escalation/trend constants (done — see pre-step); remove the `11000` literal from `targetAmount`; no inline fee/threshold/due-date literals in the aging code or the escalation check.
11. **Complete-surface compliance & outstanding sync** (sweep verified 2026-12-22 — client directive: the financial system cannot afford anything not synchronised):
    1. All 8 `overallStatus` sites → `getChurchOverallStatus` (the dashboard + the 7 listed in Implementation §7). Widen status types to include `'N/A'`: `PastorateChurchData.status`, `RegionalChurchData.status`, `LocalChurchStats.overallStatus`. Add the gray N/A badge branch only where missing — `app/dashboard/churches/[code]/page.tsx` (currently `else` → destructive). Per-ledger badges already have the gray fallback (`church-table`, `regional-table`, `pastorate-table`, `local-kpi-cards`, `regional-kpi-cards`, `pastorate-kpi-cards`); `view-church-dialog.tsx` renders no overall status; `ChurchRow.status: string` already accepts it.
    2. `getChurchStats` — helper; `na` = real count (not hard-coded 0).
    3. **Strict-bucket outstanding** in `pastorate-actions.ts`, `regional-actions.ts` (`getRegionalStats`, `getPastoratesForRegion`), `region-actions.ts` (`getSingleRegionStats`): per-church `grossAnnual = max(0, expectedAnnual − annualPaid)`, `grossMonthly = max(0, expectedMonthly − monthlyPaid)`; headline `outstanding` = `getNetOutstanding(grossAnnual + grossMonthly, sumApprovedWriteOffs(church.write_offs))`; `outstandingAnnual/Monthly` = gross per bucket. Add `write_offs: { where: { status: 'Approved' } }` include to those queries; add `totalWrittenOff` to `RegionalStatsSuccess` and `PastorateStatsSuccess`. `pastorate-kpi-cards.tsx` **and** `regional-kpi-cards.tsx`: conditional "Less written off" line when `totalWrittenOff > 0` (Decision 5 pattern). `RegionalPastorateRow.total_outstanding` = strict-bucket net per pastorate (its SMS text inherits the corrected value).
    4. **Payment-status filter + allocations**: add `where: { status: 'Paid' }` to the payments includes in `getRegionsWithStats`, `getRegionStats`, `getSingleRegionStats`, `getRegionalStats`, `getPastorateStats` (`Payment.status` is `PaymentStatus @default(Pending)` — Pending payments were being counted). Add `allocations: true` where missing (`getRegionsWithStats`, `getRegionStats`) and pass the real payments/allocations to `isChurchCompliant` in `region-actions.ts`.
    5. **`formatCurrency` inline copies → import from `@/lib/utils`**: `church-table.tsx`, `view-church-dialog.tsx`, `local-kpi-cards.tsx`, `regional-table.tsx`, `regional-kpi-cards.tsx`, `regional-pastorates-table.tsx`, `pastorate-table.tsx`, `pastorate-kpi-cards.tsx`, `region-breakdown-dialog.tsx`, `regional-leaderboard.tsx`, `action-center.tsx`, `arrears-aging.tsx`, `dashboard-charts.tsx`, `hero-kpi.tsx`, `kpi-cards.tsx`. (`local-payment-history.tsx` already imports correctly.)
    6. **N/A status filter options**: add `'N/A'` to the status filter in `regional-table.tsx` and `pastorate-table.tsx`.
    7. **`ComplianceRow.compliant`**: add `compliant: boolean` (from `c.compliant` in `getComplianceReport`); `compliance-table.tsx:71` uses `r.compliant` instead of the inline `annualStatus === 'Paid' && monthlyStatus === 'Paid'` conjunction.
    8. **`getSingleRegionStats` `thisMonthCollected*`**: `const 0` → `let`; accumulate per bucket when `pDate >= startOfMonth` (mirrors `getRegionalStats`); `thisMonthCollectionPct` becomes real.
    9. **Combined credit removal**: `git grep "creditBalance"` in `components/` + `app/` — if unconsumed (expected), remove the `creditBalance` field from `getSingleRegionStats` rows (per-bucket `annualCredit`/`monthlyCredit` remain). In `regional-kpi-cards.tsx` / `pastorate-kpi-cards.tsx` replace the combined `netCredit` line with per-bucket net credit ("Net Credit: Annual X · Monthly Y", shown when either > 0; computed from `totalCollectedAnnual/Monthly` vs `totalExpectedAnnual/Monthly`).
    10. **Hardcoded counts in copy**: `app/dashboard/churches/page.tsx` "Manage all 1,600 local churches across the regions." and `app/dashboard/regions/page.tsx` "Manage the 60 regional units and monitor their performance." → count-free copy ("Manage the church registry across all regions." / "Manage regions and monitor their performance."). Growth posture rule — no count assumptions in UI.

### UX polish (enterprise-grade, same unit)
- Hero: `InfoTooltip` on adherence %. Year-End Target = actual obligation. Week/Month ranges show collected only (no adherence).
- Arrears Aging: `InfoTooltip` ("Current unpaid balances aged by due date (month-end for Monthly, the due-through month-end for Annual), oldest first. Annual and Monthly aged separately."); footer count stays `overdue + partial`; escalation threshold from `ARREARS_90PLUS_ESCALATION_PCT`.
- Collection Trend: button labels corrected (Decision 9); subtitle strings per the table; caption "Range applies to the Hero and Collection Trend only."
- Inline `formatCurrency` replaced with import from `lib/utils` in every touched component (Global Formatters rule).

### Out of scope
- No schema/migration.
- No change to `getExpectedUpToDate`, `isChurchCompliant`, `getCreditPosition`, `getNetOutstanding` (unless adding the new status helper beside them).
- No SMS sending from the dashboard; no new report pages; no redesign of Regional/Local dashboards (Decision 11 sync edits only).
- No change to the `Arrears Aging` report's GROSS per-ledger disclosure (18.2.2a rule) — its numbers become correct via the rewritten helper.

## Implementation

### Dependencies
- None (no npm packages, no migrations).

### 0. Pre-step — completed 2026-12-22
`lib/constants.ts` read and the 6 new constants added (uncommitted working tree; commit with the first implementation commit — message records reused/added/not-reused). All target files read and the sweep verified (see Decision 11).

### 1. `lib/utils/financial.ts`
- Rewrite `getAgingBuckets(church, ledger, now?)` per Decision 1 (obligations list → FIFO consume → age → bucket; Combined = sum then FIFO write-off reduction). Keep signature and return shape. Update the doc comment (remove cutoff-snapshot wording; document that the result sums to the strict-bucket outstanding — gross for Annual/Monthly, net for Combined).
- Add `getChurchOverallStatus(church, now)` per Decision 7 (N/A checked first).
- Import `ANNUAL_FEE`, `MONTHLY_FEE`, `ANNUAL_FEE_DUE_THROUGH_MONTH`, `ARREARS_AGING_BUCKET_1_DAYS`, `ARREARS_AGING_BUCKET_2_DAYS`, `ARREARS_AGING_BUCKET_3_DAYS` from `@/lib/constants`. Compute due dates with those constants (`new Date(year, ANNUAL_FEE_DUE_THROUGH_MONTH, 0)`, `new Date(year, month + 1, 0)`). No inline fee/threshold/due-date literals.
- Do not change `isChurchCompliant` / `getExpectedUpToDate` / `getNetOutstanding`.

### 2. `lib/actions/dashboard-actions.ts`
- `targetAmount` → current-year obligation target (Decision 2) — per church `max(0, expectedAt(Dec 31 currentYear) − expectedAt(Dec 31 priorYear))` summed via `getExpectedUpToDate`. Remove the `* 11000` literal.
- Rebuild the trend series with a single shape for all ranges:
  - `last7Days: Array<{ label: string; amount: number }>` — 7 chronological date points (rolling; `amount_paid`; label short day "Dec 22") — window from `DASHBOARD_WEEK_DAYS`.
  - `last6Months: Array<{ label: string; amount: number }>` — 6 chronological months by `YYYY-MM`, label "Jul 26" … "Dec 26", year-boundary safe (no month-name keys) — window from `DASHBOARD_TREND_MONTHS`.
  - `yearlyCollections` — Jan–Dec current-year `amount_paid` (unchanged semantics).
  - `allTimeCollections` — all `YYYY-MM` points sorted (unchanged).
  - Drop `weeklyCollections` (weekday-keyed) and the buggy `monthlyMap` filter.
  - `totalCollectedThisWeek` = Σ last-7-days `amount_paid`; define `last6MonthsTotal` for trendTotal parity. Drop the orphaned `thisMonth*` fields (`thisMonthCollections`, `thisMonthCollectedAnnual`, `thisMonthCollectedMonthly`, `thisMonthExpected`, `thisMonthCollectionPct`, `thisMonthTransactionCount`) after a `git grep "thisMonth" components/ app/` confirms no consumer (keep any that has one).
- Replace inline compliance classification with `getChurchOverallStatus`; counts: Paid 3, Partial 5, Overdue 3, N/A 0 for the snapshot.
- Aging accumulators now from the new `getAgingBuckets(church, 'Combined', today)`.
- Keep `outstanding` = net; `outstandingAnnual/Monthly` gross; `totalWrittenOff`.
- Use `DASHBOARD_TREND_MONTHS` / `DASHBOARD_WEEK_DAYS` constants — no `5`/`7` literals.

### 3. `lib/actions/church-actions.ts` — `getChurchStats` + `getChurches`
- `getChurches`: `overallStatus` via `getChurchOverallStatus`; widen the returned status union to include `'N/A'`.
- `getChurchStats`: route through `getChurchOverallStatus`; `na` = real count (expected 0 for the snapshot); compliant 3 · partial 5 · overdue 3. `ChurchKpiCards` unchanged (per-ledger by design).

### 4. `lib/actions/scoring-actions.ts`
- Per-church outstanding = `getNetOutstanding(grossAnnual + grossMonthly, writtenOff)` (total-level net); `outstandingAmount` += that; keep `grossOutstandingAnnual/Monthly` and `totalWrittenOff` sums; `outstandingAnnual/Monthly` = gross. No compliance/score change.

### 5. Components (dashboard)
- `components/dashboard/hero-kpi.tsx` — accepts `range` (from DashboardView state) but: `week` → collected = rolling-7-day total, no expected/adherence; `month` → collected = last-6-months total, no expected/adherence; `year` → `totalCollectedThisYear` / `totalExpectedThisYear` / `targetAmount` (111,000), adherence + tooltip; `all` → `totalCollected` / `totalExpected`, adherence + same tooltip. Add `InfoTooltip` on adherence; import `formatCurrency` from `lib/utils`.
- `components/dashboard/dashboard-view.tsx` — remove page-header range toggle + mobile range select; `range` state drives `HeroKpi` and `DashboardCharts` only; default `'year'`.
- `components/dashboard/dashboard-charts.tsx` — toggle labels: **"Last 7 Days" · "Last 6 Months" · "This Year" · "All Time"**; per-range subtitles per the table; render `last7Days` / `last6Months` / `yearlyCollections` / `allTimeCollections`; remove weekday `weeklyCollections`; add caption "Range applies to the Hero and Collection Trend only."; import `formatCurrency`.
- `components/dashboard/kpi-cards.tsx` — labels "Collected (to date)" / "Expected (to date)"; card description suffix "· Cumulative"; links → `/dashboard/reports/compliance`; Network Coverage labels ("With obligations" / "No obligation yet"); `formatCurrency` import.
- `components/dashboard/action-center.tsx` — link → `/dashboard/reports/arrears`; helper text; "Gross Annual" / "Gross Monthly"; optional write-off line via `totalWrittenOff`; `formatCurrency` import.
- `components/dashboard/arrears-aging.tsx` — `InfoTooltip`; replace `criticalPct > 25` with `criticalPct > ARREARS_90PLUS_ESCALATION_PCT`; labels consistent with bucket constants; `formatCurrency` import.
- `components/dashboard/regional-leaderboard.tsx` — `formatCurrency` import; arrears canonical net (via scoring change).
- `components/dashboard/region-breakdown-dialog.tsx` — verify labels match gross annual/monthly after scoring change; `formatCurrency` import.

### 6. Complete-surface sync (Decision 11)
- `lib/actions/local-actions.ts` — `overallStatus` via helper; `LocalChurchStats.overallStatus` includes `'N/A'`.
- `lib/actions/pastorate-actions.ts` — helper; type includes `'N/A'`; strict-bucket outstanding + `write_offs` include + `totalWrittenOff`; `getPastoratesForRegion` analogue (in `regional-actions.ts`).
- `lib/actions/regional-actions.ts` — `getRegionalStats`: helper, type `'N/A'`, strict-bucket + `write_offs` + `totalWrittenOff`, `status: 'Paid'` filter; `getPastoratesForRegion`: strict-bucket net.
- `lib/actions/region-actions.ts` — `getSingleRegionStats`: helper, strict-bucket + `write_offs` + `totalWrittenOff`, `status: 'Paid'` filter, real `thisMonthCollected*`, remove `creditBalance` (after grep); `getRegionsWithStats` / `getRegionStats`: `status: 'Paid'` + `allocations: true` + real payments to `isChurchCompliant`.
- `app/dashboard/churches/[code]/page.tsx` — helper + 4-branch badge (N/A gray).
- `components/local/local-kpi-cards.tsx`, `components/regional/regional-table.tsx`, `components/regional/regional-kpi-cards.tsx`, `components/regional/regional-pastorates-table.tsx`, `components/pastorate/pastorate-table.tsx`, `components/pastorate/pastorate-kpi-cards.tsx`, `components/churches/church-table.tsx`, `components/churches/view-church-dialog.tsx` — `formatCurrency` imports; N/A filter options (regional/pastorate tables); conditional write-off line + per-bucket net credit (regional/pastorate KPI cards).
- `lib/actions/report-actions.ts` — `ComplianceRow.compliant`; comment refresh for `getArrearsAgingReport`.
- `components/reports/analytics/compliance-table.tsx` — use `r.compliant`.
- `app/dashboard/churches/page.tsx`, `app/dashboard/regions/page.tsx` — count-free subtitles.

### 7. Context doc-sync
- `context/code-standards.md` — record the canonical definitions (Design § Canonical metric definitions) and the FIFO due-date aging rule (end-of-month / due-through month-end; Σ Combined = net); note the new constants in `lib/constants.ts`; note `getChurchOverallStatus` as the single overall-status helper (Decision 7/11).
- `context/progress-tracker.md` — **retract** the "the three views are intentionally not required to reconcile to each other when payment allocations and `amount_paid` disagree" sentence (Architecture Decisions → "Aging Write-Off Presentation (Unit 18.2.2a)") and replace with the canonical reconciliation note; 27F session note (SQL evidence: 49,000 truth; 115k root cause; 500 = CH005 2025 payment; target 121k bug; compliance 5/2/3/1 premise corrected → per-ledger by design, overall 3/5/3/0; trend month bug; Decision 11 sweep); 27F complete; current branch.
- `context/specs/00-build-plan.md` — 27F entry appended after the 27E (B.4) bullet.
- `context/architecture.md` § 7 — align any restated metric definition (no invariant changes).
- `context/ui-context.md` § 5.3 Tier 3 — "Area chart with a global header toggle" → chart-local toggle; add the caption "Range applies to the Hero and Collection Trend only."

### Files to create / modify
- `context/specs/27f-financial-sync-audit.md` — this spec (amended)
- `lib/constants.ts` — 6 new constants (in working tree)
- `lib/utils/financial.ts` — rewrite `getAgingBuckets`; add `getChurchOverallStatus`
- `lib/actions/dashboard-actions.ts` — target, trend series (last7Days / last6Months), compliance helper, stats, drop orphaned thisMonth*
- `lib/actions/church-actions.ts` — `getChurches` + `getChurchStats` → helper, real `na`
- `lib/actions/scoring-actions.ts` — canonical net outstanding
- `lib/actions/local-actions.ts`, `lib/actions/pastorate-actions.ts`, `lib/actions/regional-actions.ts`, `lib/actions/region-actions.ts` — Decision 11 sync
- `lib/actions/report-actions.ts` — `ComplianceRow.compliant` + comment
- `components/dashboard/{hero-kpi,dashboard-view,dashboard-charts,kpi-cards,action-center,arrears-aging,regional-leaderboard,region-breakdown-dialog}.tsx`
- `components/churches/{church-table,view-church-dialog}.tsx`, `components/local/local-kpi-cards.tsx`, `components/regional/{regional-table,regional-kpi-cards,regional-pastorates-table}.tsx`, `components/pastorate/{pastorate-table,pastorate-kpi-cards}.tsx`
- `components/reports/analytics/compliance-table.tsx`
- `app/dashboard/churches/[code]/page.tsx`, `app/dashboard/churches/page.tsx`, `app/dashboard/regions/page.tsx`
- `context/code-standards.md`, `context/progress-tracker.md`, `context/specs/00-build-plan.md`, `context/ui-context.md`, (`architecture.md` if metric restated)

Zero migrations. Zero protected files.

## Verification Checklist

- [ ] **Aging sync (oracle, verified 2026-12-22):** dashboard Arrears Aging = **0–30 Ksh 7,000 · 31–60 Ksh 2,000 · 61–90 Ksh 2,000 · 90+ Ksh 38,000 · total Ksh 49,000**; 90+ share 77.6% → escalation line still shows; 8 churches follow-up; per-church: CH004 12,000 (1,000/500/500/10,000), CH008/9/10 11,000 each (1,000/500/500/9,000), CH002/CH003 1,000 (0–30), CH005 1,000 (90+), CH011 1,000 (0–30), CH001/6/7 zero.
- [ ] **Per-ledger aging:** `getAgingBuckets('Annual')` sums 21,000; `('Monthly')` sums 28,000; Arrears Aging report rows now aged FIFO (same helper) — totals unchanged 49,000.
- [ ] **Four-surface arrears agreement:** Arrears Report Net Recoverable 49,000 (8 churches) · Action Center headline 49,000 (3 overdue, 5 partial) · Leaderboard sum 49,000 (Northern 2,000 · Eastern 13,000 · Southern 22,000 · Western 12,000) · Arrears Aging 49,000 · Compliance Report net sum 49,000.
- [ ] **Compliance counts agree across overall-status surfaces:** Dashboard Compliance Snapshot, `getChurchStats` fallback, Compliance Report — **Paid 3 · Partial 5 · Overdue 3 · N/A 0** (Compliant 3/11 = 27.3%). Churches page `ChurchKpiCards` remain per-ledger by design (Annual view 5/2/3/1). N/A check runs before Paid.
- [ ] **Hero:** Collected (2026 cash) 233,510 · Expected-to-Date 111,000 · Year-End Target 111,000 · adherence 210.4% with tooltip; no page-header range toggle; `all` shows 234,010 / 122,000 / 191.8% with the same tooltip.
- [ ] **Bucket Health:** Annual Collected 141,500 · Expected 55,000 · Monthly Collected 92,510 · Expected 67,000; labels "Collected (to date)" / "Expected (to date)" + "Cumulative"; links → `/dashboard/reports/compliance`; no `?bucket=` links remain.
- [ ] **Range toggle — single control:** page-header toggle removed; chart toggle drives both Hero and chart; caption visible; default This Year.
- [ ] **Range parity:** for each of the four ranges, Hero collected = chart trendTotal. This Year 233,510; All Time 234,010; Last 6 Months / Last 7 Days = sum of the respective series (non-zero across the whole window).
- [ ] **Last 7 Days:** 7 chronological date points (not Mon–Sun); button "Last 7 Days"; subtitle "Collections over the last 7 days."; Hero collected only — no adherence %.
- [ ] **Last 6 Months:** 6 monthly points including previous months; year-boundary safe; button "Last 6 Months"; Hero collected only.
- [ ] **No "This Week" / "This Month" label anywhere** on the dashboard toggle, chart or Hero for rolling data.
- [ ] **Action Center:** "Send Reminders" lands on `/dashboard/reports/arrears` (8 churches, 49,000); helper text matches; Gross Annual 21,000 / Gross Monthly 28,000.
- [ ] **Net vs gross with write-offs:** code path holds when an Approved write-off exists (no current data) — `getNetOutstanding` total-level used by both report and leaderboard.
- [ ] **Labels / dead links:** Network Coverage labels corrected; `formatCurrency` imported from `lib/utils` in all touched components.
- [ ] **Constants discipline:** `lib/constants.ts` read at pre-step; aging algorithm imports `ANNUAL_FEE`, `MONTHLY_FEE`, `ANNUAL_FEE_DUE_THROUGH_MONTH`, `ARREARS_AGING_BUCKET_1/2/3_DAYS`; `arrears-aging.tsx` uses `ARREARS_90PLUS_ESCALATION_PCT`; due date computed from `ANNUAL_FEE_DUE_THROUGH_MONTH` (not "March 31"); `targetAmount` no longer contains `11000`; trend windows from `DASHBOARD_TREND_MONTHS` / `DASHBOARD_WEEK_DAYS`; `ARREARS_CRITICAL_DAYS` untouched.
- [ ] **Decision 11 sync:** `git grep "annualStatus === 'Paid' && monthlyStatus === 'Paid'"` → only `lib/utils/financial.ts`; a zero-obligation church shows `N/A` on every overall-status surface; Pastorate / Regional / Single-region / Regional-Pastorates `outstanding` = Σ(annualOutstanding + monthlyOutstanding) per church, net of approved write-offs when any exist, `outstandingAnnual/Monthly` gross; the 5 regional/pastorate payment queries filter `status: 'Paid'`; `region-actions` compliance uses real allocations; `getSingleRegionStats` `thisMonthCollected*` real; combined `creditBalance` removed (grep-confirmed unconsumed); per-bucket net credit in regional/pastorate KPI cards; count-free subtitles on churches/regions pages; `'N/A'` in regional/pastorate status filters; `ComplianceRow.compliant` used by compliance-table.
- [ ] If any new constant was added to `lib/constants.ts`, it is exported with a descriptive name.
- [ ] **Doc-sync:** `code-standards.md` canonical definitions recorded; progress-tracker retraction + session note; build-plan entry; `ui-context.md` §5.3 Tier 3 line corrected.
- [ ] `npx tsc --noEmit` — clean
- [ ] `npm run lint` — 0 errors, 0 warnings
- [ ] `npm run build` — 37/37 pages
- [ ] Invariants in `context/architecture.md` hold (#7 improved; #8 FIFO write-offs preserved; #2 scoping untouched)