-- =====================================================================
-- BuildCraft — FULL database setup (single file, paste-and-run)
-- Generated from supabase/migrations/*.sql + supabase/seed.sql
-- Run this ONCE in the Supabase SQL Editor on a FRESH project.
-- It creates every table, RLS policy, permission catalog, system roles,
-- and demo orgs. The LAST statement enables the restricted runtime login.
-- =====================================================================

-- ========== 0001_core.sql ==========
-- ============================================================================
-- BuildCraft 0001 — core tenancy, identity, roles/permissions, project hierarchy
-- Authoritative migration. UUID PKs, UTC timestamps, money as numeric(18,4).
-- ============================================================================

create extension if not exists pgcrypto;      -- gen_random_uuid()
create extension if not exists postgis;       -- geo / geofencing
create extension if not exists vector;        -- pgvector (AI, used later)

-- ----------------------------------------------------------------------------
-- Tenant-context helpers. The API sets these per-transaction with SET LOCAL,
-- so they are pooling-safe. Missing context returns NULL => RLS denies.
-- ----------------------------------------------------------------------------
create or replace function current_org_id() returns uuid
  language sql stable as $$
    select nullif(current_setting('app.current_org', true), '')::uuid
$$;

create or replace function current_user_id() returns uuid
  language sql stable as $$
    select nullif(current_setting('app.current_user', true), '')::uuid
$$;

-- Reusable updated_at trigger
create or replace function set_updated_at() returns trigger
  language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ----------------------------------------------------------------------------
-- Organizations & business units
-- ----------------------------------------------------------------------------
create table organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  slug        text not null unique,
  country     text not null default 'IN',
  currency    text not null default 'INR',
  timezone    text not null default 'Asia/Kolkata',
  locale      text not null default 'en',
  status      text not null default 'active'
              check (status in ('active','suspended','deleted')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger trg_org_updated before update on organizations
  for each row execute function set_updated_at();

create table business_units (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  name        text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index idx_bu_org on business_units(org_id);

-- ----------------------------------------------------------------------------
-- Users (mirror of auth.users) & memberships
-- ----------------------------------------------------------------------------
create table app_users (
  id            uuid primary key,          -- equals auth.users.id
  display_name  text,
  email         text,
  phone         text,
  locale        text not null default 'en',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger trg_user_updated before update on app_users
  for each row execute function set_updated_at();

create table memberships (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  user_id       uuid not null references app_users(id) on delete cascade,
  status        text not null default 'active'
                check (status in ('active','suspended','revoked')),
  primary_role  text not null default 'Worker',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  revoked_at    timestamptz,
  unique (org_id, user_id)
);
create index idx_membership_user on memberships(user_id);
create index idx_membership_org on memberships(org_id, status);
create trigger trg_membership_updated before update on memberships
  for each row execute function set_updated_at();

-- ----------------------------------------------------------------------------
-- Roles, permission registry, role<->permission, membership<->role, grants
-- ----------------------------------------------------------------------------
create table permissions (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique,       -- 'resource:action'
  description text
);

create table roles (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid references organizations(id) on delete cascade, -- NULL = system role
  key         text not null,
  name        text not null,
  is_system   boolean not null default false,
  unique (org_id, key)
);

create table role_permissions (
  role_id       uuid not null references roles(id) on delete cascade,
  permission_id uuid not null references permissions(id) on delete cascade,
  primary key (role_id, permission_id)
);

create table membership_roles (
  membership_id uuid not null references memberships(id) on delete cascade,
  role_id       uuid not null references roles(id) on delete cascade,
  primary key (membership_id, role_id)
);

-- Contextual / temporary grants (org- or project-scoped), deny-by-default base
create table access_grants (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  user_id       uuid not null references app_users(id) on delete cascade,
  scope         text not null check (scope in ('org','project')),
  scope_id      uuid,                      -- project id when scope='project'
  permission_key text not null,
  granted_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz
);
create index idx_grant_user on access_grants(org_id, user_id);

-- ----------------------------------------------------------------------------
-- Project hierarchy: project -> site -> block -> floor -> zone
--                    project -> work_package -> activity -> task
-- ----------------------------------------------------------------------------
create table projects (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  business_unit_id uuid references business_units(id) on delete set null,
  name             text not null,
  type             text not null default 'residential',
  status           text not null default 'active',
  address          text,
  geo              geography(Point, 4326),
  currency         text not null default 'INR',
  start_date       date,
  created_by       uuid references app_users(id),
  updated_by       uuid references app_users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  version          int not null default 1
);
create index idx_project_org on projects(org_id);
create index idx_project_geo on projects using gist (geo);
create trigger trg_project_updated before update on projects
  for each row execute function set_updated_at();

create table project_members (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  user_id       uuid not null references app_users(id) on delete cascade,
  project_role  text not null default 'Worker',
  status        text not null default 'active'
                check (status in ('active','suspended','revoked')),
  created_at    timestamptz not null default now(),
  unique (project_id, user_id)
);
create index idx_pm_user on project_members(user_id);
create index idx_pm_project on project_members(project_id, status);

create table sites (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  project_id  uuid not null references projects(id) on delete cascade,
  name        text not null,
  geo         geography(Point, 4326),
  geofence    geography(Polygon, 4326),
  created_at  timestamptz not null default now()
);
create index idx_site_project on sites(project_id);

create table blocks (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  site_id     uuid not null references sites(id) on delete cascade,
  name        text not null,
  created_at  timestamptz not null default now()
);
create index idx_block_site on blocks(site_id);

create table floors (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  block_id    uuid not null references blocks(id) on delete cascade,
  name        text not null,
  level       int,
  created_at  timestamptz not null default now()
);
create index idx_floor_block on floors(block_id);

create table zones (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  floor_id    uuid not null references floors(id) on delete cascade,
  name        text not null,
  created_at  timestamptz not null default now()
);
create index idx_zone_floor on zones(floor_id);

create table work_packages (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  project_id  uuid not null references projects(id) on delete cascade,
  name        text not null,
  weightage   numeric(10,4) not null default 0,
  created_at  timestamptz not null default now()
);
create index idx_wp_project on work_packages(project_id);

create table activities (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  work_package_id uuid not null references work_packages(id) on delete cascade,
  name            text not null,
  planned_qty     numeric(18,4),
  unit            text,
  weightage       numeric(10,4) not null default 0,
  created_at      timestamptz not null default now()
);
create index idx_activity_wp on activities(work_package_id);

create table tasks (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  project_id  uuid not null references projects(id) on delete cascade,
  activity_id uuid references activities(id) on delete set null,
  title       text not null,
  description text,
  assignee_id uuid references app_users(id),
  priority    text not null default 'medium'
              check (priority in ('low','medium','high','urgent')),
  status      text not null default 'open'
              check (status in ('open','in_progress','blocked','done','verified','cancelled')),
  due_at      timestamptz,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  version     int not null default 1
);
create index idx_task_project on tasks(org_id, project_id, status);
create index idx_task_assignee on tasks(assignee_id);
create trigger trg_task_updated before update on tasks
  for each row execute function set_updated_at();

-- ========== 0002_platform.sql ==========
-- ============================================================================
-- BuildCraft 0002 — platform cross-cutting tables:
-- audit log, reliable-event outbox, durable jobs, notifications, device tokens,
-- sync operations, and the reusable approval/workflow engine (spec §17).
-- ============================================================================

-- Append-only audit log (no updates/deletes permitted via RLS)
create table audit_log (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid references organizations(id) on delete set null,
  actor_id      uuid references app_users(id),
  action        text not null,
  resource_type text not null,
  resource_id   uuid,
  before        jsonb,
  after         jsonb,
  ip            inet,
  created_at    timestamptz not null default now()
);
create index idx_audit_org on audit_log(org_id, created_at desc);

-- Transactional outbox for reliable async events
create table outbox (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid references organizations(id) on delete cascade,
  event_type    text not null,
  payload       jsonb not null,
  status        text not null default 'pending'
                check (status in ('pending','published','failed')),
  created_at    timestamptz not null default now(),
  published_at  timestamptz
);
create index idx_outbox_pending on outbox(status, created_at) where status = 'pending';

-- Durable jobs: claimed in bounded batches, idempotent, lease-based
create table jobs (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid references organizations(id) on delete cascade,
  type             text not null,
  idempotency_key  text unique,
  status           text not null default 'pending'
                   check (status in ('pending','claimed','done','failed','dead')),
  attempts         int not null default 0,
  max_attempts     int not null default 5,
  payload          jsonb not null default '{}'::jsonb,
  scheduled_at     timestamptz not null default now(),
  lease_expires_at timestamptz,
  failure_reason   text,
  created_at       timestamptz not null default now()
);
create index idx_jobs_claimable on jobs(status, scheduled_at)
  where status in ('pending','claimed');

create table notifications (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  user_id     uuid not null references app_users(id) on delete cascade,
  type        text not null,
  payload     jsonb not null default '{}'::jsonb,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index idx_notif_user on notifications(user_id, read_at);

create table device_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references app_users(id) on delete cascade,
  platform    text not null check (platform in ('android','ios','web')),
  token       text not null,
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  unique (user_id, token)
);

create table sync_operations (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  user_id       uuid not null references app_users(id) on delete cascade,
  client_op_id  text not null,
  resource_type text not null,
  status        text not null default 'pending'
                check (status in ('pending','applied','rejected','conflict')),
  detail        jsonb,
  created_at    timestamptz not null default now(),
  unique (user_id, client_op_id)   -- idempotent replay protection
);

-- --------------------------------------------------------------------------
-- Reusable approval / workflow engine (explicit state machines)
-- --------------------------------------------------------------------------
create table workflows (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  key         text not null,
  definition  jsonb not null,            -- states, transitions, approver rules
  created_at  timestamptz not null default now(),
  unique (org_id, key)
);

create table approval_requests (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  workflow_key  text not null,
  resource_type text not null,
  resource_id   uuid not null,
  state         text not null default 'pending',
  amount        numeric(18,4),
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1
);
create index idx_appr_org on approval_requests(org_id, state);
create trigger trg_appr_updated before update on approval_requests
  for each row execute function set_updated_at();

create table approval_steps (
  id            uuid primary key default gen_random_uuid(),
  request_id    uuid not null references approval_requests(id) on delete cascade,
  step_index    int not null,
  approver_type text not null check (approver_type in ('role','user')),
  approver_ref  text not null,            -- role key or user id
  state         text not null default 'pending'
                check (state in ('pending','approved','rejected','skipped')),
  acted_by      uuid references app_users(id),
  acted_at      timestamptz,
  comment       text,
  unique (request_id, step_index)
);

create table approval_events (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references approval_requests(id) on delete cascade,
  from_state  text,
  to_state    text not null,
  actor_id    uuid references app_users(id),
  at          timestamptz not null default now()
);

-- ========== 0003_rls.sql ==========
-- ============================================================================
-- BuildCraft 0003 — Row-Level Security (defense in depth) + restricted runtime
-- role. Tenant context comes from current_org_id()/current_user_id(), which the
-- API sets per-transaction with SET LOCAL. Missing context => NULL => deny.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Restricted runtime role used by the API for ordinary requests.
-- NOT the owner, NOT service_role, NOT BYPASSRLS, NOT superuser.
-- Password is set out-of-band (never in migrations/source):
--   ALTER ROLE buildcraft_runtime WITH LOGIN PASSWORD '<from secret store>';
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'buildcraft_runtime') then
    create role buildcraft_runtime nologin noinherit nosuperuser
      nocreatedb nocreaterole nobypassrls;
  end if;
end $$;

grant usage on schema public to buildcraft_runtime;
-- Table-level grants; RLS still filters rows. No grants on audit_log UPDATE/DELETE.
grant select, insert, update, delete on all tables in schema public to buildcraft_runtime;
revoke update, delete on audit_log from buildcraft_runtime;   -- append-only
grant usage, select on all sequences in schema public to buildcraft_runtime;
grant execute on function current_org_id(), current_user_id() to buildcraft_runtime;
alter default privileges in schema public
  grant select, insert, update, delete on tables to buildcraft_runtime;

-- ----------------------------------------------------------------------------
-- Helper: enable + FORCE RLS (FORCE so even a table owner is subject to it).
-- ----------------------------------------------------------------------------
do $$
declare t text;
  tenant_tables text[] := array[
    'organizations','business_units','memberships','projects','project_members',
    'sites','blocks','floors','zones','work_packages','activities','tasks',
    'access_grants','notifications','sync_operations','outbox','jobs',
    'workflows','approval_requests','audit_log'
  ];
begin
  foreach t in array tenant_tables loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- organizations: a member of the org can see it.
-- ----------------------------------------------------------------------------
create policy org_select on organizations for select
  using (id = current_org_id());
-- Also let a user see the orgs they are an active member of, even before an
-- active org is selected (needed to list orgs for org-switching via withUser).
create policy org_member_select on organizations for select
  using (exists (
    select 1 from memberships m
     where m.org_id = organizations.id
       and m.user_id = current_user_id()
       and m.status = 'active'));
create policy org_mutate on organizations for update
  using (id = current_org_id()) with check (id = current_org_id());

-- Generic org-scoped tables: USING + WITH CHECK on org_id = current_org_id()
do $$
declare t text;
  org_scoped text[] := array[
    'business_units','memberships','projects','project_members','sites','blocks',
    'floors','zones','work_packages','activities','tasks','access_grants',
    'notifications','sync_operations','outbox','jobs','workflows','approval_requests'
  ];
begin
  foreach t in array org_scoped loop
    execute format(
      'create policy %1$s_tenant_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format(
      'create policy %1$s_tenant_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format(
      'create policy %1$s_tenant_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format(
      'create policy %1$s_tenant_del on %1$s for delete using (org_id = current_org_id())', t);
  end loop;
end $$;

-- memberships: a user may always read their OWN membership rows (any org) so
-- the API can resolve which orgs they belong to at auth time (bootstrap).
create policy memberships_self_sel on memberships for select
  using (user_id = current_user_id());

-- audit_log: append-only within tenant (select + insert only; no upd/del policy)
create policy audit_sel on audit_log for select using (org_id = current_org_id());
create policy audit_ins on audit_log for insert with check (org_id = current_org_id());

-- ----------------------------------------------------------------------------
-- Tables without a direct org_id — scope via relationships / ownership.
-- ----------------------------------------------------------------------------
-- app_users: self, or users sharing the active org.
alter table app_users enable row level security;
alter table app_users force row level security;
create policy users_sel on app_users for select using (
  id = current_user_id()
  or exists (select 1 from memberships m
             where m.user_id = app_users.id and m.org_id = current_org_id())
);
create policy users_self_upd on app_users for update
  using (id = current_user_id()) with check (id = current_user_id());

-- device_tokens: owner only.
alter table device_tokens enable row level security;
alter table device_tokens force row level security;
create policy devtok_all on device_tokens for all
  using (user_id = current_user_id()) with check (user_id = current_user_id());

-- roles: org roles of the active org + global system roles (org_id is null).
alter table roles enable row level security;
alter table roles force row level security;
create policy roles_sel on roles for select
  using (org_id = current_org_id() or org_id is null);
create policy roles_mut on roles for all
  using (org_id = current_org_id()) with check (org_id = current_org_id());

-- permissions: global read-only registry.
alter table permissions enable row level security;
alter table permissions force row level security;
create policy perms_sel on permissions for select using (true);

-- role_permissions: visible when the role is visible.
alter table role_permissions enable row level security;
alter table role_permissions force row level security;
create policy rp_sel on role_permissions for select using (
  exists (select 1 from roles r where r.id = role_permissions.role_id
          and (r.org_id = current_org_id() or r.org_id is null)));
create policy rp_mut on role_permissions for all using (
  exists (select 1 from roles r where r.id = role_permissions.role_id
          and r.org_id = current_org_id()))
  with check (
  exists (select 1 from roles r where r.id = role_permissions.role_id
          and r.org_id = current_org_id()));

-- membership_roles: visible when the membership is in the active org.
alter table membership_roles enable row level security;
alter table membership_roles force row level security;
create policy mr_all on membership_roles for all using (
  exists (select 1 from memberships m where m.id = membership_roles.membership_id
          and m.org_id = current_org_id()))
  with check (
  exists (select 1 from memberships m where m.id = membership_roles.membership_id
          and m.org_id = current_org_id()));

-- approval_steps / approval_events: visible when parent request is in-tenant.
alter table approval_steps enable row level security;
alter table approval_steps force row level security;
create policy astep_all on approval_steps for all using (
  exists (select 1 from approval_requests a where a.id = approval_steps.request_id
          and a.org_id = current_org_id()))
  with check (
  exists (select 1 from approval_requests a where a.id = approval_steps.request_id
          and a.org_id = current_org_id()));

alter table approval_events enable row level security;
alter table approval_events force row level security;
create policy aevt_sel on approval_events for select using (
  exists (select 1 from approval_requests a where a.id = approval_events.request_id
          and a.org_id = current_org_id()));
create policy aevt_ins on approval_events for insert with check (
  exists (select 1 from approval_requests a where a.id = approval_events.request_id
          and a.org_id = current_org_id()));

-- ========== 0004_invitations.sql ==========
-- ============================================================================
-- BuildCraft 0004 — invitations & onboarding.
--
-- An org admin (membership:administer) invites by email + role (optionally for a
-- project). A verified user with NO membership has restricted onboarding only:
-- they can see invitations addressed to THEIR verified email and accept them.
--
-- Acceptance is done by the API inside one transaction that sets, via SET LOCAL:
--   app.invite_token  — lets the invitee read exactly the invite they hold
--   app.invite_email  — lets the invitee list invites to their verified email
--   app.current_user  — the accepting user
--   app.current_org   — set to the invite's org just before writing membership
-- No SECURITY DEFINER / BYPASSRLS needed; every write still passes RLS.
-- ============================================================================

create table invitations (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  email        text not null,
  role_key     text not null,
  project_id   uuid references projects(id) on delete set null,
  token        text not null unique,
  status       text not null default 'pending'
               check (status in ('pending','accepted','revoked','expired')),
  invited_by   uuid references app_users(id),
  accepted_by  uuid references app_users(id),
  accepted_at  timestamptz,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default (now() + interval '14 days')
);
create index idx_inv_org on invitations(org_id, status);
create index idx_inv_email on invitations(lower(email)) where status = 'pending';

alter table invitations enable row level security;
alter table invitations force row level security;

-- Admin management within the active org.
create policy inv_admin_sel on invitations for select using (org_id = current_org_id());
create policy inv_admin_ins on invitations for insert with check (org_id = current_org_id());
create policy inv_admin_upd on invitations for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy inv_admin_del on invitations for delete using (org_id = current_org_id());

-- Invitee reads the one invite matching the token they present.
create policy inv_by_token on invitations for select
  using (token = nullif(current_setting('app.invite_token', true), ''));

-- Invitee lists invites addressed to their verified email.
create policy inv_by_email on invitations for select
  using (lower(email) = lower(nullif(current_setting('app.invite_email', true), '')));

-- Allow a user to create/update their OWN app_users row (needed on first
-- acceptance, when the Supabase user has no mirrored profile yet).
create policy users_self_ins on app_users for insert
  with check (id = current_user_id());

-- ========== 0005_attendance.sql ==========
-- ============================================================================
-- BuildCraft 0005 — attendance (GPS check-in/out, geofence evidence, no-GPS
-- exception workflow). RLS keeps rows tenant-scoped; the API enforces own-vs-crew
-- access (workers see their own; attendance:administer sees the org's).
-- Location is captured at check-in/out events only — NOT continuous tracking.
-- ============================================================================

create table attendance (
  id                        uuid primary key default gen_random_uuid(),
  org_id                    uuid not null references organizations(id) on delete cascade,
  project_id                uuid not null references projects(id) on delete cascade,
  site_id                   uuid references sites(id) on delete set null,
  user_id                   uuid not null references app_users(id) on delete cascade,
  status                    text not null default 'checked_in'
                            check (status in ('checked_in','checked_out')),
  check_in_at               timestamptz not null default now(),
  check_in_geo              geography(Point, 4326),
  check_in_within_geofence  boolean,          -- null = unknown (no geo / no fence)
  check_out_at              timestamptz,
  check_out_geo             geography(Point, 4326),
  gps_exception             boolean not null default false,
  exception_reason          text,
  source                    text not null default 'self'
                            check (source in ('self','manual_correction')),
  corrected_by              uuid references app_users(id),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  version                   int not null default 1
);
create index idx_att_project on attendance(org_id, project_id, check_in_at desc);
create index idx_att_user on attendance(user_id, status);
-- At most one open (checked_in) record per user per project.
create unique index uq_att_open on attendance(project_id, user_id)
  where status = 'checked_in';

create trigger trg_att_updated before update on attendance
  for each row execute function set_updated_at();

alter table attendance enable row level security;
alter table attendance force row level security;
create policy att_tenant_sel on attendance for select using (org_id = current_org_id());
create policy att_tenant_ins on attendance for insert with check (org_id = current_org_id());
create policy att_tenant_upd on attendance for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy att_tenant_del on attendance for delete using (org_id = current_org_id());

grant select, insert, update, delete on attendance to buildcraft_runtime;

-- ========== 0006_task_details.sql ==========
-- ============================================================================
-- BuildCraft 0006 — task checklist items (tasks table itself is in 0001_core).
-- Tenant-scoped RLS; the API enforces project membership / permissions.
-- ============================================================================

create table task_checklist_items (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  task_id     uuid not null references tasks(id) on delete cascade,
  text        text not null,
  done        boolean not null default false,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now()
);
create index idx_checklist_task on task_checklist_items(task_id);

alter table task_checklist_items enable row level security;
alter table task_checklist_items force row level security;
create policy tci_tenant_sel on task_checklist_items for select using (org_id = current_org_id());
create policy tci_tenant_ins on task_checklist_items for insert with check (org_id = current_org_id());
create policy tci_tenant_upd on task_checklist_items for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy tci_tenant_del on task_checklist_items for delete using (org_id = current_org_id());

grant select, insert, update, delete on task_checklist_items to buildcraft_runtime;

-- ========== 0007_media.sql ==========
-- ============================================================================
-- BuildCraft 0007 — media assets (site photos/videos/documents).
--
-- Two-stage upload: the API RESERVES an object (status='reserved') and hands the
-- client a short-lived signed upload URL to PUT bytes directly to PRIVATE storage
-- (never proxied through the API). The API then FINALIZES after checking
-- existence, size, content-type, checksum and scan status. Unverified content is
-- quarantined and invisible to other users. Downloads use short-lived signed URLs
-- and are allowed only for verified assets. Buckets are never public.
-- ============================================================================

create table media_assets (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references organizations(id) on delete cascade,
  project_id          uuid not null references projects(id) on delete cascade,
  uploaded_by         uuid references app_users(id),
  kind                text not null check (kind in ('image','video','document')),
  bucket              text not null default 'media',
  storage_path        text not null unique,
  filename            text,
  content_type        text not null,
  reserved_size_bytes bigint,
  size_bytes          bigint,
  checksum_sha256     text,
  captured_at         timestamptz,
  received_at         timestamptz,
  geo                 geography(Point, 4326),
  status              text not null default 'reserved'
                      check (status in ('reserved','uploaded','verified','rejected','quarantined')),
  scan_status         text not null default 'pending'
                      check (scan_status in ('pending','clean','infected','skipped')),
  reject_reason       text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  version             int not null default 1
);
create index idx_media_project on media_assets(org_id, project_id, status, created_at desc);
create index idx_media_uploader on media_assets(uploaded_by);

create trigger trg_media_updated before update on media_assets
  for each row execute function set_updated_at();

alter table media_assets enable row level security;
alter table media_assets force row level security;
create policy media_tenant_sel on media_assets for select using (org_id = current_org_id());
create policy media_tenant_ins on media_assets for insert with check (org_id = current_org_id());
create policy media_tenant_upd on media_assets for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy media_tenant_del on media_assets for delete using (org_id = current_org_id());

grant select, insert, update, delete on media_assets to buildcraft_runtime;

-- ========== 0008_issues.sql ==========
-- ============================================================================
-- BuildCraft 0008 — issues / snags. Raise with photo + location, assign, set
-- severity, record corrective action, verify completion, reopen, close.
-- Tenant-scoped forced RLS; the API enforces membership/permissions + the
-- lifecycle state machine.
-- ============================================================================

create table issues (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references organizations(id) on delete cascade,
  project_id        uuid not null references projects(id) on delete cascade,
  raised_by         uuid references app_users(id),
  assignee_id       uuid references app_users(id),
  title             text not null,
  description       text,
  severity          text not null default 'medium'
                    check (severity in ('low','medium','high','critical')),
  status            text not null default 'open'
                    check (status in ('open','in_progress','resolved','verified','closed')),
  media_asset_id    uuid references media_assets(id) on delete set null,
  geo               geography(Point, 4326),
  corrective_action text,
  resolved_by       uuid references app_users(id),
  resolved_at       timestamptz,
  verified_by       uuid references app_users(id),
  verified_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  version           int not null default 1
);
create index idx_issue_project on issues(org_id, project_id, status, created_at desc);
create index idx_issue_assignee on issues(assignee_id, status);

create trigger trg_issue_updated before update on issues
  for each row execute function set_updated_at();

alter table issues enable row level security;
alter table issues force row level security;
create policy issue_tenant_sel on issues for select using (org_id = current_org_id());
create policy issue_tenant_ins on issues for insert with check (org_id = current_org_id());
create policy issue_tenant_upd on issues for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy issue_tenant_del on issues for delete using (org_id = current_org_id());

grant select, insert, update, delete on issues to buildcraft_runtime;

-- ========== 0009_safety.sql ==========
-- ============================================================================
-- BuildCraft 0009 — site safety: incident / near-miss / hazard reporting with an
-- investigation lifecycle, plus always-available emergency contacts. Every
-- authorized site worker/contractor can report (safety:create); investigation and
-- closing require safety:manage. Tenant-scoped forced RLS.
-- ============================================================================

create table safety_incidents (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references organizations(id) on delete cascade,
  project_id        uuid not null references projects(id) on delete cascade,
  reported_by       uuid references app_users(id),
  assignee_id       uuid references app_users(id),
  type              text not null default 'incident'
                    check (type in ('incident','near_miss','hazard')),
  title             text not null,
  description       text,
  severity          text not null default 'medium'
                    check (severity in ('low','medium','high','critical')),
  status            text not null default 'reported'
                    check (status in ('reported','investigating','actioned','closed')),
  media_asset_id    uuid references media_assets(id) on delete set null,
  geo               geography(Point, 4326),
  corrective_action text,
  closed_by         uuid references app_users(id),
  closed_at         timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  version           int not null default 1
);
create index idx_safety_project on safety_incidents(org_id, project_id, status, created_at desc);

create trigger trg_safety_updated before update on safety_incidents
  for each row execute function set_updated_at();

alter table safety_incidents enable row level security;
alter table safety_incidents force row level security;
create policy safety_tenant_sel on safety_incidents for select using (org_id = current_org_id());
create policy safety_tenant_ins on safety_incidents for insert with check (org_id = current_org_id());
create policy safety_tenant_upd on safety_incidents for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy safety_tenant_del on safety_incidents for delete using (org_id = current_org_id());
grant select, insert, update, delete on safety_incidents to buildcraft_runtime;

create table emergency_contacts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  project_id  uuid references projects(id) on delete cascade,
  name        text not null,
  role        text,
  phone       text not null,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now()
);
create index idx_emergency_org on emergency_contacts(org_id, project_id);

alter table emergency_contacts enable row level security;
alter table emergency_contacts force row level security;
-- Any active member of the org may READ emergency contacts (safety-critical).
create policy emergency_sel on emergency_contacts for select using (org_id = current_org_id());
create policy emergency_ins on emergency_contacts for insert with check (org_id = current_org_id());
create policy emergency_upd on emergency_contacts for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy emergency_del on emergency_contacts for delete using (org_id = current_org_id());
grant select, insert, update, delete on emergency_contacts to buildcraft_runtime;

-- ========== 0010_inspections.sql ==========
-- ============================================================================
-- BuildCraft 0010 — inspections: configurable checklist templates, instances with
-- pass/fail/NA responses + comments + evidence, submit, signed approval, and
-- reinspection (linked follow-up). Tenant-scoped forced RLS; the API enforces
-- membership/permissions and the lifecycle state machine.
-- ============================================================================

create table inspection_templates (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  name        text not null,
  description text,
  active      boolean not null default true,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now()
);
create index idx_insp_tmpl_org on inspection_templates(org_id);

create table inspection_template_items (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  template_id uuid not null references inspection_templates(id) on delete cascade,
  text        text not null,
  order_index int not null default 0,
  created_at  timestamptz not null default now()
);
create index idx_insp_tmpl_item on inspection_template_items(template_id, order_index);

create table inspections (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references organizations(id) on delete cascade,
  project_id           uuid not null references projects(id) on delete cascade,
  template_id          uuid references inspection_templates(id) on delete set null,
  parent_inspection_id uuid references inspections(id) on delete set null,
  title                text not null,
  status               text not null default 'draft'
                       check (status in ('draft','submitted','passed','failed','reinspect')),
  inspector_id         uuid references app_users(id),
  signature            text,
  signed_by            uuid references app_users(id),
  signed_at            timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              int not null default 1
);
create index idx_insp_project on inspections(org_id, project_id, status, created_at desc);

create trigger trg_insp_updated before update on inspections
  for each row execute function set_updated_at();

create table inspection_items (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  inspection_id    uuid not null references inspections(id) on delete cascade,
  template_item_id uuid references inspection_template_items(id) on delete set null,
  text             text not null,
  response         text not null default 'pending'
                   check (response in ('pending','pass','fail','na')),
  comment          text,
  media_asset_id   uuid references media_assets(id) on delete set null,
  order_index      int not null default 0,
  created_at       timestamptz not null default now()
);
create index idx_insp_item on inspection_items(inspection_id, order_index);

do $$
declare t text;
  tbls text[] := array['inspection_templates','inspection_template_items','inspections','inspection_items'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0011_daily_reports.sql ==========
-- ============================================================================
-- BuildCraft 0011 — daily progress reports. One per project per day; consolidates
-- the day's attendance / tasks / issues / safety / inspections / media into a
-- metrics snapshot that a preparer edits and a supervisor submits. Tenant-scoped
-- forced RLS; the API enforces membership/permissions.
-- ============================================================================

create table daily_reports (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  report_date   date not null,
  status        text not null default 'draft' check (status in ('draft','submitted')),
  summary       text,
  weather       text,
  metrics       jsonb not null default '{}'::jsonb,
  prepared_by   uuid references app_users(id),
  submitted_by  uuid references app_users(id),
  submitted_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, report_date)
);
create index idx_daily_project on daily_reports(org_id, project_id, report_date desc);

create trigger trg_daily_updated before update on daily_reports
  for each row execute function set_updated_at();

alter table daily_reports enable row level security;
alter table daily_reports force row level security;
create policy daily_sel on daily_reports for select using (org_id = current_org_id());
create policy daily_ins on daily_reports for insert with check (org_id = current_org_id());
create policy daily_upd on daily_reports for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy daily_del on daily_reports for delete using (org_id = current_org_id());

grant select, insert, update, delete on daily_reports to buildcraft_runtime;

-- ========== 0012_notifications.sql ==========
-- ============================================================================
-- BuildCraft 0012 — tighten notification visibility to the OWNER of the row.
-- The 0003 generic policies scoped notifications to the whole org; a user must
-- only see/modify their own. INSERT stays org-scoped so a service can create a
-- notification for another user in the same transaction as the business event.
-- (device_tokens already has owner-only RLS from 0003.)
-- ============================================================================

drop policy notifications_tenant_sel on notifications;
drop policy notifications_tenant_upd on notifications;
drop policy notifications_tenant_del on notifications;

create policy notif_self_sel on notifications for select
  using (user_id = current_user_id());
create policy notif_self_upd on notifications for update
  using (user_id = current_user_id()) with check (user_id = current_user_id());
create policy notif_self_del on notifications for delete
  using (user_id = current_user_id());
-- notifications_tenant_ins (org-scoped WITH CHECK) is kept for service inserts.

-- ========== 0013_chat.sql ==========
-- ============================================================================
-- BuildCraft 0013 — chat: channels, members (with read receipts), messages.
-- Access is membership-gated at the DATABASE via RLS: you can only read/post in a
-- channel you belong to. A SECURITY DEFINER helper checks membership without
-- recursing (channel_members policies cannot query channel_members directly).
-- Live fan-out is Supabase Realtime (hosted); this layer is the authoritative
-- persistence + authorization.
-- ============================================================================

create table chat_channels (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  project_id  uuid references projects(id) on delete cascade,
  type        text not null default 'group' check (type in ('project','group','direct')),
  name        text,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now()
);
create index idx_channel_org on chat_channels(org_id, project_id);

create table channel_members (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  channel_id    uuid not null references chat_channels(id) on delete cascade,
  user_id       uuid not null references app_users(id) on delete cascade,
  last_read_at  timestamptz,
  created_at    timestamptz not null default now(),
  unique (channel_id, user_id)
);
create index idx_cm_user on channel_members(user_id);
create index idx_cm_channel on channel_members(channel_id);

create table messages (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  channel_id  uuid not null references chat_channels(id) on delete cascade,
  sender_id   uuid references app_users(id),
  body        text not null,
  reply_to    uuid references messages(id) on delete set null,
  created_at  timestamptz not null default now(),
  edited_at   timestamptz,
  deleted_at  timestamptz
);
create index idx_msg_channel on messages(channel_id, created_at desc);

-- Membership check that bypasses RLS (function owner has BYPASSRLS) so the
-- channel_members policy can use it without recursion.
create or replace function app_is_channel_member(p_channel uuid) returns boolean
  language sql stable security definer set search_path = public as $$
    select exists (
      select 1 from channel_members m
       where m.channel_id = p_channel and m.user_id = current_user_id()
    );
$$;
revoke all on function app_is_channel_member(uuid) from public;
grant execute on function app_is_channel_member(uuid) to buildcraft_runtime;

alter table chat_channels enable row level security;
alter table chat_channels force row level security;
create policy channel_sel on chat_channels for select
  using (org_id = current_org_id() and (created_by = current_user_id() or app_is_channel_member(id)));
create policy channel_ins on chat_channels for insert
  with check (org_id = current_org_id() and created_by = current_user_id());
grant select, insert, update, delete on chat_channels to buildcraft_runtime;

alter table channel_members enable row level security;
alter table channel_members force row level security;
create policy cm_sel on channel_members for select
  using (org_id = current_org_id() and app_is_channel_member(channel_id));
create policy cm_ins on channel_members for insert
  with check (
    org_id = current_org_id() and (
      exists (select 1 from chat_channels c where c.id = channel_id and c.created_by = current_user_id())
      or app_is_channel_member(channel_id)
    ));
create policy cm_upd on channel_members for update
  using (org_id = current_org_id() and user_id = current_user_id())
  with check (org_id = current_org_id() and user_id = current_user_id());
grant select, insert, update, delete on channel_members to buildcraft_runtime;

alter table messages enable row level security;
alter table messages force row level security;
create policy msg_sel on messages for select
  using (org_id = current_org_id() and app_is_channel_member(channel_id));
create policy msg_ins on messages for insert
  with check (org_id = current_org_id() and sender_id = current_user_id() and app_is_channel_member(channel_id));
grant select, insert, update, delete on messages to buildcraft_runtime;

-- ========== 0014_drawings.sql ==========
-- ============================================================================
-- BuildCraft 0014 — drawing & document register with revisions. Each drawing has
-- a number (unique per project) and a history of revisions; the approved current
-- revision supersedes the previous one. Files are the verified media_assets from
-- the two-stage upload pipeline. Tenant-scoped forced RLS.
-- ============================================================================

create table drawings (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references organizations(id) on delete cascade,
  project_id          uuid not null references projects(id) on delete cascade,
  number              text not null,
  title               text not null,
  discipline          text not null default 'other'
                      check (discipline in ('architectural','structural','mep','civil','other')),
  status              text not null default 'draft'
                      check (status in ('draft','approved')),
  current_revision_id uuid,                 -- points at the approved current revision
  created_by          uuid references app_users(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  version             int not null default 1,
  unique (project_id, number)
);
create index idx_drawing_project on drawings(org_id, project_id);

create trigger trg_drawing_updated before update on drawings
  for each row execute function set_updated_at();

create table drawing_revisions (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  drawing_id      uuid not null references drawings(id) on delete cascade,
  revision        text not null,
  media_asset_id  uuid references media_assets(id) on delete set null,
  status          text not null default 'draft'
                  check (status in ('draft','submitted','approved','superseded')),
  notes           text,
  created_by      uuid references app_users(id),
  approved_by     uuid references app_users(id),
  approved_at     timestamptz,
  created_at      timestamptz not null default now(),
  unique (drawing_id, revision)
);
create index idx_drawrev_drawing on drawing_revisions(drawing_id, created_at);

do $$
declare t text;
  tbls text[] := array['drawings','drawing_revisions'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0015_rfis.sql ==========
-- ============================================================================
-- BuildCraft 0015 — RFIs (requests for information). Raised against a project
-- (optionally a drawing), assigned a ball-in-court, answered, closed/reopened.
-- Tenant-scoped forced RLS; the API enforces membership/permissions + lifecycle.
-- ============================================================================

create table rfis (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  project_id      uuid not null references projects(id) on delete cascade,
  number          text not null,
  subject         text not null,
  question        text not null,
  drawing_id      uuid references drawings(id) on delete set null,
  raised_by       uuid references app_users(id),
  assignee_id     uuid references app_users(id),
  status          text not null default 'open' check (status in ('open','answered','closed')),
  priority        text not null default 'medium' check (priority in ('low','medium','high')),
  due_date        date,
  answer          text,
  answered_by     uuid references app_users(id),
  answered_at     timestamptz,
  closed_by       uuid references app_users(id),
  closed_at       timestamptz,
  media_asset_id  uuid references media_assets(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         int not null default 1,
  unique (project_id, number)
);
create index idx_rfi_project on rfis(org_id, project_id, status, created_at desc);

create trigger trg_rfi_updated before update on rfis
  for each row execute function set_updated_at();

alter table rfis enable row level security;
alter table rfis force row level security;
create policy rfi_sel on rfis for select using (org_id = current_org_id());
create policy rfi_ins on rfis for insert with check (org_id = current_org_id());
create policy rfi_upd on rfis for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy rfi_del on rfis for delete using (org_id = current_org_id());
grant select, insert, update, delete on rfis to buildcraft_runtime;

-- ========== 0016_procurement.sql ==========
-- ============================================================================
-- BuildCraft 0016 — procurement (phase 4, slice 1): vendor directory + material
-- requests with line items and an approval lifecycle. Tenant-scoped forced RLS;
-- the API enforces membership/permissions + lifecycle. (POs/GRNs/stock ledger
-- come in a later slice and reuse these.)
-- ============================================================================

create table vendors (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  name           text not null,
  contact_email  text,
  phone          text,
  status         text not null default 'active' check (status in ('active','inactive')),
  created_by     uuid references app_users(id),
  created_at     timestamptz not null default now(),
  unique (org_id, name)
);
create index idx_vendor_org on vendors(org_id);

alter table vendors enable row level security;
alter table vendors force row level security;
create policy vendor_sel on vendors for select using (org_id = current_org_id());
create policy vendor_ins on vendors for insert with check (org_id = current_org_id());
create policy vendor_upd on vendors for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy vendor_del on vendors for delete using (org_id = current_org_id());
grant select, insert, update, delete on vendors to buildcraft_runtime;

create table material_requests (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  number        text not null,
  title         text not null,
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  needed_by     date,
  notes         text,
  requested_by  uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, number)
);
create index idx_mr_project on material_requests(org_id, project_id, status, created_at desc);

create trigger trg_mr_updated before update on material_requests
  for each row execute function set_updated_at();

create table material_request_items (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  mr_id        uuid not null references material_requests(id) on delete cascade,
  description  text not null,
  quantity     numeric(18,4) not null check (quantity > 0),
  unit         text not null default 'nos',
  created_at   timestamptz not null default now()
);
create index idx_mri_mr on material_request_items(mr_id);

do $$
declare t text;
  tbls text[] := array['material_requests','material_request_items'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0017_inventory.sql ==========
-- ============================================================================
-- BuildCraft 0017 — procurement execution + inventory. Purchase orders, goods
-- receipts, and a TRANSACTION-BASED stock ledger: every movement is an immutable
-- row (in / out / adjust) carrying balance_after — balances are never overwritten
-- in place (spec §4). Tenant-scoped forced RLS.
-- ============================================================================

create table purchase_orders (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  project_id  uuid not null references projects(id) on delete cascade,
  number      text not null,
  vendor_id   uuid references vendors(id) on delete set null,
  mr_id       uuid references material_requests(id) on delete set null,
  status      text not null default 'draft'
              check (status in ('draft','issued','received','cancelled')),
  total       numeric(18,4) not null default 0,
  created_by  uuid references app_users(id),
  issued_by   uuid references app_users(id),
  issued_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     int not null default 1,
  unique (project_id, number)
);
create index idx_po_project on purchase_orders(org_id, project_id, status);

create trigger trg_po_updated before update on purchase_orders
  for each row execute function set_updated_at();

create table purchase_order_items (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  po_id         uuid not null references purchase_orders(id) on delete cascade,
  description   text not null,
  quantity      numeric(18,4) not null check (quantity > 0),
  unit          text not null default 'nos',
  unit_price    numeric(18,4) not null default 0,
  received_qty  numeric(18,4) not null default 0,
  created_at    timestamptz not null default now()
);
create index idx_poi_po on purchase_order_items(po_id);

create table goods_receipts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  project_id  uuid not null references projects(id) on delete cascade,
  po_id       uuid not null references purchase_orders(id) on delete cascade,
  number      text not null,
  notes       text,
  received_by uuid references app_users(id),
  created_at  timestamptz not null default now(),
  unique (project_id, number)
);
create index idx_grn_po on goods_receipts(po_id);

create table goods_receipt_items (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references organizations(id) on delete cascade,
  grn_id             uuid not null references goods_receipts(id) on delete cascade,
  po_item_id         uuid not null references purchase_order_items(id) on delete cascade,
  quantity_received  numeric(18,4) not null check (quantity_received > 0),
  created_at         timestamptz not null default now()
);
create index idx_grni_grn on goods_receipt_items(grn_id);

-- Append-only stock ledger: one row per movement; balance_after is a snapshot.
create table stock_ledger (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  item_key      text not null,
  direction     text not null check (direction in ('in','out','adjust')),
  quantity      numeric(18,4) not null,
  unit          text not null default 'nos',
  balance_after numeric(18,4) not null,
  ref_type      text,
  ref_id        uuid,
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now()
);
create index idx_ledger_item on stock_ledger(org_id, project_id, item_key, created_at);

do $$
declare t text;
  tbls text[] := array['purchase_orders','purchase_order_items','goods_receipts','goods_receipt_items','stock_ledger'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;
-- The stock ledger is append-only: no UPDATE/DELETE for the runtime role.
revoke update, delete on stock_ledger from buildcraft_runtime;

-- ========== 0018_finance.sql ==========
-- ============================================================================
-- BuildCraft 0018 — finance (phase 5, slice 1): cost codes, project budget lines,
-- and expenses. Money is numeric(18,4) (decimal-safe, never float). Approved
-- expenses are immutable — corrections go through a reversal entry, not an UPDATE.
-- Maker-checker (approver ≠ creator) and no self-approval are enforced in the API.
-- Tenant-scoped forced RLS.
-- ============================================================================

create table cost_codes (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  code        text not null,
  name        text not null,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now(),
  unique (org_id, code)
);
create index idx_costcode_org on cost_codes(org_id);

create table budget_lines (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  cost_code_id  uuid not null references cost_codes(id) on delete cascade,
  amount        numeric(18,4) not null default 0,
  updated_at    timestamptz not null default now(),
  unique (project_id, cost_code_id)
);
create index idx_budget_project on budget_lines(project_id);

create table expenses (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  cost_code_id  uuid references cost_codes(id) on delete set null,
  number        text not null,
  description   text not null,
  amount        numeric(18,4) not null,
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  reverses_id   uuid references expenses(id) on delete set null,
  incurred_on   date,
  created_by    uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, number)
);
create index idx_expense_project on expenses(org_id, project_id, status);

create trigger trg_expense_updated before update on expenses
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['cost_codes','budget_lines','expenses'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0019_billing.sql ==========
-- ============================================================================
-- BuildCraft 0019 — billing / accounts-payable (phase 5, slice 2): vendor
-- invoices and payments against them. Money is numeric(18,4) (decimal-safe).
-- Approved invoices and payments are immutable. Maker-checker (approver ≠
-- creator, no self-approval) is enforced in the API. A payment may only settle
-- an APPROVED invoice, and approved payments may never exceed the invoice total
-- (amount + tax). Tenant-scoped forced RLS.
-- ============================================================================

create table vendor_invoices (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  vendor_id     uuid not null references vendors(id) on delete restrict,
  po_id         uuid references purchase_orders(id) on delete set null,
  number        text not null,                       -- INV-NNNN per project
  vendor_ref    text,                                -- the vendor's own invoice no.
  description   text not null,
  amount        numeric(18,4) not null check (amount >= 0),
  tax_amount    numeric(18,4) not null default 0 check (tax_amount >= 0),
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  invoice_date  date,
  due_date      date,
  created_by    uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, number)
);
create index idx_vinv_project on vendor_invoices(org_id, project_id, status);

create table payments (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  invoice_id    uuid not null references vendor_invoices(id) on delete cascade,
  number        text not null,                       -- PAY-NNNN per project
  amount        numeric(18,4) not null check (amount > 0),
  method        text not null default 'bank'
                check (method in ('bank','cash','cheque','upi','card')),
  reference     text,
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  paid_on       date,
  created_by    uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, number)
);
create index idx_pay_invoice on payments(invoice_id, status);

create trigger trg_vinv_updated before update on vendor_invoices
  for each row execute function set_updated_at();
create trigger trg_pay_updated before update on payments
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['vendor_invoices','payments'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0020_contracts.sql ==========
-- ============================================================================
-- BuildCraft 0020 — contracts & change orders (phase 5, slice 3). A contract
-- carries an original value; approved change orders (positive or negative)
-- adjust it, giving a revised value = original + Σ approved change orders.
-- Money is numeric(18,4). Approved change orders are immutable. Change-order
-- approval is maker-checker (approver ≠ creator). Change orders may only be
-- raised against an ACTIVE contract. Tenant-scoped forced RLS.
-- ============================================================================

create table contracts (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  project_id     uuid not null references projects(id) on delete cascade,
  number         text not null,                       -- CON-NNNN per project
  title          text not null,
  counterparty   text not null,                       -- client or subcontractor
  kind           text not null default 'client' check (kind in ('client','subcontract')),
  original_value numeric(18,4) not null default 0 check (original_value >= 0),
  status         text not null default 'draft'
                 check (status in ('draft','active','closed','cancelled')),
  start_date     date,
  end_date       date,
  created_by     uuid references app_users(id),
  activated_by   uuid references app_users(id),
  activated_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        int not null default 1,
  unique (project_id, number)
);
create index idx_contract_project on contracts(org_id, project_id, status);

create table change_orders (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  contract_id   uuid not null references contracts(id) on delete cascade,
  number        text not null,                        -- CO-NNNN per contract
  description   text not null,
  amount        numeric(18,4) not null,               -- may be negative (deduction)
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  created_by    uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (contract_id, number)
);
create index idx_co_contract on change_orders(contract_id, status);

create trigger trg_contract_updated before update on contracts
  for each row execute function set_updated_at();
create trigger trg_co_updated before update on change_orders
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['contracts','change_orders'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0021_ra_bills.sql ==========
-- ============================================================================
-- BuildCraft 0021 — RA (running-account) bills: progress billing against a
-- contract (phase 5, slice 4). Each bill claims a gross work value for a period;
-- retention is withheld, leaving a net payable. Bills are certified via
-- maker-checker (certifier ≠ creator). Certified bills are immutable. Certified
-- gross across a contract may never exceed the revised contract value (original
-- + Σ approved change orders). Money is numeric(18,4). Tenant-scoped forced RLS.
-- ============================================================================

create table ra_bills (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  project_id       uuid not null references projects(id) on delete cascade,
  contract_id      uuid not null references contracts(id) on delete cascade,
  number           text not null,                      -- RA-NNNN per contract
  description      text not null,
  period_label     text,                               -- e.g. "Nov 2026"
  gross_amount     numeric(18,4) not null check (gross_amount >= 0),
  retention_pct    numeric(6,3) not null default 0 check (retention_pct >= 0 and retention_pct <= 100),
  retention_amount numeric(18,4) not null default 0,   -- derived, stored for immutability
  net_amount       numeric(18,4) not null default 0,   -- gross - retention
  status           text not null default 'draft'
                   check (status in ('draft','submitted','certified','rejected')),
  created_by       uuid references app_users(id),
  certified_by     uuid references app_users(id),
  certified_at     timestamptz,
  reject_reason    text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          int not null default 1,
  unique (contract_id, number)
);
create index idx_rabill_project on ra_bills(org_id, project_id, status);
create index idx_rabill_contract on ra_bills(contract_id, status);

create trigger trg_rabill_updated before update on ra_bills
  for each row execute function set_updated_at();

alter table ra_bills enable row level security;
alter table ra_bills force row level security;
create policy ra_bills_sel on ra_bills for select using (org_id = current_org_id());
create policy ra_bills_ins on ra_bills for insert with check (org_id = current_org_id());
create policy ra_bills_upd on ra_bills for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy ra_bills_del on ra_bills for delete using (org_id = current_org_id());
grant select, insert, update, delete on ra_bills to buildcraft_runtime;

-- ========== 0022_receipts.sql ==========
-- ============================================================================
-- BuildCraft 0022 — client receipts: cash-in against certified RA bills
-- (phase 5, slice 5). A receipt settles part or all of a certified RA bill's
-- NET amount. Receipts are approved via maker-checker (approver ≠ creator), are
-- immutable once approved, and approved receipts may never exceed the bill's net
-- amount. Money is numeric(18,4). Tenant-scoped forced RLS.
-- ============================================================================

create table receipts (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  ra_bill_id    uuid not null references ra_bills(id) on delete cascade,
  number        text not null,                         -- RCP-NNNN per project
  amount        numeric(18,4) not null check (amount > 0),
  method        text not null default 'bank'
                check (method in ('bank','cash','cheque','upi','card')),
  reference     text,
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  received_on   date,
  created_by    uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, number)
);
create index idx_receipt_bill on receipts(ra_bill_id, status);
create index idx_receipt_project on receipts(org_id, project_id, status);

create trigger trg_receipt_updated before update on receipts
  for each row execute function set_updated_at();

alter table receipts enable row level security;
alter table receipts force row level security;
create policy receipts_sel on receipts for select using (org_id = current_org_id());
create policy receipts_ins on receipts for insert with check (org_id = current_org_id());
create policy receipts_upd on receipts for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy receipts_del on receipts for delete using (org_id = current_org_id());
grant select, insert, update, delete on receipts to buildcraft_runtime;

-- ========== 0023_estimates.sql ==========
-- ============================================================================
-- BuildCraft 0023 — estimates / bill of quantities (phase 5, slice 7). An
-- estimate is a priced list of work items (quantity × rate = amount) for a
-- project; the estimate total is the sum of its item amounts. Items are editable
-- only while the estimate is a draft. Estimates are approved via maker-checker
-- (approver ≠ creator) and are immutable once approved. Money is numeric(18,4).
-- Tenant-scoped forced RLS.
-- ============================================================================

create table estimates (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  number        text not null,                        -- EST-NNNN per project
  title         text not null,
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  created_by    uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, number)
);
create index idx_estimate_project on estimates(org_id, project_id, status);

create table estimate_items (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  estimate_id  uuid not null references estimates(id) on delete cascade,
  description  text not null,
  unit         text not null default 'nos',
  quantity     numeric(18,4) not null default 0 check (quantity >= 0),
  rate         numeric(18,4) not null default 0 check (rate >= 0),
  amount       numeric(18,4) not null default 0,      -- derived = quantity × rate
  sort_order   int not null default 0,
  created_at   timestamptz not null default now()
);
create index idx_estimate_item_est on estimate_items(estimate_id);

create trigger trg_estimate_updated before update on estimates
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['estimates','estimate_items'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0024_tax.sql ==========
-- ============================================================================
-- BuildCraft 0024 — GST / TDS on vendor invoices (phase 5, slice 8): India-first
-- indirect-tax and withholding handling layered onto the existing accounts-
-- payable module (0019). All money is numeric(18,4) (decimal-safe) and the tax
-- breakdown is STORED (not recomputed on read) so an approved invoice stays
-- immutable exactly as certified.
--
-- Model (all server-computed from the taxable value = vendor_invoices.amount):
--   • GST is an INPUT tax ADDED to what is payable to the vendor. gst_amount is
--     mirrored into the pre-existing tax_amount column so invoice gross
--     (amount + tax_amount) is unchanged for every caller that predates this
--     migration. Treatment splits the GST:
--        intra-state → CGST + SGST (half each; any rounding paisa lands on CGST)
--        inter-state → IGST (full)
--        none        → no GST (gst_amount = 0)
--   • TDS is tax DEDUCTED AT SOURCE: withheld from the vendor and remitted to the
--     government, so it REDUCES the vendor's net payable. tds_amount is computed
--     on the taxable value (standard Indian treatment) under a section code.
--   • net payable to the vendor = amount + tax_amount − tds_amount. Payments
--     (0019) are capped at this net, not at the gross.
--
-- Defaults (rate 0, treatment 'none') make this a no-op for existing invoices
-- and for every existing billing test: net payable collapses back to the gross.
-- ============================================================================

alter table vendor_invoices
  add column gst_rate      numeric(6,3)  not null default 0 check (gst_rate >= 0 and gst_rate <= 100),
  add column gst_treatment text          not null default 'none'
                                          check (gst_treatment in ('none','intra','inter')),
  add column cgst          numeric(18,4) not null default 0 check (cgst >= 0),
  add column sgst          numeric(18,4) not null default 0 check (sgst >= 0),
  add column igst          numeric(18,4) not null default 0 check (igst >= 0),
  add column tds_section   text,
  add column tds_rate      numeric(6,3)  not null default 0 check (tds_rate >= 0 and tds_rate <= 100),
  add column tds_amount    numeric(18,4) not null default 0 check (tds_amount >= 0);

-- Integrity: when a GST treatment is set, the split must reconcile exactly to
-- the mirrored tax_amount; under 'none' the split stays zero while tax_amount
-- may still hold a legacy flat tax. TDS (withheld) can never exceed the gross.
alter table vendor_invoices
  add constraint vinv_gst_split_reconciles
    check (gst_treatment = 'none' or cgst + sgst + igst = tax_amount),
  add constraint vinv_gst_none_no_split
    check (gst_treatment <> 'none' or (cgst = 0 and sgst = 0 and igst = 0)),
  add constraint vinv_tds_within_gross
    check (tds_amount <= amount + tax_amount);

-- ========== 0025_ra_bill_tax.sql ==========
-- ============================================================================
-- BuildCraft 0025 — GST / TDS on RA bills (phase 5, slice 9): the accounts-
-- receivable counterpart of 0024. An RA bill is a tax invoice to the client, so
-- GST here is an OUTPUT liability (what we owe the government on the sale) and
-- the TDS is deducted BY the client from our payment (a credit we can claim).
-- All money is numeric(18,4); the breakdown is STORED so a certified bill stays
-- immutable exactly as certified.
--
-- Model (server-computed from gross_amount = the taxable work value):
--   • GST output is ADDED on top of the gross. gst_amount = cgst + sgst + igst,
--     split by place of supply (intra → CGST+SGST, inter → IGST).
--   • Retention (0021) is still withheld on the pre-GST gross.
--   • TDS is deducted by the client on the gross, reducing the cash we receive.
--   • net_receivable = gross + GST − retention − TDS. This is what receipts
--     (0022) settle against. With the defaults (no GST, no TDS) it collapses to
--     the existing net_amount (gross − retention), so pre-0025 bills, receipts,
--     and every existing test are untouched.
-- ============================================================================

alter table ra_bills
  add column gst_rate       numeric(6,3)  not null default 0 check (gst_rate >= 0 and gst_rate <= 100),
  add column gst_treatment  text          not null default 'none'
                                           check (gst_treatment in ('none','intra','inter')),
  add column cgst           numeric(18,4) not null default 0 check (cgst >= 0),
  add column sgst           numeric(18,4) not null default 0 check (sgst >= 0),
  add column igst           numeric(18,4) not null default 0 check (igst >= 0),
  add column gst_amount     numeric(18,4) not null default 0 check (gst_amount >= 0),
  add column tds_section    text,
  add column tds_rate       numeric(6,3)  not null default 0 check (tds_rate >= 0 and tds_rate <= 100),
  add column tds_amount     numeric(18,4) not null default 0 check (tds_amount >= 0),
  add column net_receivable numeric(18,4) not null default 0;

-- Backfill the receivable for any pre-existing bills: with no GST/TDS it is just
-- the net of retention already stored.
update ra_bills set net_receivable = net_amount;

alter table ra_bills
  add constraint rabill_gst_split_reconciles
    check (gst_treatment = 'none' or cgst + sgst + igst = gst_amount),
  add constraint rabill_gst_none_no_split
    check (gst_treatment <> 'none' or (cgst = 0 and sgst = 0 and igst = 0 and gst_amount = 0)),
  add constraint rabill_tds_within_gross
    check (tds_amount <= gross_amount + gst_amount),
  add constraint rabill_net_receivable_derived
    check (net_receivable = gross_amount + gst_amount - retention_amount - tds_amount);

-- ========== 0026_contractor_bills.sql ==========
-- ============================================================================
-- BuildCraft 0026 — contractor (subcontractor) bills (phase 5, slice 10): the
-- payable-side running-account bill. A subcontractor bills us for a period's
-- work against a work order / subcontract; we withhold retention, the sub
-- charges us GST (an INPUT credit), and we deduct TDS at source. Bills are
-- certified via maker-checker (certifier ≠ preparer); certified bills are
-- immutable. When the bill is tied to a contract (the subcontract), cumulative
-- certified gross may not exceed that contract's revised value. All money is
-- numeric(18,4); the GST/TDS breakdown and net payable are STORED so a certified
-- bill stays immutable exactly as certified. Tenant-scoped forced RLS.
--
--   net_payable = gross + input GST − retention − TDS deducted
-- With no GST/TDS it is gross − retention, mirroring the RA-bill model (0025).
-- ============================================================================

create table contractor_bills (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  project_id       uuid not null references projects(id) on delete cascade,
  vendor_id        uuid not null references vendors(id) on delete restrict,
  contract_id      uuid references contracts(id) on delete set null, -- the subcontract, if tracked
  number           text not null,                      -- CB-NNNN per project
  description      text not null,
  period_label     text,
  gross_amount     numeric(18,4) not null check (gross_amount >= 0),
  retention_pct    numeric(6,3)  not null default 0 check (retention_pct >= 0 and retention_pct <= 100),
  retention_amount numeric(18,4) not null default 0,
  net_amount       numeric(18,4) not null default 0,   -- gross − retention
  gst_rate         numeric(6,3)  not null default 0 check (gst_rate >= 0 and gst_rate <= 100),
  gst_treatment    text          not null default 'none' check (gst_treatment in ('none','intra','inter')),
  cgst             numeric(18,4) not null default 0 check (cgst >= 0),
  sgst             numeric(18,4) not null default 0 check (sgst >= 0),
  igst             numeric(18,4) not null default 0 check (igst >= 0),
  gst_amount       numeric(18,4) not null default 0 check (gst_amount >= 0),
  tds_section      text,
  tds_rate         numeric(6,3)  not null default 0 check (tds_rate >= 0 and tds_rate <= 100),
  tds_amount       numeric(18,4) not null default 0 check (tds_amount >= 0),
  net_payable      numeric(18,4) not null default 0,
  status           text not null default 'draft'
                   check (status in ('draft','submitted','certified','rejected')),
  created_by       uuid references app_users(id),
  certified_by     uuid references app_users(id),
  certified_at     timestamptz,
  reject_reason    text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          int not null default 1,
  unique (project_id, number),
  constraint cbill_gst_split_reconciles
    check (gst_treatment = 'none' or cgst + sgst + igst = gst_amount),
  constraint cbill_gst_none_no_split
    check (gst_treatment <> 'none' or (cgst = 0 and sgst = 0 and igst = 0 and gst_amount = 0)),
  constraint cbill_tds_within_gross
    check (tds_amount <= gross_amount + gst_amount),
  constraint cbill_net_payable_derived
    check (net_payable = gross_amount + gst_amount - retention_amount - tds_amount)
);
create index idx_cbill_project on contractor_bills(org_id, project_id, status);
create index idx_cbill_vendor on contractor_bills(vendor_id, status);
create index idx_cbill_contract on contractor_bills(contract_id, status);

create trigger trg_cbill_updated before update on contractor_bills
  for each row execute function set_updated_at();

alter table contractor_bills enable row level security;
alter table contractor_bills force row level security;
create policy contractor_bills_sel on contractor_bills for select using (org_id = current_org_id());
create policy contractor_bills_ins on contractor_bills for insert with check (org_id = current_org_id());
create policy contractor_bills_upd on contractor_bills for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy contractor_bills_del on contractor_bills for delete using (org_id = current_org_id());
grant select, insert, update, delete on contractor_bills to buildcraft_runtime;

-- ========== 0027_contractor_bill_payments.sql ==========
-- ============================================================================
-- BuildCraft 0027 — contractor-bill payments: cash-out against certified
-- contractor (subcontractor) bills (phase 5, slice 11). A payment settles part
-- or all of a certified contractor bill's NET PAYABLE (gross + input GST −
-- retention − TDS). Payments are approved via maker-checker (approver ≠
-- creator), are immutable once approved, and Σ approved payments may never
-- exceed the bill's net payable. Money is numeric(18,4). Tenant-scoped forced
-- RLS. This is the payable-side mirror of client receipts (0022).
-- ============================================================================

create table contractor_bill_payments (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references organizations(id) on delete cascade,
  project_id         uuid not null references projects(id) on delete cascade,
  contractor_bill_id uuid not null references contractor_bills(id) on delete cascade,
  number             text not null,                     -- CBP-NNNN per project
  amount             numeric(18,4) not null check (amount > 0),
  method             text not null default 'bank'
                     check (method in ('bank','cash','cheque','upi','card')),
  reference          text,
  status             text not null default 'draft'
                     check (status in ('draft','submitted','approved','rejected')),
  paid_on            date,
  created_by         uuid references app_users(id),
  approved_by        uuid references app_users(id),
  approved_at        timestamptz,
  reject_reason      text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            int not null default 1,
  unique (project_id, number)
);
create index idx_cbpay_bill on contractor_bill_payments(contractor_bill_id, status);
create index idx_cbpay_project on contractor_bill_payments(org_id, project_id, status);

create trigger trg_cbpay_updated before update on contractor_bill_payments
  for each row execute function set_updated_at();

alter table contractor_bill_payments enable row level security;
alter table contractor_bill_payments force row level security;
create policy cbpay_sel on contractor_bill_payments for select using (org_id = current_org_id());
create policy cbpay_ins on contractor_bill_payments for insert with check (org_id = current_org_id());
create policy cbpay_upd on contractor_bill_payments for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy cbpay_del on contractor_bill_payments for delete using (org_id = current_org_id());
grant select, insert, update, delete on contractor_bill_payments to buildcraft_runtime;

-- ========== 0028_planning.sql ==========
-- ============================================================================
-- BuildCraft 0028 — resource / Gantt planning (phase 5, slice 12). The project
-- schedule: a WBS of activities, the dependency network between them, and the
-- resources assigned to each. The critical path, early/late dates and float are
-- COMPUTED on read by the CPM engine (common/planning/cpm.ts) from durations +
-- dependencies, so they never go stale in storage; only the inputs, progress,
-- actuals and an optional captured baseline are persisted.
--
--   • schedule_activities   — the Gantt rows (WBS hierarchy, duration, %, dates)
--   • activity_dependencies — FS/SS/FF/SF links with lag (the CPM network)
--   • activity_resources    — labour/equipment/material/subcontractor + cost
--
-- Durations and lags are whole days (int); money/units are numeric. All three
-- tables are tenant-scoped with forced RLS.
-- ============================================================================

create table schedule_activities (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  project_id       uuid not null references projects(id) on delete cascade,
  parent_id        uuid references schedule_activities(id) on delete cascade, -- WBS / summary task
  wbs_code         text,
  name             text not null,
  duration_days    int  not null default 1 check (duration_days >= 0),
  is_milestone     boolean not null default false,
  percent_complete numeric(5,2) not null default 0 check (percent_complete >= 0 and percent_complete <= 100),
  status           text not null default 'not_started'
                   check (status in ('not_started','in_progress','completed')),
  actual_start     date,
  actual_finish    date,
  baseline_start   date,
  baseline_finish  date,
  sort_order       int not null default 0,
  created_by       uuid references app_users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          int not null default 1,
  constraint act_milestone_zero_duration check (is_milestone = false or duration_days = 0),
  constraint act_actual_window check (actual_finish is null or actual_start is null or actual_finish >= actual_start),
  constraint act_baseline_window check (baseline_finish is null or baseline_start is null or baseline_finish >= baseline_start)
);
create index idx_act_project on schedule_activities(org_id, project_id, sort_order);
create index idx_act_parent on schedule_activities(parent_id);

create trigger trg_act_updated before update on schedule_activities
  for each row execute function set_updated_at();

alter table schedule_activities enable row level security;
alter table schedule_activities force row level security;
create policy schedule_activities_sel on schedule_activities for select using (org_id = current_org_id());
create policy schedule_activities_ins on schedule_activities for insert with check (org_id = current_org_id());
create policy schedule_activities_upd on schedule_activities for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy schedule_activities_del on schedule_activities for delete using (org_id = current_org_id());
grant select, insert, update, delete on schedule_activities to buildcraft_runtime;

-- --- Dependency network (the CPM edges) -------------------------------------
create table activity_dependencies (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  project_id     uuid not null references projects(id) on delete cascade,
  predecessor_id uuid not null references schedule_activities(id) on delete cascade,
  successor_id   uuid not null references schedule_activities(id) on delete cascade,
  dep_type       text not null default 'FS' check (dep_type in ('FS','SS','FF','SF')),
  lag_days       int  not null default 0,
  created_at     timestamptz not null default now(),
  unique (predecessor_id, successor_id),
  constraint dep_not_self check (predecessor_id <> successor_id)
);
create index idx_dep_project on activity_dependencies(org_id, project_id);
create index idx_dep_pred on activity_dependencies(predecessor_id);
create index idx_dep_succ on activity_dependencies(successor_id);

alter table activity_dependencies enable row level security;
alter table activity_dependencies force row level security;
create policy activity_dependencies_sel on activity_dependencies for select using (org_id = current_org_id());
create policy activity_dependencies_ins on activity_dependencies for insert with check (org_id = current_org_id());
create policy activity_dependencies_upd on activity_dependencies for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy activity_dependencies_del on activity_dependencies for delete using (org_id = current_org_id());
grant select, insert, update, delete on activity_dependencies to buildcraft_runtime;

-- --- Resource assignments ---------------------------------------------------
create table activity_resources (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  activity_id   uuid not null references schedule_activities(id) on delete cascade,
  resource_type text not null check (resource_type in ('labor','equipment','material','subcontractor')),
  name          text not null,
  user_id       uuid references app_users(id),   -- an assigned person, if any
  vendor_id     uuid references vendors(id),      -- a supplier/subcontractor, if any
  units         numeric(12,3) not null default 1 check (units >= 0),
  rate          numeric(18,4) not null default 0 check (rate >= 0),   -- cost per unit per day
  planned_cost  numeric(18,4) not null default 0 check (planned_cost >= 0), -- units × rate × duration
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1
);
create index idx_ares_activity on activity_resources(activity_id);
create index idx_ares_project on activity_resources(org_id, project_id);

create trigger trg_ares_updated before update on activity_resources
  for each row execute function set_updated_at();

alter table activity_resources enable row level security;
alter table activity_resources force row level security;
create policy activity_resources_sel on activity_resources for select using (org_id = current_org_id());
create policy activity_resources_ins on activity_resources for insert with check (org_id = current_org_id());
create policy activity_resources_upd on activity_resources for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy activity_resources_del on activity_resources for delete using (org_id = current_org_id());
grant select, insert, update, delete on activity_resources to buildcraft_runtime;

-- ========== 0029_submittals.sql ==========
-- ============================================================================
-- BuildCraft 0029 — submittals (phase 3, document management). The contractor
-- submits shop drawings / product data / samples / mock-ups against a spec
-- section for the design team's review; the reviewer returns a disposition
-- (approved · approved as noted · revise & resubmit · rejected). A rejected or
-- revise disposition is answered with a new REVISION (resubmittal); an approved
-- one closes the submittal and becomes its current revision. Review is
-- maker-checker — the reviewer may not be the person who submitted the revision.
-- Files are the verified media_assets from the two-stage upload pipeline.
-- A ball-in-court tracks who the submittal is currently with. Tenant-scoped
-- forced RLS; the API enforces membership / permissions / lifecycle.
-- ============================================================================

create table submittals (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references organizations(id) on delete cascade,
  project_id          uuid not null references projects(id) on delete cascade,
  number              text not null,                 -- SUB-NNN per project
  title               text not null,
  spec_section        text,                          -- e.g. "03 30 00"
  submittal_type      text not null default 'shop_drawing'
                      check (submittal_type in ('shop_drawing','product_data','samples','mockup','other')),
  status              text not null default 'open'
                      check (status in ('open','closed')),
  ball_in_court       uuid references app_users(id),  -- who it is currently with
  required_by         date,                           -- needed-on-site date (lead-time planning)
  current_revision_id uuid,                            -- the accepted current revision
  created_by          uuid references app_users(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  version             int not null default 1,
  unique (project_id, number)
);
create index idx_submittal_project on submittals(org_id, project_id, status, created_at desc);

create trigger trg_submittal_updated before update on submittals
  for each row execute function set_updated_at();

create table submittal_revisions (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  submittal_id   uuid not null references submittals(id) on delete cascade,
  revision       text not null,                       -- '0','1','2'… (auto, per submittal)
  media_asset_id uuid references media_assets(id) on delete set null,
  notes          text,                                -- contractor transmittal notes
  status         text not null default 'draft'
                 check (status in ('draft','submitted','reviewed')),
  disposition    text check (disposition in ('approved','approved_as_noted','revise_and_resubmit','rejected')),
  review_notes   text,
  submitted_by   uuid references app_users(id),
  submitted_at   timestamptz,
  reviewed_by    uuid references app_users(id),
  reviewed_at    timestamptz,
  created_by     uuid references app_users(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        int not null default 1,
  unique (submittal_id, revision),
  -- a disposition exists exactly when the revision has been reviewed
  constraint subrev_disposition_iff_reviewed
    check ((status = 'reviewed') = (disposition is not null))
);
create index idx_subrev_submittal on submittal_revisions(submittal_id, created_at);

create trigger trg_subrev_updated before update on submittal_revisions
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['submittals','submittal_revisions'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0030_ncrs.sql ==========
-- ============================================================================
-- BuildCraft 0030 — non-conformance reports (NCRs) (phase 3, quality). A record
-- that executed work or delivered material does not conform to the drawings,
-- specification or an agreed standard. Raised (often off a failed inspection),
-- assigned to a responsible party, given a disposition (rework · repair · use as
-- is · scrap · reject) with a corrective & preventive action, then VERIFIED and
-- closed. Verification is maker-checker — the verifier may not be the person who
-- raised the NCR, and needs `ncr:verify`. Photo evidence is a verified
-- media_asset; an NCR may reference the inspection that spawned it. Tenant-scoped
-- forced RLS; the API enforces membership / permissions / the state machine.
-- ============================================================================

create table ncrs (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references organizations(id) on delete cascade,
  project_id         uuid not null references projects(id) on delete cascade,
  number             text not null,                  -- NCR-NNN per project
  title              text not null,
  description        text not null,                  -- the nonconformity
  severity           text not null default 'major'
                     check (severity in ('minor','major','critical')),
  source             text not null default 'observation'
                     check (source in ('inspection','survey','audit','observation','other')),
  inspection_id      uuid references inspections(id) on delete set null,
  media_asset_id     uuid references media_assets(id) on delete set null,
  raised_by          uuid references app_users(id),
  assignee_id        uuid references app_users(id),   -- responsible party
  root_cause         text,
  disposition        text check (disposition in ('rework','repair','use_as_is','scrap','reject')),
  corrective_action  text,
  preventive_action  text,
  due_date           date,
  status             text not null default 'open'
                     check (status in ('open','in_progress','resolved','verified','closed')),
  resolved_by        uuid references app_users(id),
  resolved_at        timestamptz,
  verified_by        uuid references app_users(id),
  verified_at        timestamptz,
  closed_by          uuid references app_users(id),
  closed_at          timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            int not null default 1,
  unique (project_id, number),
  -- a disposition must accompany anything past in_progress
  constraint ncr_disposition_when_resolved
    check (status in ('open','in_progress') or disposition is not null)
);
create index idx_ncr_project on ncrs(org_id, project_id, status, created_at desc);
create index idx_ncr_assignee on ncrs(assignee_id, status);

create trigger trg_ncr_updated before update on ncrs
  for each row execute function set_updated_at();

alter table ncrs enable row level security;
alter table ncrs force row level security;
create policy ncr_sel on ncrs for select using (org_id = current_org_id());
create policy ncr_ins on ncrs for insert with check (org_id = current_org_id());
create policy ncr_upd on ncrs for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy ncr_del on ncrs for delete using (org_id = current_org_id());
grant select, insert, update, delete on ncrs to buildcraft_runtime;

-- ========== 0031_transmittals.sql ==========
-- ============================================================================
-- BuildCraft 0031 — transmittals (phase 3, document management). A formal cover
-- note recording that a set of controlled documents (drawings, submittals, NCRs
-- or other files) was ISSUED to a recipient on a date, for a stated purpose (for
-- construction / approval / review / information / record) by a method. The
-- transmittal is built in draft (items added/removed), then issued (frozen,
-- stamped with who/when), then acknowledged by the recipient side. Items are
-- polymorphic references into the document modules; existence is validated in
-- the API per type. Tenant-scoped forced RLS.
-- ============================================================================

create table transmittals (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  project_id       uuid not null references projects(id) on delete cascade,
  number           text not null,                  -- TRN-NNN per project
  subject          text not null,
  to_party         text not null,                  -- recipient (company/person)
  attention        text,                           -- attn: individual
  purpose          text not null default 'for_information'
                   check (purpose in ('for_construction','for_approval','for_review','for_information','for_record')),
  method           text not null default 'portal'
                   check (method in ('email','portal','hand','courier','post')),
  notes            text,
  status           text not null default 'draft'
                   check (status in ('draft','issued','acknowledged')),
  issued_by        uuid references app_users(id),
  issued_at        timestamptz,
  acknowledged_by  uuid references app_users(id),
  acknowledged_at  timestamptz,
  created_by       uuid references app_users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          int not null default 1,
  unique (project_id, number)
);
create index idx_transmittal_project on transmittals(org_id, project_id, status, created_at desc);

create trigger trg_transmittal_updated before update on transmittals
  for each row execute function set_updated_at();

create table transmittal_items (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  transmittal_id uuid not null references transmittals(id) on delete cascade,
  item_type      text not null check (item_type in ('drawing','submittal','ncr','other')),
  item_id        uuid,                              -- the referenced document (null only for 'other')
  description    text,
  copies         int not null default 1 check (copies > 0),
  media_asset_id uuid references media_assets(id) on delete set null,
  created_at     timestamptz not null default now(),
  -- a typed item must point at a document; an 'other' line need not
  constraint titem_id_required_for_typed check (item_type = 'other' or item_id is not null)
);
create index idx_titem_transmittal on transmittal_items(transmittal_id, created_at);

do $$
declare t text;
  tbls text[] := array['transmittals','transmittal_items'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0032_equipment.sql ==========
-- ============================================================================
-- BuildCraft 0032 — equipment / plant register (phase 4). The organization's
-- fleet of plant & machinery (owned or hired), assigned to projects, moved
-- through operational states (available → assigned → maintenance → retired), and
-- logged for usage, maintenance, breakdowns and transfers. Equipment is an
-- ORG-level resource (not project-scoped) so it can move between projects; logs
-- reference the project it was used on. Tenant-scoped forced RLS; the API
-- enforces permissions + the state machine.
-- ============================================================================

create table equipment (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references organizations(id) on delete cascade,
  code               text not null,                  -- EQP-NNN per org
  name               text not null,
  category           text not null default 'other'
                     check (category in ('excavator','crane','loader','vehicle','generator','pump','power_tool','other')),
  ownership          text not null default 'owned' check (ownership in ('owned','hired')),
  hire_vendor_id     uuid references vendors(id) on delete set null,
  daily_rate         numeric(18,4) not null default 0 check (daily_rate >= 0),
  status             text not null default 'available'
                     check (status in ('available','assigned','maintenance','retired')),
  current_project_id uuid references projects(id) on delete set null,
  notes              text,
  created_by         uuid references app_users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            int not null default 1,
  unique (org_id, code),
  -- only an assigned item is on a project; others carry no current project
  constraint equip_project_iff_assigned
    check ((status = 'assigned') = (current_project_id is not null))
);
create index idx_equipment_org on equipment(org_id, status);
create index idx_equipment_project on equipment(current_project_id);

create trigger trg_equipment_updated before update on equipment
  for each row execute function set_updated_at();

create table equipment_logs (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  equipment_id  uuid not null references equipment(id) on delete cascade,
  project_id    uuid references projects(id) on delete set null,
  log_type      text not null check (log_type in ('usage','maintenance','breakdown','transfer')),
  log_date      date not null default current_date,
  hours         numeric(10,2) not null default 0 check (hours >= 0),
  cost          numeric(18,4) not null default 0 check (cost >= 0),
  note          text,
  logged_by     uuid references app_users(id),
  created_at    timestamptz not null default now()
);
create index idx_equiplog_equipment on equipment_logs(equipment_id, log_date desc);

do $$
declare t text;
  tbls text[] := array['equipment','equipment_logs'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0033_rfqs.sql ==========
-- ============================================================================
-- BuildCraft 0033 — RFQs & vendor comparison (phase 4). A request-for-quotation
-- is raised for a project (optionally from an approved material request), lists
-- the items to be priced, and is sent to one or more invited vendors. Each
-- invited vendor records a quotation with a unit price per line; the buyer
-- compares them side by side and awards one quotation — which may then seed a
-- purchase order. Tenant-scoped forced RLS; the API enforces membership,
-- permissions, the lifecycle and the line-level money math.
-- ============================================================================

create table rfqs (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  project_id       uuid not null references projects(id) on delete cascade,
  number           text not null,                      -- RFQ-NNN per project
  title            text not null,
  mr_id            uuid references material_requests(id) on delete set null,
  status           text not null default 'draft'
                   check (status in ('draft','sent','awarded','cancelled')),
  due_date         date,
  notes            text,
  awarded_quote_id uuid,                               -- FK added after quotations exists
  created_by       uuid references app_users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          int not null default 1,
  unique (project_id, number),
  -- a quotation is recorded as awarded only when (and only when) the RFQ is awarded
  constraint rfq_award_iff_awarded check ((status = 'awarded') = (awarded_quote_id is not null))
);
create index idx_rfq_project on rfqs(org_id, project_id, status, created_at desc);

create trigger trg_rfq_updated before update on rfqs
  for each row execute function set_updated_at();

create table rfq_items (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  rfq_id       uuid not null references rfqs(id) on delete cascade,
  description  text not null,
  quantity     numeric(18,4) not null check (quantity > 0),
  unit         text not null default 'nos',
  created_at   timestamptz not null default now()
);
create index idx_rfqitem_rfq on rfq_items(rfq_id);

-- The vendors an RFQ was sent to, and whether they have responded.
create table rfq_vendors (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  rfq_id      uuid not null references rfqs(id) on delete cascade,
  vendor_id   uuid not null references vendors(id) on delete cascade,
  status      text not null default 'invited' check (status in ('invited','quoted','declined')),
  created_at  timestamptz not null default now(),
  unique (rfq_id, vendor_id)
);
create index idx_rfqvendor_rfq on rfq_vendors(rfq_id);

-- One quotation per vendor per RFQ (withdraw to re-quote).
create table quotations (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  rfq_id         uuid not null references rfqs(id) on delete cascade,
  vendor_id      uuid not null references vendors(id) on delete cascade,
  status         text not null default 'submitted' check (status in ('submitted','withdrawn')),
  total          numeric(18,4) not null default 0 check (total >= 0),
  lead_time_days int check (lead_time_days is null or lead_time_days >= 0),
  notes          text,
  submitted_by   uuid references app_users(id),
  submitted_at   timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        int not null default 1,
  unique (rfq_id, vendor_id)
);
create index idx_quote_rfq on quotations(rfq_id, status);

create trigger trg_quote_updated before update on quotations
  for each row execute function set_updated_at();

create table quotation_items (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  quotation_id  uuid not null references quotations(id) on delete cascade,
  rfq_item_id   uuid not null references rfq_items(id) on delete cascade,
  unit_price    numeric(18,4) not null default 0 check (unit_price >= 0),
  amount        numeric(18,4) not null default 0 check (amount >= 0),
  note          text,
  unique (quotation_id, rfq_item_id)
);
create index idx_quoteitem_quote on quotation_items(quotation_id);

-- Close the award loop now that quotations exists.
alter table rfqs add constraint rfqs_awarded_quote_fk
  foreign key (awarded_quote_id) references quotations(id) on delete set null;

do $$
declare t text;
  tbls text[] := array['rfqs','rfq_items','rfq_vendors','quotations','quotation_items'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0034_invoice_reconciliation.sql ==========
-- ============================================================================
-- BuildCraft 0034 — invoice reconciliation (phase 4). The classic three-way
-- match: a vendor invoice is checked against the purchase order it cites
-- (ordered value) and the goods actually received against that PO (received
-- value), accounting for other invoices already billed to the same PO. The
-- computed comparison is derived live from PO items / goods receipts; this table
-- stores the reviewer's decision (accept or dispute) together with a snapshot of
-- the numbers at the moment of the decision, for the audit trail. One
-- reconciliation per invoice. Tenant-scoped forced RLS; the API enforces
-- permissions, the PO link and maker-checker (reconciler ≠ invoice creator).
-- ============================================================================

create table invoice_reconciliations (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references organizations(id) on delete cascade,
  project_id           uuid not null references projects(id) on delete cascade,
  invoice_id           uuid not null references vendor_invoices(id) on delete cascade,
  po_id                uuid not null references purchase_orders(id) on delete cascade,
  -- snapshot of the three-way comparison at decision time (all pre-tax base amounts)
  ordered_amount       numeric(18,4) not null,
  received_amount      numeric(18,4) not null,
  invoiced_amount      numeric(18,4) not null,   -- total billed to the PO incl. this invoice
  this_invoice_amount  numeric(18,4) not null,
  ordered_variance     numeric(18,4) not null,   -- invoiced − ordered
  received_variance    numeric(18,4) not null,   -- invoiced − received
  tolerance            numeric(18,4) not null default 0 check (tolerance >= 0),
  result               text not null
                       check (result in ('matched','over_ordered','over_received','under_billed')),
  decision             text not null default 'pending'
                       check (decision in ('pending','accepted','disputed')),
  note                 text,
  reconciled_by        uuid references app_users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              int not null default 1,
  unique (invoice_id),
  -- a dispute must carry a reason
  constraint recon_dispute_needs_note check (decision <> 'disputed' or note is not null)
);
create index idx_recon_project on invoice_reconciliations(org_id, project_id, result, decision);
create index idx_recon_po on invoice_reconciliations(po_id);

create trigger trg_recon_updated before update on invoice_reconciliations
  for each row execute function set_updated_at();

alter table invoice_reconciliations enable row level security;
alter table invoice_reconciliations force row level security;
create policy recon_sel on invoice_reconciliations for select using (org_id = current_org_id());
create policy recon_ins on invoice_reconciliations for insert with check (org_id = current_org_id());
create policy recon_upd on invoice_reconciliations for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy recon_del on invoice_reconciliations for delete using (org_id = current_org_id());
grant select, insert, update, delete on invoice_reconciliations to buildcraft_runtime;

-- ========== 0035_assets.sql ==========
-- ============================================================================
-- BuildCraft 0035 — asset & warranty register with defect liability (phase 7).
-- The commissioned/handed-over assets of a project (HVAC units, lifts, pumps,
-- panels, fire systems…) — distinct from the movable plant in `equipment`.
-- Each asset carries its warranty window and defect-liability period (DLP); a
-- defect raised against it captures, at report time, whether it fell within
-- warranty / within DLP — a point-in-time commercial fact that must not drift
-- when dates are later edited. Tenant-scoped forced RLS; the API enforces
-- permissions, the defect state machine and maker-checker on verification.
-- ============================================================================

create table assets (
  id                     uuid primary key default gen_random_uuid(),
  org_id                 uuid not null references organizations(id) on delete cascade,
  project_id             uuid not null references projects(id) on delete cascade,
  tag                    text not null,                 -- ASSET-NNN per org
  name                   text not null,
  category               text not null default 'other'
                         check (category in ('mechanical','electrical','plumbing','hvac',
                                             'elevator','fire_safety','structural','finishes','other')),
  location               text,
  manufacturer           text,
  model                  text,
  serial_no              text,
  commissioned_at        date,
  warranty_start         date,
  warranty_end           date,
  defect_liability_until date,
  status                 text not null default 'active'
                         check (status in ('active','decommissioned')),
  notes                  text,
  created_by             uuid references app_users(id),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  version                int not null default 1,
  unique (org_id, tag),
  constraint asset_warranty_window
    check (warranty_end is null or warranty_start is null or warranty_end >= warranty_start),
  constraint asset_dlp_after_commission
    check (defect_liability_until is null or commissioned_at is null or defect_liability_until >= commissioned_at)
);
create index idx_assets_org on assets(org_id, status);
create index idx_assets_project on assets(project_id);

create trigger trg_assets_updated before update on assets
  for each row execute function set_updated_at();

create table asset_defects (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  asset_id        uuid not null references assets(id) on delete cascade,
  title           text not null,
  description     text,
  severity        text not null default 'medium'
                  check (severity in ('low','medium','high','critical')),
  status          text not null default 'open'
                  check (status in ('open','acknowledged','resolved','closed')),
  -- Point-in-time coverage captured when the defect was reported.
  within_warranty boolean not null default false,
  within_dlp      boolean not null default false,
  reported_at     timestamptz not null default now(),
  reported_by     uuid references app_users(id),
  resolution      text,
  resolved_at     timestamptz,
  resolved_by     uuid references app_users(id),
  closed_at       timestamptz,
  closed_by       uuid references app_users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         int not null default 1,
  -- A resolved/closed defect must carry its resolution text.
  constraint defect_resolution_when_resolved
    check (status not in ('resolved','closed') or resolution is not null),
  -- Maker-checker: whoever recorded the resolution cannot also close (verify) it.
  constraint defect_close_is_second_person
    check (closed_by is null or resolved_by is null or closed_by <> resolved_by)
);
create index idx_asset_defects_asset on asset_defects(asset_id, status);

create trigger trg_asset_defects_updated before update on asset_defects
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['assets','asset_defects'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0036_maintenance.sql ==========
-- ============================================================================
-- BuildCraft 0036 — planned preventive maintenance (PPM) for assets (phase 7).
-- Recurring maintenance schedules against the assets registered in 0035. A
-- schedule has a frequency and a next-due date; "running" PPM materialises a
-- work order for every active schedule that has come due and advances its
-- next-due date by one period. A work order is performed in the field, then
-- VERIFIED by a second person (maker-checker) — the hand that completed it
-- cannot also sign it off. Tenant-scoped forced RLS; the API enforces
-- permissions, the work-order state machine and the maker-checker rule.
-- ============================================================================

create table maintenance_schedules (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  asset_id       uuid not null references assets(id) on delete cascade,
  code           text not null,                 -- PPM-NNN per org
  title          text not null,
  instructions   text,
  frequency_days int  not null check (frequency_days between 1 and 3650),
  next_due       date not null,
  status         text not null default 'active'
                 check (status in ('active','paused')),
  created_by     uuid references app_users(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        int not null default 1,
  unique (org_id, code)
);
create index idx_ppm_sched_org on maintenance_schedules(org_id, status, next_due);
create index idx_ppm_sched_asset on maintenance_schedules(asset_id);

create trigger trg_ppm_sched_updated before update on maintenance_schedules
  for each row execute function set_updated_at();

create table maintenance_work_orders (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  schedule_id  uuid references maintenance_schedules(id) on delete set null, -- null = ad-hoc
  asset_id     uuid not null references assets(id) on delete cascade,
  code         text not null,                   -- WO-NNN per org
  title        text not null,
  due_date     date not null,
  status       text not null default 'open'
               check (status in ('open','completed','verified','cancelled')),
  notes        text,                             -- completion notes
  completed_at timestamptz,
  completed_by uuid references app_users(id),
  verified_at  timestamptz,
  verified_by  uuid references app_users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      int not null default 1,
  unique (org_id, code),
  -- One generated work order per schedule occurrence (NULLs — ad-hoc — never collide).
  unique (schedule_id, due_date),
  -- A completed/verified work order must record what was done.
  constraint wo_notes_when_completed
    check (status not in ('completed','verified') or notes is not null),
  -- Maker-checker: whoever completed the work cannot also verify (sign off) it.
  constraint wo_verify_is_second_person
    check (verified_by is null or completed_by is null or verified_by <> completed_by)
);
create index idx_ppm_wo_org on maintenance_work_orders(org_id, status, due_date);
create index idx_ppm_wo_asset on maintenance_work_orders(asset_id);

create trigger trg_ppm_wo_updated before update on maintenance_work_orders
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['maintenance_schedules','maintenance_work_orders'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0037_handover.sql ==========
-- ============================================================================
-- BuildCraft 0037 — project handover packages (phase 7).
-- At project close the team assembles a handover / O&M package for the client:
-- the commissioned assets (with their warranties & defect-liability windows from
-- 0035), key documents (drawings, submittals) and notes. The package is DRAFTED,
-- ISSUED to the client, then ACCEPTED or REJECTED by the client — a maker-checker
-- sign-off: whoever issued the package cannot also accept it. Items are frozen
-- once the package is issued. Tenant-scoped forced RLS; the API enforces
-- permissions, the state machine and the maker-checker rule.
-- ============================================================================

create table handover_packages (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  project_id       uuid not null references projects(id) on delete cascade,
  code             text not null,                 -- HO-NNN per org
  title            text not null,
  description      text,
  status           text not null default 'draft'
                   check (status in ('draft','issued','accepted','rejected')),
  issued_at        timestamptz,
  issued_by        uuid references app_users(id),
  accepted_at      timestamptz,
  accepted_by      uuid references app_users(id),
  rejection_reason text,
  created_by       uuid references app_users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          int not null default 1,
  unique (org_id, code),
  -- A rejected package must say why.
  constraint handover_reason_when_rejected
    check (status <> 'rejected' or rejection_reason is not null),
  -- Maker-checker: whoever issued the package cannot also accept it.
  constraint handover_accept_is_second_person
    check (accepted_by is null or issued_by is null or accepted_by <> issued_by)
);
create index idx_handover_org on handover_packages(org_id, status);
create index idx_handover_project on handover_packages(project_id);

create trigger trg_handover_updated before update on handover_packages
  for each row execute function set_updated_at();

create table handover_items (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  package_id   uuid not null references handover_packages(id) on delete cascade,
  item_type    text not null
               check (item_type in ('asset','drawing','submittal','document','note')),
  ref_id       uuid,                              -- the referenced row (null for a free-text note)
  title        text not null,
  notes        text,
  created_at   timestamptz not null default now(),
  -- The same referenced item is not added twice (NULLs — notes — never collide).
  unique (package_id, item_type, ref_id)
);
create index idx_handover_items_pkg on handover_items(package_id);

do $$
declare t text;
  tbls text[] := array['handover_packages','handover_items'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0038_notification_dedupe.sql ==========
-- ============================================================================
-- BuildCraft 0038 — notification idempotency key (phase 7).
-- Recurring sweeps (the portfolio alerts job: warranty / DLP expiry and overdue
-- PPM) must not spam a user with the same alert every time they run. An optional
-- dedupe_key lets an emitter make a notification idempotent: a partial unique
-- index means "insert … on conflict do nothing" quietly skips a duplicate for the
-- same (org, user, key). Existing event notifications leave dedupe_key null and
-- are unaffected (nulls are exempt from the index).
-- ============================================================================

alter table notifications add column dedupe_key text;

create unique index uq_notifications_dedupe
  on notifications (org_id, user_id, dedupe_key)
  where dedupe_key is not null;

-- ========== 0039_project_scope.sql ==========
-- ============================================================================
-- BuildCraft 0039 — project-scoped read access for client users (phase 7).
-- Org-level RLS lets every active member see every project in the org. A builder
-- org serves several clients, so a Client must see ONLY the projects they are
-- enrolled on (project_members) — and the assets, defects and handover packages
-- under them. We mark such memberships `project_scoped` and add RESTRICTIVE
-- select policies (AND'd with the existing permissive org policy) that narrow a
-- scoped user to their projects. Non-scoped members (owner, engineer) are
-- unaffected because can_access_project() short-circuits to true for them.
-- ============================================================================

alter table memberships add column project_scoped boolean not null default false;

-- Is the current user a project-scoped member of the active org?
create or replace function current_user_is_project_scoped() returns boolean
  language sql stable as $$
    select exists (
      select 1 from memberships m
       where m.user_id = current_user_id()
         and m.org_id = current_org_id()
         and m.status = 'active'
         and m.project_scoped
    );
  $$;

-- May the current user see the given project? Full-access members: always.
-- Project-scoped members: only projects they are an active member of.
create or replace function can_access_project(pid uuid) returns boolean
  language sql stable as $$
    select (not current_user_is_project_scoped())
        or exists (
          select 1 from project_members pm
           where pm.user_id = current_user_id()
             and pm.org_id = current_org_id()
             and pm.project_id = pid
             and pm.status = 'active'
        );
  $$;

grant execute on function current_user_is_project_scoped() to buildcraft_runtime;
grant execute on function can_access_project(uuid) to buildcraft_runtime;

-- Restrictive SELECT policies: AND'd with the permissive org-scope policy, so a
-- project-scoped user sees only rows under projects they can access. Tables with
-- no direct project_id resolve it through their parent.
create policy projects_project_scope on projects
  as restrictive for select using (can_access_project(id));

create policy assets_project_scope on assets
  as restrictive for select using (can_access_project(project_id));

create policy asset_defects_project_scope on asset_defects
  as restrictive for select using (
    can_access_project((select a.project_id from assets a where a.id = asset_defects.asset_id))
  );

create policy handover_packages_project_scope on handover_packages
  as restrictive for select using (can_access_project(project_id));

create policy handover_items_project_scope on handover_items
  as restrictive for select using (
    can_access_project((select p.project_id from handover_packages p where p.id = handover_items.package_id))
  );

-- ========== 0040_scheduled_jobs.sql ==========
-- ============================================================================
-- BuildCraft 0040 — scheduled jobs runner (phase 7).
-- Recurring org-level jobs — the PPM run (materialise due work orders) and the
-- portfolio alerts sweep (warranty/DLP expiry & overdue) — run on a cadence
-- instead of only on demand. A platform scheduler calls the per-org `tick`
-- endpoint; a tick atomically CLAIMS every due, enabled job (advancing its
-- next_run_at in the same UPDATE, so an overlapping tick can't double-run it),
-- dispatches each to its handler, and appends a run-log row. Tenant-scoped
-- forced RLS; the API enforces permissions.
-- ============================================================================

create table scheduled_jobs (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  kind            text not null check (kind in ('ppm_run','portfolio_alerts')),
  enabled         boolean not null default true,
  frequency_hours int not null default 24 check (frequency_hours between 1 and 8760),
  next_run_at     timestamptz not null default now(),
  last_run_at     timestamptz,
  last_status     text check (last_status in ('success','error')),
  last_detail     jsonb,
  created_by      uuid references app_users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         int not null default 1,
  unique (org_id, kind)
);
create index idx_sched_jobs_due on scheduled_jobs(org_id, enabled, next_run_at);

create trigger trg_sched_jobs_updated before update on scheduled_jobs
  for each row execute function set_updated_at();

create table scheduled_job_runs (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  job_id      uuid references scheduled_jobs(id) on delete set null,
  kind        text not null,
  status      text not null check (status in ('success','error')),
  detail      jsonb,
  error       text,
  started_at  timestamptz not null,
  finished_at timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create index idx_sched_runs_job on scheduled_job_runs(org_id, job_id, created_at desc);

do $$
declare t text;
  tbls text[] := array['scheduled_jobs','scheduled_job_runs'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0041_client_scope_field.sql ==========
-- ============================================================================
-- BuildCraft 0041 — extend project-scoped client access to field modules (phase 7).
-- 0039 confined project-scoped clients (via can_access_project) to their enrolled
-- projects for projects/assets/handover. A client portal also needs read access
-- to day-to-day progress on their own project: daily reports, site media, RFIs
-- and inspections. Here we add the matching RESTRICTIVE select policies (AND'd
-- with each table's permissive org policy) so that — once a client is granted the
-- read permission (seed) — they see these records ONLY for projects they are
-- enrolled on. Non-scoped members (owner, engineer) are unaffected.
-- ============================================================================

create policy daily_reports_project_scope on daily_reports
  as restrictive for select using (can_access_project(project_id));

create policy media_assets_project_scope on media_assets
  as restrictive for select using (can_access_project(project_id));

create policy rfis_project_scope on rfis
  as restrictive for select using (can_access_project(project_id));

create policy inspections_project_scope on inspections
  as restrictive for select using (can_access_project(project_id));

-- ========== 0042_handover_share.sql ==========
-- ============================================================================
-- BuildCraft 0042 — tokenized client handover links (phase 7).
-- An external client often has no login. An owner can mint a one-off share link
-- for an issued handover package; the client opens it, reviews the contents and
-- accepts or rejects — capturing their name/email as the external signatory
-- (accepted_by stays null, so the maker-checker check is satisfied). Only a
-- sha-256 HASH of the token is stored, with an expiry. A SECURITY DEFINER
-- resolver maps a token hash to (org, package) so the unauthenticated public
-- endpoint can find the package across tenants without a session; it exposes
-- nothing beyond those two ids and respects the expiry.
-- ============================================================================

alter table handover_packages
  add column share_token_hash       text,
  add column share_token_expires_at timestamptz,
  add column signed_by_name         text,
  add column signed_by_email        text;

-- A token hash is looked up on every public open; index the non-null ones.
create index idx_handover_share_token on handover_packages(share_token_hash)
  where share_token_hash is not null;

-- Resolve a live share-token hash to its (org, package), bypassing RLS so the
-- public (session-less) endpoint can locate the package. Returns nothing for an
-- unknown, revoked (null hash) or expired token.
create or replace function resolve_handover_token(tok_hash text)
  returns table(org_id uuid, package_id uuid)
  language sql
  security definer
  set search_path = public
  as $$
    select hp.org_id, hp.id
      from handover_packages hp
     where hp.share_token_hash is not null
       and hp.share_token_hash = tok_hash
       and hp.share_token_expires_at is not null
       and hp.share_token_expires_at > now()
  $$;

revoke all on function resolve_handover_token(text) from public;
grant execute on function resolve_handover_token(text) to buildcraft_runtime;

-- ========== 0043_meetings.sql ==========
-- ============================================================================
-- BuildCraft 0043 — meeting minutes & action items (phase 7).
-- The team records the minutes of a site / coordination meeting (auto MOM-NNN):
-- agenda, attendees and a list of ACTION ITEMS (owner + due date). Minutes are
-- DRAFTED and then ISSUED (frozen): once issued, the minute text and the set of
-- action items can no longer be edited — but each action item's STATUS keeps
-- moving (open → in_progress → done / cancelled) as the work is tracked after
-- the meeting. A frozen set of minutes can be REOPENED to draft to correct it.
-- Tenant-scoped forced RLS; the API enforces permissions and the state machine.
-- ============================================================================

create table meetings (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  code          text not null,                 -- MOM-NNN per org
  title         text not null,
  meeting_date  date not null,
  location      text,
  status        text not null default 'draft'
                check (status in ('draft','issued')),
  agenda        text,
  attendees     text,                          -- free-text roster (one per line / comma list)
  issued_at     timestamptz,
  issued_by     uuid references app_users(id),
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (org_id, code),
  -- Issued minutes must carry who issued them (set together by the API).
  constraint meeting_issued_has_issuer
    check (status <> 'issued' or issued_by is not null)
);
create index idx_meetings_org on meetings(org_id, status);
create index idx_meetings_project on meetings(project_id);

create trigger trg_meetings_updated before update on meetings
  for each row execute function set_updated_at();

create table meeting_action_items (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  meeting_id   uuid not null references meetings(id) on delete cascade,
  seq          int not null,                   -- 1-based within the meeting
  description  text not null,
  assignee     text,                           -- free-text owner (name / role)
  due_date     date,
  status       text not null default 'open'
               check (status in ('open','in_progress','done','cancelled')),
  closed_at    timestamptz,
  closed_by    uuid references app_users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (meeting_id, seq),
  -- A closed (done/cancelled) item records when it closed; an open one does not.
  constraint action_closed_iff_terminal
    check ((status in ('done','cancelled')) = (closed_at is not null))
);
create index idx_meeting_actions_meeting on meeting_action_items(meeting_id);

create trigger trg_meeting_actions_updated before update on meeting_action_items
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['meetings','meeting_action_items'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0044_webhooks.sql ==========
-- ============================================================================
-- BuildCraft 0044 — outbound webhooks (phase 7: webhooks · public APIs).
-- Lets a tenant subscribe external systems to its domain events. The
-- `audit_log` (written by every module) is the event stream: a dispatch run
-- fans new audit rows out to each enabled endpoint whose event filter matches,
-- creating one delivery per (endpoint, audit row), then POSTs each pending
-- delivery with an HMAC-SHA256 signature and retries failures with backoff.
--
-- The signing secret is RETAINED (not just hashed like a handover bearer token)
-- because the server must recompute the HMAC on every attempt; it is surfaced
-- to `webhook:manage` holders only on create/rotate, and tenant-scoped by
-- forced RLS. Delivery runs on the scheduled-jobs runner (kind webhook_dispatch)
-- or on demand via POST /webhooks/dispatch (webhook:deliver).
-- ============================================================================

-- A per-endpoint cursor over audit_log advances past rows already fanned out.
-- (created_at, id) is a stable total order; a fresh endpoint starts at now() so
-- registering an endpoint never replays historical events.
create table webhook_endpoints (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references organizations(id) on delete cascade,
  url                  text not null,
  description          text,
  secret               text not null,                 -- HMAC signing secret (whsec_…)
  event_types          text[] not null default '{}',  -- empty = every action
  enabled              boolean not null default true,
  disabled_reason      text,
  cursor_ts            timestamptz not null default now(),
  cursor_id            uuid,
  consecutive_failures int not null default 0,
  last_delivery_at     timestamptz,
  created_by           uuid references app_users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              int not null default 1,
  check (url ~* '^https?://')
);
create index idx_webhook_endpoints_org on webhook_endpoints(org_id);

create trigger trg_webhook_endpoints_updated before update on webhook_endpoints
  for each row execute function set_updated_at();

create table webhook_deliveries (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  endpoint_id      uuid not null references webhook_endpoints(id) on delete cascade,
  audit_id         uuid references audit_log(id) on delete set null,
  event_type       text not null,
  resource_type    text,
  resource_id      uuid,
  payload          jsonb not null,
  status           text not null default 'pending'
                     check (status in ('pending','success','failed','exhausted')),
  attempts         int not null default 0,
  max_attempts     int not null default 6,
  next_attempt_at  timestamptz not null default now(),
  last_status_code int,
  last_error       text,
  created_at       timestamptz not null default now(),
  delivered_at     timestamptz,
  -- one delivery per endpoint per source audit row — fan-out is idempotent.
  unique (endpoint_id, audit_id)
);
create index idx_webhook_deliveries_due
  on webhook_deliveries(org_id, status, next_attempt_at)
  where status in ('pending', 'failed');
create index idx_webhook_deliveries_endpoint
  on webhook_deliveries(endpoint_id, created_at desc);

-- The scheduled-jobs runner gains a third kind so dispatch can run on a cadence.
alter table scheduled_jobs drop constraint scheduled_jobs_kind_check;
alter table scheduled_jobs add constraint scheduled_jobs_kind_check
  check (kind in ('ppm_run', 'portfolio_alerts', 'webhook_dispatch'));

do $$
declare t text;
  tbls text[] := array['webhook_endpoints','webhook_deliveries'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0045_support_tickets.sql ==========
-- ============================================================================
-- BuildCraft 0045 — support tickets (phase 7: support). An internal help-desk:
-- any member raises a ticket (auto TKT-NNN per org, optionally tagged to a
-- project), an agent triages/assigns it and walks it open → in_progress →
-- waiting → resolved → closed (reopenable), and both sides exchange threaded
-- comments. A comment may be INTERNAL (agent-only note) or public (visible to
-- the requester). Resolving requires a resolution note. Tenant-scoped forced
-- RLS; the API enforces membership / permissions / the state machine / the
-- internal-note visibility split.
-- ============================================================================

create table support_tickets (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references organizations(id) on delete cascade,
  project_id        uuid references projects(id) on delete set null,  -- optional tag
  number            text not null,                                     -- TKT-NNN per org
  subject           text not null,
  body              text not null,
  category          text not null default 'question'
                      check (category in ('incident','bug','request','question','other')),
  priority          text not null default 'medium'
                      check (priority in ('low','medium','high','urgent')),
  status            text not null default 'open'
                      check (status in ('open','in_progress','waiting','resolved','closed')),
  requester_id      uuid references app_users(id),
  assignee_id       uuid references app_users(id),
  resolution        text,
  first_response_at timestamptz,
  resolved_by       uuid references app_users(id),
  resolved_at       timestamptz,
  closed_by         uuid references app_users(id),
  closed_at         timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  version           int not null default 1,
  unique (org_id, number),
  -- a resolved ticket must carry a resolution note (closed/cancelled need not)
  constraint ticket_resolution_when_resolved check (status <> 'resolved' or resolution is not null)
);
create index idx_support_tickets_org on support_tickets(org_id, status, created_at desc);
create index idx_support_tickets_assignee on support_tickets(assignee_id, status);

create trigger trg_support_tickets_updated before update on support_tickets
  for each row execute function set_updated_at();

create table support_ticket_comments (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  ticket_id   uuid not null references support_tickets(id) on delete cascade,
  author_id   uuid references app_users(id),
  body        text not null,
  internal    boolean not null default false,   -- agent-only note, hidden from the requester
  created_at  timestamptz not null default now()
);
create index idx_support_ticket_comments on support_ticket_comments(ticket_id, created_at);

do $$
declare t text;
  tbls text[] := array['support_tickets','support_ticket_comments'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0046_leads.sql ==========
-- ============================================================================
-- BuildCraft 0046 — CRM leads / sales pipeline (phase 7: CRM/leads). A potential
-- project tracked before it exists in delivery: captured (auto LEAD-NNN per org),
-- qualified, taken to proposal, then WON — by CONVERTING it into a real project
-- — or lost (with a reason). An activity timeline (calls/meetings/emails/notes)
-- records the pursuit. A lead is "won" only through conversion, so a won lead
-- always points at the project it became. Tenant-scoped forced RLS; the API
-- enforces permissions, the stage state machine, and project:create on convert.
-- ============================================================================

create table leads (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references organizations(id) on delete cascade,
  number               text not null,                      -- LEAD-NNN per org
  title                text not null,                      -- opportunity name
  company              text,
  contact_name         text,
  contact_email        text,
  contact_phone        text,
  source               text not null default 'other'
                         check (source in ('referral','website','tender','cold','other')),
  stage                text not null default 'new'
                         check (stage in ('new','qualified','proposal','won','lost')),
  estimated_value      numeric(18,4) not null default 0 check (estimated_value >= 0),
  currency             text not null default 'INR',
  owner_id             uuid references app_users(id),
  expected_close_date  date,
  notes                text,
  lost_reason          text,
  converted_project_id uuid references projects(id) on delete set null,
  created_by           uuid references app_users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              int not null default 1,
  unique (org_id, number),
  -- a lost lead records why; a won lead always carries the project it became
  constraint lead_lost_needs_reason check (stage <> 'lost' or lost_reason is not null),
  constraint lead_won_needs_project check (stage <> 'won' or converted_project_id is not null)
);
create index idx_leads_org on leads(org_id, stage, created_at desc);
create index idx_leads_owner on leads(owner_id, stage);

create trigger trg_leads_updated before update on leads
  for each row execute function set_updated_at();

create table lead_activities (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  lead_id     uuid not null references leads(id) on delete cascade,
  kind        text not null default 'note'
                check (kind in ('note','call','meeting','email','task')),
  body        text not null,
  occurred_at timestamptz not null default now(),
  author_id   uuid references app_users(id),
  created_at  timestamptz not null default now()
);
create index idx_lead_activities on lead_activities(lead_id, occurred_at desc);

do $$
declare t text;
  tbls text[] := array['leads','lead_activities'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0047_proposals.sql ==========
-- ============================================================================
-- BuildCraft 0047 — proposals / quotations (phase 7: proposals). A priced offer
-- to a prospective client, optionally tied to a CRM lead (0046). Priced line
-- items (quantity × rate = amount) sum to a subtotal; an optional tax percent
-- yields the total. Items are editable only while the proposal is a draft;
-- SENDING freezes them and snapshots the totals. A sent proposal is then
-- accepted / rejected / withdrawn (a decision), or revised back to draft and
-- re-sent. Money is numeric(18,4). Tenant-scoped forced RLS; the API enforces
-- permissions, the state machine and draft-only editing.
-- ============================================================================

create table proposals (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  number        text not null,                        -- PROP-NNN per org
  lead_id       uuid references leads(id) on delete set null,
  title         text not null,
  client_name   text,
  currency      text not null default 'INR',
  status        text not null default 'draft'
                  check (status in ('draft','sent','accepted','rejected','withdrawn')),
  tax_percent   numeric(9,4) not null default 0 check (tax_percent >= 0),
  subtotal      numeric(18,4) not null default 0,
  tax_amount    numeric(18,4) not null default 0,
  total         numeric(18,4) not null default 0,
  valid_until   date,
  notes         text,
  terms         text,
  sent_at       timestamptz,
  decided_at    timestamptz,
  decided_by    uuid references app_users(id),
  decision_note text,
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (org_id, number),
  -- a decided proposal records who/when; a decision note is kept for reject/withdraw
  constraint proposal_decided_has_decider
    check (status in ('draft','sent') or decided_by is not null)
);
create index idx_proposals_org on proposals(org_id, status, created_at desc);
create index idx_proposals_lead on proposals(lead_id);

create trigger trg_proposals_updated before update on proposals
  for each row execute function set_updated_at();

create table proposal_items (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  proposal_id uuid not null references proposals(id) on delete cascade,
  description text not null,
  unit        text not null default 'nos',
  quantity    numeric(18,4) not null default 0 check (quantity >= 0),
  rate        numeric(18,4) not null default 0 check (rate >= 0),
  amount      numeric(18,4) not null default 0,       -- derived = quantity × rate
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);
create index idx_proposal_items on proposal_items(proposal_id, sort_order);

do $$
declare t text;
  tbls text[] := array['proposals','proposal_items'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0048_asset_qr.sql ==========
-- ============================================================================
-- BuildCraft 0048 — QR asset tags (phase 7: QR assets). A physical QR sticker on
-- a commissioned asset resolves to a read-only status page anyone on site can
-- open without a login — live warranty / defect-liability coverage and open
-- defect count. Unlike the one-off handover link (0042) the tag is PERSISTENT
-- (the sticker is physical): only a sha-256 HASH of the token is stored, with no
-- expiry, and minting again rotates it. A SECURITY DEFINER resolver maps a token
-- hash to (org, asset) so the session-less public endpoint can locate the asset
-- across tenants while revealing nothing but those two ids.
-- ============================================================================

alter table assets
  add column qr_token_hash text,
  add column qr_token_at    timestamptz;

create index idx_asset_qr_token on assets(qr_token_hash) where qr_token_hash is not null;

-- Resolve a live QR-token hash to its (org, asset), bypassing RLS for the public
-- (session-less) endpoint. Returns nothing for an unknown or revoked (null) hash.
create or replace function resolve_asset_qr(tok_hash text)
  returns table(org_id uuid, asset_id uuid)
  language sql
  security definer
  set search_path = public
  as $$
    select a.org_id, a.id
      from assets a
     where a.qr_token_hash is not null
       and a.qr_token_hash = tok_hash
  $$;

revoke all on function resolve_asset_qr(text) from public;
grant execute on function resolve_asset_qr(text) to buildcraft_runtime;

-- ========== 0049_api_keys.sql ==========
-- ============================================================================
-- BuildCraft 0049 — scoped API keys (phase 7: webhooks · public APIs).
-- Long-lived, org-bound bearer credentials for server-to-server integrations,
-- authenticated ALONGSIDE the Supabase JWT path. A key carries an explicit
-- subset of permission keys (its `scopes`); the guard chain treats a presented
-- key as the creating user acting in the key's org, limited to those scopes.
--
-- Only the SHA-256 HASH of the secret is stored (like a handover bearer token):
-- the raw `bck_live_…` secret is shown once at mint and never recoverable. A
-- SECURITY DEFINER resolver maps hash → (org, creator, scopes) for the
-- session-less auth guard, returning only keys that are neither revoked nor
-- expired; a companion function stamps last_used_at (throttled) so listing can
-- show recency without a write on every request.
-- ============================================================================

create table api_keys (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  name         text not null,
  prefix       text not null,                 -- non-secret display hint, e.g. bck_live_ab12…
  token_hash   text not null unique,          -- sha-256 hex of the raw secret
  scopes       text[] not null default '{}',  -- permission keys this key may exercise
  created_by   uuid references app_users(id),
  last_used_at timestamptz,
  expires_at   timestamptz,                   -- null = no expiry
  revoked_at   timestamptz,
  revoked_by   uuid references app_users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      int not null default 1,
  check (array_length(scopes, 1) is null or array_position(scopes, 'apikey:manage') is null),
  check (array_length(scopes, 1) is null or array_position(scopes, 'apikey:read') is null)
);
create index idx_api_keys_org on api_keys(org_id);

create trigger trg_api_keys_updated before update on api_keys
  for each row execute function set_updated_at();

do $$
begin
  execute 'alter table api_keys enable row level security';
  execute 'alter table api_keys force row level security';
  execute 'create policy api_keys_sel on api_keys for select using (org_id = current_org_id())';
  execute 'create policy api_keys_ins on api_keys for insert with check (org_id = current_org_id())';
  execute 'create policy api_keys_upd on api_keys for update using (org_id = current_org_id()) with check (org_id = current_org_id())';
  execute 'create policy api_keys_del on api_keys for delete using (org_id = current_org_id())';
  execute 'grant select, insert, update, delete on api_keys to buildcraft_runtime';
end $$;

-- Session-less resolution for the auth guard: a presented key has no tenant
-- context yet, so RLS would hide its row. This SECURITY DEFINER function is the
-- ONLY way the restricted runtime role reads a key by hash, and it returns a
-- key only while it is live (not revoked, not expired).
create or replace function resolve_api_key(tok_hash text)
returns table(id uuid, org_id uuid, created_by uuid, scopes text[])
language sql
security definer
set search_path = public
as $$
  select k.id, k.org_id, k.created_by, k.scopes
    from api_keys k
   where k.token_hash = tok_hash
     and k.revoked_at is null
     and (k.expires_at is null or k.expires_at > now())
$$;
revoke all on function resolve_api_key(text) from public;
grant execute on function resolve_api_key(text) to buildcraft_runtime;

-- Throttled last-used stamp (at most once a minute) so recency is visible
-- without amplifying every API request into a write.
create or replace function touch_api_key(key_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update api_keys
     set last_used_at = now()
   where id = key_id
     and (last_used_at is null or last_used_at < now() - interval '60 seconds')
$$;
revoke all on function touch_api_key(uuid) from public;
grant execute on function touch_api_key(uuid) to buildcraft_runtime;

-- ========== 0050_api_key_rate_limit.sql ==========
-- ============================================================================
-- BuildCraft 0050 — API-key rate limiting & usage metering (phase 7).
-- Makes the 0049 scoped API keys production-credible: each key gets a
-- per-minute request budget, enforced by a DISTRIBUTED fixed-window counter in
-- Postgres (correct under horizontal scaling, unlike an in-process limiter)
-- that doubles as usage metering.
--
-- A per-key, per-minute row is upserted atomically on each request; when the
-- post-increment count exceeds the key's budget the request is refused 429.
-- resolve_api_key is extended to also return the budget so the rate-limit guard
-- needs no extra query per request.
-- ============================================================================

alter table api_keys
  add column rate_limit_per_min int,
  add constraint api_keys_rate_limit_positive
    check (rate_limit_per_min is null or rate_limit_per_min > 0);
comment on column api_keys.rate_limit_per_min is
  'Per-minute request budget; null falls back to the application default.';

-- One row per (key, minute). The counter is advanced with an idempotent upsert;
-- unique (api_key_id, window_start) makes the increment safe under concurrency.
create table api_key_usage (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  api_key_id   uuid not null references api_keys(id) on delete cascade,
  window_start timestamptz not null,
  count        int not null default 0,
  unique (api_key_id, window_start)
);
create index idx_api_key_usage_key on api_key_usage(api_key_id, window_start desc);

do $$
begin
  execute 'alter table api_key_usage enable row level security';
  execute 'alter table api_key_usage force row level security';
  execute 'create policy api_key_usage_sel on api_key_usage for select using (org_id = current_org_id())';
  execute 'create policy api_key_usage_ins on api_key_usage for insert with check (org_id = current_org_id())';
  execute 'create policy api_key_usage_upd on api_key_usage for update using (org_id = current_org_id()) with check (org_id = current_org_id())';
  execute 'create policy api_key_usage_del on api_key_usage for delete using (org_id = current_org_id())';
  execute 'grant select, insert, update, delete on api_key_usage to buildcraft_runtime';
end $$;

-- Extend the session-less resolver to also surface the budget, so the auth path
-- carries it into the request context (no per-request key re-read).
-- Return signature changes (adds rate_limit_per_min), so drop before recreate:
-- CREATE OR REPLACE cannot change a function's OUT/return-table row type.
drop function if exists resolve_api_key(text);
create function resolve_api_key(tok_hash text)
returns table(id uuid, org_id uuid, created_by uuid, scopes text[], rate_limit_per_min int)
language sql
security definer
set search_path = public
as $$
  select k.id, k.org_id, k.created_by, k.scopes, k.rate_limit_per_min
    from api_keys k
   where k.token_hash = tok_hash
     and k.revoked_at is null
     and (k.expires_at is null or k.expires_at > now())
$$;
revoke all on function resolve_api_key(text) from public;
grant execute on function resolve_api_key(text) to buildcraft_runtime;

-- ========== 0051_custom_forms.sql ==========
-- ============================================================================
-- BuildCraft 0051 — configurable custom forms (phase 7: enterprise ops).
-- Lets a tenant define its own typed forms (checklists, inspections, surveys)
-- and collect validated submissions against them — without a code change.
--
-- A form_template owns an ordered, typed field schema (JSONB). It is authored
-- in DRAFT (schema editable), then PUBLISHED (schema frozen — only published
-- templates accept submissions), and may be ARCHIVED (no new submissions). Each
-- submission stores its answers (JSONB keyed by field key) plus the template
-- VERSION it was filled against, so later template edits never reinterpret
-- historical answers. Validation of both the schema and each submission is done
-- in the application (pure, unit-tested) — the DB holds shape + tenant RLS.
-- ============================================================================

create table form_templates (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  code        text not null,                 -- FORM-NNN per org
  title       text not null,
  description text,
  fields      jsonb not null default '[]',   -- [{key,label,type,required,options,min,max}]
  status      text not null default 'draft'
                check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     int not null default 1,
  unique (org_id, code)
);
create index idx_form_templates_org on form_templates(org_id, status);

create trigger trg_form_templates_updated before update on form_templates
  for each row execute function set_updated_at();

create table form_submissions (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  template_id      uuid not null references form_templates(id) on delete cascade,
  template_version int not null,             -- the template version answered
  project_id       uuid references projects(id) on delete set null,
  data             jsonb not null default '{}',
  submitted_by     uuid references app_users(id),
  created_at       timestamptz not null default now()
);
create index idx_form_submissions_template on form_submissions(template_id, created_at desc);
create index idx_form_submissions_project on form_submissions(project_id) where project_id is not null;

do $$
declare t text;
  tbls text[] := array['form_templates','form_submissions'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0052_payroll.sql ==========
-- ============================================================================
-- BuildCraft 0052 — HR / payroll attendance export (phase 7: enterprise ops).
-- Turns the captured attendance (0005) into a payable artifact: per-worker wage
-- terms, and a pay-period run that aggregates closed attendance into regular /
-- overtime hours and gross pay, then freezes on approval and exports to CSV.
--
-- Wage data is confidential: every table is tenant-scoped under forced RLS and
-- the whole surface is Owner-gated. A run is GENERATED (draft, recomputable),
-- then APPROVED (frozen + exportable). Rate/hours are SNAPSHOT onto each line at
-- generation, so later wage-term edits never change an approved run.
-- ============================================================================

create table wage_rates (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references organizations(id) on delete cascade,
  user_id              uuid not null references app_users(id) on delete cascade,
  hourly_rate          numeric(18,4) not null default 0,
  overtime_multiplier  numeric(6,3) not null default 1.5,
  standard_daily_hours numeric(5,2) not null default 8,
  currency             text not null default 'INR',
  created_by           uuid references app_users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              int not null default 1,
  unique (org_id, user_id),
  check (hourly_rate >= 0),
  check (overtime_multiplier >= 1),
  check (standard_daily_hours > 0 and standard_daily_hours <= 24)
);
create index idx_wage_rates_org on wage_rates(org_id);

create trigger trg_wage_rates_updated before update on wage_rates
  for each row execute function set_updated_at();

create table payroll_runs (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references organizations(id) on delete cascade,
  code                 text not null,               -- PAY-NNN per org
  period_start         date not null,
  period_end           date not null,
  status               text not null default 'draft'
                         check (status in ('draft', 'approved')),
  total_regular_hours  numeric(12,2) not null default 0,
  total_overtime_hours numeric(12,2) not null default 0,
  total_gross          numeric(18,4) not null default 0,
  worker_count         int not null default 0,
  approved_by          uuid references app_users(id),
  approved_at          timestamptz,
  created_by           uuid references app_users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              int not null default 1,
  unique (org_id, code),
  check (period_end >= period_start),
  constraint payroll_approved_has_approver check (status <> 'approved' or approved_by is not null)
);
create index idx_payroll_runs_org on payroll_runs(org_id, created_at desc);

create trigger trg_payroll_runs_updated before update on payroll_runs
  for each row execute function set_updated_at();

create table payroll_lines (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references organizations(id) on delete cascade,
  run_id               uuid not null references payroll_runs(id) on delete cascade,
  user_id              uuid not null references app_users(id) on delete cascade,
  regular_hours        numeric(10,2) not null default 0,
  overtime_hours       numeric(10,2) not null default 0,
  days_worked          int not null default 0,
  hourly_rate          numeric(18,4) not null default 0,   -- snapshot at generation
  overtime_multiplier  numeric(6,3) not null default 1.5,
  standard_daily_hours numeric(5,2) not null default 8,
  gross_pay            numeric(18,4) not null default 0,
  has_rate             boolean not null default false,     -- a wage rate existed
  unique (run_id, user_id)
);
create index idx_payroll_lines_run on payroll_lines(run_id);

do $$
declare t text;
  tbls text[] := array['wage_rates','payroll_runs','payroll_lines'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0053_retention_sweep.sql ==========
-- ============================================================================
-- BuildCraft 0053 — retention sweep job kind (phase 7).
-- Adds a fourth scheduled-jobs kind, `retention_sweep`, which prunes the org's
-- high-volume, append-only operational tables past their retention horizon
-- (API-key usage counters, terminal webhook deliveries, scheduled-job run log).
-- No new tables — the sweep DELETEs existing rows under tenant RLS; this only
-- widens the kind constraint so a schedule can be configured for it.
-- ============================================================================

alter table scheduled_jobs drop constraint scheduled_jobs_kind_check;
alter table scheduled_jobs add constraint scheduled_jobs_kind_check
  check (kind in ('ppm_run', 'portfolio_alerts', 'webhook_dispatch', 'retention_sweep'));

-- ========== 0054_leave.sql ==========
-- ============================================================================
-- BuildCraft 0054 — time-off / leave requests (phase 7: HR ops).
-- Sits beside attendance (0005) and payroll (0052): org-defined leave types
-- with an annual quota, and per-worker requests that a manager approves.
--
-- A request spans an inclusive date range; its billable working-day count
-- (weekends excluded) is computed in the application and stored. It walks
-- pending → approved / rejected (decision recorded) and may be cancelled by the
-- requester. Approval is maker-checker: the decider may not be the requester
-- (DB check). Balances are derived (quota − approved working days per year).
-- Tenant-scoped forced RLS; the API enforces permissions.
-- ============================================================================

create table leave_types (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references organizations(id) on delete cascade,
  code               text not null,                 -- e.g. annual, sick, unpaid
  name               text not null,
  paid               boolean not null default true,
  annual_quota_days  numeric(5,1) not null default 0,  -- 0 = no quota (e.g. unpaid)
  active             boolean not null default true,
  created_by         uuid references app_users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            int not null default 1,
  unique (org_id, code),
  check (annual_quota_days >= 0)
);
create index idx_leave_types_org on leave_types(org_id, active);

create trigger trg_leave_types_updated before update on leave_types
  for each row execute function set_updated_at();

create table leave_requests (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  user_id       uuid not null references app_users(id) on delete cascade,
  leave_type_id uuid not null references leave_types(id) on delete restrict,
  start_date    date not null,
  end_date      date not null,
  working_days  numeric(5,1) not null,
  reason        text,
  status        text not null default 'pending'
                  check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by    uuid references app_users(id),
  decided_at    timestamptz,
  decision_note text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  check (end_date >= start_date),
  check (working_days > 0),
  constraint leave_decided_has_decider
    check (status not in ('approved', 'rejected') or decided_by is not null),
  constraint leave_approver_not_requester
    check (decided_by is null or decided_by <> user_id)
);
create index idx_leave_requests_user on leave_requests(org_id, user_id, start_date desc);
create index idx_leave_requests_status on leave_requests(org_id, status);

create trigger trg_leave_requests_updated before update on leave_requests
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['leave_types','leave_requests'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- ========== 0055_holidays.sql ==========
-- ============================================================================
-- BuildCraft 0055 — public-holiday calendar (phase 7: HR ops).
-- Closes the documented gap in 0054: leave working-day counts excluded only
-- weekends. An org now defines its own holidays; a leave request spanning one
-- no longer counts it as a working day.
--
-- The exclusion is applied when a request is created and the working-day count
-- is snapshotted onto the row (like payroll rate snapshots). Adding a holiday
-- later does NOT retro-adjust existing requests — a deliberate, documented
-- choice so an approved balance cannot shift under the requester's feet.
-- Tenant-scoped forced RLS; the API enforces permissions.
-- ============================================================================

create table holidays (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  holiday_date  date not null,
  name          text not null,
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (org_id, holiday_date)
);
create index idx_holidays_org_date on holidays(org_id, holiday_date);

create trigger trg_holidays_updated before update on holidays
  for each row execute function set_updated_at();

alter table holidays enable row level security;
alter table holidays force row level security;
create policy holidays_sel on holidays for select using (org_id = current_org_id());
create policy holidays_ins on holidays for insert with check (org_id = current_org_id());
create policy holidays_upd on holidays for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy holidays_del on holidays for delete using (org_id = current_org_id());
grant select, insert, update, delete on holidays to buildcraft_runtime;

-- ========== 0056_payroll_leave.sql ==========
-- ============================================================================
-- BuildCraft 0056 — paid leave flows into payroll (phase 7: HR ops).
-- Ties the HR trio together: approved PAID leave (0054) that falls inside a
-- pay run's period (0052) is paid at the worker's flat daily rate and added to
-- the line's gross. Weekends and public holidays (0055) are already excluded
-- from a leave request's working days, and the in-period portion is recomputed
-- holiday-aware at generation, so the figures stay consistent.
--
-- Like hours, leave is SNAPSHOT onto each line at generation; a draft run can
-- be regenerated, an approved one is frozen. Only paid leave types contribute.
-- ============================================================================

alter table payroll_lines
  add column leave_days numeric(10,2) not null default 0,
  add column leave_pay  numeric(18,4) not null default 0,
  add constraint payroll_lines_leave_days_nonneg check (leave_days >= 0);

alter table payroll_runs
  add column total_leave_days numeric(12,2) not null default 0;

-- ========== 0057_retention_settings.sql ==========
-- ============================================================================
-- BuildCraft 0057 — per-org retention configuration (phase 7: platform ops).
-- Closes the 0053 gap where the retention sweep's horizons were fixed code
-- constants. Each org may now set how long its high-volume, append-only tables
-- are kept; a missing row (or a missing field) falls back to the code defaults
-- (api-key usage 7d, webhook deliveries 30d, job runs 90d).
--
-- One row per org (org_id is the PK). Bounds are enforced in the DB so the
-- sweep can never be driven with a nonsensical horizon. Tenant-scoped forced
-- RLS; the surface stays Owner-gated via retention:run.
-- ============================================================================

create table retention_settings (
  org_id               uuid primary key references organizations(id) on delete cascade,
  api_key_usage_days   int not null default 7,
  webhook_delivery_days int not null default 30,
  job_run_days         int not null default 90,
  updated_by           uuid references app_users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              int not null default 1,
  check (api_key_usage_days between 1 and 3650),
  check (webhook_delivery_days between 1 and 3650),
  check (job_run_days between 1 and 3650)
);

create trigger trg_retention_settings_updated before update on retention_settings
  for each row execute function set_updated_at();

alter table retention_settings enable row level security;
alter table retention_settings force row level security;
create policy retention_settings_sel on retention_settings for select using (org_id = current_org_id());
create policy retention_settings_ins on retention_settings for insert with check (org_id = current_org_id());
create policy retention_settings_upd on retention_settings for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy retention_settings_del on retention_settings for delete using (org_id = current_org_id());
grant select, insert, update, delete on retention_settings to buildcraft_runtime;

-- ========== 0058_forms_client_scope.sql ==========
-- ============================================================================
-- BuildCraft 0058 — client-facing custom forms (phase 7).
-- Custom forms (0051) were an internal tool. A builder org often wants clients
-- to fill in forms too (satisfaction surveys, snag reports, sign-off checklists)
-- against the project they're enrolled on. We grant the Client role form:read /
-- form:submit (in seed) and add RESTRICTIVE select policies — AND'd with the
-- existing permissive org policy, like 0039 — so a project-scoped user sees:
--   • only PUBLISHED templates (never drafts/archived), and
--   • only submissions on a project they can access (never org-wide / null).
-- Non-scoped members (owner, engineer) are unaffected: the scoped predicate
-- short-circuits to true via current_user_is_project_scoped() / can_access_project().
-- ============================================================================

create policy form_templates_client_scope on form_templates
  as restrictive for select using (
    not current_user_is_project_scoped() or status = 'published'
  );

create policy form_submissions_client_scope on form_submissions
  as restrictive for select using (
    can_access_project(project_id)
  );

-- ========== 0059_leave_accrual.sql ==========
-- ============================================================================
-- BuildCraft 0059 — leave accrual mode (phase 7: HR ops).
-- Enriches the flat annual quota (0054). A leave type now accrues its quota
-- either 'annual' (the whole quota available from the start of the year, the
-- existing behaviour and default) or 'monthly' (1/12 of the quota per elapsed
-- month, so entitlement builds through the year). Balances derive the
-- accrued-to-date figure in the application; the stored annual quota is kept.
-- ============================================================================

alter table leave_types
  add column accrual text not null default 'annual'
    check (accrual in ('annual', 'monthly'));

-- ========== 0060_api_key_ip_allowlist.sql ==========
-- ============================================================================
-- BuildCraft 0060 — API-key IP allowlist (phase 7: platform security).
-- A server-to-server key (0049) authenticates from a known host. An org may now
-- pin a key to one or more source networks (IPv4 addresses or CIDR blocks); a
-- request presenting the key from outside the list is rejected at the auth
-- guard. An empty/null list means "any source" (the existing behaviour).
--
-- The list is enforced in the application (the guard has the request IP), not
-- in SQL, so the resolver simply returns it alongside the rest of the key.
-- ============================================================================

alter table api_keys add column allowed_cidrs text[] not null default '{}';
comment on column api_keys.allowed_cidrs is
  'IPv4 addresses / CIDR blocks the key may be used from; empty = any source.';

-- Return signature changes, so drop before recreate.
drop function if exists resolve_api_key(text);
create function resolve_api_key(tok_hash text)
returns table(id uuid, org_id uuid, created_by uuid, scopes text[], rate_limit_per_min int, allowed_cidrs text[])
language sql
security definer
set search_path = public
as $$
  select k.id, k.org_id, k.created_by, k.scopes, k.rate_limit_per_min, k.allowed_cidrs
    from api_keys k
   where k.token_hash = tok_hash
     and k.revoked_at is null
     and (k.expires_at is null or k.expires_at > now())
$$;
revoke all on function resolve_api_key(text) from public;
grant execute on function resolve_api_key(text) to buildcraft_runtime;

-- ========== 0061_leave_carry_forward.sql ==========
-- ============================================================================
-- BuildCraft 0061 — leave carry-forward (phase 7: HR ops).
-- Builds on accrual (0059). A leave type may let a worker carry unused days from
-- the previous year into the current one, up to a cap. `carry_forward_cap` is
-- the maximum number of prior-year unused days that roll over (0 = none, the
-- existing behaviour and default). The carried amount is derived per worker in
-- the application (prior-year quota − prior-year approved days, clamped to the
-- cap) and added to this year's available entitlement.
-- ============================================================================

alter table leave_types
  add column carry_forward_cap numeric(5,1) not null default 0
    check (carry_forward_cap >= 0);

-- ========== 0062_leave_half_day.sql ==========
-- ============================================================================
-- BuildCraft 0062 — half-day leave (phase 7: HR ops).
-- Closes the whole-day-only limitation in 0054. A request may be a half day:
-- it must cover a single date (start = end) and, if that date is a working day
-- (weekday, not a public holiday), counts 0.5 working days. The 0.5 figure is
-- computed in the application and stored in working_days as before; the flag is
-- kept so the UI and exports can show it.
-- ============================================================================

alter table leave_requests
  add column half_day boolean not null default false,
  add constraint leave_half_day_single_date check (not half_day or start_date = end_date);

-- ========== 0063_sla_settings.sql ==========
-- ============================================================================
-- BuildCraft 0063 — per-org support-ticket SLA policy (phase 7: support).
-- Closes the gap from the SLA-timers slice where the first-response/resolution
-- windows were fixed code constants. Each org may now set its own windows per
-- priority; a missing row (or a missing field) falls back to the code defaults
-- (urgent 1/8h, high 4/24h, medium 8/72h, low 24/168h).
--
-- One row per org (org_id is the PK). Bounds (1h .. 8760h = one year) are
-- enforced in the DB so a timer can never be driven with a nonsensical window.
-- Tenant-scoped forced RLS; the surface is gated via ticket:manage.
-- ============================================================================

create table sla_settings (
  org_id                  uuid primary key references organizations(id) on delete cascade,
  urgent_response_hours   int not null default 1,
  urgent_resolution_hours int not null default 8,
  high_response_hours     int not null default 4,
  high_resolution_hours   int not null default 24,
  medium_response_hours   int not null default 8,
  medium_resolution_hours int not null default 72,
  low_response_hours      int not null default 24,
  low_resolution_hours    int not null default 168,
  updated_by              uuid references app_users(id),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  version                 int not null default 1,
  check (urgent_response_hours   between 1 and 8760),
  check (urgent_resolution_hours between 1 and 8760),
  check (high_response_hours     between 1 and 8760),
  check (high_resolution_hours   between 1 and 8760),
  check (medium_response_hours   between 1 and 8760),
  check (medium_resolution_hours between 1 and 8760),
  check (low_response_hours      between 1 and 8760),
  check (low_resolution_hours    between 1 and 8760)
);

create trigger trg_sla_settings_updated before update on sla_settings
  for each row execute function set_updated_at();

alter table sla_settings enable row level security;
alter table sla_settings force row level security;
create policy sla_settings_sel on sla_settings for select using (org_id = current_org_id());
create policy sla_settings_ins on sla_settings for insert with check (org_id = current_org_id());
create policy sla_settings_upd on sla_settings for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy sla_settings_del on sla_settings for delete using (org_id = current_org_id());
grant select, insert, update, delete on sla_settings to buildcraft_runtime;

-- ========== 0064_ticket_sla_pause.sql ==========
-- ============================================================================
-- BuildCraft 0064 — pause the resolution SLA clock while a ticket is `waiting`
-- on the requester (phase 7: support). Closes the "no pause while waiting on
-- the requester" gap flagged by the SLA-timers slice.
--
-- While a ticket sits in `waiting`, the ball is in the requester's court, so the
-- resolution window should not keep ticking down. We track paused time with two
-- columns and offset the computed resolution due-time by it in app code (one
-- source of truth — the ticket module and the alerts sweep both read these):
--   • waiting_ms    — accumulated milliseconds of COMPLETED `waiting` segments,
--                     banked each time the ticket leaves `waiting`;
--   • waiting_since  — set when the ticket enters `waiting` (null otherwise), so
--                     the current, still-open segment can be added live on read.
-- The first-response window is deliberately NOT paused (that milestone precedes
-- any `waiting` state). No new table / RLS — same tenant scoping as 0045.
-- ============================================================================

alter table support_tickets
  add column waiting_ms    bigint      not null default 0 check (waiting_ms >= 0),
  add column waiting_since timestamptz;

comment on column support_tickets.waiting_ms is
  'Accumulated milliseconds the ticket has spent in `waiting` (completed segments only); the resolution SLA clock is paused by this total.';
comment on column support_tickets.waiting_since is
  'When the ticket most recently entered `waiting` (null unless currently waiting); the open segment is added to waiting_ms on read.';

-- ========== 0065_ticket_sla_escalation.sql ==========
-- ============================================================================
-- BuildCraft 0065 — support-ticket SLA escalation ladder (phase 7: support).
-- Closes the "no escalation ladder" gap flagged by the SLA-timers / breach-alert
-- slices. The daily breach sweep already notifies ticket:manage holders (agents);
-- escalation adds a HIGHER tier: once an actionable breach has been overdue
-- longer than a configurable grace period, it also alerts the Owner-only
-- `ticket:escalation` permission holders.
--
-- The grace period is a single per-org setting on the existing sla_settings row
-- (not per-priority — the priority already sets how soon the breach happens).
-- NULL (the default) disables escalation entirely, so it is strictly opt-in and
-- existing orgs see no new noise. Bounds 1h .. 8760h match the policy columns.
-- The `ticket:escalation` permission itself is seeded (see seed.sql), like every
-- other permission; Owner holds it automatically (Owner = all permissions).
-- ============================================================================

alter table sla_settings
  add column escalation_hours int
    check (escalation_hours is null or escalation_hours between 1 and 8760);

comment on column sla_settings.escalation_hours is
  'Grace hours after an actionable SLA breach before it escalates to ticket:escalation holders; NULL disables escalation.';

-- ========== 0066_org_branding.sql ==========
-- ============================================================================
-- BuildCraft 0066 — per-org custom branding (phase 7: enterprise). Lets a tenant
-- brand the login-free, client-facing surfaces (the handover share page 0042 and
-- the QR asset status page 0048) with its own display name, colour and support
-- contacts, instead of the generic defaults.
--
-- One row per org (org_id PK). Every column is nullable — a missing row (or a
-- missing field) falls back to the neutral default in app code. The colour is
-- stored normalised as #rrggbb; a lenient DB check backs up the app validation.
-- Tenant-scoped forced RLS; the public projections read it under org context
-- only (app.current_org set by the token resolver), never exposing ids.
-- ============================================================================

create table org_branding (
  org_id        uuid primary key references organizations(id) on delete cascade,
  display_name  text check (display_name is null or length(display_name) between 1 and 120),
  brand_color   text check (brand_color is null or brand_color ~ '^#[0-9a-f]{6}$'),
  support_email text check (support_email is null or length(support_email) between 3 and 200),
  support_url   text check (support_url is null or length(support_url) between 1 and 500),
  updated_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1
);

create trigger trg_org_branding_updated before update on org_branding
  for each row execute function set_updated_at();

alter table org_branding enable row level security;
alter table org_branding force row level security;
create policy org_branding_sel on org_branding for select using (org_id = current_org_id());
create policy org_branding_ins on org_branding for insert with check (org_id = current_org_id());
create policy org_branding_upd on org_branding for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy org_branding_del on org_branding for delete using (org_id = current_org_id());
grant select, insert, update, delete on org_branding to buildcraft_runtime;

-- ========== 0067_po_share.sql ==========
-- ============================================================================
-- BuildCraft 0067 — vendor portal: tokenized PO share links (phase 7).
-- A supplier usually has no app login. An owner can mint a one-off share link
-- for an ISSUED purchase order; the vendor opens it, reviews the order (line
-- items, quantities, delivery progress) and acknowledges it — capturing their
-- name as the external party. Mirrors the client handover-share model (0042):
-- only a sha-256 HASH of the token is stored, with an expiry, and a SECURITY
-- DEFINER resolver maps a token hash to (org, po) so the unauthenticated public
-- endpoint can locate the PO across tenants without a session, exposing nothing
-- beyond those two ids and respecting the expiry. Unlike handover sign-off the
-- token is NOT consumed on acknowledge, so the vendor keeps a link to track
-- delivery; re-acknowledging is refused in the service.
-- ============================================================================

alter table purchase_orders
  add column share_token_hash       text,
  add column share_token_expires_at timestamptz,
  add column vendor_ack_at          timestamptz,
  add column vendor_ack_name        text,
  add column vendor_ack_note        text;

-- A token hash is looked up on every public open; index the non-null ones.
create index idx_po_share_token on purchase_orders(share_token_hash)
  where share_token_hash is not null;

-- Resolve a live share-token hash to its (org, po), bypassing RLS so the public
-- (session-less) endpoint can locate the PO. Returns nothing for an unknown,
-- revoked (null hash) or expired token.
create or replace function resolve_po_share_token(tok_hash text)
  returns table(org_id uuid, po_id uuid)
  language sql
  security definer
  set search_path = public
  as $$
    select po.org_id, po.id
      from purchase_orders po
     where po.share_token_hash is not null
       and po.share_token_hash = tok_hash
       and po.share_token_expires_at is not null
       and po.share_token_expires_at > now()
  $$;

revoke all on function resolve_po_share_token(text) from public;
grant execute on function resolve_po_share_token(text) to buildcraft_runtime;

-- ========== 0068_vendor_portal.sql ==========
-- ============================================================================
-- BuildCraft 0068 — vendor-wide portal: a tokenized link per VENDOR (phase 7).
-- Extends the per-PO share link (0067) to an ongoing supplier relationship: one
-- link shows a vendor *all* their issued/received purchase orders across the org
-- (read-only summary), so a supplier can self-serve their order book without a
-- login or a fresh link per PO. Same security model as 0042/0067 — only a
-- sha-256 HASH + expiry are stored; a SECURITY DEFINER resolver maps the hash to
-- (org, vendor). The default TTL is longer (an ongoing relationship, renewable
-- by re-minting) and the link is revocable.
-- ============================================================================

alter table vendors
  add column share_token_hash       text,
  add column share_token_expires_at timestamptz;

create index idx_vendor_share_token on vendors(share_token_hash)
  where share_token_hash is not null;

-- Resolve a live vendor share-token hash to its (org, vendor), bypassing RLS so
-- the public (session-less) endpoint can locate the vendor. Returns nothing for
-- an unknown, revoked (null hash) or expired token.
create or replace function resolve_vendor_token(tok_hash text)
  returns table(org_id uuid, vendor_id uuid)
  language sql
  security definer
  set search_path = public
  as $$
    select v.org_id, v.id
      from vendors v
     where v.share_token_hash is not null
       and v.share_token_hash = tok_hash
       and v.share_token_expires_at is not null
       and v.share_token_expires_at > now()
  $$;

revoke all on function resolve_vendor_token(text) from public;
grant execute on function resolve_vendor_token(text) to buildcraft_runtime;

-- ========== 0069_proposal_convert.sql ==========
-- ============================================================================
-- BuildCraft 0069 — convert an accepted proposal to a project estimate (phase 7).
-- The sales→delivery handoff: once a client accepts a priced proposal (0047),
-- the team turns it into a project-scoped, maker-checker ESTIMATE (0023) to plan
-- and cost the work, seeded from the proposal's line items (which share the
-- exact shape: description/unit/quantity/rate/amount/sort_order). Mirrors the
-- lead→project convert (0046): atomic, one-time, and the proposal keeps a
-- pointer to what it became.
-- ============================================================================

alter table proposals
  add column converted_estimate_id uuid references estimates(id) on delete set null;

-- A proposal can only have become an estimate if it was accepted (and stays so).
alter table proposals
  add constraint proposal_converted_was_accepted
    check (converted_estimate_id is null or status = 'accepted');

-- ========== 0070_proposal_share.sql ==========
-- ============================================================================
-- BuildCraft 0070 — client-facing proposal portal: tokenized share links
-- (phase 7). A prospective client usually has no app login. Once a proposal is
-- SENT (0047), a staff member mints a one-off link; the client opens a
-- login-free page showing the priced offer (line items, totals, validity,
-- notes/terms, the firm's branding) and either ACCEPTS or REJECTS it online,
-- capturing their name as the external party. Mirrors the vendor PO-share
-- model (0067) and client handover sign-off (0042): only a sha-256 HASH of the
-- token is stored, with an expiry, and a SECURITY DEFINER resolver maps a token
-- hash to (org, proposal) so the unauthenticated endpoint can locate the row
-- across tenants without a session. A client acceptance flips the proposal to
-- accepted so staff can convert it to a project estimate (0069) — the close of
-- the sales→delivery loop.
-- ============================================================================

alter table proposals
  add column share_token_hash       text,
  add column share_token_expires_at timestamptz,
  -- the external party who accepted/rejected online (no app_user; decided_by
  -- stays null for a client decision — see the relaxed decider check below).
  add column client_decided_name    text;

-- A token hash is looked up on every public open; index the non-null ones.
create index idx_proposal_share_token on proposals(share_token_hash)
  where share_token_hash is not null;

-- Widen the decider rule: a decided proposal records EITHER a staff decider
-- (decided_by) OR an external client who decided online (client_decided_name).
alter table proposals drop constraint proposal_decided_has_decider;
alter table proposals
  add constraint proposal_decided_has_decider
    check (status in ('draft','sent')
           or decided_by is not null
           or client_decided_name is not null);

-- Resolve a live share-token hash to its (org, proposal), bypassing RLS so the
-- public (session-less) endpoint can locate the proposal. Returns nothing for
-- an unknown, revoked (null hash) or expired token.
create or replace function resolve_proposal_token(tok_hash text)
  returns table(org_id uuid, proposal_id uuid)
  language sql
  security definer
  set search_path = public
  as $$
    select p.org_id, p.id
      from proposals p
     where p.share_token_hash is not null
       and p.share_token_hash = tok_hash
       and p.share_token_expires_at is not null
       and p.share_token_expires_at > now()
  $$;

revoke all on function resolve_proposal_token(text) from public;
grant execute on function resolve_proposal_token(text) to buildcraft_runtime;

-- ========== 0071_lead_follow_up.sql ==========
-- ============================================================================
-- BuildCraft 0071 — lead follow-up reminders (phase 7: CRM/leads). A lead
-- (0046) being pursued often needs a dated nudge — "call back next Tuesday".
-- A single next-follow-up instant per lead drives a worklist of what is due or
-- overdue, so an owner never lets an opportunity go cold. No cross-stage
-- constraint: a follow-up left on a lead that is later won/lost simply drops
-- off the worklist (which is scoped to open stages), keeping the terminal
-- transitions (convert / lost) untouched.
-- ============================================================================

alter table leads
  add column next_follow_up_at timestamptz;

-- The worklist scans the non-null follow-ups by due time.
create index idx_leads_follow_up on leads(org_id, next_follow_up_at)
  where next_follow_up_at is not null;

-- ========== 0072_report_snapshots.sql ==========
-- ============================================================================
-- BuildCraft 0072 — scheduled report snapshots (phase 7: analytics / scheduled
-- reports). A point-in-time roll-up of the org's operational health (portfolio
-- totals) and sales pipeline, persisted as a durable, queryable artifact —
-- distinct from the scheduled-job run log, which is ephemeral bookkeeping.
-- Captured on demand (portfolio:alerts) or on a cadence by the scheduled-jobs
-- runner via a fifth kind, `report_snapshot`. Tenant-scoped forced RLS; the API
-- enforces permissions.
-- ============================================================================

-- Fifth scheduled-jobs kind: the runner computes a snapshot and stores it.
alter table scheduled_jobs drop constraint scheduled_jobs_kind_check;
alter table scheduled_jobs add constraint scheduled_jobs_kind_check
  check (kind in ('ppm_run', 'portfolio_alerts', 'webhook_dispatch', 'retention_sweep', 'report_snapshot'));

create table report_snapshots (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  source       text not null default 'manual' check (source in ('manual', 'scheduled')),
  generated_at timestamptz not null default now(),
  payload      jsonb not null,
  created_by   uuid references app_users(id),
  created_at   timestamptz not null default now()
);
create index idx_report_snapshots_recent on report_snapshots(org_id, generated_at desc);

alter table report_snapshots enable row level security;
alter table report_snapshots force row level security;
create policy report_snapshots_sel on report_snapshots for select using (org_id = current_org_id());
create policy report_snapshots_ins on report_snapshots for insert with check (org_id = current_org_id());
create policy report_snapshots_del on report_snapshots for delete using (org_id = current_org_id());
grant select, insert, delete on report_snapshots to buildcraft_runtime;

-- ========== 0073_saas_subscriptions.sql ==========
-- ============================================================================
-- BuildCraft 0073 — commercial SaaS subscriptions (phase 8).
--
-- Turns the platform into a product that can be sold: a catalog of plans
-- (platform-level reference data, org_id-less, readable by everyone), one
-- subscription per organization carrying a lifecycle status (trialing → active,
-- past_due, suspended, canceled), a purchased seat count, trial/renewal periods,
-- and an append-only audit of every lifecycle transition.
--
-- Entitlements (seat / project / storage limits and the enabled feature set) are
-- derived from the plan in application code (billing.util), so the policy lives
-- in one tested place; this migration only persists the catalog, the per-org
-- subscription, and the event trail. Tenant tables are force-RLS org-scoped; the
-- plans catalog is global read-only to the runtime role. The API enforces the
-- subscription:read / subscription:manage permissions.
-- ============================================================================

-- --- Plan catalog (platform reference data; org_id-less) --------------------
-- A NULL limit means "unlimited". `features` is the set of feature flags the
-- plan unlocks (gated in app code / the FeatureGuard). Prices are in minor
-- units (paise/cents); NULL price = "contact us" (enterprise).
create table plans (
  code               text primary key,
  name               text not null,
  max_seats          int,
  max_projects       int,
  storage_gb         int,
  features           text[] not null default '{}',
  monthly_price_cents int,
  is_active          boolean not null default true,
  sort_order         int not null default 0,
  created_at         timestamptz not null default now()
);

insert into plans (code, name, max_seats, max_projects, storage_gb, features, monthly_price_cents, is_active, sort_order) values
  ('free',       'Free',           3,    1,    1,    '{}',                                                                 0,     true, 10),
  ('starter',    'Starter',        10,   5,    10,   '{analytics}',                                                        490000, true, 20),
  ('pro',        'Pro',            50,   25,   100,  '{analytics,api_access,webhooks,custom_branding}',                    1990000,true, 30),
  ('enterprise', 'Enterprise',     null, null, null, '{analytics,api_access,webhooks,custom_branding,sso,ai}',             null,   true, 40)
on conflict (code) do nothing;

-- Plans are global read-only reference data. Enable RLS and grant SELECT only to
-- the runtime role, with a permissive read policy (no tenant scoping). Writes
-- are a platform/migration concern, never the tenant runtime role.
alter table plans enable row level security;
alter table plans force row level security;
create policy plans_read on plans for select using (true);
grant select on plans to buildcraft_runtime;

-- --- Per-org subscription ---------------------------------------------------
create table subscriptions (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null unique references organizations(id) on delete cascade,
  plan_code            text not null references plans(code),
  status               text not null default 'trialing'
                         check (status in ('trialing','active','past_due','suspended','canceled')),
  seats                int not null default 1 check (seats >= 0),
  trial_ends_at        timestamptz,
  current_period_start timestamptz not null default now(),
  current_period_end   timestamptz,
  canceled_at          timestamptz,
  suspended_at         timestamptz,
  suspension_reason    text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index idx_subscriptions_org on subscriptions(org_id);
create trigger trg_subscriptions_updated before update on subscriptions
  for each row execute function set_updated_at();

alter table subscriptions enable row level security;
alter table subscriptions force row level security;
create policy subscriptions_sel on subscriptions for select using (org_id = current_org_id());
create policy subscriptions_ins on subscriptions for insert with check (org_id = current_org_id());
create policy subscriptions_upd on subscriptions for update using (org_id = current_org_id()) with check (org_id = current_org_id());
grant select, insert, update on subscriptions to buildcraft_runtime;

-- --- Append-only lifecycle audit --------------------------------------------
create table subscription_events (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  subscription_id uuid not null references subscriptions(id) on delete cascade,
  event           text not null
                    check (event in ('created','trial_started','activated','plan_changed',
                                     'seats_changed','renewed','past_due','suspended','resumed','canceled')),
  from_status     text,
  to_status       text,
  detail          jsonb not null default '{}',
  actor_id        uuid references app_users(id),
  created_at      timestamptz not null default now()
);
create index idx_subscription_events_recent on subscription_events(org_id, created_at desc);

alter table subscription_events enable row level security;
alter table subscription_events force row level security;
create policy subscription_events_sel on subscription_events for select using (org_id = current_org_id());
create policy subscription_events_ins on subscription_events for insert with check (org_id = current_org_id());
grant select, insert on subscription_events to buildcraft_runtime;

-- ========== 0074_subscription_invoices.sql ==========
-- ============================================================================
-- BuildCraft 0074 — subscription invoices & billing periods (phase 8).
--
-- Closes the commercial loop opened by 0073: a renewal advances the
-- subscription's billing period and issues an invoice for the plan's monthly
-- fee, which is then recorded paid (or voided). This is provider-agnostic — it
-- captures what is owed and its settlement state; a payment gateway (Stripe /
-- Razorpay) can later drive these same rows. A zero-fee plan (Free) issues a
-- £0 invoice that is immediately paid; a custom-priced plan (Enterprise, NULL
-- price) advances the period without an auto-invoice (billed off-platform).
--
-- Tenant-scoped forced RLS; the API enforces subscription:read (view) and
-- subscription:manage (renew / mark paid / void).
-- ============================================================================

create table subscription_invoices (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  subscription_id uuid not null references subscriptions(id) on delete cascade,
  number          text not null,
  plan_code       text not null,
  seats           int not null default 0,
  period_start    timestamptz not null,
  period_end      timestamptz not null,
  amount_cents    int not null default 0,
  currency        text not null default 'INR',
  status          text not null default 'open' check (status in ('open','paid','void')),
  issued_at       timestamptz not null default now(),
  due_at          timestamptz,
  paid_at         timestamptz,
  created_at      timestamptz not null default now(),
  unique (org_id, number)
);
create index idx_subscription_invoices_recent on subscription_invoices(org_id, issued_at desc);

alter table subscription_invoices enable row level security;
alter table subscription_invoices force row level security;
create policy subscription_invoices_sel on subscription_invoices for select using (org_id = current_org_id());
create policy subscription_invoices_ins on subscription_invoices for insert with check (org_id = current_org_id());
create policy subscription_invoices_upd on subscription_invoices for update using (org_id = current_org_id()) with check (org_id = current_org_id());
grant select, insert, update on subscription_invoices to buildcraft_runtime;

-- ========== 0075_account_closure.sql ==========
-- ============================================================================
-- BuildCraft 0075 — account offboarding (phase 8).
--
-- A tenant can close its account: the subscription is canceled and a closure
-- record is written with a scheduled purge date (a grace period during which the
-- org can reopen). Actual data destruction is a separate, deliberate operation
-- (the retention/purge job), never an implicit side effect of this request — so
-- closing is reversible until the grace period lapses.
--
-- One closure row per org (the live request); reopening sets status='canceled'.
-- Tenant-scoped forced RLS; the API enforces org:administer.
-- ============================================================================

create table org_closures (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null unique references organizations(id) on delete cascade,
  status            text not null default 'pending' check (status in ('pending','canceled','purged')),
  reason            text,
  requested_by      uuid references app_users(id),
  requested_at      timestamptz not null default now(),
  scheduled_purge_at timestamptz not null,
  reopened_at       timestamptz,
  purged_at         timestamptz,
  updated_at        timestamptz not null default now()
);
create trigger trg_org_closures_updated before update on org_closures
  for each row execute function set_updated_at();

alter table org_closures enable row level security;
alter table org_closures force row level security;
create policy org_closures_sel on org_closures for select using (org_id = current_org_id());
create policy org_closures_ins on org_closures for insert with check (org_id = current_org_id());
create policy org_closures_upd on org_closures for update using (org_id = current_org_id()) with check (org_id = current_org_id());
grant select, insert, update on org_closures to buildcraft_runtime;

-- ========== 0076_subscription_payments.sql ==========
-- ============================================================================
-- BuildCraft 0076 — subscription payment intents (phase 8).
--
-- Gives the provider-agnostic invoices of 0074 a payment seam. A checkout
-- creates a *payment intent* against an open invoice through a pluggable
-- provider (the built-in `mock` provider, or a real Stripe/Razorpay adapter);
-- the provider later confirms settlement with a signed webhook, which flips the
-- intent to `succeeded` and marks the invoice paid. The model mirrors Stripe's
-- PaymentIntent (a provider ref + an opaque client secret the client completes
-- with) so swapping the mock for a live adapter is a drop-in — no schema change.
--
-- The inbound webhook carries no session, so it cannot be tenant-scoped on
-- entry. A SECURITY DEFINER resolver maps (provider, provider_ref) to the owning
-- (org, invoice, intent) across tenants — the same pattern the share-token
-- portals use (0070/0067/0042) — after which the handler operates with org
-- context only. Tenant-scoped forced RLS otherwise; the API enforces
-- subscription:manage for an authenticated checkout.
-- ============================================================================

create table payment_intents (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  invoice_id      uuid not null references subscription_invoices(id) on delete cascade,
  provider        text not null,
  provider_ref    text not null,
  client_secret   text,
  amount_cents    int not null,
  currency        text not null default 'INR',
  status          text not null default 'requires_payment'
                    check (status in ('requires_payment','processing','succeeded','failed','canceled')),
  last_error      text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- A provider ref is unique within a provider namespace.
  unique (provider, provider_ref)
);
create index idx_payment_intents_invoice on payment_intents(invoice_id, created_at desc);

create trigger trg_payment_intents_updated before update on payment_intents
  for each row execute function set_updated_at();

alter table payment_intents enable row level security;
alter table payment_intents force row level security;
create policy payment_intents_sel on payment_intents for select using (org_id = current_org_id());
create policy payment_intents_ins on payment_intents for insert with check (org_id = current_org_id());
create policy payment_intents_upd on payment_intents for update using (org_id = current_org_id()) with check (org_id = current_org_id());
grant select, insert, update on payment_intents to buildcraft_runtime;

-- Resolve a provider's intent reference to its owning tenant so the
-- session-less webhook can locate the row. Bypasses RLS (SECURITY DEFINER);
-- returns nothing for an unknown (provider, ref).
create or replace function resolve_payment_intent(p_provider text, p_ref text)
  returns table(org_id uuid, invoice_id uuid, intent_id uuid, status text)
  language sql
  security definer
  set search_path = public
  as $$
    select pi.org_id, pi.invoice_id, pi.id, pi.status
      from payment_intents pi
     where pi.provider = p_provider
       and pi.provider_ref = p_ref
  $$;

revoke all on function resolve_payment_intent(text, text) from public;
grant execute on function resolve_payment_intent(text, text) to buildcraft_runtime;

-- ========== 0077_account_purge.sql ==========
-- ============================================================================
-- BuildCraft 0077 — account purge & subscription auto-renew (phase 8).
--
-- Completes the offboarding lifecycle opened by 0075. A closed account is
-- reversible during its grace window; once the window lapses it becomes
-- eligible for an irreversible PURGE that erases the tenant. Because 52 tables
-- cascade from `organizations` (and org-less grandchildren such as
-- approval_steps / membership_roles exist only under their parents), the one
-- correct, order-safe way to erase a tenant is to delete its organizations row
-- and let ON DELETE CASCADE walk the whole graph.
--
-- The restricted runtime role deliberately has no DELETE on organizations, so
-- the purge is a SECURITY DEFINER function that (a) re-checks the precondition
-- — a *pending* closure whose grace has lapsed — so it can never erase a live
-- tenant, and (b) writes a durable tombstone to `org_purge_log` (a platform
-- table with no FK to the org, so it survives the cascade) before deleting.
--
-- A second SECURITY DEFINER function lists purge-eligible orgs for the platform
-- sweep. This is a cross-tenant operation and therefore lives outside the
-- per-org scheduled-jobs runner (whose own bookkeeping assumes the tenant still
-- exists after a job). Subscription auto-renew, by contrast, keeps the tenant
-- intact, so it is added here as a per-org scheduled-jobs kind.
-- ============================================================================

-- ── Platform tombstone (survives the tenant it records) ─────────────────────
create table org_purge_log (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,            -- plain uuid: no FK, so it outlives the org
  org_name       text,
  requested_at   timestamptz,              -- when closure was requested
  purged_at      timestamptz not null default now(),
  row_counts     jsonb not null default '{}'::jsonb
);
create index idx_org_purge_log_purged on org_purge_log(purged_at desc);
-- Platform-only audit: RLS on with no policy and no runtime grant means the
-- restricted role cannot read or write it directly — only the SECURITY DEFINER
-- purge function (running as the owner) writes rows.
alter table org_purge_log enable row level security;
alter table org_purge_log force row level security;

-- ── List orgs whose closure grace has lapsed (cross-tenant; bypasses RLS) ────
create or replace function list_purgeable_orgs()
  returns table(org_id uuid, org_name text, requested_at timestamptz, scheduled_purge_at timestamptz)
  language sql
  security definer
  set search_path = public
  as $$
    select c.org_id, o.name, c.requested_at, c.scheduled_purge_at
      from org_closures c
      join organizations o on o.id = c.org_id
     where c.status = 'pending'
       and c.scheduled_purge_at <= now()
     order by c.scheduled_purge_at
  $$;
revoke all on function list_purgeable_orgs() from public;
grant execute on function list_purgeable_orgs() to buildcraft_runtime;

-- ── Purge one tenant (irreversible) — precondition-guarded, tombstoned ───────
create or replace function purge_closed_org(target uuid)
  returns table(purged boolean, org_name text, row_counts jsonb)
  language plpgsql
  security definer
  set search_path = public
  as $$
  declare
    v_closure  org_closures%rowtype;
    v_name     text;
    v_counts   jsonb;
  begin
    select * into v_closure from org_closures where org_id = target;

    -- Only a pending closure whose grace has lapsed may be purged. Anything else
    -- (no closure, already reopened/canceled, already purged, or still in grace)
    -- is a safe no-op — the function can never erase a live or protected tenant.
    if v_closure.org_id is null
       or v_closure.status <> 'pending'
       or v_closure.scheduled_purge_at > now() then
      return query select false, null::text, '{}'::jsonb;
      return;
    end if;

    select name into v_name from organizations where id = target;

    -- A small evidence snapshot for the tombstone (counts, not content).
    v_counts := jsonb_build_object(
      'projects',             (select count(*) from projects where org_id = target),
      'media_assets',         (select count(*) from media_assets where org_id = target),
      'subscription_invoices',(select count(*) from subscription_invoices where org_id = target)
    );

    insert into org_purge_log (org_id, org_name, requested_at, row_counts)
      values (target, v_name, v_closure.requested_at, v_counts);

    -- Erase the tenant: ON DELETE CASCADE from organizations walks the full
    -- graph in dependency order, including org-less grandchildren.
    delete from organizations where id = target;

    return query select true, v_name, v_counts;
  end;
  $$;
revoke all on function purge_closed_org(uuid) from public;
grant execute on function purge_closed_org(uuid) to buildcraft_runtime;

-- ── Sixth scheduled-jobs kind: per-org subscription auto-renew ───────────────
-- renew() advances the billing period and issues an invoice while keeping the
-- tenant intact, so it fits the per-org runner cleanly.
alter table scheduled_jobs drop constraint scheduled_jobs_kind_check;
alter table scheduled_jobs add constraint scheduled_jobs_kind_check
  check (kind in ('ppm_run', 'portfolio_alerts', 'webhook_dispatch', 'retention_sweep',
                  'report_snapshot', 'subscription_billing'));

-- ========== 0078_org_provisioning.sql ==========
-- ============================================================================
-- BuildCraft 0078 — self-service organization provisioning (phase 8).
--
-- Until now organizations existed only from the seed; there was no in-app way to
-- create a tenant. This adds the signup front door: an authenticated user with
-- no org creates one, becomes its OrganizationOwner, and the org is provisioned
-- with a subscription in a single atomic step.
--
-- The restricted runtime role cannot INSERT a brand-new organizations row (no
-- RLS insert policy, by design — there is no tenant context yet). So creation is
-- a SECURITY DEFINER function that performs the whole bootstrap — user row, org,
-- owner membership, the OrganizationOwner system role, and a default
-- subscription — with the owner's privileges, and is the only way the runtime
-- role can mint a tenant. It is idempotent on the user row and the subscription.
-- ============================================================================

create or replace function provision_organization(
  p_user_id uuid,
  p_email   text,
  p_name    text,
  p_slug    text,
  p_plan    text default 'free'
) returns uuid
  language plpgsql
  security definer
  set search_path = public
  as $$
  declare
    v_org        uuid;
    v_membership uuid;
    v_role       uuid;
    v_seats      int;
  begin
    if p_name is null or length(btrim(p_name)) < 2 then
      raise exception 'organization name too short' using errcode = '22023';
    end if;
    if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,59}$' then
      raise exception 'invalid organization slug' using errcode = '22023';
    end if;
    if not exists (select 1 from plans where code = p_plan and is_active) then
      raise exception 'unknown plan %', p_plan using errcode = '23503';
    end if;

    -- Ensure the signed-in user has an app_users row.
    insert into app_users (id, email)
      values (p_user_id, p_email)
      on conflict (id) do update set email = coalesce(app_users.email, excluded.email);

    -- Create the tenant (slug uniqueness enforced by the table; 23505 on clash).
    insert into organizations (name, slug) values (btrim(p_name), p_slug) returning id into v_org;

    -- Owner membership.
    insert into memberships (org_id, user_id, primary_role, status)
      values (v_org, p_user_id, 'OrganizationOwner', 'active')
      returning id into v_membership;

    -- Link the OrganizationOwner system role (org-less system role).
    select id into v_role from roles where key = 'OrganizationOwner' and org_id is null limit 1;
    if v_role is not null then
      insert into membership_roles (membership_id, role_id)
        values (v_membership, v_role) on conflict do nothing;
    end if;

    -- Provision a subscription on the chosen plan: active, seats = plan max
    -- (unlimited plans keep the default; entitlements treat their seat limit as
    -- unlimited regardless), one-month billing period.
    select coalesce(max_seats, 1) into v_seats from plans where code = p_plan;
    insert into subscriptions (org_id, plan_code, status, seats, current_period_start, current_period_end)
      values (v_org, p_plan, 'active', coalesce(v_seats, 1), now(), now() + interval '1 month')
      on conflict (org_id) do nothing;

    return v_org;
  end;
  $$;

revoke all on function provision_organization(uuid, text, text, text, text) from public;
grant execute on function provision_organization(uuid, text, text, text, text) to buildcraft_runtime;

-- ========== 0079_platform_overview.sql ==========
-- ============================================================================
-- BuildCraft 0079 — platform (cross-tenant) operational overview (phase 8).
--
-- Running the SaaS needs a view ACROSS tenants: how many orgs, on which plans,
-- in which lifecycle states, the purge queue, and recurring revenue. The
-- restricted runtime role is RLS-confined to one tenant, so these aggregates are
-- SECURITY DEFINER functions (bypass RLS, EXECUTE granted to the runtime role
-- only). They are reached through the platform-key-guarded /platform endpoints —
-- never tenant-scoped, never exposed to an ordinary org user.
-- ============================================================================

-- Headline counts + estimated MRR (sum of monthly fees for active, priced plans).
create or replace function platform_overview()
  returns table(
    total_orgs      bigint,
    active_subs     bigint,
    trialing_subs   bigint,
    past_due_subs   bigint,
    suspended_subs  bigint,
    canceled_subs   bigint,
    pending_purges  bigint,
    mrr_cents       bigint
  )
  language sql
  security definer
  set search_path = public
  as $$
    select
      (select count(*) from organizations),
      (select count(*) from subscriptions where status = 'active'),
      (select count(*) from subscriptions where status = 'trialing'),
      (select count(*) from subscriptions where status = 'past_due'),
      (select count(*) from subscriptions where status = 'suspended'),
      (select count(*) from subscriptions where status = 'canceled'),
      (select count(*) from org_closures where status = 'pending'),
      (select coalesce(sum(p.monthly_price_cents), 0)::bigint
         from subscriptions s
         join plans p on p.code = s.plan_code
        where s.status = 'active' and p.monthly_price_cents is not null)
  $$;
revoke all on function platform_overview() from public;
grant execute on function platform_overview() to buildcraft_runtime;

-- Per-org roster: subscription, lifecycle and closure state, newest first.
create or replace function platform_organizations(p_limit int default 200)
  returns table(
    org_id         uuid,
    name           text,
    slug           text,
    plan_code      text,
    status         text,
    seats          int,
    created_at     timestamptz,
    closure_status text
  )
  language sql
  security definer
  set search_path = public
  as $$
    select o.id, o.name, o.slug, s.plan_code, s.status, s.seats, o.created_at,
           coalesce(c.status, 'none')
      from organizations o
      left join subscriptions s on s.org_id = o.id
      left join org_closures  c on c.org_id = o.id
     order by o.created_at desc
     limit greatest(1, least(coalesce(p_limit, 200), 500))
  $$;
revoke all on function platform_organizations(int) from public;
grant execute on function platform_organizations(int) to buildcraft_runtime;

-- ========== 0080_task_comments.sql ==========
-- Phase 2 (richer sub-features): task collaboration comments.
-- A lightweight discussion thread hung off a task. Authored by anyone who can
-- read the task (task:read) — field workers included — since commenting is
-- collaboration, not a mutation of the task itself. Authorship is recorded via
-- created_by for accountability. Org-scoped force RLS, mirroring
-- task_checklist_items.

create table task_comments (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  task_id     uuid not null references tasks(id) on delete cascade,
  body        text not null,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now(),
  edited_at   timestamptz
);
create index idx_task_comments_task on task_comments(task_id, created_at);

alter table task_comments enable row level security;
alter table task_comments force row level security;
create policy tc_tenant_sel on task_comments for select using (org_id = current_org_id());
create policy tc_tenant_ins on task_comments for insert with check (org_id = current_org_id());
create policy tc_tenant_upd on task_comments for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy tc_tenant_del on task_comments for delete using (org_id = current_org_id());

grant select, insert, update, delete on task_comments to buildcraft_runtime;

-- ========== 0081_scope_existing_clients.sql ==========
-- Earlier invitation acceptance used the membership default (organization-wide).
-- Preserve all project assignments and never broaden an existing restriction.
update public.memberships
   set project_scoped = true, updated_at = now()
 where primary_role = 'Client' and not project_scoped;

-- ========== 0082_lock_down_data_api.sql ==========
-- ============================================================================
-- BuildCraft 0082 — lock the public Supabase Data API roles out of the database
--
-- Supabase grants `anon` and `authenticated` ALL privileges on every table,
-- sequence and function created in `public`. The anon key ships in the web and
-- mobile apps, so anyone can reach whatever those roles can reach. The earlier
-- `revoke ... from public` statements do NOT undo those grants (they are made to
-- the roles directly), which left SECURITY DEFINER functions such as
-- purge_closed_org() callable through /rest/v1/rpc.
--
-- The apps use Supabase only for Auth and Storage; all table access goes through
-- the API as buildcraft_runtime. So these roles need nothing in `public`.
--
-- Idempotent, deletes no data, and safe to paste into the Supabase SQL Editor.
-- ============================================================================

do $$
declare
  r record;
  api_role text;
begin
  -- 1. Row-level security on any application table that is missing it.
  for r in
    select c.oid::regclass as obj
      from pg_class c
     where c.relnamespace = 'public'::regnamespace
       and c.relkind in ('r', 'p')
       and not c.relrowsecurity
       and not exists (select 1 from pg_depend d
                        where d.classid = 'pg_class'::regclass
                          and d.objid = c.oid and d.deptype = 'e')
  loop
    raise notice 'enabling row level security on %', r.obj;
    execute format('alter table %s enable row level security', r.obj);
  end loop;

  foreach api_role in array array['anon', 'authenticated'] loop
    -- Plain Postgres (no Supabase) does not have these roles.
    continue when not exists (select 1 from pg_roles where rolname = api_role);

    -- 2. Existing tables, views and sequences. Extension-owned objects are
    --    skipped: on Supabase they belong to supabase_admin, not to us.
    for r in
      select c.oid::regclass as obj,
             case when c.relkind = 'S' then 'sequence' else 'table' end as kind
        from pg_class c
       where c.relnamespace = 'public'::regnamespace
         and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
         and not exists (select 1 from pg_depend d
                          where d.classid = 'pg_class'::regclass
                            and d.objid = c.oid and d.deptype = 'e')
    loop
      execute format('revoke all on %s %s from %I', r.kind, r.obj, api_role);
    end loop;

    -- 3. Existing functions.
    for r in
      select p.oid::regprocedure as obj
        from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and not exists (select 1 from pg_depend d
                          where d.classid = 'pg_proc'::regclass
                            and d.objid = p.oid and d.deptype = 'e')
    loop
      execute format('revoke all on routine %s from %I', r.obj, api_role);
    end loop;

    -- 4. Anything created later by this role.
    execute format('alter default privileges in schema public revoke all on tables from %I', api_role);
    execute format('alter default privileges in schema public revoke all on sequences from %I', api_role);
    execute format('alter default privileges in schema public revoke all on functions from %I', api_role);
  end loop;
end $$;

-- ========== 0083_chat_tags_and_files.sql ==========
-- ============================================================================
-- BuildCraft 0083 — chat: tagging, file attachments and voice messages.
--
-- Attachments are NOT media_assets: those belong to a project and are visible
-- org-wide, while a chat file must only be visible to that channel's members.
-- Upload is two-stage like media (reserve → direct upload → finalize); an
-- attachment stays private to its uploader until it is sent with a message.
-- ============================================================================

alter table messages add column mentions uuid[] not null default '{}';
alter table messages add column mention_all boolean not null default false;

create table chat_attachments (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  channel_id    uuid not null references chat_channels(id) on delete cascade,
  message_id    uuid references messages(id) on delete cascade,
  uploaded_by   uuid not null references app_users(id),
  kind          text not null check (kind in ('image','video','audio','document')),
  bucket        text not null default 'media',
  storage_path  text not null unique,
  filename      text not null,
  content_type  text not null,
  size_bytes    bigint not null check (size_bytes > 0),
  duration_ms   int check (duration_ms >= 0),
  status        text not null default 'reserved' check (status in ('reserved','ready')),
  created_at    timestamptz not null default now(),
  check (message_id is null or status = 'ready')
);
create index idx_chat_att_message on chat_attachments(message_id);
create index idx_chat_att_org on chat_attachments(org_id);
create index idx_chat_att_unsent on chat_attachments(uploaded_by, created_at) where message_id is null;

alter table chat_attachments enable row level security;
alter table chat_attachments force row level security;
create policy catt_sel on chat_attachments for select
  using (org_id = current_org_id() and app_is_channel_member(channel_id)
         and (message_id is not null or uploaded_by = current_user_id()));
create policy catt_ins on chat_attachments for insert
  with check (org_id = current_org_id() and uploaded_by = current_user_id()
              and message_id is null and app_is_channel_member(channel_id));
-- Only the uploader can change an attachment, and only until it is sent.
create policy catt_upd on chat_attachments for update
  using (org_id = current_org_id() and uploaded_by = current_user_id() and message_id is null)
  with check (org_id = current_org_id() and uploaded_by = current_user_id()
              and app_is_channel_member(channel_id));
create policy catt_del on chat_attachments for delete
  using (org_id = current_org_id() and uploaded_by = current_user_id() and message_id is null);
grant select, insert, update, delete on chat_attachments to buildcraft_runtime;

-- Plan storage usage must count every channel's files, including channels the
-- caller cannot read, so the total (only) is exposed through a definer function.
create or replace function chat_storage_bytes() returns bigint
  language sql stable security definer set search_path = public as $$
    select coalesce(sum(size_bytes), 0)::bigint from chat_attachments where org_id = current_org_id();
$$;
revoke all on function chat_storage_bytes() from public;
grant execute on function chat_storage_bytes() to buildcraft_runtime;

-- The private bucket the API stores files in. Skipped where Supabase Storage is
-- not installed; if it cannot be created here, create it in the dashboard.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('media', 'media', false)
      on conflict do nothing;
  end if;
exception when others then
  raise notice 'could not create the private "media" storage bucket: %', sqlerrm;
end $$;

-- ========== 0084_land_register.sql ==========
-- ============================================================================
-- BuildCraft 0084 — land register: plots on a map, patta details, guideline values.
--
-- Tamil Nadu publishes no API for patta ownership or registration guideline
-- values, so this is the firm's OWN register: every record is entered or imported
-- by a user, starts "unverified", and is marked verified only after someone has
-- checked it against the official portal. Nothing here is a title record.
--
-- Owner names are personal data and need the separate land:owner permission.
-- ============================================================================

create table land_parcels (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  project_id      uuid references projects(id) on delete set null,
  label           text,
  district        text not null,
  taluk           text not null default '',
  village         text not null,
  street          text,
  survey_no       text not null,
  subdivision_no  text not null default '',
  patta_no        text,
  owner_name      text,
  owner_type      text not null default 'unknown'
                  check (owner_type in ('private','government','temple_trust','company','unknown')),
  land_use        text not null default 'residential'
                  check (land_use in ('residential','commercial','industrial','agricultural','institutional','other')),
  extent_sqm      numeric(20,8) not null check (extent_sqm > 0),
  geom            geometry(MultiPolygon, 4326),
  location        geometry(Point, 4326),
  record_status   text not null default 'unverified' check (record_status in ('unverified','verified','disputed')),
  verified_by     uuid references app_users(id),
  verified_at     timestamptz,
  verification_ref text,
  notes           text,
  source          text not null default 'manual' check (source in ('manual','import')),
  created_by      uuid references app_users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         int not null default 1
);
create unique index uq_land_parcel_survey on land_parcels
  (org_id, lower(district), lower(taluk), lower(village), lower(survey_no), lower(subdivision_no));
create index idx_land_parcel_location on land_parcels using gist (location);
create index idx_land_parcel_org on land_parcels(org_id, created_at desc);
create trigger trg_land_parcels_updated before update on land_parcels
  for each row execute function set_updated_at();

create table guideline_rates (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  district        text not null,
  village         text not null,
  street          text,
  survey_no       text,
  subdivision_no  text,
  land_use        text check (land_use in ('residential','commercial','industrial','agricultural','institutional','other')),
  rate            numeric(18,4) not null check (rate > 0),
  unit            text not null check (unit in ('sqft','sqm','cent','ground','acre','hectare')),
  -- Exact conversions: 1 ft = 0.3048 m; cent = 435.6 sq ft; ground = 2400 sq ft.
  rate_per_sqm    numeric(24,8) generated always as (
                    rate / case unit when 'sqft' then 0.09290304 when 'sqm' then 1
                                     when 'cent' then 40.468564224 when 'ground' then 222.967296
                                     when 'acre' then 4046.8564224 when 'hectare' then 10000 end) stored,
  effective_from  date not null,
  source_ref      text not null,
  created_by      uuid references app_users(id),
  created_at      timestamptz not null default now(),
  check (subdivision_no is null or survey_no is not null)
);
create index idx_guideline_lookup on guideline_rates(org_id, lower(district), lower(village), effective_from desc);

do $$
declare t text;
begin
  foreach t in array array['land_parcels','guideline_rates'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- Project-restricted users (clients) only ever see plots of their own projects.
create policy land_parcels_project_scope on land_parcels as restrictive for select
  using (not current_user_is_project_scoped() or (project_id is not null and can_access_project(project_id)));

-- Permissions. Databases that are already seeded need the grants here; on a
-- fresh database the roles do not exist yet and seed.sql grants them.
insert into permissions (key, description) values
  ('land:read','View the land map, plots, guideline values & building-rule checks'),
  ('land:owner','See plot owner names (personal data)'),
  ('land:manage','Add, edit, import & verify plots and guideline values')
on conflict (key) do nothing;
insert into role_permissions (role_id, permission_id)
  select r.id, p.id from roles r join permissions p
      on (r.key = 'OrganizationOwner' and p.key in ('land:read','land:owner','land:manage'))
      or (r.key = 'SiteEngineer' and p.key = 'land:read')
   where r.org_id is null
on conflict do nothing;

-- ========== 0085_building_plans.sql ==========
-- ============================================================================
-- BuildCraft 0085 — cost and building-rule plans for a design.
--
-- building_plans holds the measurements of a design. Cost and rule results are
-- worked out from them on request, so they always use today's rates. Turning a
-- plan into an estimate freezes the figures.
-- building_rates holds a firm's own rates, one set per city.
-- ============================================================================

create table building_plans (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references organizations(id) on delete cascade,
  project_id          uuid not null references projects(id) on delete cascade,
  name                text not null,
  input               jsonb not null,
  drawing_id          uuid references drawings(id) on delete set null,
  drawing_revision_id uuid references drawing_revisions(id) on delete set null,
  estimate_id         uuid references estimates(id) on delete set null,
  created_by          uuid references app_users(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  version             int not null default 1
);
create index idx_building_plans_project on building_plans(org_id, project_id, updated_at desc);

create table building_rates (
  org_id     uuid not null references organizations(id) on delete cascade,
  city       text not null,
  rates      jsonb not null,
  updated_by uuid references app_users(id),
  updated_at timestamptz not null default now(),
  primary key (org_id, city)
);

do $$
declare t text;
begin
  foreach t in array array['building_plans','building_rates'] loop
    execute format('create trigger trg_%1$s_updated before update on %1$I for each row execute function set_updated_at()', t);
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- Project-restricted users (clients) only ever see plans of their own projects.
create policy building_plans_project_scope on building_plans as restrictive for select
  using (not current_user_is_project_scoped() or can_access_project(project_id));

-- ========== 0086_permits.sql ==========
-- ============================================================================
-- BuildCraft 0086 — government approvals (permits) for a project.
--
-- One row per approval, with its papers, dates and fee. Rows with a key come
-- from the built-in Tamil Nadu list; rows without one were added by the team.
-- ============================================================================

create table permits (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  project_id   uuid not null references projects(id) on delete cascade,
  key          text,
  stage        text not null check (stage in ('before','during','finish')),
  position     int not null default 100,
  title        text not null,
  authority    text not null default '',
  why          text not null default '',
  certain      boolean not null default true,
  status       text not null default 'todo' check (status in ('todo','applied','granted','rejected','not_needed')),
  documents    jsonb not null default '[]'::jsonb,
  reference_no text,
  due_on       date,
  applied_on   date,
  granted_on   date,
  expires_on   date,
  fee          numeric(14,2) check (fee >= 0),
  note         text,
  created_by   uuid references app_users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      int not null default 1,
  unique (project_id, key)
);
create index idx_permits_project on permits(org_id, project_id);

create trigger trg_permits_updated before update on permits for each row execute function set_updated_at();
alter table permits enable row level security;
alter table permits force row level security;
create policy permits_sel on permits for select using (org_id = current_org_id());
create policy permits_ins on permits for insert with check (org_id = current_org_id());
create policy permits_upd on permits for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy permits_del on permits for delete using (org_id = current_org_id());
grant select, insert, update, delete on permits to buildcraft_runtime;

-- Project-restricted users (clients) only ever see permits of their own projects.
create policy permits_project_scope on permits as restrictive for select
  using (not current_user_is_project_scoped() or can_access_project(project_id));

-- ========== 0087_studio_tools.sql ==========

-- ============================================================================
-- BuildCraft 0087 — project progress, Vastu reviews, quotation checks, vendor
-- ratings, investors and property leads.
-- ============================================================================

-- Progress as reported by the team. Rows are never changed; the latest one counts.
create table project_progress (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references organizations(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  percent    int not null check (percent between 0 and 100),
  phase      text not null check (phase in ('design','approvals','construction','finishing','handover')),
  status     text not null check (status in ('on_track','at_risk','delayed','on_hold')),
  note       text,
  created_by uuid references app_users(id),
  created_at timestamptz not null default now()
);
create index idx_project_progress on project_progress(org_id, project_id, created_at desc);

create table vastu_reviews (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  drawing_id    uuid references drawings(id) on delete set null,
  name          text not null,
  top_direction text check (top_direction in ('N','NE','E','SE','S','SW','W','NW')),
  frame         jsonb not null,
  rooms         jsonb not null default '[]'::jsonb,
  questions     jsonb not null default '[]'::jsonb,
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1
);
create index idx_vastu_project on vastu_reviews(org_id, project_id, created_at desc);

create table quote_checks (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  project_id   uuid not null references projects(id) on delete cascade,
  title        text not null,
  vendor_name  text not null,
  lines        jsonb not null,
  tax_pct      numeric(5,2) check (tax_pct between 0 and 100),
  stated_total numeric(18,2) check (stated_total >= 0),
  decision     text not null default 'open' check (decision in ('open','accepted','rejected')),
  note         text,
  created_by   uuid references app_users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      int not null default 1
);
create index idx_quote_checks_project on quote_checks(org_id, project_id, created_at desc);

create table vendor_ratings (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references organizations(id) on delete cascade,
  vendor_id  uuid not null references vendors(id) on delete cascade,
  quality    int not null check (quality between 1 and 5),
  timing     int not null check (timing between 1 and 5),
  price      int not null check (price between 1 and 5),
  service    int not null check (service between 1 and 5),
  note       text,
  created_by uuid references app_users(id),
  created_at timestamptz not null default now()
);
create index idx_vendor_ratings on vendor_ratings(org_id, vendor_id, created_at desc);

create table investors (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references organizations(id) on delete cascade,
  name       text not null,
  phone      text,
  email      text,
  note       text,
  created_by uuid references app_users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version    int not null default 1
);
create index idx_investors_org on investors(org_id, name);

create table investments (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  investor_id uuid not null references investors(id) on delete cascade,
  project_id  uuid not null references projects(id) on delete cascade,
  committed   numeric(18,2) not null check (committed > 0),
  share_pct   numeric(5,2) check (share_pct > 0 and share_pct <= 100),
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     int not null default 1,
  unique (investor_id, project_id)
);
create index idx_investments_project on investments(org_id, project_id);

create table investment_entries (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  investment_id uuid not null references investments(id) on delete cascade,
  kind          text not null check (kind in ('paid_in','paid_out')),
  amount        numeric(18,2) not null check (amount > 0),
  on_date       date not null,
  note          text,
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now()
);
create index idx_investment_entries on investment_entries(org_id, investment_id, on_date);

create table property_leads (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  title         text not null,
  kind          text not null check (kind in ('plot','house','flat','building','shop','farm_land')),
  stage         text not null default 'new' check (stage in ('new','visited','papers','negotiating','bought','dropped')),
  district      text not null,
  village       text not null,
  survey_no     text,
  asking_price  numeric(18,2) check (asking_price > 0),
  extent_sqm    numeric(20,8) check (extent_sqm > 0),
  lat           double precision check (lat between 7.9 and 13.7),
  lng           double precision check (lng between 76.0 and 80.6),
  contact_name  text,
  contact_phone text,
  link          text,
  next_step     text,
  next_on       date,
  papers        jsonb not null default '[]'::jsonb,
  note          text,
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  check ((lat is null) = (lng is null))
);
create index idx_property_leads_org on property_leads(org_id, stage, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['project_progress','vastu_reviews','quote_checks','vendor_ratings','investors','investments','investment_entries','property_leads'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %I on %I for select using (org_id = current_org_id())', t || '_sel', t);
    execute format('create policy %I on %I for insert with check (org_id = current_org_id())', t || '_ins', t);
    execute format('create policy %I on %I for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t || '_upd', t);
    execute format('create policy %I on %I for delete using (org_id = current_org_id())', t || '_del', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
  foreach t in array array['vastu_reviews','quote_checks','investors','investments','property_leads'] loop
    execute format('create trigger %I before update on %I for each row execute function set_updated_at()', 'trg_' || t || '_updated', t);
  end loop;
  -- Project-restricted users (clients) only ever see rows of their own projects.
  foreach t in array array['project_progress','vastu_reviews','quote_checks','investments'] loop
    execute format('create policy %I on %I as restrictive for select using (not current_user_is_project_scoped() or can_access_project(project_id))', t || '_project_scope', t);
  end loop;
  foreach t in array array['vendor_ratings','investors','investment_entries','property_leads'] loop
    execute format('create policy %I on %I as restrictive for select using (not current_user_is_project_scoped())', t || '_project_scope', t);
  end loop;
end $$;

-- Databases that are already seeded need the grants here; seed.sql covers fresh ones.
insert into permissions (key, description) values
  ('investor:read','View investors, their shares & payments (confidential)'),
  ('investor:manage','Add & edit investors, shares & payments')
on conflict (key) do nothing;
insert into role_permissions (role_id, permission_id)
  select r.id, p.id from roles r join permissions p on p.key in ('investor:read','investor:manage')
   where r.org_id is null and r.key = 'OrganizationOwner'
on conflict do nothing;

-- ========== seed.sql (permissions, system roles, demo orgs) ==========
-- ============================================================================
-- BuildCraft seed — SYNTHETIC data for local dev & isolation tests only.
-- Two fully isolated organizations (Acme, Globex). Neither must ever be able to
-- read the other's rows through the restricted runtime role (see tests/).
-- Runs as the postgres superuser via `supabase db reset` (bypasses RLS to load).
-- DO NOT enable this data in production.
-- ============================================================================

-- --- Permission registry (resource:action) -------------------------------
insert into permissions (key, description) values
  ('org:administer','Manage organization settings'),
  ('membership:administer','Manage members & roles'),
  ('project:create','Create projects'),
  ('project:read','Read projects'),
  ('project:update','Update projects'),
  ('project:members','Enrol / remove project members (incl. client access)'),
  ('task:create','Create tasks'),
  ('task:read','Read tasks'),
  ('task:update','Update tasks'),
  ('task:assign','Assign tasks'),
  ('attendance:create','Record own attendance'),
  ('attendance:administer','Manage attendance'),
  ('media:create','Upload site media'),
  ('media:read','View site media'),
  ('issue:create','Raise issues/snags'),
  ('issue:read','View issues/snags'),
  ('issue:update','Update/assign/resolve issues'),
  ('issue:verify','Verify issue resolution'),
  ('safety:create','Report safety incidents'),
  ('safety:read','View safety incidents'),
  ('safety:manage','Investigate/close safety incidents; manage emergency contacts'),
  ('inspection:create','Create inspections / reinspections'),
  ('inspection:read','View inspections and templates'),
  ('inspection:update','Respond to and submit inspections'),
  ('inspection:approve','Approve/sign off inspections; manage templates'),
  ('report:read','View daily reports'),
  ('report:create','Prepare/consolidate daily reports'),
  ('report:submit','Review and submit daily reports'),
  ('workflow:manage','Configure approval workflows'),
  ('approval:create','Open approval requests'),
  ('approval:read','View approval requests and inbox'),
  ('chat:read','Read chat channels and messages'),
  ('chat:send','Post chat messages'),
  ('chat:manage','Create chat channels and add members'),
  ('drawing:create','Register drawings and add revisions'),
  ('drawing:read','View drawings and revisions'),
  ('drawing:approve','Approve drawing revisions'),
  ('rfi:create','Raise RFIs'),
  ('rfi:read','View RFIs'),
  ('rfi:answer','Answer RFIs'),
  ('rfi:update','Close/reopen/assign RFIs'),
  ('vendor:read','View vendors'),
  ('vendor:manage','Create/manage vendors'),
  ('mr:create','Create material requests'),
  ('mr:read','View material requests'),
  ('mr:approve','Approve/reject material requests'),
  ('po:create','Create/issue purchase orders'),
  ('po:read','View purchase orders and goods receipts'),
  ('grn:create','Record goods receipts'),
  ('inventory:read','View inventory and stock ledger'),
  ('inventory:consume','Record material consumption'),
  ('finance:read','View budgets, cost codes, expenses'),
  ('finance:manage','Manage cost codes, budgets, reversals'),
  ('expense:read','View expenses'),
  ('expense:create','Create/submit expenses'),
  ('expense:approve','Approve/reject expenses'),
  ('invoice:read','Read vendor invoices'),
  ('invoice:create','Create/submit vendor invoices'),
  ('invoice:approve','Approve/reject vendor invoices'),
  ('invoice:reconcile','Reconcile vendor invoices (three-way match)'),
  ('payment:read','Read payments'),
  ('payment:create','Record/submit payments'),
  ('payment:approve','Approve payments'),
  ('contract:read','View contracts and change orders'),
  ('contract:create','Create contracts and raise change orders'),
  ('contract:approve','Activate/close contracts; approve change orders'),
  ('rabill:read','View RA (running-account) bills'),
  ('rabill:create','Prepare/submit RA bills'),
  ('rabill:certify','Certify/reject RA bills'),
  ('receipt:read','View client receipts'),
  ('receipt:create','Record/submit client receipts'),
  ('receipt:approve','Approve client receipts'),
  ('contractorbill:read','View contractor (subcontractor) bills'),
  ('contractorbill:create','Prepare/submit contractor bills'),
  ('contractorbill:certify','Certify/reject contractor bills'),
  ('estimate:read','View estimates / BOQ'),
  ('estimate:create','Prepare/submit estimates'),
  ('estimate:approve','Approve/reject estimates'),
  ('schedule:read','View the project schedule / Gantt'),
  ('schedule:write','Edit schedule activities, dependencies & resources'),
  ('schedule:baseline','Capture a schedule baseline'),
  ('submittal:read','View submittals'),
  ('submittal:create','Prepare/submit submittals & resubmittals'),
  ('submittal:review','Review submittals (return a disposition)'),
  ('ncr:read','View non-conformance reports'),
  ('ncr:create','Raise NCRs'),
  ('ncr:update','Update/assign/disposition/resolve NCRs'),
  ('ncr:verify','Verify & close NCRs'),
  ('transmittal:read','View transmittals'),
  ('transmittal:create','Create/issue transmittals'),
  ('transmittal:acknowledge','Acknowledge receipt of transmittals'),
  ('equipment:read','View the equipment / plant register'),
  ('equipment:manage','Register, edit & retire equipment'),
  ('equipment:assign','Assign/release equipment & move to/from maintenance'),
  ('equipment:log','Record equipment usage/maintenance/breakdown logs'),
  ('rfq:read','View RFQs, quotations & the comparison'),
  ('rfq:manage','Create RFQs, invite vendors, send & award'),
  ('rfq:quote','Record / withdraw vendor quotations'),
  ('audit:read','Read audit log'),
  ('asset:read','View the asset / warranty register'),
  ('asset:manage','Register, edit & decommission assets'),
  ('asset:defect','Raise & progress asset defects (acknowledge/resolve)'),
  ('asset:verify','Close (verify) asset defects — maker-checker'),
  ('maintenance:read','View PPM schedules & work orders'),
  ('maintenance:plan','Create/edit PPM schedules, generate & raise work orders'),
  ('maintenance:perform','Complete maintenance work orders'),
  ('maintenance:verify','Verify (sign off) completed work orders — maker-checker'),
  ('handover:read','View handover packages'),
  ('handover:manage','Assemble, edit & issue handover packages'),
  ('handover:accept','Accept / reject an issued handover package — client sign-off'),
  ('portfolio:read','View the cross-project portfolio dashboard'),
  ('portfolio:alerts','Run the portfolio alerts sweep (warranty/DLP expiry & overdue PPM)'),
  ('jobs:manage','Configure scheduled jobs (PPM run, alerts sweep)'),
  ('jobs:run','Run due scheduled jobs (tick) — service/scheduler caller'),
  ('meeting:read','View meeting minutes & action items'),
  ('meeting:manage','Record, edit, issue minutes & track action items'),
  ('webhook:manage','Register, edit & rotate outbound webhook endpoints'),
  ('webhook:deliver','Run the webhook dispatch cycle (fan-out + delivery) — service/scheduler caller'),
  ('ticket:read','View support tickets'),
  ('ticket:create','Raise a support ticket'),
  ('ticket:comment','Comment on a support ticket'),
  ('ticket:manage','Triage, assign, resolve & close support tickets; post internal notes'),
  ('ticket:escalation','Receive escalation alerts for support tickets overdue past the SLA grace period'),
  ('lead:read','View CRM leads & the sales pipeline'),
  ('lead:manage','Create, edit, progress, log activity on & convert CRM leads'),
  ('proposal:read','View proposals / quotations'),
  ('proposal:manage','Create, edit, send, revise & decide proposals'),
  ('apikey:read','View scoped API keys (metadata only — never the secret)'),
  ('apikey:manage','Mint & revoke scoped API keys for server-to-server access'),
  ('form:read','View custom form templates & submissions'),
  ('form:submit','Fill in & submit a published custom form'),
  ('form:manage','Author, publish & archive custom form templates'),
  ('payroll:read','View wage rates & payroll runs (confidential)'),
  ('payroll:manage','Set wage rates & generate payroll runs from attendance'),
  ('payroll:approve','Approve (freeze) a payroll run for export'),
  ('retention:run','Prune expired operational data (usage counters, delivery & job logs)'),
  ('leave:request','Request time off, view & cancel own leave requests'),
  ('leave:read','View all leave requests & balances in the organization'),
  ('leave:approve','Approve / reject leave requests & manage leave types'),
  ('branding:read','View the organization''s custom branding'),
  ('branding:manage','Set the organization''s custom branding (name, colour, support contacts)'),
  ('subscription:read','View the organization''s plan, subscription & entitlement usage'),
  ('subscription:manage','Change plan, adjust seats, suspend/resume & cancel the subscription'),
  ('land:read','View the land map, plots, guideline values & building-rule checks'),
  ('land:owner','See plot owner names (personal data)'),
  ('land:manage','Add, edit, import & verify plots and guideline values'),
  ('investor:read','View investors, their shares & payments (confidential)'),
  ('investor:manage','Add & edit investors, shares & payments'),
  ('ai:use','Use AI features')
on conflict (key) do nothing;

-- --- System roles (org_id NULL) ------------------------------------------
insert into roles (id, org_id, key, name, is_system) values
  ('00000000-0000-0000-0000-0000000000a1', null, 'OrganizationOwner','Organization Owner', true),
  ('00000000-0000-0000-0000-0000000000a2', null, 'SiteEngineer','Site Engineer', true),
  ('00000000-0000-0000-0000-0000000000a3', null, 'Worker','Worker', true),
  ('00000000-0000-0000-0000-0000000000a4', null, 'Client','Client', true)
on conflict (org_id, key) do nothing;

-- Owner gets everything; Site Engineer gets site ops; Worker minimal; Client read.
insert into role_permissions (role_id, permission_id)
  select '00000000-0000-0000-0000-0000000000a1', id from permissions;
insert into role_permissions (role_id, permission_id)
  select '00000000-0000-0000-0000-0000000000a2', id from permissions
  where key in ('project:read','task:read','task:update','attendance:create',
                'media:create','media:read','safety:create','safety:read',
                'issue:create','issue:read','issue:update',
                'inspection:create','inspection:read','inspection:update',
                'report:read','report:create','approval:create','approval:read',
                'chat:read','chat:send','chat:manage',
                'drawing:create','drawing:read',
                'rfi:create','rfi:read','rfi:update',
                'vendor:read','mr:create','mr:read',
                'po:read','grn:create','inventory:read','inventory:consume',
                'finance:read','expense:read','expense:create',
                'invoice:read','invoice:create','payment:read','payment:create',
                'contract:read','contract:create',
                'rabill:read','rabill:create',
                'receipt:read','receipt:create',
                'contractorbill:read','contractorbill:create',
                'estimate:read','estimate:create',
                'schedule:read','schedule:write',
                'submittal:read','submittal:create',
                'ncr:read','ncr:create','ncr:update',
                'transmittal:read','transmittal:create',
                'equipment:read','equipment:assign','equipment:log',
                'rfq:read','rfq:quote',
                'asset:read','asset:defect',
                'maintenance:read','maintenance:perform',
                'handover:read','handover:manage',
                'meeting:read','meeting:manage',
                'portfolio:read',
                'ticket:read','ticket:create','ticket:comment','ticket:manage',
                'lead:read','lead:manage',
                'proposal:read','proposal:manage',
                'form:read','form:submit','form:manage',
                'leave:request','leave:read','leave:approve',
                'land:read',
                'branding:read');
insert into role_permissions (role_id, permission_id)
  select '00000000-0000-0000-0000-0000000000a3', id from permissions
  where key in ('task:read','attendance:create','media:create','media:read',
                'safety:create','safety:read','issue:create','issue:read',
                'approval:create','approval:read','chat:read','chat:send',
                'drawing:read','rfi:create','rfi:read',
                'ticket:read','ticket:create','ticket:comment',
                'form:read','form:submit',
                'leave:request');
insert into role_permissions (role_id, permission_id)
  select '00000000-0000-0000-0000-0000000000a4', id from permissions
  where key in ('project:read','asset:read','handover:read','handover:accept',
                'report:read','media:read','rfi:read','inspection:read',
                'form:read','form:submit');

-- --- Organizations -------------------------------------------------------
insert into organizations (id, name, slug) values
  ('11111111-1111-1111-1111-111111111111','Acme Constructions','acme'),
  ('22222222-2222-2222-2222-222222222222','Globex Builders','globex')
on conflict do nothing;

-- --- SaaS subscriptions (phase 8) ----------------------------------------
-- Both demo orgs run on the Enterprise plan (unlimited seats/projects), so
-- entitlement enforcement is a no-op for the seeded fixtures and existing
-- suites are unaffected; tests that exercise limits switch a throwaway org's
-- plan explicitly.
insert into subscriptions (id, org_id, plan_code, status, seats, current_period_start, current_period_end) values
  ('5bce0001-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','enterprise','active',25, now(), now() + interval '30 days'),
  ('5bce0002-0000-0000-0000-000000000002','22222222-2222-2222-2222-222222222222','enterprise','active',10, now(), now() + interval '30 days')
on conflict (org_id) do nothing;

-- --- Users (synthetic; mirror what Supabase Auth would create) -----------
insert into app_users (id, display_name, email) values
  ('aaaaaaa1-0000-0000-0000-000000000001','Asha (Acme Owner)','owner@acme.test'),
  ('aaaaaaa1-0000-0000-0000-000000000002','Ravi (Acme Site Eng)','engineer@acme.test'),
  ('aaaaaaa1-0000-0000-0000-000000000003','Client A','client@acme.test'),
  ('aaaaaaa1-0000-0000-0000-000000000005','Devi (Acme Worker)','worker@acme.test'),
  ('bbbbbbb2-0000-0000-0000-000000000001','Bela (Globex Owner)','owner@globex.test')
on conflict do nothing;

-- --- Memberships ---------------------------------------------------------
insert into memberships (id, org_id, user_id, primary_role) values
  ('aaaa0001-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','aaaaaaa1-0000-0000-0000-000000000001','OrganizationOwner'),
  ('aaaa0001-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','aaaaaaa1-0000-0000-0000-000000000002','SiteEngineer'),
  ('aaaa0001-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111','aaaaaaa1-0000-0000-0000-000000000003','Client'),
  ('aaaa0001-0000-0000-0000-000000000005','11111111-1111-1111-1111-111111111111','aaaaaaa1-0000-0000-0000-000000000005','Worker'),
  ('bbbb0002-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222','bbbbbbb2-0000-0000-0000-000000000001','OrganizationOwner')
on conflict do nothing;

-- Clients are project-scoped: they see only the projects they are enrolled on.
update memberships set project_scoped = true where primary_role = 'Client';

insert into membership_roles (membership_id, role_id) values
  ('aaaa0001-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1'),
  ('aaaa0001-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2'),
  ('aaaa0001-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000a4'),
  ('aaaa0001-0000-0000-0000-000000000005','00000000-0000-0000-0000-0000000000a3'),
  ('bbbb0002-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1')
on conflict do nothing;

-- --- Projects (one per org) ----------------------------------------------
insert into projects (id, org_id, name, type, created_by) values
  ('aaaa0003-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','Acme Tower A','commercial','aaaaaaa1-0000-0000-0000-000000000001'),
  ('bbbb0003-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222','Globex Villa 1','residential','bbbbbbb2-0000-0000-0000-000000000001')
on conflict do nothing;

-- NOTE: the org Owner is deliberately NOT enrolled on this seeded project, so it
-- can serve as the canonical "org member who is not a project member" negative
-- control in the e2e suite. (A project created through the API auto-enrols its
-- creator — see ProjectsService.create — but this seeded row is inserted
-- directly.) Tests that need the Owner to act on this project enrol them first.
insert into project_members (org_id, project_id, user_id, project_role) values
  ('11111111-1111-1111-1111-111111111111','aaaa0003-0000-0000-0000-000000000001','aaaaaaa1-0000-0000-0000-000000000002','SiteEngineer'),
  ('11111111-1111-1111-1111-111111111111','aaaa0003-0000-0000-0000-000000000001','aaaaaaa1-0000-0000-0000-000000000003','Client'),
  ('11111111-1111-1111-1111-111111111111','aaaa0003-0000-0000-0000-000000000001','aaaaaaa1-0000-0000-0000-000000000005','Worker'),
  ('22222222-2222-2222-2222-222222222222','bbbb0003-0000-0000-0000-000000000001','bbbbbbb2-0000-0000-0000-000000000001','OrganizationOwner')
on conflict do nothing;

-- A site with a geofence (small box near Hyderabad) for attendance tests.
insert into sites (id, org_id, project_id, name, geo, geofence) values
  ('aaaa0004-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',
   'aaaa0003-0000-0000-0000-000000000001','Acme Tower A — Site',
   ST_SetSRID(ST_MakePoint(78.4867, 17.3850), 4326)::geography,
   ST_SetSRID(
     ST_GeomFromText('POLYGON((78.485 17.384,78.488 17.384,78.488 17.386,78.485 17.386,78.485 17.384))'),
     4326)::geography)
on conflict do nothing;

insert into emergency_contacts (org_id, project_id, name, role, phone) values
  ('11111111-1111-1111-1111-111111111111','aaaa0003-0000-0000-0000-000000000001',
   'Site Safety Officer','Safety Officer','+91-90000-00000')
on conflict do nothing;

insert into tasks (org_id, project_id, title, assignee_id, created_by) values
  ('11111111-1111-1111-1111-111111111111','aaaa0003-0000-0000-0000-000000000001','Pour foundation — Block A','aaaaaaa1-0000-0000-0000-000000000002','aaaaaaa1-0000-0000-0000-000000000001'),
  ('22222222-2222-2222-2222-222222222222','bbbb0003-0000-0000-0000-000000000001','Site survey — Villa 1',null,'bbbbbbb2-0000-0000-0000-000000000001');

-- Land register samples (0084). INVENTED plots, owners and values that only show
-- what the map looks like. They are not real survey numbers or guideline values.
insert into land_parcels (org_id, label, district, taluk, village, street, survey_no, subdivision_no, patta_no,
                          owner_name, owner_type, land_use, extent_sqm, geom, location, notes)
select '11111111-1111-1111-1111-111111111111', v.label, v.district, v.taluk, v.village, v.street, v.survey_no, v.sub,
       v.patta, v.owner_name, v.owner_type, v.land_use, v.extent, st_geomfromtext(v.wkt, 4326),
       st_centroid(st_geomfromtext(v.wkt, 4326)), 'Sample data. Not a real land record.'
  from (values
  ('Sample plot A','Chennai','Velachery','Velachery','Sample Main Road','SAMPLE-101','1','SAMPLE','Sample owner (not a real person)','private','residential',216,'MULTIPOLYGON(((80.2180000 12.9785000,80.2181106 12.9785000,80.2181106 12.9786627,80.2180000 12.9786627,80.2180000 12.9785000)))'),
  ('Sample plot B','Chennai','Velachery','Velachery','Sample Main Road','SAMPLE-101','2','SAMPLE','Sample owner (not a real person)','private','residential',216,'MULTIPOLYGON(((80.2181500 12.9785000,80.2182606 12.9785000,80.2182606 12.9786627,80.2181500 12.9786627,80.2181500 12.9785000)))'),
  ('Sample plot C','Chennai','Sholinganallur','Sholinganallur','Sample OMR Street','SAMPLE-220','','SAMPLE','Sample owner (not a real person)','company','commercial',2200,'MULTIPOLYGON(((80.2275000 12.9010000,80.2278686 12.9010000,80.2278686 12.9014973,80.2275000 12.9014973,80.2275000 12.9010000)))'),
  ('Sample plot D','Chengalpattu','Tambaram','Tambaram','Sample West Street','SAMPLE-45','3A','SAMPLE','Sample owner (not a real person)','private','residential',360,'MULTIPOLYGON(((80.1170000 12.9240000,80.1171382 12.9240000,80.1171382 12.9242170,80.1170000 12.9242170,80.1170000 12.9240000)))'),
  ('Sample plot E','Tiruvallur','Avadi','Avadi','Sample Lake Street','SAMPLE-310','','SAMPLE','Sample owner (not a real person)','government','institutional',4200,'MULTIPOLYGON(((80.1010000 13.1145000,80.1015534 13.1145000,80.1015534 13.1151329,80.1010000 13.1151329,80.1010000 13.1145000)))'),
  ('Sample plot F','Kancheepuram','Sriperumbudur','Sriperumbudur','Sample SIPCOT Road','SAMPLE-512','1B','SAMPLE','Sample owner (not a real person)','private','industrial',8800,'MULTIPOLYGON(((79.9500000 12.9680000,79.9507375 12.9680000,79.9507375 12.9689946,79.9500000 12.9689946,79.9500000 12.9680000)))')
  ) as v(label, district, taluk, village, street, survey_no, sub, patta, owner_name, owner_type, land_use, extent, wkt)
on conflict do nothing;
insert into guideline_rates (org_id, district, village, rate, unit, effective_from, source_ref) values
  ('11111111-1111-1111-1111-111111111111','Chennai','Velachery',1000,'sqft','2020-01-01','SAMPLE. Not a real guideline value'),
  ('11111111-1111-1111-1111-111111111111','Chennai','Sholinganallur',2000,'sqft','2020-01-01','SAMPLE. Not a real guideline value'),
  ('11111111-1111-1111-1111-111111111111','Chengalpattu','Tambaram',500,'sqft','2020-01-01','SAMPLE. Not a real guideline value');

-- Sample public holidays for Acme (phase 7 — 0055). Dates chosen to avoid the
-- ranges the leave e2e exercises.
insert into holidays (org_id, holiday_date, name, created_by) values
  ('11111111-1111-1111-1111-111111111111','2026-01-01','New Year''s Day','aaaaaaa1-0000-0000-0000-000000000001'),
  ('11111111-1111-1111-1111-111111111111','2026-12-25','Year-end Holiday','aaaaaaa1-0000-0000-0000-000000000001')
on conflict do nothing;

-- ========== enable the restricted runtime login ==========
-- IMPORTANT: replace the password below with a strong one, then copy it
-- into the API's DATABASE_URL as the buildcraft_runtime user.
alter role buildcraft_runtime with login password 'CHANGE_ME_TO_A_STRONG_PASSWORD';
