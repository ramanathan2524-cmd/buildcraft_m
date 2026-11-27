# Phase 2 Report — Core Site Operations (in progress)

_Date: 2026-11-27 · Status: **In progress** — first slice (attendance) delivered
and verified; remaining Phase 2 modules not started._

## Delivered: Attendance

- **Migration `0005_attendance`** — `attendance` table (check-in/out, geo points,
  within-geofence flag, no-GPS exception fields, source/correction, version),
  RLS (tenant-scoped, forced), a partial unique index enforcing **one open
  check-in per user per project**, and grants to the runtime role.
- **GPS + geofencing** — check-in optionally carries `lat/lng`; the server stores
  the point as PostGIS `geography` and computes `within_geofence` via
  `ST_Covers(site.geofence, point)` (null when no geo/fence).
- **No-GPS exception workflow** — `gpsException` requires an `exceptionReason`;
  the record is kept with `within_geofence = null` (honest "unknown"), so field
  staff are never blocked by missing GPS.
- **Own vs crew access** — workers self check-in/out and read their own records
  (`attendance:create`); crew/org visibility requires `attendance:administer`.
  Location is captured only at events — no continuous tracking.
- **Admin web** — `/dashboard/attendance` crew view (in/outside-geofence badges).

## Delivered: Tasks

- **Migration `0006_task_details`** — `task_checklist_items` (tasks table is in
  `0001`), tenant-scoped forced RLS.
- **CRUD + detail** — create/list(project)/assigned-to-me/detail(+checklist)/update.
- **Offline-idempotent create** — an `Idempotency-Key` header is recorded in
  `sync_operations` (unique per user); a retried create returns the same task
  instead of duplicating it.
- **Optimistic concurrency** — `PATCH` requires `If-Match: <version>`; a stale
  version returns **409** (no silent overwrite).
- **Server-validated status transitions** — explicit state machine; invalid moves
  (e.g. `open → verified`) return **400**.
- **Assignment** — assignee must be a project member; reassigning requires
  `task:assign` (a plain `task:update` holder cannot reassign).
- **Admin web** — `/dashboard/tasks` (project picker, create, status changes
  carrying the version).

## Tests actually executed

| Test | Result |
|------|--------|
| HTTP e2e `attendance.e2e.ts` (7) + `tasks.e2e.ts` (10) | ✅ PASS |
| Full e2e suite (`scripts/validate-e2e.sh`) | ✅ 29 PASS |
| DB `tenant_isolation.sql` + `permissions.sql` (with `0005`) | ✅ PASS |
| API unit (vitest) | ✅ 13 PASS |
| `tsc --noEmit`; admin-web `next build` | ✅ PASS |

Attendance e2e proves: client without `attendance:create` is blocked (§15.5);
check-in inside the geofence records `within=true`, outside records `false`;
duplicate open check-in → 409; check-out closes it; no-GPS requires a reason and
records `within=null`; check-out with no open record → 404; an admin sees the
org's records while **another tenant sees none** (§15.17); a worker cannot list
org attendance (§15.5).

## Notable fix found by tests

`@IsUUID()` (strict RFC-4122) rejected valid PostgreSQL UUIDs that aren't v1–5
(our synthetic seed ids). Replaced with a shared UUID-**shape** validator
(`common/validation/is-uuid.ts`) that matches what Postgres accepts; real
`gen_random_uuid()` v4 ids still pass.

## Known limitations / next

Shifts, breaks, overtime, timesheets, leave, and manual attendance corrections are
not yet built; selfie evidence is a field reference only until media upload
(Phase 2 photos) lands. No cloud deploy. **Not production-ready.**
