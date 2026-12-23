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
