# TO-BE 16 — Phase 0 Completion Plan (v0.1 "Internal Home")

> Written 2026-11-09 from a review of the repo against `10-roadmap.md` and `13-business-plan.md`.
> Goal: close Phase 0 so the pilot coach (owner + branch manager) can work on the new system, then tag **v0.1** and start F1.2.
> Sizes: S ≤ 1 day, M ≤ 1 week. Order is the recommended order; steps 1–3 are blockers for everything else.

## Business gate for Phase 0 (13 §8)

1. Migration from the old system finished with no data loss.
2. The pilot coach works on the new environment (deployed, not only on localhost).

Everything below serves those two lines plus the minimum safety needed before a second person gets an account.

---

## Step 1 — Green, reproducible build (S)

| Task | Done when |
|---|---|
| `npm ci` in `server/` and `client/`; confirm `pg`, `jose`, `zod`, `@supabase/supabase-js` resolve | `tsc --noEmit` (server) and `tsc -b && vite build` (client) both pass locally |
| Fix `GroupCard` folder casing: `git mv` to a single canonical name, update imports | No TS1261 error; CI on Linux passes |
| Delete the stray root `package-lock.json` (untracked, empty) | `git status` clean |
| Check CI history on GitHub for `dev` | Last run is green; if red, fix before anything else |

## Step 2 — Data and repo hygiene (S) — needs your decision first

- Confirm the GitHub repo is **private**.
- `server/src/db/database.json` holds real athlete records (at least one with contact/medical fields). Migration to Postgres is done, so: decide whether to `git rm` it and move the file out of the repo (keep a local backup). **Decision needed: remove from git history too, or only from the tree?**
- Make `server/scripts/migrate.ts` read its input path from an argument/env, since the file will no longer be in the tree.
- Verify the scheduled backup: today `npm run backup` is manual only. Add a scheduled run (GitHub Actions cron or Supabase) and record where backups land.

## Step 3 — Authorization and validation closeout, F0.3 (M)

This is the biggest gap: any logged-in user of a tenant can read and change everything, including medical fields.

1. **Role matrix** (new doc section or `docs/features/F0.3-card.md`): for each of the 18 route files, which roles may read / write. Start coarse (owner, coach, instructor; athlete/guardian blocked until Phase 2).
2. **`requireRole` / permission helper** applied per route according to the matrix. Medical fields (`injuries`, `allergies`, emergency contact) restricted to owner/coach.
3. **Tenant safety**: remove the "fall back to the first tenant" path in `getTenantId()` for authenticated non-admin users; a user with no tenant gets 403. Keep the fallback only for scripts.
4. **Validation**: extend zod schemas from 3 route files to all write endpoints (athletes, groups, events done → trainings, programs, plans, meso-blocks, planned-weeks, scheduled-workouts, training-assignments, attendance, notes, folders, athlete-groups). Consistent error envelope (ARC-13).
5. **Close the lying-DELETE bugs** (4.15, 4.16, 4.36) and **cascade deletes** for athlete / group / program (4.35, 3.7).
6. **Tighten JWT checks** (`iss`/`aud`), noted as a TODO in the F0.2 card.

Done when: a user with the wrong role gets 403 on a representative route per file; invalid body returns structured 400 everywhere; deleting an athlete leaves no orphans.

## Step 4 — Tests and a CI that blocks (M)

Spec requires unit tests for calculations and integration tests for authz (11 §6). Currently there are none.

- Add a test runner (vitest) to server and client.
- **Unit**: zone formulas (and fix the CSS formula bug 4.2 with a test first), date/week helpers (and fix the Sunday bug 4.5), the workout text parser, periodization phase generation.
- **Integration**: 401 without token on every route; 403 per the role matrix; tenant isolation (user in tenant A cannot see tenant B). Use a local Postgres per the `.env.example` fallback.
- CI: run tests; make **lint blocking** (remove `continue-on-error`) once existing errors are fixed or baselined.

Done when: a PR that breaks authz, a formula or the build turns CI red.

## Step 5 — Finish i18n, F0.4 (M)

Only login, header, sidebar and parts of the dashboard use `useLang`.

- Move remaining user-visible strings in Athletes, Groups, GroupDetails, AthleteDetails, Schedule/Calendar, TrainingPlan and the program wizard to translation keys (HE + EN).
- Remove hardcoded Hebrew strings in the program calendar.
- RTL pass: logical CSS properties (`margin-inline-*`, `inset-inline-*`) instead of left/right on shared layout.
- Replace `window.confirm` / `alert` (24 uses) with a shared modal/toast component (UX-1, UX-3, UX-4) — one component, used everywhere.

Done when: switching language flips every page and direction with no leftover English or Hebrew literals (grep check in CI).

## Step 6 — Usage telemetry, F0.8 (S–M)

Without it the North Star ("documented sessions per week") and the Phase 1 gate cannot be measured.

- `events` table (tenant_id, user_id, role, type, entity ref, timestamp), written by the server on: attendance saved, session/event created, program applied, login.
- One SQL view or script that reports: documented sessions per week, weekly active users by role.
- Minimal internal page (owner/platform admin only) or just a saved query.

Done when: you can answer "how many sessions were documented last week" for the pilot tenant.

## Step 7 — Close F0.7 design (M)

| Task | Note |
|---|---|
| Review and **approve** the wireframe set | No approval is recorded anywhere; record it in `docs/features/F0.7-card.md` |
| **Product name + logo** | Decision needed: "CoachHub", "Blue Fitness" and "group-training-manager" all appear. Pick one, update page title, header, login |
| Wire `design/tokens.css` into the client (`globals.css`) and replace hard-coded colours as pages are touched | Today only one file uses `var(--…)` |
| Give the **weekly plan workspace (WPLAN)** and **athlete app (WPLAN-19)** feature numbers and a phase in `10-roadmap.md` | They are specified but not on the roadmap |

## Step 8 — Finish login, F0.2 (S–M)

- Invite flow: owner invites by email, user is linked to the tenant with chosen roles on first login (replaces "create in Supabase dashboard, then assign").
- Password reset using Supabase's hosted flow.
- Deactivate user (`is_active=false`) instead of deleting.

## Step 9 — Deploy for the pilot (M)

The gate requires the coach to use the system outside localhost, ideally from a phone.

- Host the client (Vercel or Netlify, free) and the Express API (Render or Fly.io, free tier) per `09-architecture.md`.
- Env vars, CORS restricted to the client origin (currently open to everyone), HTTPS only.
- Keep-alive for the free-tier server (the `/health` endpoint already exists).
- Continuous deploy from `dev` after green CI (13 §6.1).
- Decide and document the trigger for paid infrastructure (open item in 13 §7).

## Step 10 — Sync docs, merge, tag (S)

- Update `DEV.md` (build is green, Postgres, auth) and `docs/SPEC.md` + `specs/08-gaps.md` (AS-IS is stale: still says no auth, JSON database).
- Merge `dev` into `main` (46 commits ahead) via a PR; tag `v0.1`.
- Short changelog for the pilot coach.

---

## Not in this plan (deliberately)

- Fixing the other AS-IS bugs (dashboard schedule display, dead "Open Group Calendar" link, mock charts): these close inside the Phase 1 features that replace those areas (F1.2–F1.6), per `14-code-gap-analysis.md`. Exception: the Sunday bug and the CSS formula are fixed here because tests need a correct baseline.
- Guardian/parent roles, chat, payments: Phase 2+.

## Decisions needed from you

1. Remove `database.json` from git history, or only from the tree?
2. Product name (and whether the logo waits).
3. Hosting providers for client and API (defaults: Vercel + Render).
4. Do you approve the wireframe set as it stands, or is another review round needed?

## Suggested order and rough effort

Steps 1–2 (≈1–2 days) → 3 (≈1 week) → 4 (≈1 week) → 6 → 9 (deploy as soon as 3 and 4 are done, so the coach can start) → 5, 7, 8 in parallel with pilot use → 10 and tag `v0.1`.
Total: roughly 4–6 weeks of focused work.
