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
