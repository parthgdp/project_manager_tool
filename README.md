# Crewline

Simple project management for 10–150-person teams, with one flat price per workspace.
The product and go-to-market plan lives at `~/.claude/plans/recursive-hatching-lobster-*.md`.

## Layout
- `packages/shared`: zod schemas, roles, plan limits (used by API and web)
- `apps/api`: Fastify 5 + Drizzle + Better Auth
- `apps/web`: Vite + React + TanStack Query + Tailwind

## Run locally
```sh
npm install
cp apps/api/.env.example apps/api/.env   # then set BETTER_AUTH_SECRET
npm run dev                              # web on :5173, API on :3001
```
With no `DATABASE_URL`, the API runs an embedded Postgres (PGlite) that stores data in `apps/api/.pglite`.
Set `DATABASE_URL` to use a real Postgres such as Neon. Migrations run on startup.

## Common tasks
- `npm test`: API tests (in-memory database)
- `npm run typecheck` / `npm run build`
- `npm run db:generate`: create a migration after editing `apps/api/src/db/schema.ts`
