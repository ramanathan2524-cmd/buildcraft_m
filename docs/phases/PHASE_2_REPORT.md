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

## Delivered: Site media (photos/videos/documents)

- **Migration `0007_media`** — `media_assets` (private bucket+path, kind,
  content-type, reserved/observed size, checksum, geo, status, scan_status),
  tenant-scoped forced RLS.
- **Two-stage upload** — `POST /media/reserve` validates kind/content-type/size,
  creates a private object record and returns a **short-lived signed upload URL**
  (bytes go client→storage directly, never through the API). `POST /media/:id/
  finalize` checks existence, size, content-type and checksum, then applies scan
  gating.
- **Scan gating / quarantine** — with no scanner configured the asset stays
  `uploaded` (gated, invisible to others) rather than claiming a clean scan;
  rejected uploads (size/type/checksum mismatch) are quarantined; only `verified`
  assets are listable and downloadable.
- **Downloads** — short-lived signed URLs, verified-only; **never public** (§15.11).
- **Storage port** — `StoragePort` interface with a production Supabase adapter;
  the e2e drives an in-memory double so the full flow is verified without a live
  storage backend (that one boundary is the only unexercised integration).
- **Admin web** — `/dashboard/media` gallery (verified media, signed open).

## Delivered: Issues / snags

- **Migration `0008_issues`** — `issues` (raised_by/assignee, severity, status,
  optional `media_asset_id` photo link, geo, corrective_action, resolved/verified
  audit fields, version), tenant-scoped forced RLS. Seed adds issue permissions.
- **Lifecycle state machine** — `open → in_progress → resolved → verified →
  closed`, with reopen paths; invalid transitions return **400**.
- **Guards in the flow** — raising requires project membership + `issue:create`;
  resolving requires a **corrective action**; verifying requires **`issue:verify`**
  (a plain `issue:update` holder cannot verify); reassigning validates project
  membership. Optimistic concurrency via `If-Match`; offline-idempotent create.
- **Admin web** — `/dashboard/issues` board (raise with severity, lifecycle moves).

## Delivered: Safety

- **Migration `0009_safety`** — `safety_incidents` (type incident/near_miss/hazard,
  severity, status lifecycle, photo link, geo, corrective_action, closed audit) and
  `emergency_contacts`; tenant-scoped forced RLS. Seed adds safety permissions, a
  **Worker** user (Acme), and a seeded emergency contact.
- **§15.8 — anyone on site can report** — reporting needs only `safety:create` +
  project membership; the seeded Worker (minimal perms) reports incidents and
  near-misses. Investigation/closing needs `safety:manage` (the Worker is refused).
- **Lifecycle** — `reported → investigating → actioned → closed` (+ reopen);
  closing requires a corrective action; invalid transitions → 400; `If-Match`
  concurrency.
- **Emergency contacts** — readable by **any active member** (no permission gate),
  so safety info is always reachable; adding them needs `safety:manage`.
- **Admin web** — `/dashboard/safety` (emergency-contact banner, report, manage).

## Delivered: Inspections

- **Migration `0010_inspections`** — `inspection_templates` + `_template_items`
  (configurable checklists), `inspections` (status lifecycle, inspector,
  signature/sign-off, `parent_inspection_id` for reinspection, version) and
  `inspection_items` (pass/fail/na/pending, comment, evidence); tenant-scoped
  forced RLS. Seed adds inspection permissions.
- **Flow** — create a template (`inspection:approve`); instantiate an inspection
  from it (`inspection:create` + membership) which copies the items; respond
  pass/fail/NA with comments/evidence (`inspection:update`); **submit** only when
  all items are answered; **signed approval** to passed/failed (`inspection:approve`,
  signature required); **reinspect** a failed inspection → a linked follow-up draft.
- Optimistic concurrency (`If-Match`) on submit/approve; audited.
- **Admin web** — `/dashboard/inspections` (template builder, run, respond, submit,
  sign-off).

## Delivered: Daily reports

- **Migration `0011_daily_reports`** — `daily_reports` (one per project per day via
  a unique index; status draft/submitted; summary, weather, `metrics` jsonb;
  prepared/submitted audit; version); tenant-scoped forced RLS. Seed adds
  report:read/create/submit permissions.
- **Consolidation** — `generate` computes a metrics snapshot from the day's
  attendance, completed tasks, issues, safety incidents, inspections and media for
  the project+date. Re-generating a draft refreshes the snapshot; a **submitted
  report is never silently overwritten**.
- **Review/submit** — the draft is editable (`report:create`, `If-Match`); a
  supervisor submits (`report:submit`); submitted reports are locked.
- **Admin web** — `/dashboard/reports` (generate, metrics tiles, edit, submit).

## Delivered: Unified approval engine (spec §17)

- **No new migration** — activates the `0002` tables (`workflows`,
  `approval_requests`, `approval_steps`, `approval_events`) already under RLS.
  Seed adds workflow:manage / approval:create / approval:read.
- **Configurable workflows** — a workflow definition is a list of steps, each with
  a role- or user-based approver and an optional amount threshold. Opening a
  request instantiates only the steps whose threshold the amount meets (sequential).
- **Maker-checker / no self-approval** — the requester can never act on their own
  request, even if they hold the approver role (regression-tested).
- **Act** — approve advances to the next step or finalizes `approved`; reject →
  `rejected`; revise → `revision`; every transition writes an `approval_events` row.
- **Inbox** — requests whose current pending step the caller approves (excluding
  their own).
- **Admin web** — `/dashboard/approvals` inbox with approve/reject/revise.

This engine is the reuse point for procurement, finance, change-orders and leave
in Phases 4–5.

## Delivered: Notifications

- **Migration `0012_notifications`** — tightens notification RLS to **owner-only**
  (the `0003` policies were org-wide); INSERT stays org-scoped so a service can
  create a notification for another user in the same transaction.
- **In-transaction emit** — `NotificationsService.emit`/`emitToApprover` take the
  caller's open `PoolClient`, so notifications are written **atomically with the
  business event** (spec §16). Wired into the approval engine: the next approver is
  notified when a request is raised/advances; the requester is notified on decision.
- **Feed** — per-user list, unread count, mark one / mark all; own-only via RLS.
- **Device tokens** (§15.9) — register (idempotent upsert, un-revokes) and revoke.
- **Admin web** — `/dashboard/notifications` feed + header unread badge.

## Delivered: Chat

- **Migration `0013_chat`** — `chat_channels`, `channel_members` (with
  `last_read_at` read receipts), `messages`; **membership-gated at the database**:
  a `SECURITY DEFINER` helper (`app_is_channel_member`, owner has BYPASSRLS) lets
  the policies check membership without recursion, so you can only read/post in a
  channel you belong to.
- **API** — create channel (+members), add member, list my channels with unread
  counts, list/post messages, mark-read; **mentions emit notifications** in the
  same transaction. Live fan-out is Supabase Realtime (hosted) — this layer is the
  authoritative persistence + authorization.
- **Admin web** — `/dashboard/chat` (channel list + unread, messages, compose).

## Tests actually executed

| Test | Result |
|------|--------|
| HTTP e2e attendance (7) + tasks (10) + media (8) + issues (7) + safety (8) + inspections (8) + daily reports (5) + approvals (6) + notifications (7) + chat (7) | ✅ PASS |
| Full e2e suite (`scripts/validate-e2e.sh`) | ✅ 84 PASS |

## Phase 2 status

All core Phase 2 modules are implemented and e2e-verified: project management (via
projects), attendance, tasks, site media, issues, inspections, daily reports,
safety, communication (chat), notifications, and the unified approvals inbox.
Remaining Phase 2 polish (shifts/overtime, before/after media, voice notes, push
delivery via FCM/APNs) is tracked in the backlog.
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
