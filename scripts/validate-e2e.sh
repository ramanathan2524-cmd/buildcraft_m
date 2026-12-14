#!/usr/bin/env bash
# HTTP end-to-end: spin up Postgres, migrate+seed, then run the booted-app e2e
# (real JWT via JWKS + RLS through the restricted runtime role). Requires Docker.
set -euo pipefail

IMG="${BC_PG_IMAGE:-supabase/postgres:15.8.1.060}"
CN="${BC_PG_CONTAINER:-bc_e2e_pg}"
PORT="${BC_PG_PORT:-55433}"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cleanup() { docker rm -f "$CN" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup

echo "== starting $IMG =="
docker run -d --name "$CN" -e POSTGRES_PASSWORD=postgres -p "${PORT}:5432" "$IMG" >/dev/null
# The supabase/postgres image restarts once during init; wait for the DB to log
# "ready to accept connections" TWICE, then require a stable query, so migrations
# do not run against the backend that is about to be terminated.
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

TEMPLATE="bc_e2e_tmpl"   # pristine migrated+seeded DB, cloned per test file
WORKDB="bc_e2e_work"      # the working DB each e2e file resets & runs against

psqlc() { docker exec -i "$CN" psql -v ON_ERROR_STOP=1 -U postgres -d "$TEMPLATE" "$@"; }

echo "== migrations + seed (into template $TEMPLATE) =="
docker exec "$CN" psql -v ON_ERROR_STOP=1 -U postgres -d postgres \
  -c "create database ${TEMPLATE} template template0;" >/dev/null
# Apply every migration in sorted (zero-padded ⇒ numeric) order, so new
# migrations are picked up automatically and the list can never drift.
for f in "$REPO"/supabase/migrations/*.sql; do psqlc < "$f" >/dev/null; done
psqlc < "$REPO/supabase/seed.sql" >/dev/null
docker exec "$CN" psql -v ON_ERROR_STOP=1 -U postgres -d postgres \
  -c "alter role buildcraft_runtime with login password 'testpw';" >/dev/null
# Forbid connections to the template so nothing (autovacuum, a stray client) is
# attached to it when a test file clones it — CREATE DATABASE ... TEMPLATE needs
# the source to have zero sessions. A template with allow_connections=false can
# still be used as a clone source.
docker exec "$CN" psql -v ON_ERROR_STOP=1 -U postgres -d postgres \
  -c "alter database ${TEMPLATE} with allow_connections false;" >/dev/null

echo "== running HTTP e2e (each file resets ${WORKDB} from ${TEMPLATE}, app connects AS buildcraft_runtime) =="
# The working DB is (re)created from the template by the e2e setup file before
# every test file, so the app always connects to a pristine, isolated database.
export DATABASE_URL="postgresql://buildcraft_runtime:testpw@127.0.0.1:${PORT}/${WORKDB}"
export E2E_RESET_ADMIN_URL="postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres"
export E2E_RESET_TEMPLATE="$TEMPLATE"
export E2E_RESET_TARGET="$WORKDB"
cd "$REPO"
pnpm --filter @buildcraft/api test:e2e

echo "== E2E DONE =="
