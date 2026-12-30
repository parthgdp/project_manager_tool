# Deploying

Three pieces, all on free or cheap tiers to start:

| Piece | Host | Address |
|---|---|---|
| Landing page + waitlist (`apps/site`) | Cloudflare Pages | `yourdomain.com`, `www` |
| Web app (`apps/web`) | Cloudflare Pages | `app.yourdomain.com` (staging: `staging.yourdomain.com`) |
| API (`apps/api`) | Fly.io | `<app>.fly.dev`, never called directly by browsers |
| Database | Neon Postgres | — |

Browsers only ever talk to your domain. A small Cloudflare Pages Function in each Pages project
(`functions/api/...`) forwards `/api/*` to Fly and adds two things:
- a shared secret (`x-proxy-secret`) the API requires, so nobody can call the API directly;
- the visitor's real IP, so rate limits and the audit log can't be fooled.

> Do staging first. Repeat with separate resources (database, Fly app, Pages projects, secrets) for production.

---

## 0. Before you start
- A domain on Cloudflare (`claude/DOMAIN.md`).
- Accounts: [Neon](https://neon.tech), [Fly.io](https://fly.io) (install `flyctl`), Cloudflare.
- Generate three secrets and keep them in a password manager:
  ```sh
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # BETTER_AUTH_SECRET
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # PROXY_SECRET
  ```
  Never reuse the local `.env` secret.

## 1. Database (Neon)
1. Create a project in **US East** (to match Fly's `iad`). Postgres 17.
2. Copy the **direct** connection string, *not* the one with `-pooler` in the host. The API takes a
   session-level lock while migrating, which a transaction pooler doesn't support. Keep `?sslmode=require`.
3. That's it. Migrations (tables, the restricted `app_user` role, row-level security) run automatically
   when the API starts. CI runs the full test suite against a Neon-like non-superuser on every push.

## 2. API (Fly.io)
From the repo root:
```sh
fly launch --no-deploy --copy-config     # accept the existing fly.toml; pick a unique app name
fly secrets set \
  DATABASE_URL='postgres://…neon.tech/neondb?sslmode=require' \
  BETTER_AUTH_SECRET='…' \
  PROXY_SECRET='…' \
  API_URL='https://staging.yourdomain.com' \
  WEB_URL='https://staging.yourdomain.com' \
  PLATFORM_ADMIN_EMAILS='you@yourdomain.com'
fly deploy
curl https://<app>.fly.dev/api/health          # {"ok":true}
curl https://<app>.fly.dev/api/me              # 403: direct access is blocked
```
`API_URL` and `WEB_URL` are both the **web app's** public address, because the API is served under it
via the proxy. Leave `DOMAIN_VERIFY_MODE` unset (production refuses `auto`).

## 3. Web app (Cloudflare Pages)
Workers & Pages → Create → Pages → connect the GitHub repo.
- **Root directory:** `apps/web`
- **Build command:** `cd ../.. && npm ci && npm run build -w @crewline/shared && npm run build -w web`
- **Build output:** `dist`
- **Environment variables:** `API_ORIGIN=https://<app>.fly.dev`, `PROXY_SECRET=<same as Fly>`, `NODE_VERSION=22`
- **Custom domain:** `staging.yourdomain.com` (later `app.yourdomain.com`)
- Deep links work via `apps/web/public/_redirects` (SPA fallback).

## 4. Landing page (Cloudflare Pages)
A second Pages project from the same repo.
- **Root directory:** `apps/site`
- **Build command:** `cd ../.. && npm ci && npm run build -w @crewline/shared && npm run build -w site`
- **Build output:** `dist`
- **Environment variables:** `API_ORIGIN`, `PROXY_SECRET` (as above), `NODE_VERSION=22`, plus the
  public `VITE_*` values from `apps/site/.env.example`.
- **Custom domains:** `yourdomain.com` and `www.yourdomain.com`

### Bot protection (Turnstile)
Cloudflare → Turnstile → add a widget for `yourdomain.com`.
- Site key → Pages env `VITE_TURNSTILE_SITE_KEY` (rebuild).
- Secret key → `fly secrets set TURNSTILE_SECRET_KEY=…`

## 5. Smoke test (every deploy)
1. `yourdomain.com` loads; the calculator works; joining the waitlist shows "You're on the list".
2. Join again with the same email: same message (no duplicate, nothing revealed).
3. `staging.yourdomain.com`: sign up. The verification link is in **Fly logs** (`fly logs`) until
   real email is added in Week 5. Open it → create an org → create a workspace.
4. Second browser/incognito: sign up as a different company → confirm you can't see the first org.
5. Signed in as a `PLATFORM_ADMIN_EMAILS` user, open
   `https://staging.yourdomain.com/api/platform/waitlist.csv` → the waitlist downloads.
6. `curl https://<app>.fly.dev/api/me` → 403 (proxy secret enforced).

## Costs to start
Neon free tier · Fly ~$2–5/month (1 small machine, always on) · Cloudflare Pages + Turnstile free.
