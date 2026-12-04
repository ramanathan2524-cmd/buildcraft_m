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
