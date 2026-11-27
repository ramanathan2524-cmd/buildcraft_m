# Phase 3 Report — Architecture, Engineering & Document Management (in progress)

_Date: 2026-11-27 · Status: **In progress** — drawing register + RFIs delivered & verified._

## Delivered: Drawing register

- **Migration `0014_drawings`** — `drawings` (number unique per project,
  discipline, status, `current_revision_id`, version) and `drawing_revisions`
  (revision label unique per drawing, `media_asset_id`, status
  draft/submitted/approved/superseded, approver audit). Tenant-scoped forced RLS.
  Seed adds `drawing:create/read/approve`.
- **Register + revisions** — register a drawing (`drawing:create` + project
  membership; duplicate number → 409); add revisions, each optionally attaching a
  **verified file from the existing media pipeline** (reserve→finalize), validated
  to belong to the same project.
- **Approval + superseding** — approving a revision (`drawing:approve`) marks the
  previously approved revision **superseded**, sets it as the drawing's
  `current_revision_id`, and flips the drawing to `approved` — all atomically.
- **Admin web** — `/dashboard/drawings` register (create, revisions, approve,
  current/superseded badges).

## Tests actually executed

| Test | Result |
|------|--------|
| HTTP e2e `drawings.e2e.ts` (6) | ✅ PASS |
| HTTP e2e `rfis.e2e.ts` (5) | ✅ PASS |
| Full e2e suite (`scripts/validate-e2e.sh`) | ✅ 95 PASS |
| DB `tenant_isolation` + `permissions` (with `0014`) | ✅ PASS |
| API unit (vitest) + admin-web `next build` (18 routes) | ✅ PASS |

The drawing e2e proves: register + duplicate-number 409; client without
`drawing:read` blocked; revision file must belong to the project (400); engineer
cannot approve (403) while the owner can; approving B supersedes A and updates the
current revision; re-approving an approved revision → 409; cross-tenant isolation
(§15.17). It also exercises the media reserve→finalize pipeline end-to-end to
attach verified files.

## Delivered: RFIs

- **Migration `0015_rfis`** — `rfis` (auto-numbered per project, optional
  `drawing_id`, assignee/ball-in-court, status open/answered/closed, answer audit,
  version). Tenant-scoped forced RLS. Seed adds rfi:create/read/answer/update.
- **Lifecycle** — raise (`rfi:create` + membership) → answer (`rfi:answer`, only
  while open) → close/reopen (`rfi:update`); optimistic concurrency (`If-Match`).
- **Admin web** — `/dashboard/rfis` (raise, answer, close/reopen).

## Not yet (tracked in backlog)

Submittals, NCRs, change requests, transmittals, the calibrated drawing
viewer, design decisions/selections, e-sign, offline downloads, and BIM.
