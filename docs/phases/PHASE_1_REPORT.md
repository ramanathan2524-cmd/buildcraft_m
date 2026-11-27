# Phase 1 Report — Core Foundation (in progress)

_Date: 2026-11-27 · Status: **In progress** — foundation laid and the
security-critical core verified; feature handlers and client apps remain._

## Features completed

- **Monorepo + tooling:** spec §6 layout; pnpm workspace; root `tsconfig`;
  `.env.example` (placeholders only); `.nvmrc` (Node 24); `.gitignore` guarding
  secrets; lockfile committed.
- **Database foundation (verified):**
  - `0001_core.sql` — tenancy (orgs, business units, users, memberships),
    roles/permission registry/grants, project hierarchy (project→site→block→
    floor→zone, work_package→activity→task). PostGIS + pgvector enabled.
  - `0002_platform.sql` — audit log (append-only), outbox, durable jobs,
    notifications, device tokens, sync operations, reusable approval/workflow
    engine (state machine).
  - `0003_rls.sql` — RLS enabled + FORCED on every tenant table; `buildcraft_runtime`
    restricted role (no login-bypass of RLS); tenant policies keyed on
    `current_org_id()`/`current_user_id()`; self-visible memberships for auth
    bootstrap; append-only audit; relationship-scoped policies for join tables.
  - `seed.sql` — two isolated orgs (Acme, Globex) with distinct users/projects/tasks.
- **API skeleton (typechecked):** NestJS modular monolith, `/api/v1`.
  - `SupabaseAuthGuard` — verifies JWT signature/issuer/audience/expiry via JWKS;
    `@Public()` for health.
  - `TenantContextInterceptor` — resolves active org from `X-Org-Id` and
    **independently verifies an active membership in the DB** before running the
    handler in `AsyncLocalStorage` context; missing/invalid membership ⇒ 403.
  - `DbService` — restricted-role pool; `withTenant()` sets `app.current_org`/
    `app.current_user` via `SET LOCAL` **inside the query transaction** (pooling-safe);
    `withUser()` for auth bootstrap; `query()` for context-free health only.
  - Guard chain (auth → tenant → permission), replacing the earlier interceptor
    design (NestJS runs guards before interceptors, so authz lives in guards).
  - `PermissionsService` resolves EFFECTIVE permissions (membership → roles →
    role_permissions → permissions, plus non-expired access_grants); deny-by-default.
  - `@RequirePermission('resource:action')` + `PermissionsGuard` enforce backend-side.
  - Organizations module (list my orgs / active org); Projects module (list/create,
    permissioned, org_id forced to `current_org_id()`, creation written to audit_log
    in the same transaction); health (liveness/readiness); problem+json exception
    filter; strict validation pipe; CORS allowlist.
- **Design tokens** package (brand colors, type scale, spacing, radius).
- **CI** workflow: API typecheck + tests, and a DB job that applies migrations +
  seed and runs the isolation test against `supabase/postgres`.

## Tests actually executed

| Test | Command | Result |
|------|---------|--------|
| DB migrations + seed apply | `bash scripts/validate-db.sh` | ✅ clean apply |
| Tenant isolation / IDOR / cross-write / missing-context | `tests/db/tenant_isolation.sql` (as `buildcraft_runtime`) | ✅ **PASS** |
| Effective permissions per role (§15.5/§15.8) | `tests/db/permissions.sql` (as `buildcraft_runtime`) | ✅ **PASS** |
| API unit tests (guards, permissions, filter) | `pnpm --filter @buildcraft/api test` | ✅ **13 PASS** |
| HTTP e2e (booted app + JWKS-verified JWT + RLS) | `bash scripts/validate-e2e.sh` | ✅ **12 PASS** (incl. invitations + onboarding §15.1) |
| API TypeScript compile | `pnpm --filter @buildcraft/api typecheck` | ✅ **PASS** |

The e2e drives the real app over HTTP with genuinely-signed tokens verified via a
JWKS endpoint, connecting to Postgres as the restricted runtime role. It proves:
401 for no/forged token; org listing scoped to the caller; **403 when selecting a
non-member org** (§15.2/§15.17); projects list scoped by RLS; **site engineer can
read but not create** projects while the owner can (§15.5/§15.6); and a project
created in Acme is invisible to Globex.

Observed isolation results: Acme context → 1 project, 1 task, 0 Globex rows by
id; cross-tenant insert rejected by RLS; empty org context → 0 rows. Permissions:
owner has project:create/payment:approve; site engineer has project:read/
safety:create but not project:create/payment:approve.

## Files changed

See `git log`/`git show` for the initial commit. Key paths: `supabase/**`,
`apps/api/src/**`, `packages/design-tokens/**`, `tests/db/**`, `scripts/**`,
`.github/workflows/ci.yml`, `docs/**`.

## Security controls in place

Deny-by-default RLS (forced) + restricted runtime role; per-transaction tenant
context (no session leakage); independent membership verification; JWT boundary
verification; append-only audit table; private-by-default posture; secrets kept
out of source (`.env.example` placeholders). Maps to SECURITY.md §2–§3.

## Known limitations / outstanding

- API not yet integration-tested against a live Supabase Auth issuer (JWKS).
- Feature handlers (invites, onboarding, role builder, project CRUD, uploads,
  notifications, sync) are scaffolded but incomplete.
- Flutter + Next.js apps not started (reserved).
- Prisma not introduced yet (raw `pg` used for the security-critical core to keep
  `SET LOCAL` transaction semantics explicit); Prisma + pooling compatibility to
  be validated when ORM is added (ADR-0001).

## Deployment readiness

Not deployed. Local path verified for DB. Cloud Supabase/Vercel provisioning and
smoke tests pending (see PHASE_0_REPORT §9). **Not production-ready.**

## Next steps to close Phase 1

1. API e2e tests: auth guard (valid/expired/forged token), tenant interceptor
   (membership present/absent/revoked), per-§15 regression cases at the API layer.
2. Implement invite/onboarding, role/permission registry service + custom-role
   builder, project creation, direct-to-storage upload (reserve→finalize).
3. Scaffold Flutter foundation + Next.js admin shell.
4. Provision cloud dev env; run smoke tests; record results here.
