-- ============================================================================
-- BuildCraft 0084 — land register: plots on a map, patta details, guideline values.
--
-- Tamil Nadu publishes no API for patta ownership or registration guideline
-- values, so this is the firm's OWN register: every record is entered or imported
-- by a user, starts "unverified", and is marked verified only after someone has
-- checked it against the official portal. Nothing here is a title record.
--
-- Owner names are personal data and need the separate land:owner permission.
-- ============================================================================

create table land_parcels (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  project_id      uuid references projects(id) on delete set null,
  label           text,
  district        text not null,
  taluk           text not null default '',
  village         text not null,
  street          text,
  survey_no       text not null,
  subdivision_no  text not null default '',
  patta_no        text,
  owner_name      text,
  owner_type      text not null default 'unknown'
                  check (owner_type in ('private','government','temple_trust','company','unknown')),
  land_use        text not null default 'residential'
                  check (land_use in ('residential','commercial','industrial','agricultural','institutional','other')),
  extent_sqm      numeric(20,8) not null check (extent_sqm > 0),
  geom            geometry(MultiPolygon, 4326),
  location        geometry(Point, 4326),
  record_status   text not null default 'unverified' check (record_status in ('unverified','verified','disputed')),
  verified_by     uuid references app_users(id),
  verified_at     timestamptz,
  verification_ref text,
  notes           text,
  source          text not null default 'manual' check (source in ('manual','import')),
  created_by      uuid references app_users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         int not null default 1
);
create unique index uq_land_parcel_survey on land_parcels
  (org_id, lower(district), lower(taluk), lower(village), lower(survey_no), lower(subdivision_no));
create index idx_land_parcel_location on land_parcels using gist (location);
create index idx_land_parcel_org on land_parcels(org_id, created_at desc);
create trigger trg_land_parcels_updated before update on land_parcels
  for each row execute function set_updated_at();

create table guideline_rates (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  district        text not null,
  village         text not null,
  street          text,
  survey_no       text,
  subdivision_no  text,
  land_use        text check (land_use in ('residential','commercial','industrial','agricultural','institutional','other')),
  rate            numeric(18,4) not null check (rate > 0),
  unit            text not null check (unit in ('sqft','sqm','cent','ground','acre','hectare')),
  -- Exact conversions: 1 ft = 0.3048 m; cent = 435.6 sq ft; ground = 2400 sq ft.
  rate_per_sqm    numeric(24,8) generated always as (
                    rate / case unit when 'sqft' then 0.09290304 when 'sqm' then 1
                                     when 'cent' then 40.468564224 when 'ground' then 222.967296
                                     when 'acre' then 4046.8564224 when 'hectare' then 10000 end) stored,
  effective_from  date not null,
  source_ref      text not null,
  created_by      uuid references app_users(id),
  created_at      timestamptz not null default now(),
  check (subdivision_no is null or survey_no is not null)
);
create index idx_guideline_lookup on guideline_rates(org_id, lower(district), lower(village), effective_from desc);

do $$
declare t text;
begin
  foreach t in array array['land_parcels','guideline_rates'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;

-- Project-restricted users (clients) only ever see plots of their own projects.
create policy land_parcels_project_scope on land_parcels as restrictive for select
  using (not current_user_is_project_scoped() or (project_id is not null and can_access_project(project_id)));

-- Permissions. Databases that are already seeded need the grants here; on a
-- fresh database the roles do not exist yet and seed.sql grants them.
insert into permissions (key, description) values
  ('land:read','View the land map, plots, guideline values & building-rule checks'),
  ('land:owner','See plot owner names (personal data)'),
  ('land:manage','Add, edit, import & verify plots and guideline values')
on conflict (key) do nothing;
insert into role_permissions (role_id, permission_id)
  select r.id, p.id from roles r join permissions p
      on (r.key = 'OrganizationOwner' and p.key in ('land:read','land:owner','land:manage'))
      or (r.key = 'SiteEngineer' and p.key = 'land:read')
   where r.org_id is null
on conflict do nothing;
