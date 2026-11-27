# BuildCraft Tests

Tests are organized by type. **No test is claimed as passing unless it has
actually been run and its output recorded** (spec §23).

## Suites

| Dir | Scope | Status |
|-----|-------|--------|
| `db/` | SQL-level tenant isolation + effective-permissions (RLS) | `tenant_isolation.sql`, `permissions.sql` — **run & passing** on `supabase/postgres` |
| `apps/api/src/**/*.spec.ts` | NestJS unit tests (auth/tenant/permission guards, permissions service, error filter) | **run & passing** (13), `pnpm --filter @buildcraft/api test` |
| `apps/api/test/e2e/*.e2e.ts` | HTTP e2e: booted app + JWKS-verified JWT + RLS | **run & passing** (8), `bash scripts/validate-e2e.sh` |
| `offline/` | Flutter sync/conflict tests | ⬜ to be written |

## Mapping to the §15 known-vulnerability regression set

| § | Vulnerability | Covered by |
|---|---------------|-----------|
| 15.2 | Missing company context removes tenant restrictions | `db/tenant_isolation.sql` (missing-context denies) ✅ |
| 15.17 | Cross-tenant access via APIs/downloads/search/AI | `db/tenant_isolation.sql` (DB layer) ✅; API-layer ⬜ |
| 15.1, 15.3–15.18 | OTP/membership, client scoping, workers, etc. | ⬜ to be written as features land |

## Run the DB isolation test

```bash
# against a DB with migrations + seed applied (e.g. supabase local, or the
# throwaway container used in scripts/validate-db.sh)
psql -v ON_ERROR_STOP=1 "$MIGRATION_DATABASE_URL" -f tests/db/tenant_isolation.sql
```

Or run the fully self-contained check (spins up Postgres in Docker):

```bash
bash scripts/validate-db.sh
```
