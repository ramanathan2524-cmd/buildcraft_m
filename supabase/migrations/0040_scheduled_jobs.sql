-- ============================================================================
-- BuildCraft 0040 — scheduled jobs runner (phase 7).
-- Recurring org-level jobs — the PPM run (materialise due work orders) and the
-- portfolio alerts sweep (warranty/DLP expiry & overdue) — run on a cadence
-- instead of only on demand. A platform scheduler calls the per-org `tick`
-- endpoint; a tick atomically CLAIMS every due, enabled job (advancing its
-- next_run_at in the same UPDATE, so an overlapping tick can't double-run it),
-- dispatches each to its handler, and appends a run-log row. Tenant-scoped
-- forced RLS; the API enforces permissions.
-- ============================================================================

create table scheduled_jobs (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  kind            text not null check (kind in ('ppm_run','portfolio_alerts')),
  enabled         boolean not null default true,
  frequency_hours int not null default 24 check (frequency_hours between 1 and 8760),
  next_run_at     timestamptz not null default now(),
  last_run_at     timestamptz,
  last_status     text check (last_status in ('success','error')),
  last_detail     jsonb,
  created_by      uuid references app_users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         int not null default 1,
  unique (org_id, kind)
);
create index idx_sched_jobs_due on scheduled_jobs(org_id, enabled, next_run_at);

create trigger trg_sched_jobs_updated before update on scheduled_jobs
  for each row execute function set_updated_at();

create table scheduled_job_runs (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  job_id      uuid references scheduled_jobs(id) on delete set null,
  kind        text not null,
  status      text not null check (status in ('success','error')),
  detail      jsonb,
  error       text,
  started_at  timestamptz not null,
  finished_at timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create index idx_sched_runs_job on scheduled_job_runs(org_id, job_id, created_at desc);

do $$
declare t text;
  tbls text[] := array['scheduled_jobs','scheduled_job_runs'];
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
