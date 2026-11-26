# Phase 0 Report — Discovery, Architecture & Security Audit

_Date: 2026-11-27 · Status: **Complete** (with documented blockers)._

## 1. Existing repository audit

**Finding (verified):** The working directory (`/Users/ram`) contained **no
existing BuildCraft website, backend, or Expo mobile application** at the time of
this phase. No prior repository, database schema, APIs, or AI implementation were
present to inspect.

**Consequence (per spec §4 & §25):** Because the existing repository is
unavailable, this limitation is documented and the new architecture is built
independently. There is therefore:

- No Expo app to archive (nothing to preserve).
- No legacy business logic to reuse or audit for the authentication/
  authorization/data-isolation vulnerabilities in spec §15 — instead those
  vulnerability classes are carried forward as **mandatory regression tests** for
  the new build (see [SECURITY.md §9](../security/SECURITY.md)).
- No migration of live data required; a clean greenfield build.

> If a prior repository is later provided, re-run this audit: inventory features/
> APIs/tables/deps, classify reusable vs. not, run the auth/authz/isolation
> audit, and produce a migration plan with validation + rollback before reuse.

## 2. What was produced this phase

| Artifact | Location |
|----------|----------|
| System architecture + component diagram | [ARCHITECTURE.md](../architecture/ARCHITECTURE.md) |
| ADR-0001 (stack + free-tier strategy) | [ADR-0001-stack.md](../architecture/ADR-0001-stack.md) |
| Data model + ERD (textual) | [data-model.md](../architecture/data-model.md) |
| Threat model (STRIDE + abuse cases) | [threat-model.md](../security/threat-model.md) |
| Security architecture (normative) | [SECURITY.md](../security/SECURITY.md) |
| Role & permission matrix | [role-permission-matrix.md](../security/role-permission-matrix.md) |
| Phased backlog | [BACKLOG.md](BACKLOG.md) |
| Monorepo scaffold | repo root (spec §6 layout) |
| Runnable DB schema + RLS + seed | `supabase/` |
| API skeleton (auth + tenant context) | `apps/api` |
| Design tokens | `packages/design-tokens` |

## 3. Functional module map

Lead/CRM → Design & drawings → Estimation/BOQ/tender → Procurement/inventory →
Construction execution (attendance, tasks, photos, daily reports, progress,
issues, inspections, safety) → Planning/scheduling → Finance/billing →
Communication → Client experience → Handover → Facility/warranty → AI &
analytics → SaaS platform. Mapped to phases in [BACKLOG.md](BACKLOG.md).

## 4. Database strategy

Supabase Postgres as the authoritative transactional store. One migration
history under `supabase/migrations/` (incl. RLS policies + extensions). Restricted
runtime role (`buildcraft_runtime`) for requests; separate privileged connection
for migrations. Supavisor pooling with per-transaction tenant context. PostGIS +
pgvector enabled. Decimal money. UUID PKs. UTC timestamps. See
[data-model.md](../architecture/data-model.md).

## 5. Testing strategy (summary)

Flutter unit/widget/golden/integration; backend unit/db-integration/contract/
e2e; **permission-matrix + multi-tenant-isolation tests (mandatory)**; offline
sync; concurrency; file security; decimal financial; AI eval + prompt-injection;
performance; accessibility. Two seeded isolated orgs; cross-tenant access must
fail across APIs, downloads, notifications, search, and AI. Demo creds never in
production. See [BACKLOG.md](BACKLOG.md) and `tests/`.

## 6. Free-tier limitations register

| Area | Free-tier limit (verify current docs) | Our handling |
|------|----------------------------------------|--------------|
| Vercel Hobby | Non-commercial only | Commercial release gated to Phase 9 + plan upgrade |
| Vercel Functions | Body/exec/time limits | No large-binary proxy; split long AI/OCR/exports into resumable batches / local worker |
| Vercel Cron (Hobby) | Coarse, no guaranteed sub-daily/exact | Idempotent jobs; integrity not dependent on exact firing |
| Supabase DB | Capacity + connection limits | App-side limits; Supavisor pooling; quota monitoring |
| Supabase Storage/egress | Quota | Thumbnails/compression; client-direct upload; monitor egress |
| Supabase Realtime | Connection quota | Minimal payloads; private channels; backpressure |
| Auth SMS/email | Rate + provider restrictions | Local mailpit + test numbers; validate SMS/DLT before enabling |
| AI providers | No unlimited free API | AI disabled by default; per-org budgets; approval before enabling |
| CI (Actions) | Minute allowances | Lean pipelines; cache; no runaway builds |

**Rule:** require explicit approval before enabling any billable service. Never
silently activate paid services.

## 7. Verified findings vs. assumptions

- **Verified:** no pre-existing repo; Node 24.11.1 + pnpm 10.24.0 available;
  monorepo + docs + migrations + API skeleton written to disk.
- **Assumptions / unverified (blockers):**
  - Migrations/seed **not yet applied** against a running Supabase (no Docker/
    Supabase started in this environment). Must run `supabase db reset`.
  - No Vercel/Supabase cloud project provisioned; no deployment performed.
  - No external credentials provided (AI, SMS, FCM, maps) → those integrations
    remain disabled/gated.
  - Prisma + transaction-pooling compatibility to be verified empirically.

## 8. Exact local setup steps

```bash
# 0. prerequisites: Node 24, pnpm 10, Docker, Supabase CLI, (Flutter for mobile)
cd /Users/ram/buildcraft
pnpm install
cp .env.example .env         # fill LOCAL values (never commit)

# 1. local Supabase (Postgres + Auth + Storage + Realtime)
supabase start               # prints local URL + keys → put in .env
supabase db reset            # applies supabase/migrations/* + supabase/seed.sql

# 2. run the API
pnpm --filter @buildcraft/api dev   # serves /api/v1, /api/v1/health

# 3. (later) admin web / flutter
# pnpm --filter @buildcraft/admin-web dev
# cd apps/mobile && flutter run
```

## 9. Deployment steps (gated — do not enable billing)

1. Create a Supabase project (free) → set hosted env vars; run migrations via the
   separate `MIGRATION_DATABASE_URL`.
2. Vercel project 1 → `apps/admin-web` (Next.js).
3. Vercel project 2 → `apps/api` (NestJS via supported integration); verify root,
   build command, dependency tracing, and routing with a real preview.
4. Set env vars per environment; set `CRON_SECRET`; configure protected cron.
5. Run smoke tests. Keep synthetic data only; never attach previews to a live
   customer DB.

## 10. Next-phase prerequisites (Phase 1)

- Start local Supabase and confirm migrations/seed apply.
- Author the tenant-isolation / permission / auth test suites.
- Scaffold Flutter foundation + Next.js admin shell.
- Wire CI. Record results in `PHASE_1_REPORT.md` before declaring Phase 1 done.
