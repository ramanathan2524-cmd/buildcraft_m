-- ============================================================================
-- BuildCraft 0047 — proposals / quotations (phase 7: proposals). A priced offer
-- to a prospective client, optionally tied to a CRM lead (0046). Priced line
-- items (quantity × rate = amount) sum to a subtotal; an optional tax percent
-- yields the total. Items are editable only while the proposal is a draft;
-- SENDING freezes them and snapshots the totals. A sent proposal is then
-- accepted / rejected / withdrawn (a decision), or revised back to draft and
-- re-sent. Money is numeric(18,4). Tenant-scoped forced RLS; the API enforces
-- permissions, the state machine and draft-only editing.
-- ============================================================================

create table proposals (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  number        text not null,                        -- PROP-NNN per org
  lead_id       uuid references leads(id) on delete set null,
  title         text not null,
  client_name   text,
  currency      text not null default 'INR',
  status        text not null default 'draft'
                  check (status in ('draft','sent','accepted','rejected','withdrawn')),
  tax_percent   numeric(9,4) not null default 0 check (tax_percent >= 0),
  subtotal      numeric(18,4) not null default 0,
  tax_amount    numeric(18,4) not null default 0,
  total         numeric(18,4) not null default 0,
  valid_until   date,
  notes         text,
  terms         text,
  sent_at       timestamptz,
  decided_at    timestamptz,
  decided_by    uuid references app_users(id),
  decision_note text,
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (org_id, number),
  -- a decided proposal records who/when; a decision note is kept for reject/withdraw
  constraint proposal_decided_has_decider
    check (status in ('draft','sent') or decided_by is not null)
);
create index idx_proposals_org on proposals(org_id, status, created_at desc);
create index idx_proposals_lead on proposals(lead_id);

create trigger trg_proposals_updated before update on proposals
  for each row execute function set_updated_at();

create table proposal_items (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  proposal_id uuid not null references proposals(id) on delete cascade,
  description text not null,
  unit        text not null default 'nos',
  quantity    numeric(18,4) not null default 0 check (quantity >= 0),
  rate        numeric(18,4) not null default 0 check (rate >= 0),
  amount      numeric(18,4) not null default 0,       -- derived = quantity × rate
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);
create index idx_proposal_items on proposal_items(proposal_id, sort_order);

do $$
declare t text;
  tbls text[] := array['proposals','proposal_items'];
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
