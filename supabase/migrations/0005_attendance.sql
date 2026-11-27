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
