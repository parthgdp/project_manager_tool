# Crewline

Simple project management for 10–150-person companies, with one flat price per organization.

## Layout
- `packages/shared`: zod schemas, roles, plan limits (used by API and web)
- `apps/api`: Fastify 5 + Drizzle + Better Auth + Postgres row-level security
- `apps/web`: the product. Vite + React + TanStack Query + Tailwind
- `apps/site`: public landing page with the cost calculator and waitlist (Vite + React + Tailwind)
- `docs/DEPLOY.md`: hosting on Neon + Fly.io + Cloudflare Pages

## Run locally
```sh
npm install
cp apps/api/.env.example apps/api/.env   # then set BETTER_AUTH_SECRET (and DOMAIN_VERIFY_MODE=auto for local dev)
npm run dev                              # app: http://localhost:5173 · landing page: http://localhost:5174 · API: :3001
```
- **Signing up:** emails aren't sent yet. The verification link (and any invite email) is printed in the terminal running `npm run dev`. Open it to finish signing up.
- **Database:** with no `DATABASE_URL`, an embedded Postgres (PGlite) stores data in `apps/api/.pglite`. Delete that folder to start fresh. Migrations run on startup.

- **Waitlist:** signups from the landing page go to the `waitlist` table. People listed in `PLATFORM_ADMIN_EMAILS` can download them, signed in, at `/api/platform/waitlist.csv`.
- **Product name:** "Crewline" is a working name, set once in `packages/shared/src/brand.ts` (plus the page titles in each `index.html`).

## How tenancy works
- Every user belongs to exactly one **organization** (their company). There are no external guests.
- Org roles: **Admin** (billing, domains, members, audit log), **Member** (creates and edits), **Viewer** (read-only, free).
- An org with a **verified company domain** only lets people with that email domain in. Coworkers who sign up with it can ask to join. Orgs without one (e.g. Gmail-based teams) are invite-only, and can't invite anyone at a domain another org has verified, or anyone already in another org.
- **Workspaces** inside an org are *open* (whole org can view) or *private* (only people added).
- **Isolation is enforced by Postgres row-level security,** not just app code: every request runs as the restricted `app_user` role with its org bound to the transaction (`apps/api/src/db/tenant.ts`, policies in `apps/api/drizzle/0001_rls.sql`). The only code that bypasses it is `apps/api/src/db/system.ts`.
- Security-relevant events (sign-ins, failed sign-ins, role changes, removals, blocked external invites, cross-org access attempts) go to an append-only audit log.
- `apps/api/test/isolation.test.ts` attacks another org's data through every endpoint and directly against the database.

## Common tasks
- `npm test`: API tests (in-memory database). Set `TEST_DATABASE_URL` to run them against a real Postgres; CI does both.
- `npm run typecheck` / `npm run build`
- `npm run db:generate`: create a migration after editing `apps/api/src/db/schema.ts`. Never edit a migration that has already run; add a new one.
