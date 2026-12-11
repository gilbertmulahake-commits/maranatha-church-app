# Unit 27 Phase A — Google Workspace Identity & Matrix Roles

## Goal

Transition authentication to domain-restricted Google OAuth (`@maranatha.org`), replacing the invite-based flow with a secure Pre-Provisioning model. Introduce the `PASTORATE_PASTOR` role, add `pastorate_id` and `google_workspace_id` to the `User` model, and implement the "Context Switcher" UI for users with multiple assignments (e.g., National Treasurer who is also a Local Pastor). 

## Design

### 1. Google OAuth Authentication (Enterprise Hardened)
- **Immutable Identity:** On first login, users are matched by email. We then store Google's immutable `sub` ID in `User.google_workspace_id`. All subsequent logins match by this ID, meaning email changes in Google Workspace will not break the app.
- **Domain Restriction:** Strict server-side validation in the OAuth callback ensures the email ends with `@maranatha.org`. Controlled via a server-only env var: `AUTH_ALLOWED_DOMAIN`.
- **Deactivation Guard:** The OAuth callback explicitly checks `dbUser.is_active`. If false, it signs the user out and redirects to `/login?error=account_disabled`.

### 2. Pre-Provisioning Onboarding
- The "Invite User" UI is replaced with "Pre-Provision User".
- The Ops Admin creates the `User` record (email, role, assignments) *before* the user exists in Google Workspace.
- When the user logs in via Google, the system links their identity. If not found in Prisma, access is denied: `"Account not provisioned. Contact HQ."`

### 3. Matrix Roles & Context Switcher
- **Schema:** Add `pastorate_id` (String?) and `google_workspace_id` (String? @unique) to `User`. Add `PASTORATE_PASTOR` to `Role` enum.
- **Context Switcher:** A dropdown in the Topbar. It renders only if a user has multiple scopes (e.g., `role === 'NATIONAL_TREASURER'` but `church_id !== null`). Toggles between `/dashboard` and `/dashboard/local`.
- **Modular Predicates:** Add `isPastoratePastor(role)` to `lib/auth/roles.ts`. 

## Implementation (including Dependencies)

### Pre-requisites (Manual / User Action)
**1. Google Cloud Console Setup (Mock for Dev):**
- Go to Google Cloud Console > APIs & Services > OAuth consent screen. Choose "External".
- Add your personal email as a "Test User".
- Go to Credentials > Create OAuth client ID (Web application).
- Authorized redirect URIs: `http://localhost:3000/auth/callback`.
- Note Client ID and Secret.
**2. Supabase Setup:**
- Authentication > Providers > Google. Enable and paste credentials.
- Add `http://localhost:3000/auth/callback` to Redirect URLs.
**3. `.env.local`:**
- Add `AUTH_ALLOWED_DOMAIN=maranatha.org`
- Add `DEV_BYPASS_DOMAIN=true` (Allows testing with personal Gmail while `AUTH_ALLOWED_DOMAIN` is enforced).

### Files to Modify

**1. `prisma/schema.prisma`**
- Add `PASTORATE_PASTOR` to `Role`.
- Add `pastorate_id String?` and `google_workspace_id String? @unique` to `User`.

**2. `lib/actions/auth-actions.ts`**
- Add `loginWithGoogle()`: Calls `supabase.auth.signInWithOAuth({ provider: 'google' })`.

**3. `app/auth/callback/route.ts`**
- Exchange the code for a session.
- Get the user's email from the session.
- **Domain Check:** If `!email.endsWith(AUTH_ALLOWED_DOMAIN)` and `DEV_BYPASS_DOMAIN !== 'true'`, sign out and redirect to `/login?error=invalid_domain`.
- **Provision Check:** Query `prisma.user.findUnique({ where: { email } })`.
  - If not found: sign out and redirect to `/login?error=not_provisioned`.
  - If found:
    - If `!user.is_active`: sign out and redirect to `/login?error=account_disabled`.
    - If `user.google_workspace_id` is null, update it with `auth.user.id`.
    - Fire `logAudit('USER_LOGGED_IN_VIA_GOOGLE')`.
- Redirect to `/dashboard`.

**4. `app/login/page.tsx`**
- Replace the email/password form with a "Sign in with Google" button.
- Keep an "Admin Login" fallback for `SYSTEM_ADMIN` (email/password).

**5. `lib/actions/user-actions.ts`**
- Refactor `inviteUser` to `preProvisionUser`. It only creates the Prisma `User` record (no Supabase invite email).

**6. `components/users/pre-provision-user-dialog.tsx` (Rename)**
- Update the form to match the new Pre-Provision logic.

**7. `components/layout/site-header.tsx` & `app/dashboard/layout.tsx`**
- Implement the Context Switcher dropdown in the Topbar.
- Pass `dbUser` context (`church_id`, `role`) from the layout to the header.

## Verification Checklist

- [ ] `npx prisma7 migrate dev --name add_pastorate_and_google_auth`
- [ ] `npx tsc --noEmit`, `npm run lint`, `npm run build` (32/32).
- [ ] **Pre-Provision:** Create a user `test@gmail.com` in `/dashboard/users`.
- [ ] **Auth Test 1 (Success):** Log in via Google with `test@gmail.com`. Verify `google_workspace_id` populates in Prisma and you reach the dashboard.
- [ ] **Auth Test 2 (Rejection):** Log in with a random non-provisioned email. Verify it blocks with "Account not provisioned".
- [ ] **Deactivation Test:** Set `test@gmail.com` to `is_active: false` in Prisma. Try to log in. Verify it blocks with "account disabled".
- [ ] **Context Switcher Test:** Pre-provision a user with `role: NATIONAL_TREASURER` and `church_id: CH001`. Verify the Topbar dropdown appears and navigation works.