# apps/admin-web — BuildCraft admin & management portal

**Status: shell built and compiling (`next build` passes).** Next.js 15 (App
Router) + React 19 + TypeScript, deployed as a **separate Vercel project** from
the monorepo (ADR-0001).

## What's here

- Supabase email/password **login** (`/login`) via `@supabase/ssr`.
- **Session middleware** (`src/middleware.ts`) refreshes the session and guards
  `/dashboard` routes (backend API + RLS remain the real authorization).
- **Dashboard shell** (`/dashboard`): branded header, **organization switcher**
  (multi-tenant / org switching), overview.
- **Projects** (`/dashboard/projects`): lists and creates projects for the active
  org through `/api/v1`, sending the bearer token + `X-Org-Id`. A 403 (e.g. a
  site engineer lacking `project:create`) is surfaced to the user.
- Uses the shared `@buildcraft/design-tokens` package for brand identity.

## Config

Public client values only (see `.env.example`): `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_API_BASE_URL`. **No privileged keys**
belong in this app — `NEXT_PUBLIC_*` is embedded in the browser bundle.

## Run

```bash
pnpm --filter @buildcraft/admin-web dev     # http://localhost:3001
pnpm --filter @buildcraft/admin-web build    # production build (type-checked)
```

## Not yet

Invitations/onboarding, custom-role builder, per-role dashboards, and the richer
modules land in later Phase 1/2 slices.
