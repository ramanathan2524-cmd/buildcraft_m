#!/usr/bin/env bash
# ============================================================================
# Apply all BuildCraft migrations + seed + demo auth identities to a target
# Postgres, so the demo accounts can sign in. Works against a HOSTED Supabase
# project or any psql-reachable database.
#
# Point DATABASE_URL at a PRIVILEGED connection (the `postgres` role) — NOT the
# restricted buildcraft_runtime role, and NOT the pgbouncer (6543) pooler, which
# can choke on multi-statement migration files. Use the direct 5432 connection.
#
#   Hosted Supabase (Project settings → Database → Connection string → URI):
#     DATABASE_URL='postgresql://postgres:<pw>@db.<ref>.supabase.co:5432/postgres' \
#       ./scripts/demo-migrate.sh
#
#   Local Supabase (CLI): prefer `supabase db reset` (it runs the migrations and
#   both seed files via config.toml). This script also works locally:
#     DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:54322/postgres' \
#       ./scripts/demo-migrate.sh
#
# Requires: psql on PATH. Idempotent-ish: the seeds use ON CONFLICT, but the
# migrations are plain CREATEs — run this against a FRESH database.
# ============================================================================
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
: "${DATABASE_URL:?set DATABASE_URL to a privileged (postgres-role) connection string}"

run() { psql -v ON_ERROR_STOP=1 -X -q "$DATABASE_URL" "$@"; }

echo "== BuildCraft: applying $(ls "$REPO"/supabase/migrations/*.sql | wc -l | tr -d ' ') migrations =="
for f in "$REPO"/supabase/migrations/*.sql; do
  echo "--- $(basename "$f") ---"
  run -f "$f" >/dev/null
done

echo "== seed (organizations, users, roles, sample data) =="
run -f "$REPO/supabase/seed.sql" >/dev/null

echo "== demo auth identities (enables sign-in) =="
run -f "$REPO/supabase/seed_auth.sql"

echo
echo "== DONE =="
echo "Demo accounts (password: demo123456):"
echo "  owner@acme.test · engineer@acme.test · client@acme.test · worker@acme.test · owner@globex.test"
