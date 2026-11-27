-- ============================================================================
-- BuildCraft 0017 — procurement execution + inventory. Purchase orders, goods
-- receipts, and a TRANSACTION-BASED stock ledger: every movement is an immutable
-- row (in / out / adjust) carrying balance_after — balances are never overwritten
-- in place (spec §4). Tenant-scoped forced RLS.
-- ============================================================================

create table purchase_orders (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  project_id  uuid not null references projects(id) on delete cascade,
  number      text not null,
  vendor_id   uuid references vendors(id) on delete set null,
  mr_id       uuid references material_requests(id) on delete set null,
  status      text not null default 'draft'
              check (status in ('draft','issued','received','cancelled')),
  total       numeric(18,4) not null default 0,
  created_by  uuid references app_users(id),
  issued_by   uuid references app_users(id),
  issued_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     int not null default 1,
  unique (project_id, number)
);
create index idx_po_project on purchase_orders(org_id, project_id, status);

create trigger trg_po_updated before update on purchase_orders
  for each row execute function set_updated_at();

create table purchase_order_items (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  po_id         uuid not null references purchase_orders(id) on delete cascade,
  description   text not null,
  quantity      numeric(18,4) not null check (quantity > 0),
  unit          text not null default 'nos',
  unit_price    numeric(18,4) not null default 0,
  received_qty  numeric(18,4) not null default 0,
  created_at    timestamptz not null default now()
);
create index idx_poi_po on purchase_order_items(po_id);

create table goods_receipts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  project_id  uuid not null references projects(id) on delete cascade,
  po_id       uuid not null references purchase_orders(id) on delete cascade,
  number      text not null,
  notes       text,
  received_by uuid references app_users(id),
  created_at  timestamptz not null default now(),
  unique (project_id, number)
);
create index idx_grn_po on goods_receipts(po_id);

create table goods_receipt_items (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references organizations(id) on delete cascade,
  grn_id             uuid not null references goods_receipts(id) on delete cascade,
  po_item_id         uuid not null references purchase_order_items(id) on delete cascade,
  quantity_received  numeric(18,4) not null check (quantity_received > 0),
  created_at         timestamptz not null default now()
);
create index idx_grni_grn on goods_receipt_items(grn_id);

-- Append-only stock ledger: one row per movement; balance_after is a snapshot.
create table stock_ledger (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  item_key      text not null,
  direction     text not null check (direction in ('in','out','adjust')),
  quantity      numeric(18,4) not null,
  unit          text not null default 'nos',
  balance_after numeric(18,4) not null,
  ref_type      text,
  ref_id        uuid,
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now()
);
create index idx_ledger_item on stock_ledger(org_id, project_id, item_key, created_at);

do $$
declare t text;
  tbls text[] := array['purchase_orders','purchase_order_items','goods_receipts','goods_receipt_items','stock_ledger'];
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
-- The stock ledger is append-only: no UPDATE/DELETE for the runtime role.
revoke update, delete on stock_ledger from buildcraft_runtime;
