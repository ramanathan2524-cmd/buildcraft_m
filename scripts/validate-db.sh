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
for f in 0001_core 0002_platform 0003_rls 0004_invitations 0005_attendance 0006_task_details 0007_media 0008_issues 0009_safety 0010_inspections 0011_daily_reports 0012_notifications 0013_chat 0014_drawings 0015_rfis 0016_procurement 0017_inventory 0018_finance 0019_billing 0020_contracts 0021_ra_bills 0022_receipts 0023_estimates 0024_tax 0025_ra_bill_tax 0026_contractor_bills 0027_contractor_bill_payments 0028_planning 0029_submittals 0030_ncrs 0031_transmittals 0032_equipment 0033_rfqs 0034_invoice_reconciliation 0035_assets 0036_maintenance 0037_handover 0038_notification_dedupe 0039_project_scope 0040_scheduled_jobs 0041_client_scope_field 0042_handover_share 0043_meetings; do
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
