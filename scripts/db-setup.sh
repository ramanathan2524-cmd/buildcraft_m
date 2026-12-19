#!/usr/bin/env bash
# =============================================================================
# BuildCraft — one-command database setup.
#
# Applies every migration + the seed to a fresh Postgres database (local OR a
# Supabase project), then creates the restricted runtime login the app connects
# as. Safe to point at any Postgres via a connection string.
#
# USAGE
#   DATABASE_URL="postgresql://postgres:<pwd>@<host>:5432/postgres" \
#   RUNTIME_PASSWORD="<a-strong-password>" \
#   scripts/db-setup.sh
#
#   # or pass the admin URL as the first argument:
#   scripts/db-setup.sh "postgresql://postgres:<pwd>@db.<ref>.supabase.co:5432/postgres"
#
# WHAT IT DOES
#   1. Applies supabase/migrations/*.sql in order (0001 → latest)
#   2. Applies supabase/seed.sql (permission catalog, system roles, demo orgs)
#   3. Enables the `buildcraft_runtime` login role + grants (RLS still applies)
#   4. Prints the runtime connection string to put in the API's env
#
# REQUIREMENTS: psql on PATH. Run against a FRESH database (migrations are not
# idempotent — they CREATE objects).
# =============================================================================
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ADMIN_URL="${1:-${DATABASE_URL:-}}"
RUNTIME_PASSWORD="${RUNTIME_PASSWORD:-}"

red()   { printf '\033[31m%s\033[0m\n' "$*"; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }
bold()  { printf '\033[1m%s\033[0m\n' "$*"; }

if ! command -v psql >/dev/null 2>&1; then
  red "psql is not installed. Install the PostgreSQL client first:"
  echo "  macOS:  brew install libpq && brew link --force libpq"
  echo "  Ubuntu: sudo apt-get install -y postgresql-client"
  exit 1
fi

if [ -z "$ADMIN_URL" ]; then
  red "No database URL given."
  echo "Set DATABASE_URL (admin/superuser connection string), or pass it as arg 1."
  echo 'Example: scripts/db-setup.sh "postgresql://postgres:PWD@db.REF.supabase.co:5432/postgres"'
  exit 1
fi

if [ -z "$RUNTIME_PASSWORD" ]; then
  # Generate one if not supplied, so the runtime role always gets a login.
  RUNTIME_PASSWORD="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32 || true)"
  [ -n "$RUNTIME_PASSWORD" ] || RUNTIME_PASSWORD="change_me_$(date +%s)"
  GENERATED_PW=1
fi

psql_admin() { psql "$ADMIN_URL" -v ON_ERROR_STOP=1 "$@"; }

bold "== 1/4  checking connection =="
psql_admin -c 'select version();' >/dev/null
green "connected ✓"

bold "== 2/4  applying migrations =="
count=0
for f in "$REPO"/supabase/migrations/*.sql; do
  printf '  %s\n' "$(basename "$f")"
  psql_admin -f "$f" >/dev/null
  count=$((count + 1))
done
green "$count migrations applied ✓"

bold "== 3/4  seeding (permission catalog, system roles, demo orgs) =="
psql_admin -f "$REPO/supabase/seed.sql" >/dev/null
green "seed applied ✓"

bold "== 4/4  enabling the restricted runtime login =="
# The runtime role is created NOLOGIN by 0003_rls.sql; give it a password so the
# app can connect as it. RLS + the table grants still constrain every query.
psql_admin -c "alter role buildcraft_runtime with login password '${RUNTIME_PASSWORD}';" >/dev/null
green "runtime role ready ✓"

# Build the runtime connection string from the admin URL (same host/db, new user).
# Supabase's Session/Transaction pooler (Supavisor) uses a "dbuser.projectref"
# username — e.g. postgres.abcdefgh — to route to the right project. When the
# admin URL is a pooler URL we must keep that ".projectref" suffix on the runtime
# user too (buildcraft_runtime.abcdefgh), or the pooler can't route the login.
ADMIN_USER="$(printf '%s' "$ADMIN_URL" | sed -E 's#^[a-zA-Z]+://([^:@/]*).*#\1#')"
case "$ADMIN_USER" in
  *.*) TENANT_SUFFIX=".${ADMIN_USER#*.}" ;;   # pooler: carry the project ref over
  *)   TENANT_SUFFIX="" ;;                     # direct connection: no suffix
esac
RUNTIME_URL="$(printf '%s' "$ADMIN_URL" | sed -E "s#://[^@/]*@#://buildcraft_runtime${TENANT_SUFFIX}:${RUNTIME_PASSWORD}@#")"

echo
green "========================  DATABASE READY  ========================"
echo "Migrations + seed applied and the restricted runtime login is enabled."
echo
bold  "Put this in the API's environment (DATABASE_URL):"
echo  "  $RUNTIME_URL"
echo
if [ "${GENERATED_PW:-0}" = "1" ]; then
  bold "Generated runtime password (save it somewhere safe):"
  echo "  $RUNTIME_PASSWORD"
  echo
fi
echo "IMPORTANT: the app must connect as buildcraft_runtime (NOT the postgres"
echo "superuser) — RLS and tenant isolation only apply to the restricted role."
green "=================================================================="
