-- ============================================================================
-- BuildCraft 0010 — inspections: configurable checklist templates, instances with
-- pass/fail/NA responses + comments + evidence, submit, signed approval, and
-- reinspection (linked follow-up). Tenant-scoped forced RLS; the API enforces
-- membership/permissions and the lifecycle state machine.
-- ============================================================================

create table inspection_templates (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  name        text not null,
  description text,
  active      boolean not null default true,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now()
);
create index idx_insp_tmpl_org on inspection_templates(org_id);

create table inspection_template_items (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  template_id uuid not null references inspection_templates(id) on delete cascade,
  text        text not null,
  order_index int not null default 0,
  created_at  timestamptz not null default now()
);
create index idx_insp_tmpl_item on inspection_template_items(template_id, order_index);

create table inspections (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references organizations(id) on delete cascade,
  project_id           uuid not null references projects(id) on delete cascade,
  template_id          uuid references inspection_templates(id) on delete set null,
  parent_inspection_id uuid references inspections(id) on delete set null,
  title                text not null,
  status               text not null default 'draft'
                       check (status in ('draft','submitted','passed','failed','reinspect')),
  inspector_id         uuid references app_users(id),
  signature            text,
  signed_by            uuid references app_users(id),
  signed_at            timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              int not null default 1
);
create index idx_insp_project on inspections(org_id, project_id, status, created_at desc);

create trigger trg_insp_updated before update on inspections
  for each row execute function set_updated_at();

create table inspection_items (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  inspection_id    uuid not null references inspections(id) on delete cascade,
  template_item_id uuid references inspection_template_items(id) on delete set null,
  text             text not null,
  response         text not null default 'pending'
                   check (response in ('pending','pass','fail','na')),
  comment          text,
  media_asset_id   uuid references media_assets(id) on delete set null,
  order_index      int not null default 0,
  created_at       timestamptz not null default now()
);
create index idx_insp_item on inspection_items(inspection_id, order_index);

do $$
declare t text;
  tbls text[] := array['inspection_templates','inspection_template_items','inspections','inspection_items'];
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
