-- ============================================================================
-- BuildCraft 0087 — project progress, Vastu reviews, quotation checks, vendor
-- ratings, investors and property leads.
-- ============================================================================

-- Progress as reported by the team. Rows are never changed; the latest one counts.
create table project_progress (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references organizations(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  percent    int not null check (percent between 0 and 100),
  phase      text not null check (phase in ('design','approvals','construction','finishing','handover')),
  status     text not null check (status in ('on_track','at_risk','delayed','on_hold')),
  note       text,
  created_by uuid references app_users(id),
  created_at timestamptz not null default now()
);
create index idx_project_progress on project_progress(org_id, project_id, created_at desc);

create table vastu_reviews (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  drawing_id    uuid references drawings(id) on delete set null,
  name          text not null,
  top_direction text check (top_direction in ('N','NE','E','SE','S','SW','W','NW')),
  frame         jsonb not null,
  rooms         jsonb not null default '[]'::jsonb,
  questions     jsonb not null default '[]'::jsonb,
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1
);
create index idx_vastu_project on vastu_reviews(org_id, project_id, created_at desc);

create table quote_checks (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  project_id   uuid not null references projects(id) on delete cascade,
  title        text not null,
  vendor_name  text not null,
  lines        jsonb not null,
  tax_pct      numeric(5,2) check (tax_pct between 0 and 100),
  stated_total numeric(18,2) check (stated_total >= 0),
  decision     text not null default 'open' check (decision in ('open','accepted','rejected')),
  note         text,
  created_by   uuid references app_users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      int not null default 1
);
create index idx_quote_checks_project on quote_checks(org_id, project_id, created_at desc);

create table vendor_ratings (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references organizations(id) on delete cascade,
  vendor_id  uuid not null references vendors(id) on delete cascade,
  quality    int not null check (quality between 1 and 5),
  timing     int not null check (timing between 1 and 5),
  price      int not null check (price between 1 and 5),
  service    int not null check (service between 1 and 5),
  note       text,
  created_by uuid references app_users(id),
  created_at timestamptz not null default now()
);
create index idx_vendor_ratings on vendor_ratings(org_id, vendor_id, created_at desc);

create table investors (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references organizations(id) on delete cascade,
  name       text not null,
  phone      text,
  email      text,
  note       text,
  created_by uuid references app_users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version    int not null default 1
);
create index idx_investors_org on investors(org_id, name);

create table investments (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  investor_id uuid not null references investors(id) on delete cascade,
  project_id  uuid not null references projects(id) on delete cascade,
  committed   numeric(18,2) not null check (committed > 0),
  share_pct   numeric(5,2) check (share_pct > 0 and share_pct <= 100),
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     int not null default 1,
  unique (investor_id, project_id)
);
create index idx_investments_project on investments(org_id, project_id);

create table investment_entries (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  investment_id uuid not null references investments(id) on delete cascade,
  kind          text not null check (kind in ('paid_in','paid_out')),
  amount        numeric(18,2) not null check (amount > 0),
  on_date       date not null,
  note          text,
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now()
);
create index idx_investment_entries on investment_entries(org_id, investment_id, on_date);

create table property_leads (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  title         text not null,
  kind          text not null check (kind in ('plot','house','flat','building','shop','farm_land')),
  stage         text not null default 'new' check (stage in ('new','visited','papers','negotiating','bought','dropped')),
  district      text not null,
  village       text not null,
  survey_no     text,
  asking_price  numeric(18,2) check (asking_price > 0),
  extent_sqm    numeric(20,8) check (extent_sqm > 0),
  lat           double precision check (lat between 7.9 and 13.7),
  lng           double precision check (lng between 76.0 and 80.6),
  contact_name  text,
  contact_phone text,
  link          text,
  next_step     text,
  next_on       date,
  papers        jsonb not null default '[]'::jsonb,
  note          text,
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  check ((lat is null) = (lng is null))
);
create index idx_property_leads_org on property_leads(org_id, stage, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['project_progress','vastu_reviews','quote_checks','vendor_ratings','investors','investments','investment_entries','property_leads'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %I on %I for select using (org_id = current_org_id())', t || '_sel', t);
    execute format('create policy %I on %I for insert with check (org_id = current_org_id())', t || '_ins', t);
    execute format('create policy %I on %I for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t || '_upd', t);
    execute format('create policy %I on %I for delete using (org_id = current_org_id())', t || '_del', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
  foreach t in array array['vastu_reviews','quote_checks','investors','investments','property_leads'] loop
    execute format('create trigger %I before update on %I for each row execute function set_updated_at()', 'trg_' || t || '_updated', t);
  end loop;
  -- Project-restricted users (clients) only ever see rows of their own projects.
  foreach t in array array['project_progress','vastu_reviews','quote_checks','investments'] loop
    execute format('create policy %I on %I as restrictive for select using (not current_user_is_project_scoped() or can_access_project(project_id))', t || '_project_scope', t);
  end loop;
  foreach t in array array['vendor_ratings','investors','investment_entries','property_leads'] loop
    execute format('create policy %I on %I as restrictive for select using (not current_user_is_project_scoped())', t || '_project_scope', t);
  end loop;
end $$;

-- Databases that are already seeded need the grants here; seed.sql covers fresh ones.
insert into permissions (key, description) values
  ('investor:read','View investors, their shares & payments (confidential)'),
  ('investor:manage','Add & edit investors, shares & payments')
on conflict (key) do nothing;
insert into role_permissions (role_id, permission_id)
  select r.id, p.id from roles r join permissions p on p.key in ('investor:read','investor:manage')
   where r.org_id is null and r.key = 'OrganizationOwner'
on conflict do nothing;
