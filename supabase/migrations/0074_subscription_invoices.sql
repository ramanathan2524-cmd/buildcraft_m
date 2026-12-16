-- ============================================================================
-- BuildCraft 0074 — subscription invoices & billing periods (phase 8).
--
-- Closes the commercial loop opened by 0073: a renewal advances the
-- subscription's billing period and issues an invoice for the plan's monthly
-- fee, which is then recorded paid (or voided). This is provider-agnostic — it
-- captures what is owed and its settlement state; a payment gateway (Stripe /
-- Razorpay) can later drive these same rows. A zero-fee plan (Free) issues a
-- £0 invoice that is immediately paid; a custom-priced plan (Enterprise, NULL
-- price) advances the period without an auto-invoice (billed off-platform).
--
-- Tenant-scoped forced RLS; the API enforces subscription:read (view) and
-- subscription:manage (renew / mark paid / void).
-- ============================================================================

create table subscription_invoices (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  subscription_id uuid not null references subscriptions(id) on delete cascade,
  number          text not null,
  plan_code       text not null,
  seats           int not null default 0,
  period_start    timestamptz not null,
  period_end      timestamptz not null,
  amount_cents    int not null default 0,
  currency        text not null default 'INR',
  status          text not null default 'open' check (status in ('open','paid','void')),
  issued_at       timestamptz not null default now(),
  due_at          timestamptz,
  paid_at         timestamptz,
  created_at      timestamptz not null default now(),
  unique (org_id, number)
);
create index idx_subscription_invoices_recent on subscription_invoices(org_id, issued_at desc);

alter table subscription_invoices enable row level security;
alter table subscription_invoices force row level security;
create policy subscription_invoices_sel on subscription_invoices for select using (org_id = current_org_id());
create policy subscription_invoices_ins on subscription_invoices for insert with check (org_id = current_org_id());
create policy subscription_invoices_upd on subscription_invoices for update using (org_id = current_org_id()) with check (org_id = current_org_id());
grant select, insert, update on subscription_invoices to buildcraft_runtime;
