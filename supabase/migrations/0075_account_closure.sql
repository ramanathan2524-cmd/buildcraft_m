-- ============================================================================
-- BuildCraft 0075 — account offboarding (phase 8).
--
-- A tenant can close its account: the subscription is canceled and a closure
-- record is written with a scheduled purge date (a grace period during which the
-- org can reopen). Actual data destruction is a separate, deliberate operation
-- (the retention/purge job), never an implicit side effect of this request — so
-- closing is reversible until the grace period lapses.
--
-- One closure row per org (the live request); reopening sets status='canceled'.
-- Tenant-scoped forced RLS; the API enforces org:administer.
-- ============================================================================

create table org_closures (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null unique references organizations(id) on delete cascade,
  status            text not null default 'pending' check (status in ('pending','canceled','purged')),
  reason            text,
  requested_by      uuid references app_users(id),
  requested_at      timestamptz not null default now(),
  scheduled_purge_at timestamptz not null,
  reopened_at       timestamptz,
  purged_at         timestamptz,
  updated_at        timestamptz not null default now()
);
create trigger trg_org_closures_updated before update on org_closures
  for each row execute function set_updated_at();

alter table org_closures enable row level security;
alter table org_closures force row level security;
create policy org_closures_sel on org_closures for select using (org_id = current_org_id());
create policy org_closures_ins on org_closures for insert with check (org_id = current_org_id());
create policy org_closures_upd on org_closures for update using (org_id = current_org_id()) with check (org_id = current_org_id());
grant select, insert, update on org_closures to buildcraft_runtime;
