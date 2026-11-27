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
