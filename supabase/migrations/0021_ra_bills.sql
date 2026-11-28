-- ============================================================================
-- BuildCraft 0021 — RA (running-account) bills: progress billing against a
-- contract (phase 5, slice 4). Each bill claims a gross work value for a period;
-- retention is withheld, leaving a net payable. Bills are certified via
-- maker-checker (certifier ≠ creator). Certified bills are immutable. Certified
-- gross across a contract may never exceed the revised contract value (original
-- + Σ approved change orders). Money is numeric(18,4). Tenant-scoped forced RLS.
-- ============================================================================

create table ra_bills (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  project_id       uuid not null references projects(id) on delete cascade,
  contract_id      uuid not null references contracts(id) on delete cascade,
  number           text not null,                      -- RA-NNNN per contract
  description      text not null,
  period_label     text,                               -- e.g. "Nov 2026"
  gross_amount     numeric(18,4) not null check (gross_amount >= 0),
  retention_pct    numeric(6,3) not null default 0 check (retention_pct >= 0 and retention_pct <= 100),
  retention_amount numeric(18,4) not null default 0,   -- derived, stored for immutability
  net_amount       numeric(18,4) not null default 0,   -- gross - retention
  status           text not null default 'draft'
                   check (status in ('draft','submitted','certified','rejected')),
  created_by       uuid references app_users(id),
  certified_by     uuid references app_users(id),
  certified_at     timestamptz,
  reject_reason    text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          int not null default 1,
  unique (contract_id, number)
);
create index idx_rabill_project on ra_bills(org_id, project_id, status);
create index idx_rabill_contract on ra_bills(contract_id, status);

create trigger trg_rabill_updated before update on ra_bills
  for each row execute function set_updated_at();

alter table ra_bills enable row level security;
alter table ra_bills force row level security;
create policy ra_bills_sel on ra_bills for select using (org_id = current_org_id());
create policy ra_bills_ins on ra_bills for insert with check (org_id = current_org_id());
create policy ra_bills_upd on ra_bills for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy ra_bills_del on ra_bills for delete using (org_id = current_org_id());
grant select, insert, update, delete on ra_bills to buildcraft_runtime;
