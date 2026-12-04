-- ============================================================================
-- BuildCraft 0033 — RFQs & vendor comparison (phase 4). A request-for-quotation
-- is raised for a project (optionally from an approved material request), lists
-- the items to be priced, and is sent to one or more invited vendors. Each
-- invited vendor records a quotation with a unit price per line; the buyer
-- compares them side by side and awards one quotation — which may then seed a
-- purchase order. Tenant-scoped forced RLS; the API enforces membership,
-- permissions, the lifecycle and the line-level money math.
-- ============================================================================

create table rfqs (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  project_id       uuid not null references projects(id) on delete cascade,
  number           text not null,                      -- RFQ-NNN per project
  title            text not null,
  mr_id            uuid references material_requests(id) on delete set null,
  status           text not null default 'draft'
                   check (status in ('draft','sent','awarded','cancelled')),
  due_date         date,
  notes            text,
  awarded_quote_id uuid,                               -- FK added after quotations exists
  created_by       uuid references app_users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          int not null default 1,
  unique (project_id, number),
  -- a quotation is recorded as awarded only when (and only when) the RFQ is awarded
  constraint rfq_award_iff_awarded check ((status = 'awarded') = (awarded_quote_id is not null))
);
create index idx_rfq_project on rfqs(org_id, project_id, status, created_at desc);

create trigger trg_rfq_updated before update on rfqs
  for each row execute function set_updated_at();

create table rfq_items (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  rfq_id       uuid not null references rfqs(id) on delete cascade,
  description  text not null,
  quantity     numeric(18,4) not null check (quantity > 0),
  unit         text not null default 'nos',
  created_at   timestamptz not null default now()
);
create index idx_rfqitem_rfq on rfq_items(rfq_id);

-- The vendors an RFQ was sent to, and whether they have responded.
create table rfq_vendors (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  rfq_id      uuid not null references rfqs(id) on delete cascade,
  vendor_id   uuid not null references vendors(id) on delete cascade,
  status      text not null default 'invited' check (status in ('invited','quoted','declined')),
  created_at  timestamptz not null default now(),
  unique (rfq_id, vendor_id)
);
create index idx_rfqvendor_rfq on rfq_vendors(rfq_id);

-- One quotation per vendor per RFQ (withdraw to re-quote).
create table quotations (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  rfq_id         uuid not null references rfqs(id) on delete cascade,
  vendor_id      uuid not null references vendors(id) on delete cascade,
  status         text not null default 'submitted' check (status in ('submitted','withdrawn')),
  total          numeric(18,4) not null default 0 check (total >= 0),
  lead_time_days int check (lead_time_days is null or lead_time_days >= 0),
  notes          text,
  submitted_by   uuid references app_users(id),
  submitted_at   timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        int not null default 1,
  unique (rfq_id, vendor_id)
);
create index idx_quote_rfq on quotations(rfq_id, status);

create trigger trg_quote_updated before update on quotations
  for each row execute function set_updated_at();

create table quotation_items (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  quotation_id  uuid not null references quotations(id) on delete cascade,
  rfq_item_id   uuid not null references rfq_items(id) on delete cascade,
  unit_price    numeric(18,4) not null default 0 check (unit_price >= 0),
  amount        numeric(18,4) not null default 0 check (amount >= 0),
  note          text,
  unique (quotation_id, rfq_item_id)
);
create index idx_quoteitem_quote on quotation_items(quotation_id);

-- Close the award loop now that quotations exists.
alter table rfqs add constraint rfqs_awarded_quote_fk
  foreign key (awarded_quote_id) references quotations(id) on delete set null;

do $$
declare t text;
  tbls text[] := array['rfqs','rfq_items','rfq_vendors','quotations','quotation_items'];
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
