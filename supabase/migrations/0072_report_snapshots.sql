-- ============================================================================
-- BuildCraft 0072 — scheduled report snapshots (phase 7: analytics / scheduled
-- reports). A point-in-time roll-up of the org's operational health (portfolio
-- totals) and sales pipeline, persisted as a durable, queryable artifact —
-- distinct from the scheduled-job run log, which is ephemeral bookkeeping.
-- Captured on demand (portfolio:alerts) or on a cadence by the scheduled-jobs
-- runner via a fifth kind, `report_snapshot`. Tenant-scoped forced RLS; the API
-- enforces permissions.
-- ============================================================================

-- Fifth scheduled-jobs kind: the runner computes a snapshot and stores it.
alter table scheduled_jobs drop constraint scheduled_jobs_kind_check;
alter table scheduled_jobs add constraint scheduled_jobs_kind_check
  check (kind in ('ppm_run', 'portfolio_alerts', 'webhook_dispatch', 'retention_sweep', 'report_snapshot'));

create table report_snapshots (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  source       text not null default 'manual' check (source in ('manual', 'scheduled')),
  generated_at timestamptz not null default now(),
  payload      jsonb not null,
  created_by   uuid references app_users(id),
  created_at   timestamptz not null default now()
);
create index idx_report_snapshots_recent on report_snapshots(org_id, generated_at desc);

alter table report_snapshots enable row level security;
alter table report_snapshots force row level security;
create policy report_snapshots_sel on report_snapshots for select using (org_id = current_org_id());
create policy report_snapshots_ins on report_snapshots for insert with check (org_id = current_org_id());
create policy report_snapshots_del on report_snapshots for delete using (org_id = current_org_id());
grant select, insert, delete on report_snapshots to buildcraft_runtime;
