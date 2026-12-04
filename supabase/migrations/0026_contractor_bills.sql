-- ============================================================================
-- BuildCraft 0026 — contractor (subcontractor) bills (phase 5, slice 10): the
-- payable-side running-account bill. A subcontractor bills us for a period's
-- work against a work order / subcontract; we withhold retention, the sub
-- charges us GST (an INPUT credit), and we deduct TDS at source. Bills are
-- certified via maker-checker (certifier ≠ preparer); certified bills are
-- immutable. When the bill is tied to a contract (the subcontract), cumulative
-- certified gross may not exceed that contract's revised value. All money is
-- numeric(18,4); the GST/TDS breakdown and net payable are STORED so a certified
-- bill stays immutable exactly as certified. Tenant-scoped forced RLS.
--
--   net_payable = gross + input GST − retention − TDS deducted
-- With no GST/TDS it is gross − retention, mirroring the RA-bill model (0025).
-- ============================================================================

create table contractor_bills (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  project_id       uuid not null references projects(id) on delete cascade,
  vendor_id        uuid not null references vendors(id) on delete restrict,
  contract_id      uuid references contracts(id) on delete set null, -- the subcontract, if tracked
  number           text not null,                      -- CB-NNNN per project
  description      text not null,
  period_label     text,
  gross_amount     numeric(18,4) not null check (gross_amount >= 0),
  retention_pct    numeric(6,3)  not null default 0 check (retention_pct >= 0 and retention_pct <= 100),
  retention_amount numeric(18,4) not null default 0,
  net_amount       numeric(18,4) not null default 0,   -- gross − retention
  gst_rate         numeric(6,3)  not null default 0 check (gst_rate >= 0 and gst_rate <= 100),
  gst_treatment    text          not null default 'none' check (gst_treatment in ('none','intra','inter')),
  cgst             numeric(18,4) not null default 0 check (cgst >= 0),
  sgst             numeric(18,4) not null default 0 check (sgst >= 0),
  igst             numeric(18,4) not null default 0 check (igst >= 0),
  gst_amount       numeric(18,4) not null default 0 check (gst_amount >= 0),
  tds_section      text,
  tds_rate         numeric(6,3)  not null default 0 check (tds_rate >= 0 and tds_rate <= 100),
  tds_amount       numeric(18,4) not null default 0 check (tds_amount >= 0),
  net_payable      numeric(18,4) not null default 0,
  status           text not null default 'draft'
                   check (status in ('draft','submitted','certified','rejected')),
  created_by       uuid references app_users(id),
  certified_by     uuid references app_users(id),
  certified_at     timestamptz,
  reject_reason    text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          int not null default 1,
  unique (project_id, number),
  constraint cbill_gst_split_reconciles
    check (gst_treatment = 'none' or cgst + sgst + igst = gst_amount),
  constraint cbill_gst_none_no_split
    check (gst_treatment <> 'none' or (cgst = 0 and sgst = 0 and igst = 0 and gst_amount = 0)),
  constraint cbill_tds_within_gross
    check (tds_amount <= gross_amount + gst_amount),
  constraint cbill_net_payable_derived
    check (net_payable = gross_amount + gst_amount - retention_amount - tds_amount)
);
create index idx_cbill_project on contractor_bills(org_id, project_id, status);
create index idx_cbill_vendor on contractor_bills(vendor_id, status);
create index idx_cbill_contract on contractor_bills(contract_id, status);

create trigger trg_cbill_updated before update on contractor_bills
  for each row execute function set_updated_at();

alter table contractor_bills enable row level security;
alter table contractor_bills force row level security;
create policy contractor_bills_sel on contractor_bills for select using (org_id = current_org_id());
create policy contractor_bills_ins on contractor_bills for insert with check (org_id = current_org_id());
create policy contractor_bills_upd on contractor_bills for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy contractor_bills_del on contractor_bills for delete using (org_id = current_org_id());
grant select, insert, update, delete on contractor_bills to buildcraft_runtime;
