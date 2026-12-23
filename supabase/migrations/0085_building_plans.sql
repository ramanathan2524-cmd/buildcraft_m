-- ============================================================================
-- BuildCraft 0085 — cost and building-rule plans for a design.
--
-- building_plans holds the measurements of a design. Cost and rule results are
-- worked out from them on request, so they always use today's rates. Turning a
-- plan into an estimate freezes the figures.
-- building_rates holds a firm's own rates, one set per city.
-- ============================================================================

create table building_plans (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references organizations(id) on delete cascade,
  project_id          uuid not null references projects(id) on delete cascade,
  name                text not null,
  input               jsonb not null,
  drawing_id          uuid references drawings(id) on delete set null,
  drawing_revision_id uuid references drawing_revisions(id) on delete set null,
  estimate_id         uuid references estimates(id) on delete set null,
  created_by          uuid references app_users(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  version             int not null default 1
);
create index idx_building_plans_project on building_plans(org_id, project_id, updated_at desc);

create table building_rates (
  org_id     uuid not null references organizations(id) on delete cascade,
  city       text not null,
  rates      jsonb not null,
  updated_by uuid references app_users(id),
  updated_at timestamptz not null default now(),
  primary key (org_id, city)
);

do $$
declare t text;
begin
  foreach t in array array['building_plans','building_rates'] loop
    execute format('create trigger trg_%1$s_updated before update on %1$I for each row execute function set_updated_at()', t);
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- Project-restricted users (clients) only ever see plans of their own projects.
create policy building_plans_project_scope on building_plans as restrictive for select
  using (not current_user_is_project_scoped() or can_access_project(project_id));
