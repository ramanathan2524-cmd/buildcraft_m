-- ============================================================================
-- BuildCraft 0014 — drawing & document register with revisions. Each drawing has
-- a number (unique per project) and a history of revisions; the approved current
-- revision supersedes the previous one. Files are the verified media_assets from
-- the two-stage upload pipeline. Tenant-scoped forced RLS.
-- ============================================================================

create table drawings (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references organizations(id) on delete cascade,
  project_id          uuid not null references projects(id) on delete cascade,
  number              text not null,
  title               text not null,
  discipline          text not null default 'other'
                      check (discipline in ('architectural','structural','mep','civil','other')),
  status              text not null default 'draft'
                      check (status in ('draft','approved')),
  current_revision_id uuid,                 -- points at the approved current revision
  created_by          uuid references app_users(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  version             int not null default 1,
  unique (project_id, number)
);
create index idx_drawing_project on drawings(org_id, project_id);

create trigger trg_drawing_updated before update on drawings
  for each row execute function set_updated_at();

create table drawing_revisions (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  drawing_id      uuid not null references drawings(id) on delete cascade,
  revision        text not null,
  media_asset_id  uuid references media_assets(id) on delete set null,
  status          text not null default 'draft'
                  check (status in ('draft','submitted','approved','superseded')),
  notes           text,
  created_by      uuid references app_users(id),
  approved_by     uuid references app_users(id),
  approved_at     timestamptz,
  created_at      timestamptz not null default now(),
  unique (drawing_id, revision)
);
create index idx_drawrev_drawing on drawing_revisions(drawing_id, created_at);

do $$
declare t text;
  tbls text[] := array['drawings','drawing_revisions'];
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
