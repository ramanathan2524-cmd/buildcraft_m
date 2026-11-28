-- ============================================================================
-- BuildCraft 0020 — contracts & change orders (phase 5, slice 3). A contract
-- carries an original value; approved change orders (positive or negative)
-- adjust it, giving a revised value = original + Σ approved change orders.
-- Money is numeric(18,4). Approved change orders are immutable. Change-order
-- approval is maker-checker (approver ≠ creator). Change orders may only be
-- raised against an ACTIVE contract. Tenant-scoped forced RLS.
-- ============================================================================

create table contracts (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  project_id     uuid not null references projects(id) on delete cascade,
  number         text not null,                       -- CON-NNNN per project
  title          text not null,
  counterparty   text not null,                       -- client or subcontractor
  kind           text not null default 'client' check (kind in ('client','subcontract')),
  original_value numeric(18,4) not null default 0 check (original_value >= 0),
  status         text not null default 'draft'
                 check (status in ('draft','active','closed','cancelled')),
  start_date     date,
  end_date       date,
  created_by     uuid references app_users(id),
  activated_by   uuid references app_users(id),
  activated_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        int not null default 1,
  unique (project_id, number)
);
create index idx_contract_project on contracts(org_id, project_id, status);

create table change_orders (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  contract_id   uuid not null references contracts(id) on delete cascade,
  number        text not null,                        -- CO-NNNN per contract
  description   text not null,
  amount        numeric(18,4) not null,               -- may be negative (deduction)
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  created_by    uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (contract_id, number)
);
create index idx_co_contract on change_orders(contract_id, status);

create trigger trg_contract_updated before update on contracts
  for each row execute function set_updated_at();
create trigger trg_co_updated before update on change_orders
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['contracts','change_orders'];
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
