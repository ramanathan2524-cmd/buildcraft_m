# BuildCraft — Role & Permission Matrix

_Phase 0 deliverable. Authorization is **action- and resource-specific** and
backend-enforced. Role names are not hardcoded into decisions — a centralized
permission registry + a custom-role builder drive checks._

## Permission model

A permission key is `resource:action`. Actions include:
`create, read, update, delete, assign, approve, reject, export, administer`.

Resources (initial): `org, membership, role, project, project_member, site,
task, attendance, media, daily_report, progress, issue, inspection, safety,
chat, drawing, rfi, submittal, material_request, po, inventory, equipment, boq,
budget, invoice, expense, payment, workflow, report, ai, billing, audit`.

Roles map to permission sets via `role_permissions`; users get roles via
`membership_roles`; contextual/temporary grants via `access_grants`.
**Contextual rules** layer on top (e.g. "a worker may read only *assigned*
tasks" and "a client sees only *published* progress on *authorized* projects").

Sensitive financial fields additionally support **field-level** restrictions
(e.g. cost/margin hidden from clients and most site roles).

## Default roles (spec §8)

Platform Super Admin · Organization Owner · Organization Admin · Director ·
Operations Manager · Project Manager · Project Admin · Architect ·
Architectural Designer · Interior Designer · Structural Engineer · MEP Engineer ·
Site Engineer · Site Supervisor · Planning Engineer · Quantity Surveyor ·
Procurement Manager · Storekeeper · Safety Officer · Quality Control Engineer ·
HR Manager · Accountant · Contractor · Subcontractor · Vendor · Worker · Client ·
External Consultant · Auditor.

## Representative capability matrix (excerpt)

Legend: ✅ full · 👁 read-only · ◐ own/assigned only · ✍ create/submit ·
☑ approve · ✗ none · 💲 finance field-restricted.

| Resource → | Owner | Org Admin | Proj. Mgr | Site Eng | Architect | Accountant | Contractor | Worker | Client | Vendor | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|
| org:administer | ✅ | ✅ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | 👁 |
| membership:administer | ✅ | ✅ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | 👁 |
| project:create | ✅ | ✅ | ◐ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| project:read | ✅ | ✅ | ◐ | ◐ | ◐ | 👁💲 | ◐ | ◐ | ◐pub | ◐po | 👁 |
| task:assign | ✅ | ✅ | ✅ | ◐ | ◐ | ✗ | ◐ | ✗ | ✗ | ✗ | ✗ |
| task:update | ✅ | ✅ | ✅ | ◐ | ◐ | ✗ | ◐ | ◐ | ✗ | ✗ | ✗ |
| attendance:create (own) | ✅ | ✅ | ✅ | ✅ | ✅ | ✗ | ✅ | ✅ | ✗ | ✗ | ✗ |
| attendance:administer | ✅ | ✅ | ✅ | ✗ | ✗ | ✗ | ◐crew | ✗ | ✗ | ✗ | 👁 |
| media:create | ✅ | ✅ | ✅ | ✅ | ✅ | ✗ | ✅ | ✅ | ✗ | ✗ | ✗ |
| safety:create | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✗ | ✗ | 👁 |
| drawing:approve | ✗ | ✗ | ◐ | ✗ | ☑ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| rfi:create | ✅ | ✅ | ✅ | ✅ | ✅ | ✗ | ✅ | ✗ | ✗ | ✗ | ✗ |
| material_request:create | ✅ | ✅ | ✅ | ✅ | ✗ | ✗ | ✅ | ✗ | ✗ | ✗ | ✗ |
| po:approve | ✅ | ✅ | ☑≤lim | ✗ | ✗ | ☑ | ✗ | ✗ | ✗ | ✗ | ✗ |
| invoice:read | ✅ | ✅ | 👁 | ✗ | ✗ | ✅ | ◐own | ✗ | ◐own | ◐own | 👁 |
| payment:approve | ✅ | ✅ | ✗ | ✗ | ✗ | ☑ | ✗ | ✗ | ✗ | ✗ | ✗ |
| budget:read (costs) | ✅ | ✅ | ✅ | ✗ | ✗ | ✅ | ✗ | ✗ | ✗ | ✗ | 👁 |
| report:export | ✅ | ✅ | ✅ | ◐ | ◐ | ✅💲 | ◐ | ✗ | ◐pub | ◐own | ✅ |
| ai:use | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ◐ | ◐ | ◐ | ✗ | 👁 |
| billing:administer | ✅ | ◐ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| audit:read | ✅ | ✅ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✅ |

> This excerpt is illustrative, not exhaustive. The authoritative source is the
> seeded `permissions` + `role_permissions` data (`supabase/migrations` +
> `supabase/seed.sql`) and the permission registry in `apps/api`. The
> custom-role builder lets orgs compose their own roles from the registry.

## Hard rules

- **Deny by default**; unknown permission ⇒ no access.
- **No self-approval**; maker ≠ checker on approvals.
- **Clients** never see internal costs, margins, confidential chats, or
  unauthorized projects.
- **Workers** always keep: own attendance, assigned tasks, photo capture, and
  **safety reporting** (never removed by role).
- **Platform Super Admin** does *not* get unrestricted tenant-data access by
  virtue of role — access is time-limited, explicit, and audited (Phase 8).
- UI visibility must match backend permissions (regression-tested, §15.6).
