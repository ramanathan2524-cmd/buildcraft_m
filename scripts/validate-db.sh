#!/usr/bin/env bash
# Self-contained DB validation: spins up supabase/postgres in Docker, applies all
# migrations + seed, and runs the tenant-isolation regression test. Requires Docker.
set -euo pipefail

IMG="${BC_PG_IMAGE:-supabase/postgres:15.8.1.060}"
CN="${BC_PG_CONTAINER:-bc_validate_pg}"
PORT="${BC_PG_PORT:-55432}"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cleanup() { docker rm -f "$CN" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup

echo "== starting $IMG =="
docker run -d --name "$CN" -e POSTGRES_PASSWORD=postgres -p "${PORT}:5432" "$IMG" >/dev/null
# The supabase/postgres image restarts once during init; wait for two readiness
# log lines + a stable query before applying migrations.
for _ in $(seq 1 120); do
  [ "$(docker logs "$CN" 2>&1 | grep -c 'database system is ready to accept connections')" -ge 2 ] && break
  sleep 1
done
for _ in $(seq 1 30); do
  docker exec "$CN" psql -U postgres -d postgres -c 'select 1' >/dev/null 2>&1 && break
  sleep 1
done
sleep 2
echo "postgres ready"

psqlc() { docker exec -i "$CN" psql -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }

echo "== migrations =="
# Apply every migration in sorted (zero-padded ⇒ numeric) order, so new
# migrations are picked up automatically and the list can never drift.
for f in "$REPO"/supabase/migrations/*.sql; do
  echo "--- $(basename "$f") ---"; psqlc < "$f" >/dev/null
done

echo "== seed =="
psqlc < "$REPO/supabase/seed.sql" >/dev/null

echo "== public Data API roles locked out =="
psqlc < "$REPO/tests/db/data_api_lockdown.sql"

echo "== enable runtime-role login for the test =="
psqlc -c "alter role buildcraft_runtime with login password 'testpw';" >/dev/null

runtime_psql() {
  docker exec -i -e PGPASSWORD=testpw "$CN" \
    psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -U buildcraft_runtime -d postgres "$@"
}

echo "== tenant isolation test (connected AS buildcraft_runtime) =="
runtime_psql < "$REPO/tests/db/tenant_isolation.sql"

echo "== effective-permissions test (connected AS buildcraft_runtime) =="
runtime_psql < "$REPO/tests/db/permissions.sql"

echo "== DONE: database + RLS validated =="
