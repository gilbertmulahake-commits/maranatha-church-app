# UI Context & Design System (Enterprise Grade)

## 1. Design Philosophy
We are building a **modern, data-dense enterprise financial dashboard**. The UI must inspire institutional trust, optimize for rapid decision-making, and remain highly legible during long working hours.
- **Aesthetic:** Clean, high-contrast, light-mode by default (Dark mode fully supported via CSS variables).
- **Density:** Optimize space for data, but never at the cost of readability (use generous padding).
- **Consistency:** Every component must look and feel like it belongs to the same family.

## 2. Tailwind v4 & Semantic Color Tokens (STRICT RULES)
**NO HARDCODED HEX VALUES (e.g., `#0F172A`) OR ARBITRARY SPACING VALUES (e.g., `p-[17px]`) ARE ALLOWED IN COMPONENTS.**
All styling must use the semantic variables defined in `app/globals.css` via Tailwind v4's `@theme` block. This ensures the entire application can be re-themed instantly (e.g., for Dark Mode).

| Role | Tailwind Class | Usage |
|------|--------------|-------|
| **Page Background** | `bg-background` | The main app background (Slate 50). |
| **Surface/Cards** | `bg-card` | White backgrounds for KPI cards, tables, and dialogs. |
| **Primary Text** | `text-foreground` | Main titles and primary data (Slate 900). |
| **Muted Text** | `text-muted-foreground` | Subtitles, labels, and secondary data (Slate 500). |
| **Primary Accent** | `bg-primary` / `text-primary` | Buttons, active states, progress bars (Deep Navy). |
| **Sidebar** | `bg-sidebar` | The fixed left navigation (Deep Navy). |
| **Borders** | `border-border` | All dividers, table borders, and card outlines (Slate 200). |
| **Destructive** | `text-destructive` / `bg-destructive` | Overdue statuses, arrears, delete buttons (Red). |
| **Success** | `text-emerald-600` | Paid statuses, positive financial figures. |
| **Warning** | `text-amber-600` | Pending statuses, lagging regions. |

### Status Badges (Pill Shapes)
- **Paid:** `bg-emerald-100 text-emerald-700 border-emerald-200`
- **Partial/Pending:** `bg-amber-100 text-amber-700 border-amber-200`
- **Overdue:** `bg-red-100 text-red-700 border-red-200`
- **Mixed (Allocations):** `bg-purple-50 text-purple-700 border-purple-200`
- **N/A:** `bg-gray-100 text-gray-700 border-gray-200`

## 3. Typography & Data Formatting
| Role | Font | Notes |
|------|------|-------|
| **UI Text** | Inter (Geist Sans) | Clean, highly legible. |
| **Mono** | Geist Mono | For transaction refs (e.g., M-Pesa codes) and Church IDs. |

**Crucial Rule for Financials:**
Every number representing currency, percentages, or counts must use the `tabular-nums` class. This aligns digits vertically.

### Standard Formatters (Use these exact JS snippets)
- **Currency:** `new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(amount)`
- **Date:** `new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeStyle: 'short' }).format(date)`

### Typographic Scale (Figma Mapped)
- **Page Titles (`<h1>`):** `text-heading-2 font-bold text-foreground`
- **Section Titles (`<h2>` in Toolbars):** `text-heading-4 font-bold tracking-tight`
- **KPI Main Numbers:** Handled by **`<KpiValue>`** from `components/ui/kpi-value.tsx`. **Never** apply `text-heading-*` inline to a KPI number. The component owns the 3-tier responsive font scale (see Section 5.2).
- **Card Labels:** `text-paragraph-small text-muted-foreground`
- **Table Headers:** `text-paragraph-small font-medium text-muted-foreground`
- **Table Cells:** `text-paragraph-small text-foreground`

## 4. Spacing, Sizing, Z-Index & Radii (The Rhythm)
We do not use arbitrary values. We use a strict Tailwind scale.

### Border Radius
- **Badges / Avatars / Progress Bars:** `rounded-full`
- **Cards / Dialogs / Panels:** `rounded-xl` (or `rounded-lg` for inner sections like `bg-muted/30`)
- **Buttons / Inputs / Selects:** `rounded-md`

### Spacing
- **Page Layout:** `space-y-xl` (24px) between major sections.
- **Card/Dialog Padding:** `p-6` (24px) standard. `p-md` (16px) for compact inner sections.
- **Grid Gaps:** `gap-md` (16px) for KPI cards/forms. `gap-xl` (24px) for major layout grids.

### Component Heights
- **Default Buttons/Inputs:** `h-9` (36px).
- **Small Buttons:** `h-8` (32px).
- **Icon Buttons:** `h-8 w-8`.
- **Sidebar Width:** `w-64` (256px).
- **Topbar Height:** `h-16` (64px).

### Z-Index Scale (Prevent Overlapping Bugs)
- **Base Content:** `z-0`
- **Sticky Topbar:** `z-30`
- **Sidebar:** `z-40`
- **Dropdown Menus / Popovers:** `z-50`
- **Dialogs / Modals:** `z-[100]`
- **Toasts (Sonner):** `z-[200]`

## 5. KPI Card Standard
Every KPI row across the system (National, Regional, Local, Payments, Churches) must follow this exact structure.

### 5.1 The Grid Wrapper — MANDATORY
- **ALWAYS wrap KPI rows in `<KpiGrid>` from `components/ui/kpi-grid.tsx`.**
- **NEVER** re-implement the KPI grid class (`grid grid-cols-*`) inline in a component. The `<KpiGrid>` component owns the **3-tier responsive breakpoint**:
  - **1 column** below 600px container
  - **2 columns** 600–1100px container
  - **4 columns** above 1100px container
- **To change the standard:** edit `components/ui/kpi-grid.tsx` — **one file**, not 15.
- **Requires `@container`** on an ancestor. `app/dashboard/layout.tsx` provides `@container/main`.
- **Suspense skeletons MUST also use `<KpiGrid>`** so the loading state matches the real component (no layout shift).

**Correct:**
```tsx
<KpiGrid>
  <Card>...</Card>
  <Card>...</Card>
  <Card>...</Card>
  <Card>...</Card>
</KpiGrid>
```

**Wrong (forbidden):**
```tsx
<div className="grid grid-cols-1 gap-md @[600px]:grid-cols-2 @[1100px]:grid-cols-4">
  ...
</div>
```

### 5.2 The Individual Card
1. **Wrapper:** `cardClasses = "h-full cursor-pointer transition-transform hover:-translate-y-1 hover:shadow-md bg-gradient-to-t from-primary/5 to-card @container/card"`
2. **Header (`p-4 pb-2`):** `<CardDescription>` (label, `text-xs font-medium text-muted-foreground`), **`<KpiValue>`** from `components/ui/kpi-value.tsx` for the main figure, and a `<CardAction className="shrink-0">` (Badge).
   - **`<KpiValue>` owns the responsive typography:** `text-heading-3` base, `@[300px]/card:text-heading-2`, `@[420px]/card:text-heading-1`.
   - **Pass color via `className`** (e.g., `<KpiValue className="text-destructive">`, `<KpiValue className="text-emerald-600">`, or a ternary for dynamic colors).
   - **Never** apply `text-heading-*` or `truncate` to the KPI number inline — the component handles both.
3. **Footer (`p-4 pt-2`):**
   - If using a `StackedBar`, **do not** repeat the "Annual X · Monthly Y" text below it. The StackedBar already has a legend.
   - The footer should only contain the actionable context (e.g., "Target Exceeded", "All-Time Net Credit", or the percentage) in `text-[11px] text-muted-foreground`.
   - *Never leave empty space or inconsistent margins.*

## 5.3 Executive Dashboard Layout (V2 Blueprint)
The National Dashboard must follow a strict 4-tier architectural hierarchy to ensure the Treasurer can make decisions in under 30 seconds. Never revert to the generic KPI row layout.

### Tier 1: The Command Bar
- **Hero Card (Left):** Tracks "Schedule Adherence." The primary progress bar fills against **Expected-to-Date** (e.g., 105,500), NOT the Year-End Target (e.g., 121,000). Show YTD net credit here.
- **Action Center (Right):** Replaces the Live Feed's top-right slot. Shows "Ksh X owed by Y churches" split by Annual/Monthly. **Must include a functional "Send Reminders" CTA.**

### Tier 2: The Bucket Health Row (3 Cards)
- **Annual Bucket:** Shows collected vs expected for the 5000/yr bucket. Isolated.
- **Monthly Bucket:** Shows collected vs expected for the 500/mo bucket. Isolated.
- **Compliance Snapshot:** Shows raw counts (Paid: X, Partial: Y, Overdue: Z). **Never use percentages here** (e.g., "27.3%" is misleading).

### Tier 3: The Analytics Row (2 Charts)
- **Collection Trend (7 cols):** Area chart with a **chart-local** range toggle (Last 7 Days · Last 6 Months · This Year · All Time). There is NO page-header range toggle (removed in 27F — it promised page-wide scope but only drove the Hero and this chart). Caption under the toggle: "Range applies to the Hero and Collection Trend only." The same range state drives the Hero card (Collected; Expected/adherence only for This Year and All Time — rolling windows are collected-only).
- **Arrears Aging (5 cols):** Replaces the Doughnut chart on the National dashboard. Stacked bar chart showing 0-30 / 31-60 / 61-90 / 90+ day buckets. This replaces the "Type" and "Channel" doughnut toggles on this page.

### Tier 4: Accountability & Activity (Bottom)
- **Live Feed (Left):** Moved down to make room for the Action Center.
- **Enhanced Leaderboard (Right):** Must include a column for "Arrears" so a region's financial health is fully transparent.

## 6. Data Table & Toolbar Standard
No table should ever be rendered without the `<TableToolbar>` component.

### 6.1 Toolbar
- **Toolbar:** Includes Title, Subtitle (scope), Search (`md:w-[300px]` fixed on desktop, `w-full` on mobile), Filters (Status/Region), and a Bulk Action Bar.
- **Period Toggle:** Use `<Select>` on mobile, `<Button>` group on desktop (`md:hidden` / `hidden md:flex` pattern).
- **Icon-Only Buttons:** Print and Export buttons must hide their text below `lg` (`<span className="hidden lg:inline">Label</span>`) and show only the icon.
- **Bulk Action Bar:** Appears when checkboxes are selected. Shows count and action buttons (e.g., "Send Reminders", "Print", or "Export Selected").
- **Suppressing the toolbar title/subtitle when a page provides a unified header (Unit 20.6.2):** When a page renders its own title/subtitle above a `<Tabs>` element (e.g., the Regional dashboard's unified header for `Churches / My Deletion Requests`), the table inside the tab panel must suppress `<TableToolbar>`'s built-in title/subtitle to avoid duplication. **Pattern:** pass `hideHeader={true}` on the table (`<RegionalTable>` is the reference implementation), which routes to `title={hideHeader ? "" : "Default Title"}` and `subtitle={hideHeader ? "" : "Default Subtitle"}` inside `<TableToolbar>`. **Never pass `undefined`** — `TableToolbarProps.title` is typed `string` (not `string | undefined`), so `undefined` fails `tsc`; empty string `""` renders as no header (the toolbar conditionally renders the header block based on truthiness).

### 6.2 Table Structure - `<TableShell>` MANDATORY
- **ALWAYS wrap the table in `<TableShell>` from `components/ui/table-shell.tsx`.**
- **NEVER** re-implement the `rounded-xl border border-border bg-card shadow-sm overflow-x-auto` wrapper inline.
- **NEVER use `overflow-hidden` on the table wrapper** — it silently clips columns on tablet/mobile. The `<TableShell>` component uses `overflow-x-auto` (per Section 9's rule) so wide tables scroll horizontally instead of hiding data.
- **To change the table framing:** edit `components/ui/table-shell.tsx` — one file, all 7 tables.

**Correct:**
```tsx
<TableShell>
  <TableHeader>...</TableHeader>
  <TableBody>...</TableBody>
</TableShell>
```

**Wrong (forbidden):**
```tsx
<div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
  <Table>
    ...
  </Table>
</div>
```

### 6.3 Standard Table Elements
- **Server-Component table exception:** when a table is a Server Component per spec (e.g. `/dashboard/communications` campaign history, `/dashboard/church-deletion-requests` approval queue), `<TableToolbar>` cannot receive a search callback — use a plain header row (title + count + action button). Both tables omit the checkbox column. Only for spec-mandated Server Component tables.
- **Exports:** Every table must use the custom `<ExportDropdown>` component (providing CSV, Excel, and PDF options).
- **Print Button:** All tables use `<PrintButton>` from `components/ui/print-button.tsx`. It is icon-only below `lg`, accepts an optional `children` prop for non-default labels (e.g., `<PrintButton onClick={handlePrint}>Print Receipt</PrintButton>`), and defaults to "Print" when no children are provided.
- **Export Interceptor:** When a user clicks a global Print/Export button in the toolbar while rows are selected, a `<ExportConfirmDialog>` must intercept and ask for confirmation (Export All vs Export Selected). Direct bulk exports bypass the prompt.
- **Table Rows:** Must use `hover:bg-muted/50`.
- **Financial Cells:** Must use `text-right font-medium tabular-nums`.

## 7. Component Standards (shadcn/ui & Tailwind)
We strictly use shadcn/ui (Base UI variant).

### Dialogs & Modals
- **Global Close Safety:** The base `<DialogHeader>` and `<AlertDialogHeader>` have `pr-12` applied globally to ensure long titles never overlap the absolute close (`X`) button.
- **Padding:** `<DialogContent>` and `<AlertDialogContent>` handle the standard `p-6`.
- **Large Dialogs (Forms/Views):** Default `<DialogTitle>` is `text-heading-2 font-bold tracking-tight`.
- **Small Dialogs (Alerts/Confirmations):** Override `<DialogTitle>` with `className="text-heading-3 font-bold"`.
- **Footers:** Use `<DialogFooter className="pt-4 gap-2">` to separate buttons from form fields. Cancel buttons are `variant="outline"`. Primary buttons use `bg-primary` and include a `<Loader2 className="mr-2 h-4 w-4 animate-spin" />` when loading.

### Dropdown Menus (Export & Actions)
- **Group Headers:** The `<DropdownMenuLabel>` must use `text-xs font-semibold text-muted-foreground uppercase tracking-wider` to create a premium muted header (like in the Export Dropdown).
- **Grouping:** Must always wrap labels and items inside `<DropdownMenuGroup>` to satisfy Base UI context requirements.
- **Width:** All action dropdown menus must use `className="w-56"` and `whitespace-nowrap` to prevent text wrapping.
- **Icons:** Lucide React. Stroke width `2` (default). Sizes: `h-4 w-4` inline, `h-5 w-5` for buttons, `h-3 w-3` inside badges.
- **Alignment & Positioning:** All dropdowns must be explicitly aligned to their trigger button. Use `align="end"` for right-aligned actions (e.g., table row menus, profile menus). Use `align="start"` for left-aligned actions. Use `side="bottom"` and `sideOffset={4}` to ensure the dropdown sits perfectly top-aligned with the button's bottom edge without awkward floating gaps.

### Contextual Tooltips (`<InfoTooltip>`)
- **Inline Help:** Use `<InfoTooltip label="…" content="…" />` from `components/help/info-tooltip.tsx` for all inline contextual help.
- **Bubble Guard:** The wrapper automatically applies `e.preventDefault()` + `e.stopPropagation()` to a wrapping `<span>` to prevent parent `<Link>` navigation. Do not add `onClick` directly to the inner `<button>`; the Base UI `TooltipTrigger` composition intercepts it.
- **Sizing:** The icon is `h-3.5 w-3.5` (sub-inline) to align correctly next to `text-xs` or `text-paragraph-small` labels.

## 8. Data Visualization (Recharts)
- **Compliance Charts:** Where a compliance breakdown chart is used (Regional and Local dashboards), it displays Church Compliance (Paid, Partial, Overdue, N/A) as a Doughnut, NOT Payment Methods. **On the National dashboard, this chart has been replaced by Arrears Aging — see Section 5.3, Tier 3.** Do not reintroduce a Doughnut into the National Tier 3 slot.
- **Arrears Aging:** A stacked bar chart with four buckets (0-30, 31-60, 61-90, 90+ days). The 90+ bucket carries an escalation warning badge when its share exceeds 25%.
- **Color Palette:** Use the CSS variables defined in `globals.css` (`--color-emerald-500`, `--color-amber-500`, `--color-rose-500`, `--color-slate-300`). Never hardcode chart colors.
- **Tooltips:** Use the custom shadcn `<ChartTooltip>` with a border radius of `rounded-lg` and a subtle shadow.
- **Axes:** Hide the vertical grid lines (`vertical={false}` on `<CartesianGrid>`). Keep axis text muted (`text-muted-foreground`) and font size `12px`.
- **Bars/Lines:** Use `radius={[4, 4, 0, 0]}` for bar charts to give a soft, modern top edge.

## 9. Responsive Design & Layout
- **KPI Cards:** Always wrap in `<KpiGrid>` from `components/ui/kpi-grid.tsx`. See Section 5.1. Never re-implement the grid class inline. Never apply `text-heading-*` to KPI numbers inline — use `<KpiValue>`.
- **Charts:** `grid grid-cols-1 gap-md lg:grid-cols-3` (Area Chart takes 2 cols, Doughnut takes 1).
- **Data Tables:** Always use `<TableShell>` (which provides `overflow-x-auto`). Never use `overflow-hidden` on a table wrapper — it clips columns on narrow screens. Hide non-essential columns on smaller screens.
- **Layout Collapse (Flexbox):** Flex parents can crush children below their intrinsic width unless the child has `min-w-0`. Any page wrapper placed beside the sidebar must carry `flex-1 min-w-0`. When a component collapses to a vertical sliver, suspect a missing `min-w-0` on an ancestor before adjusting the component itself.
- **Page-Level Grids:** Prefer `grid grid-cols-1 w-full` over `flex` for page and dialog bodies. Grid tracks are rigid and predictable; flex is not.

## 10. Interaction, Animations & UX Rules
- **Transitions:** All interactive elements must have `transition-colors` or `transition-all duration-200`.
- **Hover States:** Table rows must have `hover:bg-muted/50`. Buttons must have `hover:bg-primary/90`.
- **Focus Rings:** All inputs/buttons must have `focus:ring-1 focus:ring-primary`.
- **Loading States:** Always use `<Suspense>` with a `<Skeleton>` fallback matching the layout. KPI skeletons must use `<KpiGrid>`.
- **Empty States:** If a table or chart has no data, show a centered icon, a muted message, and a CTA button if applicable.
- **Pagination:** Default to 15 rows per page.

## 11. Forms, Feedback & Destructive Actions
### Forms
- **Layout:** Vertically stacked with `space-y-4`.
- **Labels:** `text-paragraph-small font-medium text-foreground`.
- **Inputs:** shadcn `<Input>`, `<Select>`, `<Textarea>` with `bg-card border-border h-9`.
- **Free-text suggestions (`<datalist>`):** for honorifics / known-value lists where free-text combining matters (e.g. `Rev. Dr.`, `Bishop Dr.`), use `<Input list="…">` + a `<datalist>` of `<option value="…" />`. Browser-native (not stylable). Use `useId()` for the datalist id when the component may be mounted more than once. Precedent: Title field on Profile Settings + Pre-Provision dialog (Unit 27B.2).

### Feedback (Toasts)
We use `Sonner` for all user feedback. Never use `alert()`.
- **Position:** Bottom-right corner.

### Destructive Actions (Deleting Data)
- **Pattern:** Always use a shadcn `<AlertDialog>` for confirmation.
- **Confirm Button:** Must be `bg-destructive hover:bg-destructive/90`.

## 12. Accessibility (a11y)
- **Contrast:** Text must meet WCAG AA ratios.
- **Labels:** Every input must have an associated `<label>`.
- **Semantic HTML:** Use `<button>` for buttons, `<a>` for links.