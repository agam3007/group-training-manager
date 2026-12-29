# 26 — Deploying to production (free plan)

Decided 2026-12-29: start on free plans, separate production database. Cost triggers are in the chat summary of that day: about $7/month for an always-on server, and $25/month for Supabase Pro once someone other than the owner depends on the system.

| Part | Host | Plan | Note |
|---|---|---|---|
| Site (React build) | Cloudflare Pages | Free | 500 builds/month, unlimited bandwidth. Netlify Free allows only ~20 production deploys/month (15 of 300 credits each). |
| API (Express) | Render | Free | Sleeps after 15 min without requests; an uptime ping every 5 min keeps it awake (750 h/month covers one service). |
| Database + sign-in | Supabase, a **new** project | Free | 500 MB, pauses after 7 days without activity (the ping prevents it), no automatic backups. |

Production deploys from **`main`**. Work continues on `dev`; merging `dev` into `main` releases it.

## What the code does for production

- `server`: `npm start` runs `tsx src/index.ts`. `PORT` comes from the host. `CORS_ORIGINS` limits the API to the site's address; when unset (local), CORS stays open.
- An empty database gets every table from `schema.sql` on the first start, then the usual patches (`ensureSchema`).
- `npm run copy-tenant -- <name> [--yes]` copies one tenant from `SOURCE_DATABASE_URL` to `TARGET_DATABASE_URL`, in one transaction, parents before children. Without `--yes` it is a dry run. Users are not copied: the first person to sign in to the new environment becomes its owner.
- `render.yaml` describes the API service. `client/.node-version` pins Node 22 for the Pages build. With no `404.html`, Cloudflare Pages serves `index.html` for every path, so the SPA routes work.

## Steps

1. **Supabase (new project)**. Region Frankfurt (eu-central-1), like the current one.
   - Authentication → Users → Add user: the owner's email + password (no email confirmation).
   - Note: Project URL, publishable (anon) key, Connect → **Session pooler** connection string (Render has IPv4 only), and the JWKS URL `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json`.
2. **Render**. New → Blueprint → the GitHub repo. Fill in `DATABASE_URL`, `SUPABASE_JWKS_URL` and, after step 3, `CORS_ORIGINS`. The first start creates the schema. Check `https://<service>.onrender.com/health` → `{"ok":true}`.
3. **Cloudflare Pages**. Workers & Pages → Create → Pages → connect GitHub → the repo.
   - Production branch `main`, root directory `client`, build command `npm run build`, output `dist`.
   - Variables: `VITE_API_URL` = the Render address, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_NAME`.
   - Put the resulting `https://<name>.pages.dev` into Render's `CORS_ORIGINS`.
4. **Move the real tenant**. Run the dry run first, then `--yes`:
   `SOURCE_DATABASE_URL=<dev> TARGET_DATABASE_URL=<prod> npm run copy-tenant -- AGAM`
   - Run it **before** anyone signs in to production.
   - Then the owner signs in. They become owner + platform admin, and AGAM is the only (default) tenant.
5. **Keep-alive**. In UptimeRobot (free), add an HTTP monitor on `https://<service>.onrender.com/health` every 5 minutes. It keeps Render awake and Supabase active, and emails when the API is down.
6. **Backups**. Point the daily backup (`scripts/schedule-backup.ps1`, `npm run backup`) at the production `DATABASE_URL`.

## After the move

- The shared development database keeps AGAM's old copy. Stop entering real data there once production is live.
- The phone: open the `pages.dev` address → Share/menu → "Add to Home Screen".
