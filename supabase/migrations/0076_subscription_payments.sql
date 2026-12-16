-- ============================================================================
-- BuildCraft 0076 — subscription payment intents (phase 8).
--
-- Gives the provider-agnostic invoices of 0074 a payment seam. A checkout
-- creates a *payment intent* against an open invoice through a pluggable
-- provider (the built-in `mock` provider, or a real Stripe/Razorpay adapter);
-- the provider later confirms settlement with a signed webhook, which flips the
-- intent to `succeeded` and marks the invoice paid. The model mirrors Stripe's
-- PaymentIntent (a provider ref + an opaque client secret the client completes
-- with) so swapping the mock for a live adapter is a drop-in — no schema change.
--
-- The inbound webhook carries no session, so it cannot be tenant-scoped on
-- entry. A SECURITY DEFINER resolver maps (provider, provider_ref) to the owning
-- (org, invoice, intent) across tenants — the same pattern the share-token
-- portals use (0070/0067/0042) — after which the handler operates with org
-- context only. Tenant-scoped forced RLS otherwise; the API enforces
-- subscription:manage for an authenticated checkout.
-- ============================================================================

create table payment_intents (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  invoice_id      uuid not null references subscription_invoices(id) on delete cascade,
  provider        text not null,
  provider_ref    text not null,
  client_secret   text,
  amount_cents    int not null,
  currency        text not null default 'INR',
  status          text not null default 'requires_payment'
                    check (status in ('requires_payment','processing','succeeded','failed','canceled')),
  last_error      text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- A provider ref is unique within a provider namespace.
  unique (provider, provider_ref)
);
create index idx_payment_intents_invoice on payment_intents(invoice_id, created_at desc);

create trigger trg_payment_intents_updated before update on payment_intents
  for each row execute function set_updated_at();

alter table payment_intents enable row level security;
alter table payment_intents force row level security;
create policy payment_intents_sel on payment_intents for select using (org_id = current_org_id());
create policy payment_intents_ins on payment_intents for insert with check (org_id = current_org_id());
create policy payment_intents_upd on payment_intents for update using (org_id = current_org_id()) with check (org_id = current_org_id());
grant select, insert, update on payment_intents to buildcraft_runtime;

-- Resolve a provider's intent reference to its owning tenant so the
-- session-less webhook can locate the row. Bypasses RLS (SECURITY DEFINER);
-- returns nothing for an unknown (provider, ref).
create or replace function resolve_payment_intent(p_provider text, p_ref text)
  returns table(org_id uuid, invoice_id uuid, intent_id uuid, status text)
  language sql
  security definer
  set search_path = public
  as $$
    select pi.org_id, pi.invoice_id, pi.id, pi.status
      from payment_intents pi
     where pi.provider = p_provider
       and pi.provider_ref = p_ref
  $$;

revoke all on function resolve_payment_intent(text, text) from public;
grant execute on function resolve_payment_intent(text, text) to buildcraft_runtime;
