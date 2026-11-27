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
