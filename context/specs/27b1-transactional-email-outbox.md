# Unit 27B.1 — Transactional Email & Outbox Pattern

## Goal

Implement an enterprise-grade, reliable transactional email system using Postmark. Introduce a `NotificationOutbox` pattern with an Inngest background worker to guarantee delivery (no lost receipts/statements) by decoupling email sending from the main database transaction. Generate and send monthly financial statements as PDF attachments. Fire email receipts in parallel with the existing SMS engine.

## Design

### 1. The Outbox Pattern & Inngest Worker (Reliability)
Instead of calling Postmark directly inside a Prisma `$transaction` (which causes dual-write problems if the API times out), we write to a `NotificationOutbox` table. 
- **Trigger:** When a Payment is created or approved, the server action inserts a row into `NotificationOutbox` inside the *same* Prisma `$transaction`, and then fires an Inngest event (`notification/queued`).
- **Worker:** An Inngest background function listens for this event. It fetches the specific outbox row(s), sends them via Postmark (or Africa's Talking for SMS), and marks them `Sent`.
- **Retries:** If an API fails, Inngest automatically retries the function with exponential backoff. The outbox row increments `retry_count` and stays `Pending` until max retries (5) are reached, then marks `Failed`.
- **Idempotency:** The outbox enforces a unique constraint on `(type, recipient_id, event_id)` so the worker never double-sends.

### 2. Transactional vs. Broadcast
- **Postmark Streams:** We will use the `outbound` transactional stream for receipts and statements. (A separate `broadcast` stream will be configured in 27B.2).
- **Templates:** Email templates will be React components using `@react-email/components` for consistent branding across all clients.

### 3. Parallel Receipts (SMS + Email)
- When a payment is confirmed (Webhook, Manual Entry, or Approval), the system queues **two** outbox rows: one `type: 'SMS'`, one `type: 'EMAIL'`. 
- If the user has a valid email, both send. If SMS fails, email still succeeds, and vice versa.

### 4. Monthly Statements (PDF)
- An Inngest CRON function on the 1st of every month generates PDF statements for all active churches.
- **PDF Generation:** Server-side rendering using `@react-pdf/renderer` (returns a Buffer).
- **Delivery:** The PDF is attached to an Email (Postmark) and sent to the Church Treasurer and Local Pastor.

## Implementation (including Dependencies)

### Dependencies
- **Packages:** `postmark`, `@react-pdf/renderer`, `inngest`
  - Note: `@react-email/components` was deliberately **excluded** — the entire package is deprecated as of v1.0.12. Email templates will be built as plain React JSX and rendered to HTML strings via `react-dom/server`'s `renderToStaticMarkup()`. This eliminates ~300 transitive dependencies and matches the enterprise pattern used by Stripe and Plaid.
- **Env Vars:** `POSTMARK_SERVER_TOKEN`, `POSTMARK_FROM_EMAIL`, `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`

### Files to Create/Modify

**1. `prisma/schema.prisma`**
Add the `NotificationOutbox` model:

```prisma
model NotificationOutbox {
  id            String   @id @default(uuid())
  type          String   // "SMS" | "EMAIL" | "STATEMENT"
  recipient_id  String   // User ID
  event_id      String?  // Payment ID or Statement Period (e.g., "2026-12")
  payload_json  Json     // { to, subject, templateName, templateData, pdfBase64? }
  status        String   @default("Pending") // "Pending" | "Sent" | "Failed"
  retry_count   Int      @default(0)
  error_message String?
  created_at    DateTime @default(now())
  sent_at       DateTime?

  @@unique([type, recipient_id, event_id])
  @@index([status, created_at])
}
```

**2. `lib/inngest/client.ts`**
Initialize the Inngest client:
```ts
import { Inngest } from 'inngest'
export const inngest = new Inngest({ id: 'maranatha-app' })
```

**3. `lib/inngest/functions.ts`**
Define the background worker:
```ts
import { inngest } from "./client"
import { prisma } from "@/lib/prisma"
import { ServerClient } from "postmark"
// ... import other services

export const processOutbox = inngest.createFunction(
  { id: "process-outbox" },
  { event: "notification/queued" },
  async ({ event, step }) => {
     // 1. Fetch outbox row(s) by event.data.outboxId
     // 2. Dispatch to Postmark or SMS
     // 3. Update row status to Sent or Failed
  }
)
```

**4. `app/api/inngest/route.ts`**
Serve the Inngest endpoint:
```ts
import { serve } from "inngest/next"
import { inngest } from "@/lib/inngest/client"
import { processOutbox } from "@/lib/inngest/functions"

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [processOutbox],
})
```

**5. `lib/actions/notification-actions.ts`**
Server action to queue a notification inside a Prisma `$transaction`:
```ts
import { inngest } from '@/lib/inngest/client'
// ...
export async function queueNotification(tx: Prisma.TransactionClient, data: QueueInput) {
  const outbox = await tx.notificationOutbox.create({ data: { ... } })
  await inngest.send({ name: "notification/queued", data: { outboxId: outbox.id } })
}
```

**6. `lib/email/templates/receipt.tsx` & `lib/email/templates/statement.tsx`**
React Email templates. The statement template will reference the PDF generation logic.

**7. `lib/pdf/statement-generator.tsx`**
Using `@react-pdf/renderer` to create the monthly financial statement Buffer.

**8. Business Logic Modifications**
Update `app/api/webhooks/kcb/route.ts` and `lib/actions/manual-entry-actions.ts` to call `queueNotification` inside their `$transaction` blocks, replacing the blocking `sendSms` calls.

## Verification Checklist

- [ ] `npx prisma7 migrate dev --name add_notification_outbox` succeeds.
- [ ] `npx tsc --noEmit`, `npm run lint`, `npm run build` are clean (32/32 pages).
- [ ] **Test 1 (Outbox Creation):** Trigger a Mock KCB webhook. Verify in Prisma Studio that a `NotificationOutbox` row exists with `type: 'EMAIL'` and `status: 'Pending'`.
- [ ] **Test 2 (Worker Dispatch):** Run `npx inngest-cli dev` locally. Trigger the webhook. Verify the Inngest dashboard shows the `process-outbox` function executing and the row status changes to `Sent`.
- [ ] **Test 3 (Parallel Delivery):** Verify both an SMS outbox row and an Email outbox row are created for the same payment.
- [ ] **Test 4 (PDF Statement):** Manually trigger the statement generator for a specific church. Verify the PDF generates and attaches correctly.
- [ ] **Test 5 (Failure/Retry):** Temporarily set an invalid Postmark token. Verify Inngest retries the function, increments `retry_count`, and leaves the row `Pending`.
- [ ] No Invariant violated. `logAudit` fires normally.
