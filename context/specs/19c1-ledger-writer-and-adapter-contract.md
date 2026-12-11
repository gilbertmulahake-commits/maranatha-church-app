# Unit 19c.1 — Ledger Writer & Provider Adapter Contract

## Goal

Consolidate every `prisma.payment.create` call site behind a single function
(`writePaymentTx`) in `lib/payments/ledger-writer.ts`, add the missing
`PaymentIntent.provider_request_id` unique constraint that Invariant 3
requires, and scaffold the STK callback route and provider adapter contract
without wiring any live provider. Zero behavioural change to existing flows
except concurrent duplicate writes return HTTP 200 instead of 500 (Invariant 3
compliance). Zero new pages. Zero external credentials required.

## Design

### Ledger writer contract

`lib/payments/ledger-writer.ts` exports:

```ts
export interface WritePaymentInput {
  church_id: string
  transaction_id: string
  payment_type: PaymentType
  amount_paid: number | Prisma.Decimal
  payment_date: Date
  payment_method: PaymentMethod
  source: 'Webhook' | 'Manual' | 'Resolved'
  billing_year: number
  month_covered?: string
}

export interface WritePaymentAllocationInput {
  allocation_type: PaymentType
  billing_year: number
  billing_month: number | null
  amount: number | Prisma.Decimal
}

export type WritePaymentResult =
  | { status: 'created'; payment: Payment }
  | { status: 'duplicate' }

export async function writePaymentTx(
  tx: Prisma.TransactionClient,
  input: WritePaymentInput,
  allocations: WritePaymentAllocationInput[]
): Promise<WritePaymentResult>
```

**Invariants this function enforces:**

1. **Called inside the caller's `$transaction`.** The function does not open its
   own transaction — matching `softDeleteChurchTx` (architecture.md § 8).
2. **`status` is hardcoded to `'Paid'`.** All four callers do this today;
   centralising removes the chance of future drift.
3. **`month_covered` is derived** via `formatMonthYear(payment_date)` from
   `lib/utils.ts` (single source of truth for date formatting, per
   `code-standards.md` § Global Formatters) unless the caller provides it.
4. **P2002 on `transaction_id` → `{ status: 'duplicate' }`, not a throw.**
   The caller decides whether duplicate is success (webhook, 200) or failure
   (manual-entry and resolve-unmatched, error to UI). **P2002 on any other
   constraint is re-thrown** — we do not swallow unexpected uniqueness
   violations.
5. **Conflicting duplicates are logged, not silently absorbed.** When the
   P2002 is on `transaction_id`, the writer performs a best-effort lookup of
   the existing payment. If `amount_paid` or `church_id` differs, it logs
   `PAYMENT_DUPLICATE_CONFLICT` with both shapes. The return is still
   `'duplicate'` — the log is the alert, not a behaviour change.
6. **Allocations are written via `tx.paymentAllocation.createMany`** in the
   same transaction, in the same order as the input array.
7. **No pre-checks.** The writer never does `findUnique` on `transaction_id`
   before `create`. Idempotency is enforced exclusively by the database.

### Provider adapter contract

`lib/payments/providers/types.ts` exports the interface only — no
implementations in 19c.1:

```ts
export type ProviderName = 'KCB_Buni' | 'Equity_Jenga'

export interface InitiateStkPushInput {
  church_code: string
  amount: number
  phone_number: string
  account_reference: string
  description?: string
  // callback_url is intentionally not a parameter.
  // The adapter derives it from process.env.APP_URL at request time.
  // This prevents callback redirection attacks via a compromised caller.
}

export interface InitiateStkPushResult {
  provider_request_id: string
  raw_response: unknown
}

export interface NormalizeCallbackResult {
  provider_receipt: string | null
  provider_result_code: string | null
  transaction_id: string | null
  amount: number | null
  church_code: string | null
  is_settled: boolean
  is_failed: boolean
}

export interface QueryStatusResult {
  state: 'paid' | 'pending' | 'failed' | 'unknown'
  provider_receipt: string | null
  raw_response: unknown
}

export interface ProviderAdapter {
  name: ProviderName
  /**
   * Verifies the provider's request signature over the raw request body.
   *
   * MUST receive the raw body string, not the parsed JSON — signatures are
   * computed over the exact byte stream the provider sent. JSON.parse/stringify
   * round-tripping changes byte layout and would fail verification.
   *
   * KCB Buni: HMAC-based signature (implementation in 19c.2).
   * Equity Jenga: RSA signature (JENGA_PUBLIC_KEY_PEM to verify).
   */
  verifySignature(rawBody: string, headers: Headers): boolean
  initiateStkPush(input: InitiateStkPushInput): Promise<InitiateStkPushResult>
  normalizeCallback(payload: unknown): NormalizeCallbackResult
  queryStatus(provider_request_id: string): Promise<QueryStatusResult>
}
```

The contract is deliberately shaped so that:

- `queryStatus` returning `'unknown'` is a first-class state (KCB sandbox
  query 500 → unknown → pending, never failed).
- `normalizeCallback` returns optional fields, allowing the route to reject
  incomplete callbacks before touching the writer.
- `initiateStkPush` returns `provider_request_id` — this is the value that
  the callback's reverse-lookup will use via the composite unique constraint.
- `verifySignature` takes the raw body as `string` because Jenga's RSA
  signature is computed over the exact bytes received.
- `InitiateStkPushInput` does not carry `callback_url` — the adapter derives
  it from `process.env.APP_URL`.

### STK callback route

`app/api/webhooks/payments/[provider]/stk-callback/route.ts`:

- Accepts `POST` only.
- Validates `params.provider` against a `PROVIDERS` registry. **The registry
  is empty in 19c.1** — every provider currently returns `404 Unknown
  provider`. **Unknown providers are rejected before JSON parsing.**
- Validates the raw body with a permissive Zod schema. Full per-provider
  schema lives in the adapter — implemented in 19c.2.
- Returns `501 Not Implemented` unconditionally in 19c.1. No env var read —
  19c.2 will gate behaviour on `PAYMENT_PROVIDER_MODE` (sandbox / live /
  disabled), not `BANK_ADAPTER_MODE`.
- **Does not write any `Payment`.** The write path stays inside the ledger
  writer only.

### Migration

One additive migration promoting `PaymentIntent.provider_request_id` from
`@@index` to `@@unique([channel, provider_request_id])`:

```prisma
-  @@index([provider_request_id])
+  @@unique([channel, provider_request_id])
```

PostgreSQL treats `NULL` as distinct in composite unique indexes, so the
many existing `Manual` intents (`provider_request_id = NULL`) are unaffected.

### Doc-sync

Two env vars, two concerns:

- `BANK_ADAPTER_MODE` — C2B webhook adapter. Read by 23.5's System page.
  Present in `.env.example` under APP CONFIGURATION. Not touched by 19c.1.
- `PAYMENT_PROVIDER_MODE` — STK Push master switch. In `.env.example:45`
  but not yet consumed by code; 19c.2 will read it. **Build plan § 19d's
  `PAYMENT_PROVIDER_MODE=live` reference is correct and unchanged.**

Historical specs (`19-Guided Payment Flow - Pay Now Wizard.md`) intentionally
retain their original `PAYMENT_PROVIDER_MODE` references — they are records
of what was true when they shipped, not live documentation.

## Implementation (including Dependencies)

### Dependencies

**Schema (verified):**

- `Payment.transaction_id String @unique` — present, no migration needed.
- `PaymentIntent.provider_receipt String? @unique` — present, no migration needed.
- `PaymentIntent.provider_request_id String?` with only
  `@@index([provider_request_id])` — **must be promoted to unique.**
  This is the one migration 19c.1 adds.

**Scope correction vs. the brief — corrected twice:**

The original brief listed four sites: "webhook, resolveUnmatched, manual-entry,
wizard Matched branch". Initial enumeration (via a Windows CMD paste that
truncated silently) suggested three sites and claimed `reconciliation-actions.ts`
had zero `payment.create` calls. **That was wrong.** A redirected-to-file grep
(`git grep -n "payment\.create" > out.txt && type out.txt`) confirmed the
brief was right:

- `app/api/webhooks/kcb/route.ts:142` — matched-church branch, inside the
  caller's `$transaction`.
- `lib/actions/manual-entry-actions.ts:141` — `createManualEntry` Route B
  (below threshold), inside the caller's `$transaction`.
- `lib/actions/manual-entry-actions.ts:315` — `approvePendingPayment`, inside
  the caller's `$transaction`.
- **`lib/actions/reconciliation-actions.ts:221`** — `resolveUnmatched` Route B
  (direct resolution below threshold, no 90+ day arrears), inside the caller's
  `$transaction`. Source `'Resolved'`, payment_method `'Bank_Transfer'`.
- **No `payment.create` in `pollPaymentIntent`** — the wizard observes, never
  writes. Confirms `architecture.md` § Architecture Decisions "Wizard is
  guide, not initiator". (This part of the earlier correction was correct.)

The earlier error came from trusting a truncated terminal paste. **Root cause
recorded in `progress-tracker.md` Session Notes as an operational hazard —
`git grep` output must be redirected and `type`'d, never trusted inline on
Windows CMD.**

**Discovered during spec amendment (Fix 6):** the webhook's
`prisma.church.findUnique({ where: { church_code: BillRefNumber } })` has no
`deleted_at: null` filter. Soft-deleted churches can therefore still receive
Payments via webhook — inconsistent with `createManualEntry`, which explicitly
rejects them. Fixed in the same commit. Same class of gap caught in Unit
20.6.1's `region-actions.ts` sweep.

**Protected files — none touched:** `components/ui/*`, `lib/utils.ts` twMerge
block, and `prisma/migrations/*` except the new folder this unit adds. Note:
`lib/utils.ts` receives one additive export (`formatMonthYear`) — the
`extendTailwindMerge` block is untouched.

**Env vars — two distinct controls, both out of 19c.1 scope:**

- `BANK_ADAPTER_MODE` — C2B webhook adapter mode (`mock | sandbox | live`).
  Read by `app/dashboard/settings/system/page.tsx` (23.5 System page).
  Present in `.env.example` under APP CONFIGURATION. Not touched by 19c.1.
- `PAYMENT_PROVIDER_MODE` — STK Push master switch (`sandbox | live |
  disabled`). Introduced by the 19b spec, not yet consumed by code. 19c.2
  will gate the STK callback route on this value. Not touched by 19c.1.
- `APP_URL` — used by 19c.2 adapters to build the callback URL. Referenced in
  the adapter contract comments; not used at runtime in 19c.1.
- `ACTIVE_STK_BANK` and `JENGA_PRIVATE_KEY_PEM` — 19c.2.

**Historical note (19c.1 amendment correction):** an earlier draft of this
spec incorrectly stated that `BANK_ADAPTER_MODE` and `PAYMENT_PROVIDER_MODE`
were the same toggle and proposed amending the build plan. They are
different env vars controlling different subsystems. The build plan's
`PAYMENT_PROVIDER_MODE=live` reference is correct and was reverted to its
original form.

**Further correction:** the same draft claimed `.env.example` was missing
`BANK_ADAPTER_MODE` entirely. That was unverified — the file already had it
in the APP CONFIGURATION section. A duplicate block accidentally added during
amendment was removed. No `.env.example` change survives this unit.

**Packages — none installed.** No new dependencies. `@prisma/client` already
exports `Prisma.PrismaClientKnownRequestError`, which the writer uses for
P2002 detection.

### Files to create

**1. `lib/payments/ledger-writer.ts`**

```ts
import { Prisma } from '@prisma/client'
import type {
  Payment,
  PaymentMethod,
  PaymentType,
} from '@prisma/client'
import { formatMonthYear } from '@/lib/utils'

export interface WritePaymentInput {
  church_id: string
  transaction_id: string
  payment_type: PaymentType
  amount_paid: number | Prisma.Decimal
  payment_date: Date
  payment_method: PaymentMethod
  source: 'Webhook' | 'Manual' | 'Resolved'
  billing_year: number
  month_covered?: string
}

export interface WritePaymentAllocationInput {
  allocation_type: PaymentType
  billing_year: number
  billing_month: number | null
  amount: number | Prisma.Decimal
}

export type WritePaymentResult =
  | { status: 'created'; payment: Payment }
  | { status: 'duplicate' }

function isP2002(err: unknown): err is Prisma.PrismaClientKnownRequestError {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  )
}

function isTransactionIdConflict(err: Prisma.PrismaClientKnownRequestError): boolean {
  const target = err.meta?.target
  if (Array.isArray(target)) return target.includes('transaction_id')
  if (typeof target === 'string') return target.includes('transaction_id')
  return false
}

export async function writePaymentTx(
  tx: Prisma.TransactionClient,
  input: WritePaymentInput,
  allocations: WritePaymentAllocationInput[]
): Promise<WritePaymentResult> {
  const monthCovered = input.month_covered ?? formatMonthYear(input.payment_date)

  try {
    const payment = await tx.payment.create({
      data: {
        church_id: input.church_id,
        transaction_id: input.transaction_id,
        payment_type: input.payment_type,
        amount_paid: input.amount_paid,
        payment_date: input.payment_date,
        payment_method: input.payment_method,
        status: 'Paid',
        source: input.source,
        month_covered: monthCovered,
        billing_year: input.billing_year,
      },
    })

    if (allocations.length > 0) {
      await tx.paymentAllocation.createMany({
        data: allocations.map((a) => ({
          payment_id: payment.id,
          allocation_type: a.allocation_type,
          billing_year: a.billing_year,
          billing_month: a.billing_month,
          amount: a.amount,
        })),
      })
    }

    return { status: 'created', payment }
  } catch (err) {
    if (isP2002(err) && isTransactionIdConflict(err)) {
      try {
        const existing = await tx.payment.findUnique({
          where: { transaction_id: input.transaction_id },
          select: { amount_paid: true, church_id: true },
        })
        if (
          existing &&
          (!existing.amount_paid.equals(input.amount_paid) ||
            existing.church_id !== input.church_id)
        ) {
          console.error('PAYMENT_DUPLICATE_CONFLICT', {
            transaction_id: input.transaction_id,
            incoming_amount: String(input.amount_paid),
            existing_amount: String(existing.amount_paid),
            incoming_church_id: input.church_id,
            existing_church_id: existing.church_id,
          })
        }
      } catch (lookupErr) {
        console.error('PAYMENT_DUPLICATE_CONFLICT_LOOKUP_FAILED', lookupErr)
      }
      return { status: 'duplicate' }
    }
    throw err
  }
}
```

**2. `lib/payments/providers/types.ts`**

Types only, no runtime code:

```ts
export type ProviderName = 'KCB_Buni' | 'Equity_Jenga'

export interface InitiateStkPushInput {
  church_code: string
  amount: number
  phone_number: string
  account_reference: string
  description?: string
  // callback_url is intentionally not a parameter.
  // The adapter derives it from process.env.APP_URL at request time.
}

export interface InitiateStkPushResult {
  provider_request_id: string
  raw_response: unknown
}

export interface NormalizeCallbackResult {
  provider_receipt: string | null
  provider_result_code: string | null
  transaction_id: string | null
  amount: number | null
  church_code: string | null
  is_settled: boolean
  is_failed: boolean
}

export interface QueryStatusResult {
  state: 'paid' | 'pending' | 'failed' | 'unknown'
  provider_receipt: string | null
  raw_response: unknown
}

export interface ProviderAdapter {
  name: ProviderName
  /**
   * Verifies the provider's request signature over the raw request body.
   *
   * MUST receive the raw body string, not the parsed JSON — signatures are
   * computed over the exact byte stream the provider sent.
   */
  verifySignature(rawBody: string, headers: Headers): boolean
  initiateStkPush(input: InitiateStkPushInput): Promise<InitiateStkPushResult>
  normalizeCallback(payload: unknown): NormalizeCallbackResult
  queryStatus(provider_request_id: string): Promise<QueryStatusResult>
}
```

**3. `app/api/webhooks/payments/[provider]/stk-callback/route.ts`**

```ts
import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { ProviderAdapter } from '@/lib/payments/providers/types'

const rawBodySchema = z.record(z.string(), z.unknown())

// Populated in Unit 19c.2 — kcb and equity adapters register here.
const PROVIDERS: Record<string, ProviderAdapter> = {}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const { provider } = await params

  const adapter = PROVIDERS[provider]
  if (!adapter) {
    return NextResponse.json(
      { error: 'Unknown provider' },
      { status: 404 }
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON' },
      { status: 400 }
    )
  }

  const parsed = rawBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Payload must be a JSON object' },
      { status: 400 }
    )
  }

  // Unit 19c.2 sequence (not implemented in 19c.1):
  //   1. adapter.verifySignature(rawBody, request.headers) — reject 401 on false
  //   2. adapter.normalizeCallback(parsed.data) — capture raw_callback on all paths
  //   3. Lookup PaymentIntent by (channel, provider_request_id)
  //   4. On is_settled: writePaymentTx in a $transaction, link matched_payment_id
  //   5. On is_failed: mark provider_result_code, no Payment write
  //   6. Return 200 on success/duplicate; 4xx only for signature/payload failures
  void adapter
  return NextResponse.json(
    { error: 'STK callback provider not implemented' },
    { status: 501 }
  )
}
```

**4. `prisma/migrations/<timestamp>_add_provider_request_id_unique/migration.sql`**

Generated by `npx prisma7 migrate dev --name add_provider_request_id_unique`.
Expected SQL:

```sql
DROP INDEX "PaymentIntent_provider_request_id_idx";
CREATE UNIQUE INDEX "PaymentIntent_channel_provider_request_id_key"
  ON "PaymentIntent"("channel", "provider_request_id");
```

### Files to modify

**5. `lib/utils.ts` — add `formatMonthYear`**

Add one new exported function. **Do not touch the `extendTailwindMerge`
block.** Explicit `Africa/Nairobi` timezone, matching existing `formatDate` /
`formatDateTime` helpers.

```ts
export function formatMonthYear(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return new Intl.DateTimeFormat('en-KE', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Africa/Nairobi',
  }).format(d)
}
```

Placement: immediately after the existing `formatDateTime` export.

**6. `prisma/schema.prisma` — `model PaymentIntent`**

```diff
-  @@index([provider_request_id])
+  @@unique([channel, provider_request_id])
```

**7. `app/api/webhooks/kcb/route.ts`**

Four changes (full file in Step 6):

(a) **Remove the pre-check** at lines 30–45 (`existingPayment` /
`existingUnmatched`).

(b) **Church lookup — reject soft-deleted churches** (Fix 6):

```diff
-    const church = await prisma.church.findUnique({
-      where: { church_code: BillRefNumber },
-      include: {
-        payments: { include: { allocations: true } },
-      },
-    })
+    const church = await prisma.church.findFirst({
+      where: {
+        church_code: BillRefNumber,
+        deleted_at: null,
+      },
+      include: {
+        payments: { include: { allocations: true } },
+      },
+    })
```

(c) **Unmatched branch — cross-table rescue + P2002 catch** (Fix 1):

```ts
if (!church) {
  const existingPayment = await prisma.payment.findUnique({
    where: { transaction_id: TransID },
    select: { id: true },
  })
  if (existingPayment) {
    return NextResponse.json(
      { message: 'Transaction already received (Idempotent)' },
      { status: 200 }
    )
  }

  const suggestions = await suggestMatches(BillRefNumber, 3)
  const topSuggestion = suggestions[0]

  let unmatched
  try {
    unmatched = await prisma.unmatchedPayment.create({
      data: {
        bank_reference: TransID,
        bank_name: 'KCB',
        raw_bill_ref: BillRefNumber,
        amount: TransAmount,
        payer_phone: MSISDN,
        raw_payload: body,
        status: 'Pending',
        suggested_church_id: topSuggestion?.church_id ?? null,
        confidence_score: topSuggestion?.confidence ?? null,
      },
    })
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      return NextResponse.json(
        { message: 'Transaction already received (Idempotent)' },
        { status: 200 }
      )
    }
    throw err
  }

  await logAudit({ ... })  // unchanged
  return NextResponse.json({ ... }, { status: 200 })  // unchanged
}
```

Import `Prisma` at the top of the file.

(d) **Matched branch — use the ledger writer:**

```ts
const result = await prisma.$transaction(
  async (tx) => {
    return writePaymentTx(
      tx,
      {
        church_id: church.id,
        transaction_id: TransID,
        payment_type: storedPaymentType,
        amount_paid: TransAmount,
        payment_date: transDate,
        payment_method: 'M_Pesa',
        source: 'Webhook',
        billing_year: billing_year || transDate.getFullYear(),
      },
      allocations.map((a) => ({
        allocation_type: a.allocation_type,
        billing_year: a.billing_year,
        billing_month: a.billing_month,
        amount: a.amount,
      }))
    )
  },
  { timeout: PRISMA_TRANSACTION_TIMEOUT }
)

if (result.status === 'duplicate') {
  return NextResponse.json(
    { message: 'Transaction already received (Idempotent)' },
    { status: 200 }
  )
}

const newPayment = result.payment
```

Add imports at the top:

```ts
import { Prisma } from '@prisma/client'
import { writePaymentTx } from '@/lib/payments/ledger-writer'
import { PRISMA_TRANSACTION_TIMEOUT } from '@/lib/constants'
```

**8. `lib/actions/manual-entry-actions.ts`**

Three changes (full file in Step 8):

(a) **Remove the pre-check** at lines 81–86.

(b) **`createManualEntry` Route B:** replace the inline transaction body with:

```ts
const result = await prisma.$transaction(
  async (tx) => {
    return writePaymentTx(
      tx,
      {
        church_id: data.church_id,
        transaction_id: data.transaction_id,
        payment_type: allocations[0].allocation_type,
        amount_paid: data.amount,
        payment_date: paymentDate,
        payment_method: data.payment_method,
        source: 'Manual',
        billing_year: allocations[0].billing_year,
      },
      allocations.map((a) => ({
        allocation_type: a.allocation_type,
        billing_year: a.billing_year,
        billing_month: a.billing_month,
        amount: a.amount,
      }))
    )
  },
  { timeout: PRISMA_TRANSACTION_TIMEOUT }
)

if (result.status === 'duplicate') {
  return { error: 'A payment with this reference already exists' }
}

const newPayment = result.payment
```

(c) **`approvePendingPayment`:** replace the inline transaction body:

```ts
const newPayment = await prisma.$transaction(
  async (tx) => {
    const claimed = await tx.pendingPayment.updateMany({
      where: { id: pendingId, status: 'Pending' },
      data: {
        status: 'Approved',
        reviewed_by: actorId,
        reviewed_at: new Date(),
      },
    })
    if (claimed.count === 0) {
      throw new Error('This payment has already been approved by another user.')
    }

    const linkedUnmatched = await tx.unmatchedPayment.findFirst({
      where: {
        bank_reference: pending.transaction_id,
        status: 'Pending',
        assigned_church_id: pending.church_id,
      },
    })

    const paymentSource = linkedUnmatched ? 'Resolved' : 'Manual'

    const result = await writePaymentTx(
      tx,
      {
        church_id: pending.church_id,
        transaction_id: pending.transaction_id,
        payment_type: allocations[0].allocation_type,
        amount_paid: pending.amount,
        payment_date: pending.payment_date,
        payment_method: pending.payment_method as 'Cash' | 'Cheque' | 'Bank_Transfer',
        source: paymentSource,
        billing_year: allocations[0].billing_year,
      },
      allocations.map((a) => ({
        allocation_type: a.allocation_type,
        billing_year: a.billing_year,
        billing_month: a.billing_month,
        amount: a.amount,
      }))
    )

    if (result.status === 'duplicate') {
      throw new Error('DUPLICATE_PAYMENT_ON_APPROVE')
    }

    await tx.pendingPayment.update({
      where: { id: pendingId },
      data: { resulting_payment_id: result.payment.id },
    })

    if (linkedUnmatched) {
      await tx.unmatchedPayment.update({
        where: { id: linkedUnmatched.id },
        data: {
          status: 'Resolved',
          assigned_payment_id: result.payment.id,
        },
      })
    }

    return result.payment
  },
  { timeout: PRISMA_TRANSACTION_TIMEOUT }
)
```

Outer `catch` translation:

```ts
if (error instanceof Error && error.message === 'DUPLICATE_PAYMENT_ON_APPROVE') {
  return { error: 'A payment with this reference already exists' }
}
```

Add import:

```ts
import { writePaymentTx } from '@/lib/payments/ledger-writer'
```

**9. `lib/actions/reconciliation-actions.ts` — `resolveUnmatched` Route B**

Two changes (full file in Step 9):

(a) **Replace the inline transaction body** (lines ~218–270, the `tx.payment.create`
+ `tx.paymentAllocation.createMany` + `tx.unmatchedPayment.update` block):

```ts
const newPayment = await prisma.$transaction(
  async (tx) => {
    const result = await writePaymentTx(
      tx,
      {
        church_id: params.churchId,
        transaction_id: unmatched.bank_reference,
        payment_type: params.allocations[0]?.allocation_type ?? 'Annual',
        amount_paid: amount,
        payment_date: unmatched.created_at,
        payment_method: 'Bank_Transfer',
        source: 'Resolved',
        billing_year:
          params.allocations[0]?.billing_year ?? new Date().getFullYear(),
      },
      params.allocations.map((a) => ({
        allocation_type: a.allocation_type,
        billing_year: a.billing_year,
        billing_month: a.billing_month,
        amount: a.amount,
      }))
    )

    if (result.status === 'duplicate') {
      // Roll back: an UnmatchedPayment update pointing at a non-existent
      // payment would be worse than a clean error.
      throw new Error('DUPLICATE_PAYMENT_ON_RESOLVE')
    }

    await tx.unmatchedPayment.update({
      where: { id: params.unmatchedId },
      data: {
        status: 'Resolved',
        assigned_church_id: params.churchId,
        assigned_payment_id: result.payment.id,
        reviewed_by: actorEmail,
        reviewed_at: new Date(),
      },
    })

    return result.payment
  },
  { timeout: PRISMA_TRANSACTION_TIMEOUT }
)
```

This removes the inline `unmatched.created_at.toLocaleString('default', ...)`
call — the writer derives `month_covered` via `formatMonthYear`.

(b) **Outer `catch` translation** — add before the generic message return:

```ts
if (error instanceof Error && error.message === 'DUPLICATE_PAYMENT_ON_RESOLVE') {
  return {
    error:
      'A payment with this bank reference already exists. It may have been received via webhook. Investigate before resolving.',
  }
}
```

Add import:

```ts
import { writePaymentTx } from '@/lib/payments/ledger-writer'
```

**10. `context/specs/00-build-plan.md`**

**No change.** An earlier draft of this spec proposed amending § 19d from
`PAYMENT_PROVIDER_MODE=live` to `BANK_ADAPTER_MODE=live`. That was incorrect —
they are different env vars. The build plan retains its original
`PAYMENT_PROVIDER_MODE=live` reference.

**11. `context/progress-tracker.md`**

New Session Notes entry recording:

- 19c split into 19c.1 (credential-independent, this unit) and 19c.2
  (adapters requiring KCB Buni and Equity Jenga sandbox credentials + API docs).
- **Four** `payment.create` sites, not three: webhook, `createManualEntry`,
  `approvePendingPayment`, `resolveUnmatched`. The original brief was correct;
  an intermediate analysis based on a truncated terminal paste was wrong.
  Recorded so no future session repeats the error.
- Invariant 3 schema enforcement landed (`provider_request_id` unique
  composite).
- **Env var correction:** `BANK_ADAPTER_MODE` (C2B) and `PAYMENT_PROVIDER_MODE` (STK Push) are distinct. Build plan retains `PAYMENT_PROVIDER_MODE=live`. `.env.example` already contained both; no changes needed there.
- **Fix 6 surfaced during amendment:** webhook accepted payments for
  soft-deleted churches — added `deleted_at: null` to the church lookup.
- **Operational hazard — Windows CMD `git grep` truncation:** inline
  `git grep` output can silently truncate on paste. Always redirect to a
  file and `type` it before interpreting. Precedent: 19c.1 Step 1 missed
  `manual-entry-actions.ts:141/315` and `reconciliation-actions.ts:221`
  inline, then displayed all four when redirected. This is the same class
  as the existing `findstr` quirk (Unit 15.7). New standing rule.
- **Papercut flagged (not fixed):** webhook `BillRefNumber` lookup is
  case-sensitive; `normalizeKcbPayload` in `bank-adapter.ts` uppercases.
  Candidate for a future cleanup unit.
- Next: author `context/specs/19c2-stk-push-adapters.md` when credentials
  and Jenga IPN docs are in hand.

### Step-by-step execution order

Each step is one message. The user runs one verification, pastes output, and
the next step is issued.

1. Baseline — run `git grep -n "payment\.create" > step1.txt && type step1.txt`.
   Expect exactly four code hits (webhook, manual-entry ×2, reconciliation-actions)
   plus doc references. Also `git status --short` (expect only the spec file
   `??`).
2. Create `lib/payments/ledger-writer.ts`; `dir /B lib\payments\ledger-writer.ts`.
3. Create `lib/payments/providers/types.ts`; `dir /B lib\payments\providers\types.ts`.
4. Add `formatMonthYear` to `lib/utils.ts`; `findstr /N "formatMonthYear" lib\utils.ts > step4.txt && type step4.txt` — expect two hits (declaration + one call inside it, or one declaration depending on style).
5. Edit `prisma/schema.prisma`; `npx prisma7 migrate dev --name add_provider_request_id_unique`; `npx prisma7 generate`; `del tsconfig.tsbuildinfo`.
6. Rewire webhook — deliver full file. Gate:
   `git grep -n "payment\.create" -- "app/api/webhooks/kcb/route.ts" > step6.txt && type step6.txt`
   — expect zero. And `findstr /N "deleted_at" app\api\webhooks\kcb\route.ts` — expect one hit.
7. Rewire `createManualEntry` (Route B only) — deliver full file. Gate:
   `git grep -n "payment\.create" -- "lib/actions/manual-entry-actions.ts" > step7.txt && type step7.txt`
   — expect exactly one hit (line ~315 `approvePendingPayment`, still inline).
8. Rewire `approvePendingPayment` — deliver full file. Gate: same grep — expect zero.
9. Rewire `resolveUnmatched` Route B — deliver full file. Gate:
   `git grep -n "payment\.create" -- "lib/actions/reconciliation-actions.ts" > step9.txt && type step9.txt`
   — expect zero.
10. Create `app/api/webhooks/payments/[provider]/stk-callback/route.ts`;
    `dir /B app\api\webhooks\payments\[provider]\stk-callback\route.ts`;
    test `curl -X POST http://localhost:3000/api/webhooks/payments/kcb/stk-callback -H "Content-Type: application/json" -d "{}"` returns 404.
11. Amend `00-build-plan.md`.
12. Amend `progress-tracker.md`.
13. Closing gate: `npx tsc --noEmit`, `npm run lint`, `npm run build`.

## Verification Checklist

**Structural (grep-based — redirect before interpreting, per the Windows CMD hazard):**

- [ ] `git grep -n "payment\.create" > out.txt && type out.txt` returns
      **exactly one code result**: `lib/payments/ledger-writer.ts:<line>`.
      Zero matches in `app/` or `lib/actions/`.
- [ ] `git grep -n "PAYMENT_PROVIDER_MODE" > out.txt && type out.txt` returns
      references in `00-build-plan.md`, `.env.example`, and historical specs — zero hits in `app/` or `lib/` (code does not read it yet).
- [ ] `git grep -n "BANK_ADAPTER_MODE" > out.txt && type out.txt` returns
      references in `architecture.md`, `app/dashboard/settings/system/page.tsx`,
      and `00-build-plan.md`.
- [ ] `prisma/schema.prisma` `model PaymentIntent` has
      `@@unique([channel, provider_request_id])` — no
      `@@index([provider_request_id])`.
- [ ] `findstr /N "deleted_at" app\api\webhooks\kcb\route.ts` — exactly one hit.
- [ ] `git grep -n "formatMonthYear" > out.txt && type out.txt` — references
      in `lib/utils.ts` and `lib/payments/ledger-writer.ts`; and
      `toLocaleString('default'` zero hits in webhook, manual-entry, and
      reconciliation-actions.
- [ ] `git grep -n "payment\.create" -- "lib/actions/reconciliation-actions.ts" > out.txt && type out.txt`
      — zero results.

**Migration:**

- [ ] `npx prisma7 migrate dev --name add_provider_request_id_unique`
      reports clean apply, no drift.
- [ ] `npx prisma7 migrate status` reports the expected migration count
      (14 after this unit — was 13).
- [ ] Existing Manual intents (`provider_request_id = NULL`) are unaffected.

**Existing flows unchanged:**

- [ ] Manual entry below KES 20,000 — creates a `Payment`, returns
      `{ success: true, requiresApproval: false, paymentId }`.
- [ ] Manual entry ≥ KES 20,000 — creates a `PendingPayment`, returns
      `{ success: true, requiresApproval: true, pendingPaymentId }`.
- [ ] Approve pending payment — creates a `Payment` with `source: 'Manual'`
      or `'Resolved'`, marks `PendingPayment` as `Approved`, marks linked
      `UnmatchedPayment` as `Resolved`, sends SMS.
- [ ] Reject pending payment — marks `PendingPayment` as `Rejected`, resets
      `UnmatchedPayment` to `Pending`.
- [ ] **Resolve unmatched below-threshold (new row)** — resolves
      `UnmatchedPayment` to a church; creates a `Payment` with
      `source: 'Resolved'`, `payment_method: 'Bank_Transfer'`,
      `payment_date: UnmatchedPayment.created_at`; marks `UnmatchedPayment`
      as `Resolved` with `assigned_payment_id`; calls `recordResolution`
      (Solutions Bank learns the pattern); fires SMS; returns
      `{ success: true, requiresApproval: false, paymentId }`.
- [ ] **Resolve unmatched above-threshold or 90+ day arrears (unchanged)**
      — creates a `PendingPayment`, no Payment write; returns
      `{ success: true, requiresApproval: true, pendingPaymentId }`.
- [ ] KCB webhook — matched church creates a `Payment` with
      `source: 'Webhook'`, allocations, audit, SMS, returns 201.
- [ ] KCB webhook — unmatched church creates an `UnmatchedPayment`, audit,
      returns 200.

**New behaviour (Invariant 3 compliance):**

- [ ] **Sequential duplicate webhook (matched church)** — second call returns
      `{ message: 'Transaction already received (Idempotent)' }` HTTP 200.
- [ ] **Sequential duplicate webhook (unmatched church)** — second call
      returns 200 idempotent.
- [ ] **Cross-table duplicate (Fix 1)** — first call for a valid church
      creates `Payment` with `TransID=X`. Second call with `TransID=X` but a
      `BillRefNumber` that doesn't resolve returns 200 idempotent — no
      `UnmatchedPayment` created.
- [ ] **Concurrent duplicate webhook** — both requests return 200.
      Previously 500 on the loser. Verified at code-review level.
- [ ] **Sequential duplicate manual entry** — second submission returns
      `{ error: 'A payment with this reference already exists' }` with no
      write.
- [ ] **Conflicting duplicate (Fix 5)** — same `transaction_id` with a
      different `amount_paid` produces a `PAYMENT_DUPLICATE_CONFLICT` log
      entry while still returning idempotent 200 (webhook) or the standard
      duplicate error (manual entry).
- [ ] **Duplicate on resolve unmatched** — resolving an `UnmatchedPayment`
      whose `bank_reference` already has a `Payment` returns
      `{ error: 'A payment with this bank reference already exists. It may
      have been received via webhook. Investigate before resolving.' }`.
      `UnmatchedPayment` remains `Pending` (transaction rolled back).

**Fix 6 (soft-delete hardening):**

- [ ] **Soft-deleted church webhook** — webhook with `BillRefNumber=CH001`
      where `CH001` is soft-deleted creates an `UnmatchedPayment` (not a
      `Payment`) and returns 200. Previously created a `Payment` for the
      deleted church.

**Stub callback route:**

- [ ] `POST /api/webhooks/payments/kcb/stk-callback` with any JSON body
      returns **HTTP 404** `{ error: 'Unknown provider' }`.
- [ ] `POST /api/webhooks/payments/unknown/stk-callback` returns 404.
- [ ] `POST` with malformed JSON returns 404 (registry empty means provider
      lookup fails before JSON parsing — this is by design; the 400 path is
      exercised in 19c.2 once a provider is registered).

**Fix 3 (`formatMonthYear` correctness):**

- [ ] `Payment.month_covered` for a new webhook payment equals
      `formatMonthYear(payment_date)` — e.g. `"November 2026"` (not
      locale-dependent, not `"11/2026"`). Compare the created Payment row
      against `formatMonthYear(transDate)`.

**Closing gate:**

- [ ] `npx tsc --noEmit` — clean.
- [ ] `npm run lint` — 0 warnings, 0 errors.
- [ ] `npm run build` — 32/32 pages (unchanged).
- [ ] No invariant in `architecture.md` violated.
- [ ] `context/progress-tracker.md` reflects the completed work.
