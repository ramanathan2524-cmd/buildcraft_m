-- ============================================================================
-- BuildCraft 0022 — client receipts: cash-in against certified RA bills
-- (phase 5, slice 5). A receipt settles part or all of a certified RA bill's
-- NET amount. Receipts are approved via maker-checker (approver ≠ creator), are
-- immutable once approved, and approved receipts may never exceed the bill's net
-- amount. Money is numeric(18,4). Tenant-scoped forced RLS.
-- ============================================================================

create table receipts (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  ra_bill_id    uuid not null references ra_bills(id) on delete cascade,
  number        text not null,                         -- RCP-NNNN per project
  amount        numeric(18,4) not null check (amount > 0),
  method        text not null default 'bank'
                check (method in ('bank','cash','cheque','upi','card')),
  reference     text,
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  received_on   date,
  created_by    uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, number)
);
create index idx_receipt_bill on receipts(ra_bill_id, status);
create index idx_receipt_project on receipts(org_id, project_id, status);

create trigger trg_receipt_updated before update on receipts
  for each row execute function set_updated_at();

alter table receipts enable row level security;
alter table receipts force row level security;
create policy receipts_sel on receipts for select using (org_id = current_org_id());
create policy receipts_ins on receipts for insert with check (org_id = current_org_id());
create policy receipts_upd on receipts for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy receipts_del on receipts for delete using (org_id = current_org_id());
grant select, insert, update, delete on receipts to buildcraft_runtime;
