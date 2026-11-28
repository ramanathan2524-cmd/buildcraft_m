-- ============================================================================
-- BuildCraft 0019 — billing / accounts-payable (phase 5, slice 2): vendor
-- invoices and payments against them. Money is numeric(18,4) (decimal-safe).
-- Approved invoices and payments are immutable. Maker-checker (approver ≠
-- creator, no self-approval) is enforced in the API. A payment may only settle
-- an APPROVED invoice, and approved payments may never exceed the invoice total
-- (amount + tax). Tenant-scoped forced RLS.
-- ============================================================================

create table vendor_invoices (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  vendor_id     uuid not null references vendors(id) on delete restrict,
  po_id         uuid references purchase_orders(id) on delete set null,
  number        text not null,                       -- INV-NNNN per project
  vendor_ref    text,                                -- the vendor's own invoice no.
  description   text not null,
  amount        numeric(18,4) not null check (amount >= 0),
  tax_amount    numeric(18,4) not null default 0 check (tax_amount >= 0),
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  invoice_date  date,
  due_date      date,
  created_by    uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, number)
);
create index idx_vinv_project on vendor_invoices(org_id, project_id, status);

create table payments (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  invoice_id    uuid not null references vendor_invoices(id) on delete cascade,
  number        text not null,                       -- PAY-NNNN per project
  amount        numeric(18,4) not null check (amount > 0),
  method        text not null default 'bank'
                check (method in ('bank','cash','cheque','upi','card')),
  reference     text,
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  paid_on       date,
  created_by    uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, number)
);
create index idx_pay_invoice on payments(invoice_id, status);

create trigger trg_vinv_updated before update on vendor_invoices
  for each row execute function set_updated_at();
create trigger trg_pay_updated before update on payments
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['vendor_invoices','payments'];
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
