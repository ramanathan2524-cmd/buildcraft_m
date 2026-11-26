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
for _ in $(seq 1 90); do
  docker exec "$CN" pg_isready -U postgres >/dev/null 2>&1 && break
  sleep 1
done
echo "postgres ready"

psqlc() { docker exec -i "$CN" psql -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }

echo "== migrations =="
for f in 0001_core 0002_platform 0003_rls; do
  echo "--- $f ---"; psqlc < "$REPO/supabase/migrations/$f.sql" >/dev/null
done

echo "== seed =="
psqlc < "$REPO/supabase/seed.sql" >/dev/null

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
