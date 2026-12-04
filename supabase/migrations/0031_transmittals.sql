-- ============================================================================
-- BuildCraft 0031 — transmittals (phase 3, document management). A formal cover
-- note recording that a set of controlled documents (drawings, submittals, NCRs
-- or other files) was ISSUED to a recipient on a date, for a stated purpose (for
-- construction / approval / review / information / record) by a method. The
-- transmittal is built in draft (items added/removed), then issued (frozen,
-- stamped with who/when), then acknowledged by the recipient side. Items are
-- polymorphic references into the document modules; existence is validated in
-- the API per type. Tenant-scoped forced RLS.
-- ============================================================================

create table transmittals (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  project_id       uuid not null references projects(id) on delete cascade,
  number           text not null,                  -- TRN-NNN per project
  subject          text not null,
  to_party         text not null,                  -- recipient (company/person)
  attention        text,                           -- attn: individual
  purpose          text not null default 'for_information'
                   check (purpose in ('for_construction','for_approval','for_review','for_information','for_record')),
  method           text not null default 'portal'
                   check (method in ('email','portal','hand','courier','post')),
  notes            text,
  status           text not null default 'draft'
                   check (status in ('draft','issued','acknowledged')),
  issued_by        uuid references app_users(id),
  issued_at        timestamptz,
  acknowledged_by  uuid references app_users(id),
  acknowledged_at  timestamptz,
  created_by       uuid references app_users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          int not null default 1,
  unique (project_id, number)
);
create index idx_transmittal_project on transmittals(org_id, project_id, status, created_at desc);

create trigger trg_transmittal_updated before update on transmittals
  for each row execute function set_updated_at();

create table transmittal_items (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  transmittal_id uuid not null references transmittals(id) on delete cascade,
  item_type      text not null check (item_type in ('drawing','submittal','ncr','other')),
  item_id        uuid,                              -- the referenced document (null only for 'other')
  description    text,
  copies         int not null default 1 check (copies > 0),
  media_asset_id uuid references media_assets(id) on delete set null,
  created_at     timestamptz not null default now(),
  -- a typed item must point at a document; an 'other' line need not
  constraint titem_id_required_for_typed check (item_type = 'other' or item_id is not null)
);
create index idx_titem_transmittal on transmittal_items(transmittal_id, created_at);

do $$
declare t text;
  tbls text[] := array['transmittals','transmittal_items'];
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
