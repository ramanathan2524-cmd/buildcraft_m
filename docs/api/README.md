# BuildCraft API

- Base path: `/api/v1`
- Transport: HTTPS; JSON.
- Auth: `Authorization: Bearer <Supabase access token>` on all non-public routes.
- Tenant: `X-Org-Id: <org uuid>` required on tenant-scoped routes; membership is
  verified server-side (a claim alone never grants access).
- Idempotency: `Idempotency-Key` header honored on mutating routes.
- OpenAPI: generated from NestJS decorators → `packages/api-contracts` →
  Dart/TypeScript clients.

## Conventions

- Errors: RFC-7807-style problem+json `{ type, title, status, detail, errors[] }`.
- Pagination: cursor-based `?cursor=&limit=` (max 100).
- Concurrency: send `If-Match: <version>`; `409` on version conflict.
- Rate limits: `429` with `Retry-After`.

## Endpoints implemented so far (Phase 1 skeleton)

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| GET | `/api/v1/health` | none | Liveness; no secrets, no DB writes |
| GET | `/api/v1/health/ready` | none | Readiness (DB reachable) |
| GET | `/api/v1/organizations` | bearer | Orgs the caller is an active member of |
| GET | `/api/v1/organizations/active` | bearer + `X-Org-Id` | The active organization |
| GET | `/api/v1/projects` | bearer + `X-Org-Id` + `project:read` | Projects in the active org |
| POST | `/api/v1/projects` | bearer + `X-Org-Id` + `project:create` | Create a project (audited) |
| GET | `/api/v1/invitations` | bearer + `X-Org-Id` + `membership:administer` | Invitations in the active org |
| POST | `/api/v1/invitations` | bearer + `X-Org-Id` + `membership:administer` | Invite by email + role (returns token) |
| DELETE | `/api/v1/invitations/:id` | bearer + `X-Org-Id` + `membership:administer` | Revoke a pending invitation |
| GET | `/api/v1/onboarding` | bearer (no org) | Memberships + pending invites for the caller's email |
| POST | `/api/v1/onboarding/accept` | bearer (no org) | Accept an invitation by token (bound to verified email) |
| POST | `/api/v1/attendance/check-in` | bearer + `X-Org-Id` + `attendance:create` | Self check-in (GPS + geofence; or no-GPS exception) |
| POST | `/api/v1/attendance/check-out` | bearer + `X-Org-Id` + `attendance:create` | Self check-out of the open record |
| GET | `/api/v1/attendance/me` | bearer + `X-Org-Id` + `attendance:create` | The caller's own attendance |
| GET | `/api/v1/attendance` | bearer + `X-Org-Id` + `attendance:administer` | Org/crew attendance |
| GET | `/api/v1/tasks/me` | bearer + `X-Org-Id` + `task:read` | Tasks assigned to the caller |
| GET | `/api/v1/tasks?projectId=` | bearer + `X-Org-Id` + `task:read` | Project tasks (member or `task:assign`) |
| POST | `/api/v1/tasks` | bearer + `X-Org-Id` + `task:create` | Create a task (`Idempotency-Key` honored) |
| GET | `/api/v1/tasks/:id` | bearer + `X-Org-Id` + `task:read` | Task detail + checklist |
| PATCH | `/api/v1/tasks/:id` | bearer + `X-Org-Id` + `task:update` | Update (requires `If-Match: <version>`; reassign needs `task:assign`) |
| POST | `/api/v1/tasks/:id/checklist` | bearer + `X-Org-Id` + `task:update` | Add a checklist item |
| PATCH | `/api/v1/tasks/:id/checklist/:itemId` | bearer + `X-Org-Id` + `task:update` | Toggle a checklist item |
| POST | `/api/v1/media/reserve` | bearer + `X-Org-Id` + `media:create` | Reserve an object; returns a signed upload URL |
| POST | `/api/v1/media/:id/finalize` | bearer + `X-Org-Id` + `media:create` | Verify upload (size/type/checksum/scan); gate until clean |
| GET | `/api/v1/media?projectId=` | bearer + `X-Org-Id` + `media:read` | Verified media for a project |
| GET | `/api/v1/media/mine` | bearer + `X-Org-Id` + `media:read` | Caller's own uploads (incl. gated) |
| GET | `/api/v1/media/:id/download` | bearer + `X-Org-Id` + `media:read` | Short-lived signed download (verified only) |
| GET | `/api/v1/issues/me` | bearer + `X-Org-Id` + `issue:read` | Issues assigned to the caller |
| GET | `/api/v1/issues?projectId=` | bearer + `X-Org-Id` + `issue:read` | Project issues/snags |
| POST | `/api/v1/issues` | bearer + `X-Org-Id` + `issue:create` | Raise an issue (member; `Idempotency-Key` honored; photo + location) |
| GET | `/api/v1/issues/:id` | bearer + `X-Org-Id` + `issue:read` | Issue detail |
| PATCH | `/api/v1/issues/:id` | bearer + `X-Org-Id` + `issue:update` | Update/assign/resolve (`If-Match`; resolve needs corrective action; verify needs `issue:verify`) |
| POST | `/api/v1/safety/incidents` | bearer + `X-Org-Id` + `safety:create` | Report incident/near-miss/hazard (any site member; `Idempotency-Key`) |
| GET | `/api/v1/safety/incidents?projectId=` | bearer + `X-Org-Id` + `safety:read` | Project safety incidents |
| PATCH | `/api/v1/safety/incidents/:id` | bearer + `X-Org-Id` + `safety:manage` | Investigate/close (`If-Match`; close needs corrective action) |
| GET | `/api/v1/safety/emergency-contacts?projectId=` | bearer + `X-Org-Id` (any member) | Emergency contacts — always reachable |
| POST | `/api/v1/safety/emergency-contacts` | bearer + `X-Org-Id` + `safety:manage` | Add an emergency contact |
| GET | `/api/v1/inspections/templates` | bearer + `X-Org-Id` + `inspection:read` | Checklist templates |
| POST | `/api/v1/inspections/templates` | bearer + `X-Org-Id` + `inspection:approve` | Create a checklist template |
| GET | `/api/v1/inspections?projectId=` | bearer + `X-Org-Id` + `inspection:read` | Project inspections |
| POST | `/api/v1/inspections` | bearer + `X-Org-Id` + `inspection:create` | Create an inspection from a template |
| GET | `/api/v1/inspections/:id` | bearer + `X-Org-Id` + `inspection:read` | Inspection detail + items |
| PATCH | `/api/v1/inspections/:id/items/:itemId` | bearer + `X-Org-Id` + `inspection:update` | Respond pass/fail/NA + comment/evidence |
| POST | `/api/v1/inspections/:id/submit` | bearer + `X-Org-Id` + `inspection:update` | Submit (`If-Match`; all items answered) |
| POST | `/api/v1/inspections/:id/approve` | bearer + `X-Org-Id` + `inspection:approve` | Sign off passed/failed (`If-Match`; signature required) |
| POST | `/api/v1/inspections/:id/reinspect` | bearer + `X-Org-Id` + `inspection:create` | Spawn a follow-up from a failed inspection |
| GET | `/api/v1/daily-reports?projectId=` | bearer + `X-Org-Id` + `report:read` | Daily reports for a project |
| POST | `/api/v1/daily-reports/generate` | bearer + `X-Org-Id` + `report:create` | Create/refresh the day's draft + metrics snapshot |
| GET | `/api/v1/daily-reports/:id` | bearer + `X-Org-Id` + `report:read` | Report detail |
| PATCH | `/api/v1/daily-reports/:id` | bearer + `X-Org-Id` + `report:create` | Edit draft summary/weather (`If-Match`) |
| POST | `/api/v1/daily-reports/:id/submit` | bearer + `X-Org-Id` + `report:submit` | Supervisor submit (`If-Match`) |
| GET | `/api/v1/approvals/workflows` | bearer + `X-Org-Id` + `approval:read` | Approval workflow definitions |
| POST | `/api/v1/approvals/workflows` | bearer + `X-Org-Id` + `workflow:manage` | Define a workflow (steps, approvers, thresholds) |
| GET | `/api/v1/approvals/inbox` | bearer + `X-Org-Id` + `approval:read` | Requests awaiting the caller (not their own) |
| POST | `/api/v1/approvals/requests` | bearer + `X-Org-Id` + `approval:create` | Open an approval request against a workflow |
| GET | `/api/v1/approvals/requests/:id` | bearer + `X-Org-Id` + `approval:read` | Request detail (steps) |
| POST | `/api/v1/approvals/requests/:id/act` | bearer + `X-Org-Id` + `approval:read` | approve/reject/revise the current step (approver-only, no self-approval) |
| GET | `/api/v1/notifications` | bearer + `X-Org-Id` (own only) | The caller's notification feed (`?unread=true`) |
| GET | `/api/v1/notifications/unread-count` | bearer + `X-Org-Id` (own only) | Unread count |
| POST | `/api/v1/notifications/:id/read` | bearer + `X-Org-Id` (own only) | Mark one read |
| POST | `/api/v1/notifications/read-all` | bearer + `X-Org-Id` (own only) | Mark all read |
| POST | `/api/v1/notifications/device-tokens` | bearer + `X-Org-Id` (own only) | Register a push device token |
| DELETE | `/api/v1/notifications/device-tokens` | bearer + `X-Org-Id` (own only) | Revoke a device token |
| GET | `/api/v1/chat/channels` | bearer + `X-Org-Id` + `chat:read` | Channels the caller belongs to (+ unread) |
| POST | `/api/v1/chat/channels` | bearer + `X-Org-Id` + `chat:manage` | Create a channel (+ members) |
| GET | `/api/v1/chat/channels/:id` | bearer + `X-Org-Id` + `chat:read` | Channel + members (read receipts) |
| POST | `/api/v1/chat/channels/:id/members` | bearer + `X-Org-Id` + `chat:manage` | Add a member |
| GET | `/api/v1/chat/channels/:id/messages` | bearer + `X-Org-Id` + `chat:read` | Messages (member-only via RLS; `?before=`) |
| POST | `/api/v1/chat/channels/:id/messages` | bearer + `X-Org-Id` + `chat:send` | Post a message (mentions → notifications) |
| POST | `/api/v1/chat/channels/:id/read` | bearer + `X-Org-Id` + `chat:read` | Mark channel read (read receipt) |
| GET | `/api/v1/drawings?projectId=` | bearer + `X-Org-Id` + `drawing:read` | Drawing register for a project |
| POST | `/api/v1/drawings` | bearer + `X-Org-Id` + `drawing:create` | Register a drawing (unique number) |
| GET | `/api/v1/drawings/:id` | bearer + `X-Org-Id` + `drawing:read` | Drawing + revision history |
| POST | `/api/v1/drawings/:id/revisions` | bearer + `X-Org-Id` + `drawing:create` | Add a revision (optional verified file) |
| POST | `/api/v1/drawings/:id/revisions/:revId/approve` | bearer + `X-Org-Id` + `drawing:approve` | Approve a revision (supersedes the prior) |
| GET | `/api/v1/rfis?projectId=` | bearer + `X-Org-Id` + `rfi:read` | RFIs for a project |
| POST | `/api/v1/rfis` | bearer + `X-Org-Id` + `rfi:create` | Raise an RFI (auto-numbered) |
| GET | `/api/v1/rfis/:id` | bearer + `X-Org-Id` + `rfi:read` | RFI detail |
| POST | `/api/v1/rfis/:id/answer` | bearer + `X-Org-Id` + `rfi:answer` | Answer an open RFI (`If-Match`) |
| PATCH | `/api/v1/rfis/:id` | bearer + `X-Org-Id` + `rfi:update` | Close/reopen/reassign (`If-Match`) |
| GET | `/api/v1/vendors` | bearer + `X-Org-Id` + `vendor:read` | Vendor directory |
| POST | `/api/v1/vendors` | bearer + `X-Org-Id` + `vendor:manage` | Create a vendor (unique name) |
| GET | `/api/v1/material-requests?projectId=` | bearer + `X-Org-Id` + `mr:read` | Material requests |
| POST | `/api/v1/material-requests` | bearer + `X-Org-Id` + `mr:create` | Create an MR with items (auto-numbered) |
| GET | `/api/v1/material-requests/:id` | bearer + `X-Org-Id` + `mr:read` | MR detail + items |
| POST | `/api/v1/material-requests/:id/submit` | bearer + `X-Org-Id` + `mr:create` | Submit (`If-Match`) |
| POST | `/api/v1/material-requests/:id/approve` | bearer + `X-Org-Id` + `mr:approve` | Approve (`If-Match`) |
| POST | `/api/v1/material-requests/:id/reject` | bearer + `X-Org-Id` + `mr:approve` | Reject with reason (`If-Match`) |
| GET | `/api/v1/purchase-orders?projectId=` | bearer + `X-Org-Id` + `po:read` | Purchase orders |
| POST | `/api/v1/purchase-orders` | bearer + `X-Org-Id` + `po:create` | Create a PO with items (auto-numbered, total computed) |
| GET | `/api/v1/purchase-orders/:id` | bearer + `X-Org-Id` + `po:read` | PO + items (ordered/received qty) |
| POST | `/api/v1/purchase-orders/:id/issue` | bearer + `X-Org-Id` + `po:create` | Issue a draft PO (`If-Match`) |
| POST | `/api/v1/purchase-orders/:id/receipts` | bearer + `X-Org-Id` + `grn:create` | Record a goods receipt → stock-ledger `in` (over-receipt guarded) |
| GET | `/api/v1/inventory?projectId=` | bearer + `X-Org-Id` + `inventory:read` | Stock balances (ledger-derived) |
| GET | `/api/v1/inventory/ledger?projectId=&item=` | bearer + `X-Org-Id` + `inventory:read` | Stock movements |
| POST | `/api/v1/inventory/consume` | bearer + `X-Org-Id` + `inventory:consume` | Consume stock → ledger `out` (no negative) |

Authorization is enforced by the guard chain (auth → tenant membership →
`@RequirePermission`) and by RLS at the database. See
[PROJECT_STATUS.md](../../PROJECT_STATUS.md).

## Security notes

Every tenant-scoped handler runs inside a transaction that sets `app.current_org`
and `app.current_user` via `SET LOCAL` **before** the protected queries, so RLS
applies even under connection pooling. See
[../security/SECURITY.md](../security/SECURITY.md).
