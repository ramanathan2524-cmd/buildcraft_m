-- ============================================================================
-- BuildCraft 0057 — per-org retention configuration (phase 7: platform ops).
-- Closes the 0053 gap where the retention sweep's horizons were fixed code
-- constants. Each org may now set how long its high-volume, append-only tables
-- are kept; a missing row (or a missing field) falls back to the code defaults
-- (api-key usage 7d, webhook deliveries 30d, job runs 90d).
--
-- One row per org (org_id is the PK). Bounds are enforced in the DB so the
-- sweep can never be driven with a nonsensical horizon. Tenant-scoped forced
-- RLS; the surface stays Owner-gated via retention:run.
-- ============================================================================

create table retention_settings (
  org_id               uuid primary key references organizations(id) on delete cascade,
  api_key_usage_days   int not null default 7,
  webhook_delivery_days int not null default 30,
  job_run_days         int not null default 90,
  updated_by           uuid references app_users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              int not null default 1,
  check (api_key_usage_days between 1 and 3650),
  check (webhook_delivery_days between 1 and 3650),
  check (job_run_days between 1 and 3650)
);

create trigger trg_retention_settings_updated before update on retention_settings
  for each row execute function set_updated_at();

alter table retention_settings enable row level security;
alter table retention_settings force row level security;
create policy retention_settings_sel on retention_settings for select using (org_id = current_org_id());
create policy retention_settings_ins on retention_settings for insert with check (org_id = current_org_id());
create policy retention_settings_upd on retention_settings for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy retention_settings_del on retention_settings for delete using (org_id = current_org_id());
grant select, insert, update, delete on retention_settings to buildcraft_runtime;
