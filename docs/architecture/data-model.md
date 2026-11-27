# BuildCraft — Data Model & ERD (textual)

_Phase 0 deliverable. The canonical, runnable schema lives in
`supabase/migrations/`. This document explains the model and relationships._

## Conventions

- UUID primary keys (`gen_random_uuid()`), UTC `timestamptz` everywhere.
- Every tenant-owned table carries `org_id uuid not null references organizations(id)`.
- Soft delete via `deleted_at` + tombstones for sync; audit via `created_at`,
  `updated_at`, `created_by`, `updated_by`, and a central `audit_log`.
- Optimistic concurrency via `version int` on mutable business records.
- Money as `numeric(18,4)` (decimal-safe) — never floats.

## Core tenancy & identity

```
organizations (id, name, slug, country, currency, timezone, locale, status, ...)
business_units (id, org_id→organizations, name, ...)
app_users      (id = auth.users.id, display_name, email, phone, locale, ...)
memberships    (id, org_id, user_id, status[active|suspended|revoked],
                primary_role, created_at, revoked_at,
                UNIQUE(org_id, user_id))
roles          (id, org_id NULL=system, key, name, is_system)
permissions    (id, key [resource:action], description)   -- registry
role_permissions (role_id, permission_id)
membership_roles (membership_id, role_id)                 -- multiple roles/user
access_grants  (id, org_id, user_id, scope[org|project], scope_id,
                permission_key, granted_by, expires_at)   -- contextual/temp
```

Notes:
- `app_users` mirrors `auth.users` (Supabase Auth owns credentials).
- A user may belong to many orgs (many `memberships`). Org switching = choosing
  an active membership; project switching = choosing a `project_members` row.
- **Missing membership ⇒ restricted onboarding only, never tenant bypass.**

## Project hierarchy (spec §7)

```
projects      (id, org_id, business_unit_id, name, type, status, address,
               geo geography(Point,4326), currency, start_date, ...)
project_members (id, org_id, project_id→projects, user_id, project_role,
                 status, UNIQUE(project_id, user_id))
sites         (id, org_id, project_id, name, geo, geofence geography(Polygon))
blocks        (id, org_id, site_id, name)
floors        (id, org_id, block_id, name, level)
zones         (id, org_id, floor_id, name)
work_packages (id, org_id, project_id, name, weightage numeric)
activities    (id, org_id, work_package_id, name, planned_qty, unit, weightage)
tasks         (id, org_id, project_id, activity_id NULL, title, assignee_id,
               priority, status, due_at, version)
```

External parties (contractor/consultant/vendor/client) are modeled as
`memberships` + `project_members` with restricted roles and explicit
`access_grants`; they see only granted project info.

```
invitations (id, org_id, email, role_key, project_id, token UNIQUE, status
             [pending|accepted|revoked|expired], invited_by, accepted_by,
             accepted_at, created_at, expires_at)
```
Admins (membership:administer) create/revoke invitations. A verified user with no
membership accepts by token (bound to their verified email); acceptance creates
the membership + role (+ optional project membership) in one RLS-passing
transaction. No `SECURITY DEFINER` — token/email-scoped RLS policies gate reads.

## Operations (Phase 2 scope — tables defined incrementally)

- `attendance` ✅ (check-in/out, `geography` points, `check_in_within_geofence`,
  `gps_exception`+reason, source/corrected_by, version; partial unique index =
  one open check-in per user per project) — `0005_attendance`
- `task_checklist_items` ✅ (`0006`); `task_dependencies`, `task_comments` (later)
- `media_assets` ✅ (`0007`): project/uploader, kind, private bucket+path,
  content_type, reserved/observed size, checksum, captured/received_at, geo,
  status (reserved→uploaded/verified/rejected/quarantined), scan_status. Two-stage
  reserve→finalize; downloads only when verified, via short-lived signed URLs.
- `drawings` + `drawing_revisions` ✅ (`0014`): register (unique number/project),
  revisions with verified `media_asset_id`, approval + superseding, current revision.
- `inspection_templates` + `inspection_template_items` + `inspections` +
  `inspection_items` ✅ (`0010`): configurable checklists, pass/fail/NA responses,
  signed approval, reinspection links.
- `daily_reports` ✅ (`0011`): one per project/day, consolidated `metrics` jsonb
  (attendance/tasks/issues/safety/inspections/media), draft→submitted. `progress_entries` (later)
- `issues` ✅ (`0008`): severity, status state machine, `media_asset_id` photo
  link, geo, corrective_action, resolved/verified audit, version. `inspections`,
  `inspection_items` (later)
- `safety_incidents` ✅ + `emergency_contacts` ✅ (`0009`); `toolbox_talks`,
  `hazards` (later)
- `notifications` ✅ (owner-only RLS, `0012`) + `device_tokens` ✅ — emitted
  in-transaction with business events.
- `chat_channels` + `channel_members` (read receipts) + `messages` ✅ (`0013`):
  membership-gated via RLS (SECURITY DEFINER `app_is_channel_member` avoids policy
  recursion); mentions emit notifications.

## Platform / cross-cutting

```
audit_log   (id, org_id, actor_id, action, resource_type, resource_id,
             before jsonb, after jsonb, ip, created_at)       -- append-only
outbox      (id, org_id, event_type, payload jsonb, status, created_at,
             published_at)                                    -- reliable events
jobs        (id, org_id, type, idempotency_key UNIQUE, status, attempts,
             scheduled_at, lease_expires_at, failure_reason, payload jsonb)
notifications (id, org_id, user_id, type, payload, read_at, created_at)
device_tokens (id, user_id, platform, token, created_at, revoked_at)
sync_operations (id, org_id, user_id, client_op_id UNIQUE, status, ...)
```

## Workflow engine (spec §17)

```
workflows        (id, org_id, key, definition jsonb)   -- state machine def
approval_requests(id, org_id, workflow_key, resource_type, resource_id,
                  state, amount numeric NULL, version)
approval_steps   (id, request_id, step_index, approver_type, approver_ref,
                  state, acted_by, acted_at, comment)
approval_events  (id, request_id, from_state, to_state, actor_id, at)
```

All transitions validated server-side; approved records become immutable
(corrections via reversal/adjustment/revision only). Maker-checker enforced; no
self-approval.

## AI (Phase 6 — gated)

```
ai_conversations (id, org_id, user_id, project_id NULL, created_at)
ai_messages      (id, conversation_id, role, content, model, tokens, cost)
document_chunks  (id, org_id, document_id, chunk_index, content, acl jsonb)
embeddings       (id, org_id, chunk_id, embedding vector(1536))  -- pgvector
ai_usage         (id, org_id, user_id, model, prompt_tokens, completion_tokens,
                  cost, created_at)
```

RAG retrieval filters by `org_id` AND document-level ACL **in the query** —
never retrieve then rely on prompt instructions to hide.

## Billing (Phase 8)

`subscriptions`, `plan_entitlements`, `usage_counters`, `invoices`.

## Indexing strategy

- Composite `(org_id, <lookup>)` indexes on all tenant tables.
- GIST indexes on `geo`/`geofence` (PostGIS).
- IVFFlat/HNSW on `embeddings.embedding` (pgvector) when AI enabled.
- Partial indexes on `jobs(status, scheduled_at) WHERE status='pending'`.
