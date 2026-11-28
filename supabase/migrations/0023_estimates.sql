-- ============================================================================
-- BuildCraft 0023 — estimates / bill of quantities (phase 5, slice 7). An
-- estimate is a priced list of work items (quantity × rate = amount) for a
-- project; the estimate total is the sum of its item amounts. Items are editable
-- only while the estimate is a draft. Estimates are approved via maker-checker
-- (approver ≠ creator) and are immutable once approved. Money is numeric(18,4).
-- Tenant-scoped forced RLS.
-- ============================================================================

create table estimates (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  number        text not null,                        -- EST-NNNN per project
  title         text not null,
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  created_by    uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, number)
);
create index idx_estimate_project on estimates(org_id, project_id, status);

create table estimate_items (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  estimate_id  uuid not null references estimates(id) on delete cascade,
  description  text not null,
  unit         text not null default 'nos',
  quantity     numeric(18,4) not null default 0 check (quantity >= 0),
  rate         numeric(18,4) not null default 0 check (rate >= 0),
  amount       numeric(18,4) not null default 0,      -- derived = quantity × rate
  sort_order   int not null default 0,
  created_at   timestamptz not null default now()
);
create index idx_estimate_item_est on estimate_items(estimate_id);

create trigger trg_estimate_updated before update on estimates
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['estimates','estimate_items'];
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
