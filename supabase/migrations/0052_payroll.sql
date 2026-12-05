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
