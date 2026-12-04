-- ============================================================================
-- BuildCraft 0027 — contractor-bill payments: cash-out against certified
-- contractor (subcontractor) bills (phase 5, slice 11). A payment settles part
-- or all of a certified contractor bill's NET PAYABLE (gross + input GST −
-- retention − TDS). Payments are approved via maker-checker (approver ≠
-- creator), are immutable once approved, and Σ approved payments may never
-- exceed the bill's net payable. Money is numeric(18,4). Tenant-scoped forced
-- RLS. This is the payable-side mirror of client receipts (0022).
-- ============================================================================

create table contractor_bill_payments (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references organizations(id) on delete cascade,
  project_id         uuid not null references projects(id) on delete cascade,
  contractor_bill_id uuid not null references contractor_bills(id) on delete cascade,
  number             text not null,                     -- CBP-NNNN per project
  amount             numeric(18,4) not null check (amount > 0),
  method             text not null default 'bank'
                     check (method in ('bank','cash','cheque','upi','card')),
  reference          text,
  status             text not null default 'draft'
                     check (status in ('draft','submitted','approved','rejected')),
  paid_on            date,
  created_by         uuid references app_users(id),
  approved_by        uuid references app_users(id),
  approved_at        timestamptz,
  reject_reason      text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            int not null default 1,
  unique (project_id, number)
);
create index idx_cbpay_bill on contractor_bill_payments(contractor_bill_id, status);
create index idx_cbpay_project on contractor_bill_payments(org_id, project_id, status);

create trigger trg_cbpay_updated before update on contractor_bill_payments
  for each row execute function set_updated_at();

alter table contractor_bill_payments enable row level security;
alter table contractor_bill_payments force row level security;
create policy cbpay_sel on contractor_bill_payments for select using (org_id = current_org_id());
create policy cbpay_ins on contractor_bill_payments for insert with check (org_id = current_org_id());
create policy cbpay_upd on contractor_bill_payments for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy cbpay_del on contractor_bill_payments for delete using (org_id = current_org_id());
grant select, insert, update, delete on contractor_bill_payments to buildcraft_runtime;
