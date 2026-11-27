# BuildCraft Tests

Tests are organized by type. **No test is claimed as passing unless it has
actually been run and its output recorded** (spec §23).

## Suites

| Dir | Scope | Status |
|-----|-------|--------|
| `db/` | SQL-level tenant isolation + effective-permissions (RLS) | `tenant_isolation.sql`, `permissions.sql` — **run & passing** on `supabase/postgres` |
| `apps/api/src/**/*.spec.ts` | NestJS unit tests (auth/tenant/permission guards, permissions service, error filter) | **run & passing** (13), `pnpm --filter @buildcraft/api test` |
| `apps/api/test/e2e/*.e2e.ts` | HTTP e2e: booted app + JWKS JWT + RLS (auth, tenancy, permissions, §15.1 onboarding, §15.4/15.5 attendance, tasks, §15.11 media, issues, §15.8 safety, inspections, daily reports, §17 approvals, §15.9 notifications, chat membership, drawing register, RFIs, procurement MR + PO/GRN/stock-ledger) | **run & passing** (105), `bash scripts/validate-e2e.sh` |
| `offline/` | Flutter sync/conflict tests | ⬜ to be written |

## Mapping to the §15 known-vulnerability regression set

| § | Vulnerability | Covered by |
|---|---------------|-----------|
| 15.1 | Login without a valid membership grants no access | `onboarding.e2e.ts` (no-membership user has no access; gains it only via a real invite) ✅ |
| 15.2 | Missing company context removes tenant restrictions | `db/tenant_isolation.sql` + `auth-flow.e2e.ts` (non-member org → 403) ✅ |
| 15.5/15.6 | Site-engineer privileges / UI↔backend parity | `db/permissions.sql` + `auth-flow.e2e.ts`/`onboarding.e2e.ts` (read yes, create 403) ✅ |
| 15.17 | Cross-tenant access via APIs/downloads/search/AI | `db/tenant_isolation.sql` + `auth-flow.e2e.ts` (API layer) ✅; files/search/AI ⬜ |
| 15.4 | Workers access their own attendance/assigned projects | `attendance.e2e.ts` (self check-in/out + /me; client without attendance:create blocked) ✅ |
| 15.8 | Workers & contractors can report safety incidents | `safety.e2e.ts` (worker with minimal perms reports incident/near-miss; emergency contacts reachable by all members) ✅ |
| 15.9 | Device tokens stored, rotated, removed securely | `notifications.e2e.ts` (register upsert / revoke; notifications own-only RLS) ✅ |
| 15.11 | Uploaded files never public by default | `media.e2e.ts` + design: private bucket, signed URLs only, verified-only download, gated/quarantined otherwise ✅ |
| 15.13 | Actual files uploaded, not just metadata | `media.e2e.ts` (finalize fails when the object was never uploaded) ✅ |
| 15.3, 15.7–15.16, 15.18 | client scoping, contractors, sync, etc. | ⬜ to be written as features land |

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
