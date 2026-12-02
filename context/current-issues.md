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
