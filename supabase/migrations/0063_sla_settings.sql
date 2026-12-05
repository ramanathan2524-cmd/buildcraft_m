-- ============================================================================
-- BuildCraft 0063 — per-org support-ticket SLA policy (phase 7: support).
-- Closes the gap from the SLA-timers slice where the first-response/resolution
-- windows were fixed code constants. Each org may now set its own windows per
-- priority; a missing row (or a missing field) falls back to the code defaults
-- (urgent 1/8h, high 4/24h, medium 8/72h, low 24/168h).
--
-- One row per org (org_id is the PK). Bounds (1h .. 8760h = one year) are
-- enforced in the DB so a timer can never be driven with a nonsensical window.
-- Tenant-scoped forced RLS; the surface is gated via ticket:manage.
-- ============================================================================

create table sla_settings (
  org_id                  uuid primary key references organizations(id) on delete cascade,
  urgent_response_hours   int not null default 1,
  urgent_resolution_hours int not null default 8,
  high_response_hours     int not null default 4,
  high_resolution_hours   int not null default 24,
  medium_response_hours   int not null default 8,
  medium_resolution_hours int not null default 72,
  low_response_hours      int not null default 24,
  low_resolution_hours    int not null default 168,
  updated_by              uuid references app_users(id),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  version                 int not null default 1,
  check (urgent_response_hours   between 1 and 8760),
  check (urgent_resolution_hours between 1 and 8760),
  check (high_response_hours     between 1 and 8760),
  check (high_resolution_hours   between 1 and 8760),
  check (medium_response_hours   between 1 and 8760),
  check (medium_resolution_hours between 1 and 8760),
  check (low_response_hours      between 1 and 8760),
  check (low_resolution_hours    between 1 and 8760)
);

create trigger trg_sla_settings_updated before update on sla_settings
  for each row execute function set_updated_at();

alter table sla_settings enable row level security;
alter table sla_settings force row level security;
create policy sla_settings_sel on sla_settings for select using (org_id = current_org_id());
create policy sla_settings_ins on sla_settings for insert with check (org_id = current_org_id());
create policy sla_settings_upd on sla_settings for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy sla_settings_del on sla_settings for delete using (org_id = current_org_id());
grant select, insert, update, delete on sla_settings to buildcraft_runtime;
