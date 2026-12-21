# Unit 27E: Email Alias & Postmark Go-Live Switch

## Goal
Switch all outbound Postmark email (transactional `outbound` stream and broadcast `broadcast` stream) from the personal development sender to the ministry alias `receipts@maranathafaithassemblies-ke.org`, and re-register the Postmark inbound webhook against the stable production URL in place of the ephemeral cloudflared tunnel. The switch is an environment variable plus Workspace/Postmark/Vercel configuration, plus two small scoped application-code changes required by the stop-rule and the stale-domain sweep (decisions 8 and 9). Verified end-to-end by one transactional receipt and one broadcast test campaign sent from the new alias and one webhook test returning HTTP 200.

## Design

**This is an external-configuration unit with two small scoped code amendments.** No UI redesign, no schema, no migration, no protected files. The repo changes are: committed `.env` template documentation, the fail-closed sender-reader fix in `lib/email/postmark.ts` + its two call sites in `lib/inngest/functions.ts` (decision 8), two stale-domain UI strings in `app/login/page.tsx` and `components/layout/app-sidebar.tsx` (decision 9), and the context doc-sync.

### Scope boundary — decisions resolved for this unit

1. **Single From for both streams in 27E.** The send call sites read one env var (`POSTMARK_FROM_EMAIL`) for both the transactional (`outbound`) and broadcast (`broadcast`) paths. 27E changes only that value. **Per-stream From separation (`POSTMARK_BROADCAST_FROM_EMAIL`, e.g. `newsletters@`) is deferred to Unit 27D** — it is a code change (a second env-var read in the broadcast batch path) and belongs with the Communications UX work. The `00-build-plan.md` 27E line is amended accordingly (see Files to modify).
2. **`receipts@` is a Google Workspace Group** (per `00-build-plan.md`), not a single-user alias. Members: National Treasurer and National Secretary (adjust to the client's stated preference before creating). A Group is the right shape for an address multiple staff must see.
3. **Webhook re-registration happens now, against the stable Vercel URL** — `https://maranatha-church-app.vercel.app/api/webhooks/postmark?token=<POSTMARK_WEBHOOK_SECRET>` — replacing the ephemeral `greater-floor-retro-briefing.trycloudflare.com` tunnel. The Vercel deployment URL is stable (not ephemeral). **W5 follow-up:** when the subdomain cutover to `app.maranathafaithassemblies-ke.org` lands, re-register the webhook once more against `https://app.maranathafaithassemblies-ke.org/api/webhooks/postmark?token=…`. Two registrations, both one-line in the Postmark dashboard. 27E does not wait on W5.
4. **Env templates:** `.env.production.example` (committed canonical template) documents `POSTMARK_FROM_EMAIL=receipts@maranathafaithassemblies-ke.org`. `.env.example` updated too if it carries the var (pre-step grep confirms). Local `.env` updated to the same value so local matches production; the local dev sender is no longer needed.
5. **Rollback:** the previous value (`gilbertkangie@…`) stays in the session record; if Postmark rejects the new sender, revert the Vercel env var and redeploy. The webhook URL change is independent and can stay.
6. **Alias scope is `receipts@` only.** `support@`, `noreply@`, `newsletters@` are W5/27D — not 27E.
7. **Sequencing:** 27E runs before W5. 27E is the small go-live unblocker; W5 is the marketing site + subdomain + full alias set.
8. **Hardcoded fallback sender removed (stop-rule finding, 2026-12-21, pre-step grep #1).** `lib/email/postmark.ts:28-29` reads `process.env.POSTMARK_FROM_EMAIL || 'receipts@maranatha.org'` — a hardcoded fallback on a stale domain. Per the stop-rule ("a hardcoded sender in code must be refactored to read the env var first — as its own scoped amendment"), this is fixed in this unit: the fallback is removed and the export becomes a fail-closed reader `getPostmarkFromEmail()` that throws when `POSTMARK_FROM_EMAIL` is unset or empty. Both send paths (`lib/inngest/functions.ts` line 45 transactional, line 303 broadcast) call the reader. The env var becomes the only source of a sender identity, matching the webhook route's fail-closed posture. This is one of the two application-code changes in 27E — no other send-path code is touched.
9. **Stale `maranatha.org` UI strings replaced (pre-step grep #6, 2026-12-21).** Two non-send UI strings carried the wrong (stale) domain `maranatha.org`:
   - `app/login/page.tsx:150` — `placeholder="admin@maranatha.org"` → `placeholder="name@maranathafaithassemblies-ke.org"` (matches the pre-provision dialog placeholder precedent).
   - `components/layout/app-sidebar.tsx:159` — `email: userEmail || 'user@maranatha.org'` → `email: userEmail || 'user@maranathafaithassemblies-ke.org'` (display fallback only — never a send path).
   Neither is a send path; both are cosmetic. Folded into 27E because the stale domain is the same defect class as decision 8 and the fix is two lines. After these edits, `git grep -n "maranatha.org" lib/ app/ components/` must return zero hits.

### Sender identity

- From value: `receipts@maranathafaithassemblies-ke.org` — **match the format of the current `POSTMARK_FROM_EMAIL` value** (the pre-step read confirms bare address vs display-name form; if the current value is bare, keep bare; if it is `Name <addr>`, use `Maranatha Faith Assemblies <receipts@maranathafaithassemblies-ke.org>`).
- Postmark sender verification: the sending domain `maranathafaithassemblies-ke.org` is already DKIM- and Return-Path-verified in Squarespace (27B.1/27B.2). Postmark therefore accepts any `@maranathafaithassemblies-ke.org` From address without a per-address sender signature. If the dashboard still flags the address, add it under Sender Signatures and click the confirmation email delivered to `receipts@` (the Group forwards to its members).
- Stream isolation is **unchanged**: transactional stays `outbound`, broadcast stays `broadcast` (`code-standards.md` § Email — Transactional / § Email — Broadcast).
- `POSTMARK_SERVER_TOKEN` and `POSTMARK_WEBHOOK_SECRET` are unchanged.
- `POSTMARK_FROM_EMAIL` is read at runtime by the Inngest functions (`processOne`, `processBroadcastBatch`) through the fail-closed reader `getPostmarkFromEmail()` (decision 8) and is **not** `NEXT_PUBLIC_`-prefixed (server-only). Changing it on Vercel requires a **redeploy** for serverless functions to pick up the new value; changing it locally requires restarting the dev server (and Inngest dev). With the env var unset, the reader throws and the send fails closed (Inngest retries → `Failed`) rather than sending from a wrong address.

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
- Any application-code change beyond decisions 8 and 9 (`lib/email/postmark.ts` + its two call sites in `lib/inngest/functions.ts`; `app/login/page.tsx`; `components/layout/app-sidebar.tsx`).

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

```cmd
git grep -n "maranatha.org" > out-27e.txt
type out-27e.txt
```

Enumerates stale-domain strings repo-wide. Expected hits: `app/login/page.tsx:150` placeholder and `components/layout/app-sidebar.tsx:159` display fallback (both fixed under decision 9); plus historical notes in `context/` (not code, not touched). Any hit in a send path → stop-rule.

**Stop-rule:** if any of these greps surfaces a hardcoded sender, Reply-To, or domain string in a send path, this unit is no longer configuration-only. **Stop and amend this spec before implementing** (per `ai-workflow-rules.md` § Handling Missing Requirements). Config-only is the premise; a hardcoded sender in code must be refactored to read the env var first — as its own scoped amendment.

**Stop-rule outcome (2026-12-21, this session):** grep #1 surfaced a hardcoded fallback sender — `lib/email/postmark.ts:29` `|| 'receipts@maranatha.org'` → **decision 8**. Greps #2–#5: clean / expected (grep #2 docs-only; #3 webhook route reads env; #4 one benign placeholder in pre-provision dialog; #5 empty). Grep #6 (repo-wide `maranatha.org`): two UI strings — **decision 9**.

### Step 1 — Google Workspace: create `receipts@`

Admin console → Directory → Groups → Create group `receipts` at `maranathafaithassemblies-ke.org`. Add members: National Treasurer, National Secretary (adjust to client's preference). Send a test email from an external address to `receipts@maranathafaithassemblies-ke.org` and confirm delivery to the members.

**Member-set note (2026-12-21):** for 27E the member set is existing licensed Workspace users only (the operator's account as Owner). The Treasurer's `@maranathafaithassemblies-ke.org` Workspace user is deferred to post-live — a new user consumes a paid licence; trial ends 26 Dec 2026 — and is recorded in `progress-tracker.md` → `## Open Questions` at Step 7. The `receipts@` Group itself is free and receives mail with the current owner/member.

### Step 2 — Vercel: update `POSTMARK_FROM_EMAIL`

Vercel → project → Settings → Environment Variables → `POSTMARK_FROM_EMAIL` → new value (Production + Preview as applicable). Save. **Redeploy** — env changes require a new deployment for serverless functions to pick up the value (Inngest functions read it at runtime, per deployment). Confirm the new deployment is live. Confirm the variable is not `NEXT_PUBLIC_`-prefixed (server-only).

**Also verify (27B.2 QA go-live note):** `DATABASE_URL` in Vercel has the pool settings confirmed during 27B.2 QA — `connection_limit=5&connect_timeout=3&pool_timeout=3` (the QA note says check this before go-live). Verify only; fix if wrong.

### Step 3 — Local `.env`

Update `POSTMARK_FROM_EMAIL=receipts@maranathafaithassemblies-ke.org` (matching the current format — bare or display-name). **Restart the local dev server (and Inngest dev)** so the runtime picks up the new value.

### Step 4 — Repo edits: env templates + fail-closed From reader + stale UI strings

**4a — Env templates.**

- `.env.production.example` — documented `POSTMARK_FROM_EMAIL` → `receipts@maranathafaithassemblies-ke.org`. Pre-step grep #1 shows this file already holds the target value — verify only, no edit.
- `.env.example` — pre-step grep #1 shows `POSTMARK_FROM_EMAIL=` (empty). Set it to `receipts@maranathafaithassemblies-ke.org`, and update the stale "For QA, use the verified personal address" comment to describe the switch.

**4b — Fail-closed From reader (decision 8 — application-code change).**

- `lib/email/postmark.ts` — remove the hardcoded fallback `|| 'receipts@maranatha.org'`; export `getPostmarkFromEmail(): string` that reads `process.env.POSTMARK_FROM_EMAIL` and throws a descriptive Error if it is unset or empty. **Do not throw at module import time** — the read must be at call time (build-time safety: `next build` must not fail when the env var is absent in a build environment).
- `lib/inngest/functions.ts` — replace the `POSTMARK_FROM_EMAIL` import with `getPostmarkFromEmail`; call `From: getPostmarkFromEmail()` at both send sites (transactional `processOne` line 45, broadcast `processBroadcastBatch` line 303).
- No other file reads `POSTMARK_FROM_EMAIL` (pre-step grep #1 confirmed).

**4c — Stale `maranatha.org` UI strings (decision 9 — application-code change).**

- `app/login/page.tsx:150` — `placeholder="admin@maranatha.org"` → `placeholder="name@maranathafaithassemblies-ke.org"`.
- `components/layout/app-sidebar.tsx:159` — `email: userEmail || 'user@maranatha.org'` → `email: userEmail || 'user@maranathafaithassemblies-ke.org'`.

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

- `context/progress-tracker.md` — Session Notes: 27E complete (env + alias + webhook re-registration + fail-closed From reader + stale-domain UI strings verified); "Current Branch" bumped to this unit's commit; fold the previously queued `1623554` → `aa21f00` correction (superseded — HEAD is `11edcf6` after the spec commit; write the actual 27E commit SHA); note the W5 follow-up (webhook re-registration against `app.` subdomain); note the deferred Treasurer Workspace user in `## Open Questions`.
- `context/specs/00-build-plan.md` — 27E: **COMPLETE**; per-stream From deferred to 27D.

### Step 8 — Housekeeping

- Delete `out-27e.txt` (untracked grep output) before committing.
- Confirm `git status` contains only the intended files.

### Files to create / modify

- `context/specs/27e-email-alias-postmark-golive.md` — this spec (new)
- `.env.production.example` — documented `POSTMARK_FROM_EMAIL` → `receipts@maranathafaithassemblies-ke.org` (already set; verify only)
- `.env.example` — set `POSTMARK_FROM_EMAIL` to `receipts@maranathafaithassemblies-ke.org` (was empty); update stale comment
- `lib/email/postmark.ts` — decision 8: remove hardcoded fallback, export `getPostmarkFromEmail()` (fail-closed reader)
- `lib/inngest/functions.ts` — decision 8: import + call `getPostmarkFromEmail()` at both send sites
- `app/login/page.tsx` — decision 9: placeholder → `name@maranathafaithassemblies-ke.org`
- `components/layout/app-sidebar.tsx` — decision 9: display fallback → `user@maranathafaithassemblies-ke.org`
- `context/progress-tracker.md` — Session Notes + Current Branch + W5 follow-up note + Treasurer-user Open Question
- `context/specs/00-build-plan.md` — 27E status + per-stream From deferral note

Two application-code changes (decision 8 — `lib/email/postmark.ts` + its two call sites in `lib/inngest/functions.ts`; decision 9 — `app/login/page.tsx` + `components/layout/app-sidebar.tsx`). Zero migrations. Zero protected files.

## Verification Checklist

- [ ] Pre-step `git grep` (redirected to `out-27e.txt`) enumerates every `POSTMARK_FROM_EMAIL` consumer; both streams read the same variable; `POSTMARK_BROADCAST_FROM_EMAIL` grep empty; the hardcoded fallback sender surfaced by grep #1 is fixed per decision 8 (fail-closed reader); the two `maranatha.org` UI strings surfaced by grep #6 are fixed per decision 9; no other hardcoded sender / Reply-To remains in send paths
- [ ] `lib/email/postmark.ts` contains no hardcoded sender; `getPostmarkFromEmail()` throws when `POSTMARK_FROM_EMAIL` is unset or empty; does not throw at module import (build-time safety)
- [ ] Both send sites in `lib/inngest/functions.ts` call `getPostmarkFromEmail()`; no literal sender / fallback remains in code
- [ ] `app/login/page.tsx` placeholder and `components/layout/app-sidebar.tsx` display fallback use `maranathafaithassemblies-ke.org`; `git grep -n "maranatha.org" lib/ app/ components/` returns zero hits after the decision 9 edits
- [ ] `receipts@maranathafaithassemblies-ke.org` Group exists in Google Workspace; test email delivered to its members
- [ ] Vercel `POSTMARK_FROM_EMAIL` = `receipts@maranathafaithassemblies-ke.org`; new deployment live
- [ ] Vercel `DATABASE_URL` pool settings verified (`connection_limit=5&connect_timeout=3&pool_timeout=3`)
- [ ] Local `.env` `POSTMARK_FROM_EMAIL` = `receipts@maranathafaithassemblies-ke.org`; dev server + Inngest dev restarted
- [ ] `.env.production.example` (verified) and `.env.example` (set) documented value updated
- [ ] Postmark webhook URL points at `https://maranatha-church-app.vercel.app/api/webhooks/postmark?token=…` (no cloudflared); dashboard shows Verified; test bounce + spam return HTTP 200 in Vercel logs
- [ ] Verification recipients confirmed not in `EmailOptOut`
- [ ] Transactional receipt delivered from `receipts@…`, Postmark Activity shows `outbound` stream
- [ ] Broadcast test campaign delivered from `receipts@…`, Postmark Activity shows `broadcast` stream
- [ ] `git diff` for this unit touches only the docs, env templates, and the decision 8 + decision 9 code files — no other application code
- [ ] `npx tsc --noEmit` — clean
- [ ] `npm run lint` — 0 errors, 0 warnings
- [ ] `npm run build` — passes, 37/37 pages
- [ ] Invariants in `context/architecture.md` hold (no invariant touched — configuration + fail-closed reader + stale UI strings only)
- [ ] `context/progress-tracker.md` reflects the completed work; `00-build-plan.md` updated; W5 follow-up noted; Treasurer Workspace user Open Question recorded
- [ ] Rollback documented (revert Vercel `POSTMARK_FROM_EMAIL` + redeploy)
