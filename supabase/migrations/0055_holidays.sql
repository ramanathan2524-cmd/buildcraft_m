-- ============================================================================
-- BuildCraft 0055 — public-holiday calendar (phase 7: HR ops).
-- Closes the documented gap in 0054: leave working-day counts excluded only
-- weekends. An org now defines its own holidays; a leave request spanning one
-- no longer counts it as a working day.
--
-- The exclusion is applied when a request is created and the working-day count
-- is snapshotted onto the row (like payroll rate snapshots). Adding a holiday
-- later does NOT retro-adjust existing requests — a deliberate, documented
-- choice so an approved balance cannot shift under the requester's feet.
-- Tenant-scoped forced RLS; the API enforces permissions.
-- ============================================================================

create table holidays (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  holiday_date  date not null,
  name          text not null,
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (org_id, holiday_date)
);
create index idx_holidays_org_date on holidays(org_id, holiday_date);

create trigger trg_holidays_updated before update on holidays
  for each row execute function set_updated_at();

alter table holidays enable row level security;
alter table holidays force row level security;
create policy holidays_sel on holidays for select using (org_id = current_org_id());
create policy holidays_ins on holidays for insert with check (org_id = current_org_id());
create policy holidays_upd on holidays for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy holidays_del on holidays for delete using (org_id = current_org_id());
grant select, insert, update, delete on holidays to buildcraft_runtime;
