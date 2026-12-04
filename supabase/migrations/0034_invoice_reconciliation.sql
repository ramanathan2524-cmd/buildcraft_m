-- ============================================================================
-- BuildCraft 0034 — invoice reconciliation (phase 4). The classic three-way
-- match: a vendor invoice is checked against the purchase order it cites
-- (ordered value) and the goods actually received against that PO (received
-- value), accounting for other invoices already billed to the same PO. The
-- computed comparison is derived live from PO items / goods receipts; this table
-- stores the reviewer's decision (accept or dispute) together with a snapshot of
-- the numbers at the moment of the decision, for the audit trail. One
-- reconciliation per invoice. Tenant-scoped forced RLS; the API enforces
-- permissions, the PO link and maker-checker (reconciler ≠ invoice creator).
-- ============================================================================

create table invoice_reconciliations (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references organizations(id) on delete cascade,
  project_id           uuid not null references projects(id) on delete cascade,
  invoice_id           uuid not null references vendor_invoices(id) on delete cascade,
  po_id                uuid not null references purchase_orders(id) on delete cascade,
  -- snapshot of the three-way comparison at decision time (all pre-tax base amounts)
  ordered_amount       numeric(18,4) not null,
  received_amount      numeric(18,4) not null,
  invoiced_amount      numeric(18,4) not null,   -- total billed to the PO incl. this invoice
  this_invoice_amount  numeric(18,4) not null,
  ordered_variance     numeric(18,4) not null,   -- invoiced − ordered
  received_variance    numeric(18,4) not null,   -- invoiced − received
  tolerance            numeric(18,4) not null default 0 check (tolerance >= 0),
  result               text not null
                       check (result in ('matched','over_ordered','over_received','under_billed')),
  decision             text not null default 'pending'
                       check (decision in ('pending','accepted','disputed')),
  note                 text,
  reconciled_by        uuid references app_users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              int not null default 1,
  unique (invoice_id),
  -- a dispute must carry a reason
  constraint recon_dispute_needs_note check (decision <> 'disputed' or note is not null)
);
create index idx_recon_project on invoice_reconciliations(org_id, project_id, result, decision);
create index idx_recon_po on invoice_reconciliations(po_id);

create trigger trg_recon_updated before update on invoice_reconciliations
  for each row execute function set_updated_at();

alter table invoice_reconciliations enable row level security;
alter table invoice_reconciliations force row level security;
create policy recon_sel on invoice_reconciliations for select using (org_id = current_org_id());
create policy recon_ins on invoice_reconciliations for insert with check (org_id = current_org_id());
create policy recon_upd on invoice_reconciliations for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy recon_del on invoice_reconciliations for delete using (org_id = current_org_id());
grant select, insert, update, delete on invoice_reconciliations to buildcraft_runtime;
