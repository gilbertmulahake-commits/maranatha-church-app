# Unit 27E: Email Alias & Postmark Go-Live Switch

## Goal
Switch all outbound Postmark email (transactional `outbound` stream and broadcast `broadcast` stream) from the personal development sender to the ministry alias `receipts@maranathafaithassemblies-ke.org`, and re-register the Postmark inbound webhook against the stable production URL in place of the ephemeral cloudflared tunnel. No application code changes — the switch is an environment variable plus Workspace/Postmark/Vercel configuration, verified end-to-end by one transactional receipt and one broadcast test campaign sent from the new alias and one webhook test returning HTTP 200.

## Design

**This is an external-configuration unit.** No UI, no schema, no migration, no protected files, no application code. The only repo changes are committed `.env` template documentation and the context doc-sync.

### Scope boundary — decisions resolved for this unit

1. **Single From for both streams in 27E.** The send call sites read one env var (`POSTMARK_FROM_EMAIL`) for both the transactional (`outbound`) and broadcast (`broadcast`) paths. 27E changes only that value. **Per-stream From separation (`POSTMARK_BROADCAST_FROM_EMAIL`, e.g. `newsletters@`) is deferred to Unit 27D** — it is a code change (a second env-var read in the broadcast batch path) and belongs with the Communications UX work. The `00-build-plan.md` 27E line is amended accordingly (see Files to modify).
2. **`receipts@` is a Google Workspace Group** (per `00-build-plan.md`), not a single-user alias. Members: National Treasurer and National Secretary (adjust to the client's stated preference before creating). A Group is the right shape for an address multiple staff must see.
3. **Webhook re-registration happens now, against the stable Vercel URL** — `https://maranatha-church-app.vercel.app/api/webhooks/postmark?token=<POSTMARK_WEBHOOK_SECRET>` — replacing the ephemeral `greater-floor-retro-briefing.trycloudflare.com` tunnel. The Vercel deployment URL is stable (not ephemeral). **W5 follow-up:** when the subdomain cutover to `app.maranathafaithassemblies-ke.org` lands, re-register the webhook once more against `https://app.maranathafaithassemblies-ke.org/api/webhooks/postmark?token=…`. Two registrations, both one-line in the Postmark dashboard. 27E does not wait on W5.
4. **Env templates:** `.env.production.example` (committed canonical template) documents `POSTMARK_FROM_EMAIL=receipts@maranathafaithassemblies-ke.org`. `.env.example` updated too if it carries the var (pre-step grep confirms). Local `.env` updated to the same value so local matches production; the local dev sender is no longer needed.
5. **Rollback:** the previous value (`gilbertkangie@…`) stays in the session record; if Postmark rejects the new sender, revert the Vercel env var and redeploy. The webhook URL change is independent and can stay.
6. **Alias scope is `receipts@` only.** `support@`, `noreply@`, `newsletters@` are W5/27D — not 27E.
7. **Sequencing:** 27E runs before W5. 27E is the small go-live unblocker; W5 is the marketing site + subdomain + full alias set.

### Sender identity

- From value: `receipts@maranathafaithassemblies-ke.org` — **match the format of the current `POSTMARK_FROM_EMAIL` value** (the pre-step read confirms bare address vs display-name form; if the current value is bare, keep bare; if it is `Name <addr>`, use `Maranatha Faith Assemblies <receipts@maranathafaithassemblies-ke.org>`).
- Postmark sender verification: the sending domain `maranathafaithassemblies-ke.org` is already DKIM- and Return-Path-verified in Squarespace (27B.1/27B.2). Postmark therefore accepts any `@maranathafaithassemblies-ke.org` From address without a per-address sender signature. If the dashboard still flags the address, add it under Sender Signatures and click the confirmation email delivered to `receipts@` (the Group forwards to its members).
- Stream isolation is **unchanged**: transactional stays `outbound`, broadcast stays `broadcast` (`code-standards.md` § Email — Transactional / § Email — Broadcast).
- `POSTMARK_SERVER_TOKEN` and `POSTMARK_WEBHOOK_SECRET` are unchanged.
- `POSTMARK_FROM_EMAIL` is read at runtime by the Inngest functions (`processOne`, `processBroadcastBatch`) and is **not** `NEXT_PUBLIC_`-prefixed (server-only). Changing it on Vercel requires a **redeploy** for serverless functions to pick up the new value; changing it locally requires restarting the dev server (and Inngest dev).

### Webhook URL

- New: `https://maranatha-church-app.vercel.app/api/webhooks/postmark?token=<POSTMARK_WEBHOOK_SECRET>`
- Old (remove): `https://greater-floor-retro-briefing.trycloudflare.com/api/webhooks/postmark?token=<POSTMARK_WEBHOOK_SECRET>`
- The route (`app/api/webhooks/postmark/route.ts`) is unchanged — timing-safe token check, fail-closed 500 if secret unset, 403 invalid token, 5xx on Prisma `P1001`/`P1017`/`P2024` so Postmark retries.

### Out of scope

- Per-stream From separation (`POSTMARK_BROADCAST_FROM_EMAIL`) — deferred to 27D.
- `support@` / `noreply@` / `newsletters@` aliases — W5 / 27D.
- Subdomain `app.maranathafaithassemblies-ke.org` cutover — W5 (with the follow-up webhook re-registration noted above).
- Any change to `POSTMARK_SERVER_TOKEN`, `POSTMARK_WEBHOOK_SECRET`, or the webhook route code.
- Transactional/broadcast template copy (`{{salutation}}`, body HTML, subject) — unchanged.

## Implementation

### Dependencies

- No npm packages.
- External prerequisites (the operator holds these; not installed by code):
  - Google Workspace admin access for `maranathafaithassemblies-ke.org` (to create the Group).
  - Vercel project environment-variable access (production).
  - Postmark server dashboard access (webhook URL + Activity).

### Pre-step — enumerate env-var consumers and hardcoded addresses (mandatory, redirect-to-file rule)

Run, one command per message:

```cmd
git grep -n "POSTMARK_FROM_EMAIL" > out-27e.txt
type out-27e.txt
```

Confirm every consumer of `POSTMARK_FROM_EMAIL` is enumerated (expected: transactional send in `lib/inngest/functions.ts` `processOne` and broadcast batch `processBroadcastBatch` — both reading the same env var; if a second variable already exists for broadcast, adapt Design decision 1 accordingly). Confirm no code path hardcodes a From address.

```cmd
git grep -n "POSTMARK_BROADCAST_FROM_EMAIL" > out-27e.txt
type out-27e.txt
```

Empty output confirms the deferral is clean — no partial second var already in code.

```cmd
git grep -n "POSTMARK_WEBHOOK_SECRET" app/api/webhooks/postmark/route.ts > out-27e.txt
type out-27e.txt
```

Confirms the webhook route reads the same secret unchanged.

```cmd
git grep -n "maranathafaithassemblies-ke.org" lib/ app/ components/ > out-27e.txt
type out-27e.txt
```

**Validated at authoring time (2026-12-21):** one hit only — `components/users/pre-provision-user-dialog.tsx:103` (`placeholder="name@maranathafaithassemblies-ke.org"`, a UI hint in the pre-provision email input, not a sender). Benign.

```cmd
git grep -n -i "reply-to" lib/ app/ components/ > out-27e.txt
type out-27e.txt
```

**Validated at authoring time:** empty. No hardcoded Reply-To.

**Stop-rule:** if any of these greps surfaces a hardcoded sender, Reply-To, or domain string in a send path, this unit is no longer configuration-only. **Stop and amend this spec before implementing** (per `ai-workflow-rules.md` § Handling Missing Requirements). Config-only is the premise; a hardcoded sender in code must be refactored to read the env var first — as its own scoped amendment.

### Step 1 — Google Workspace: create `receipts@`

Admin console → Directory → Groups → Create group `receipts` at `maranathafaithassemblies-ke.org`. Add members: National Treasurer, National Secretary (adjust to client's preference). Send a test email from an external address to `receipts@maranathafaithassemblies-ke.org` and confirm delivery to the members.

### Step 2 — Vercel: update `POSTMARK_FROM_EMAIL`

Vercel → project → Settings → Environment Variables → `POSTMARK_FROM_EMAIL` → new value (Production + Preview as applicable). Save. **Redeploy** — env changes require a new deployment for serverless functions to pick up the value (Inngest functions read it at runtime, per deployment). Confirm the new deployment is live. Confirm the variable is not `NEXT_PUBLIC_`-prefixed (server-only).

### Step 3 — Local `.env`

Update `POSTMARK_FROM_EMAIL=receipts@maranathafaithassemblies-ke.org` (matching the current format — bare or display-name). **Restart the local dev server (and Inngest dev)** so the runtime picks up the new value.

### Step 4 — Env templates

- `.env.production.example` — documented `POSTMARK_FROM_EMAIL` → `receipts@maranathafaithassemblies-ke.org`.
- `.env.example` — same if it carries the variable (pre-step grep confirms).

### Step 5 — Postmark: re-register webhook URL

Postmark → Server → Webhooks → replace the cloudflared URL with `https://maranatha-church-app.vercel.app/api/webhooks/postmark?token=<POSTMARK_WEBHOOK_SECRET>`. Save. Use the dashboard's "Send test" for both bounce and spam complaint → both should show **Verified** (green), and Vercel logs should show `POST /api/webhooks/postmark 200`. Test events write to `EmailOptOut` — use existing QA addresses or accept the test rows (W1 cleanup covers them).

### Step 6 — Verification sends

Before Step 6, confirm the verification recipients are not opted out:

```sql
SELECT email FROM "EmailOptOut";
```

(27B.2 QA left two rows.) A broadcast to an opted-out address is filtered out — the campaign reports 0 recipients and looks like a failure. Pick recipients **not** in the list.

1. **Transactional (`outbound`):** trigger one Mock KCB webhook payment (as in 27B.2 QA Test 4) → `NotificationOutbox` EMAIL row → `Sent` → confirm the received email shows From `receipts@…` and Postmark Activity for the message shows the `outbound` stream.
2. **Broadcast (`broadcast`):** create one small test campaign (e.g. a REGION segment with a verified QA address not in `EmailOptOut`) → recipients `Sent` → confirm the received email shows From `receipts@…` and Postmark Activity shows the `broadcast` stream.
3. Confirm `EmailOptOut` filtering for broadcast is unaffected (existing behaviour — no code change).

### Step 7 — Doc-sync (same session)

- `context/progress-tracker.md` — Session Notes: 27E complete (env + alias + webhook re-registration verified); "Current Branch" bumped to this unit's commit; fold the previously queued `1623554` → `aa21f00` correction; note the W5 follow-up (webhook re-registration against `app.` subdomain).
- `context/specs/00-build-plan.md` — 27E: **COMPLETE**; per-stream From deferred to 27D.

### Files to create / modify

- `context/specs/27e-email-alias-postmark-golive.md` — this spec (new)
- `.env.production.example` — documented `POSTMARK_FROM_EMAIL` → `receipts@maranathafaithassemblies-ke.org`
- `.env.example` — same, if it carries the variable
- `context/progress-tracker.md` — Session Notes + Current Branch + W5 follow-up note
- `context/specs/00-build-plan.md` — 27E status + per-stream From deferral note

No application code files. Zero migrations. Zero protected files.

## Verification Checklist

- [ ] Pre-step `git grep` (redirected to `out-27e.txt`) enumerates every `POSTMARK_FROM_EMAIL` consumer; both streams read the same variable; `POSTMARK_BROADCAST_FROM_EMAIL` grep empty; no hardcoded sender / Reply-To in send paths
- [ ] `receipts@maranathafaithassemblies-ke.org` Group exists in Google Workspace; test email delivered to its members
- [ ] Vercel `POSTMARK_FROM_EMAIL` = `receipts@maranathafaithassemblies-ke.org`; new deployment live
- [ ] Local `.env` `POSTMARK_FROM_EMAIL` = `receipts@maranathafaithassemblies-ke.org`; dev server + Inngest dev restarted
- [ ] `.env.production.example` (and `.env.example` if applicable) documented value updated
- [ ] Postmark webhook URL points at `https://maranatha-church-app.vercel.app/api/webhooks/postmark?token=…` (no cloudflared); dashboard shows Verified; test bounce + spam return HTTP 200 in Vercel logs
- [ ] Verification recipients confirmed not in `EmailOptOut`
- [ ] Transactional receipt delivered from `receipts@…`, Postmark Activity shows `outbound` stream
- [ ] Broadcast test campaign delivered from `receipts@…`, Postmark Activity shows `broadcast` stream
- [ ] `git diff` for this unit touches only the docs and env templates — zero application code
- [ ] `npx tsc --noEmit` — clean
- [ ] `npm run lint` — 0 errors, 0 warnings
- [ ] `npm run build` — passes, 37/37 pages
- [ ] Invariants in `context/architecture.md` hold (no invariant touched — configuration only)
- [ ] `context/progress-tracker.md` reflects the completed work; `00-build-plan.md` updated; W5 follow-up noted
- [ ] Rollback documented (revert Vercel `POSTMARK_FROM_EMAIL` + redeploy)
