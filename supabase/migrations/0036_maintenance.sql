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
