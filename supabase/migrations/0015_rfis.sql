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
