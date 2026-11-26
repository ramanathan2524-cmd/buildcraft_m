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
