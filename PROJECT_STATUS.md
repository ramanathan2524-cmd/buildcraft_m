# BuildCraft — Project Status

**Authoritative, honest status of every phase.** Updated at the end of each work session. If something is not listed as "Done ✅", it is not done. Nothing here is claimed as production-ready.

_Last updated: 2026-11-27_

---

## Legend

- ✅ Done — implemented, reviewed, and (where claimed) tested
- 🟡 In progress — partially implemented
- ⬜ Not started
- 🔒 Gated — deliberately deferred/disabled pending credentials, approval, or a prerequisite

---

## Phase overview

| Phase | Title | Status |
|-------|-------|--------|
| 0 | Discovery, architecture & security audit | ✅ Done |
| 1 | Core foundation | 🟡 In progress (scaffold + DB/RLS + API skeleton) |
| 2 | Core construction site operations | ⬜ Not started |
| 3 | Architecture, engineering & document management | ⬜ Not started |
| 4 | Procurement, inventory & equipment | ⬜ Not started |
| 5 | Planning, estimation, contracts & finance | ⬜ Not started |
| 6 | BuildCraft Intelligence AI platform | 🔒 Gated (AI_ENABLED=false by default) |
| 7 | Enterprise, client & advanced operations | ⬜ Not started |
| 8 | Commercial SaaS platform | ⬜ Not started |
| 9 | Production readiness & release | ⬜ Not started |

---

## Phase 0 — Delivered artifacts ✅

| Deliverable | Location |
|-------------|----------|
| Existing-repo audit | [docs/phases/PHASE_0_REPORT.md](docs/phases/PHASE_0_REPORT.md#1-existing-repository-audit) |
| Architecture + ADRs | [docs/architecture/ARCHITECTURE.md](docs/architecture/ARCHITECTURE.md), [ADR-0001](docs/architecture/ADR-0001-stack.md) |
| Data model + ERD (textual) | [docs/architecture/data-model.md](docs/architecture/data-model.md) |
| Threat model | [docs/security/threat-model.md](docs/security/threat-model.md) |
| Role & permission matrix | [docs/security/role-permission-matrix.md](docs/security/role-permission-matrix.md) |
| Security architecture | [docs/security/SECURITY.md](docs/security/SECURITY.md) |
| Phased backlog | [docs/phases/BACKLOG.md](docs/phases/BACKLOG.md) |
| Free-tier limitations register | [docs/phases/PHASE_0_REPORT.md](docs/phases/PHASE_0_REPORT.md#6-free-tier-limitations-register) |

## Phase 1 — Progress 🟡

| Item | Status | Notes |
|------|--------|-------|
| Monorepo structure | ✅ | Section 6 layout created |
| Root tooling (pnpm, tsconfig, env schema) | ✅ | `package.json`, `.env.example`, `.nvmrc` |
| Supabase config | ✅ | `supabase/config.toml` |
| Core DB migration (tenancy, users, projects, hierarchy) | ✅ | `supabase/migrations/0001_core.sql` |
| Platform tables (audit, outbox, jobs, workflow engine) | ✅ | `supabase/migrations/0002_platform.sql` |
| RLS policies + restricted runtime role | ✅ | `supabase/migrations/0003_rls.sql` |
| Seed data (2 isolated orgs) | ✅ | `supabase/seed.sql` |
| NestJS API skeleton | ✅ | `apps/api` — health, token verification guard, tenant-context interceptor |
| Organizations + memberships modules | 🟡 | DTOs + service contracts drafted; handlers partial |
| Design tokens package | ✅ | `packages/design-tokens` |
| CI workflow | ✅ | `.github/workflows/ci.yml` (API typecheck/test + DB isolation) |
| DB tenant-isolation test | ✅ | **Written AND run — passing** (`tests/db/tenant_isolation.sql`) |
| API typecheck | ✅ | `tsc --noEmit` passes |
| Flutter app foundation | ⬜ | Not started — folder reserved |
| Admin web (Next.js) | ⬜ | Not started — folder reserved |
| Auth flows / role mgmt / uploads / sync | 🟡 | DB + API foundation ready; feature handlers pending |
| API permission + auth e2e tests | ⬜ | **Required for Phase 1 completion** |

### Verified in this environment ✅

- Migrations `0001`–`0003` apply cleanly to `supabase/postgres:15.8.1.060`
  (via `scripts/validate-db.sh`, Docker).
- Seed loads two isolated orgs (Acme, Globex).
- Tenant-isolation test **passes** connected as the restricted `buildcraft_runtime`
  role: cross-org reads return 0 rows, IDOR-by-id returns 0, cross-tenant insert
  is rejected, and missing org context denies all rows.
- `@buildcraft/api` passes `tsc --noEmit`.

### Not yet verified (honest gaps)

- API runtime not exercised end-to-end (no live Supabase Auth issuer configured
  here) — guard/interceptor are typechecked but not integration-tested yet.
- No deployment to Vercel/Supabase cloud has been performed.
- Flutter and Next.js apps are reserved directories only.
- API-layer permission/auth e2e tests not yet written.

---

## How to move Phase 1 to ✅

1. `supabase start && supabase db reset` — confirm migrations + seed apply cleanly.
2. Run the tenant-isolation / permission / auth test suite (to be written under `tests/`).
3. Scaffold Flutter foundation + Next.js admin shell.
4. Wire CI (lint, typecheck, test, Flutter build) within GitHub Actions allowances.
5. Record results in `docs/phases/PHASE_1_REPORT.md`.
