-- ============================================================================
-- BuildCraft 0016 — procurement (phase 4, slice 1): vendor directory + material
-- requests with line items and an approval lifecycle. Tenant-scoped forced RLS;
-- the API enforces membership/permissions + lifecycle. (POs/GRNs/stock ledger
-- come in a later slice and reuse these.)
-- ============================================================================

create table vendors (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  name           text not null,
  contact_email  text,
  phone          text,
  status         text not null default 'active' check (status in ('active','inactive')),
  created_by     uuid references app_users(id),
  created_at     timestamptz not null default now(),
  unique (org_id, name)
);
create index idx_vendor_org on vendors(org_id);

alter table vendors enable row level security;
alter table vendors force row level security;
create policy vendor_sel on vendors for select using (org_id = current_org_id());
create policy vendor_ins on vendors for insert with check (org_id = current_org_id());
create policy vendor_upd on vendors for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy vendor_del on vendors for delete using (org_id = current_org_id());
grant select, insert, update, delete on vendors to buildcraft_runtime;

create table material_requests (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  number        text not null,
  title         text not null,
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  needed_by     date,
  notes         text,
  requested_by  uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, number)
);
create index idx_mr_project on material_requests(org_id, project_id, status, created_at desc);

create trigger trg_mr_updated before update on material_requests
  for each row execute function set_updated_at();

create table material_request_items (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  mr_id        uuid not null references material_requests(id) on delete cascade,
  description  text not null,
  quantity     numeric(18,4) not null check (quantity > 0),
  unit         text not null default 'nos',
  created_at   timestamptz not null default now()
);
create index idx_mri_mr on material_request_items(mr_id);

do $$
declare t text;
  tbls text[] := array['material_requests','material_request_items'];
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
