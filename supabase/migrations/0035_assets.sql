-- ============================================================================
-- BuildCraft 0035 — asset & warranty register with defect liability (phase 7).
-- The commissioned/handed-over assets of a project (HVAC units, lifts, pumps,
-- panels, fire systems…) — distinct from the movable plant in `equipment`.
-- Each asset carries its warranty window and defect-liability period (DLP); a
-- defect raised against it captures, at report time, whether it fell within
-- warranty / within DLP — a point-in-time commercial fact that must not drift
-- when dates are later edited. Tenant-scoped forced RLS; the API enforces
-- permissions, the defect state machine and maker-checker on verification.
-- ============================================================================

create table assets (
  id                     uuid primary key default gen_random_uuid(),
  org_id                 uuid not null references organizations(id) on delete cascade,
  project_id             uuid not null references projects(id) on delete cascade,
  tag                    text not null,                 -- ASSET-NNN per org
  name                   text not null,
  category               text not null default 'other'
                         check (category in ('mechanical','electrical','plumbing','hvac',
                                             'elevator','fire_safety','structural','finishes','other')),
  location               text,
  manufacturer           text,
  model                  text,
  serial_no              text,
  commissioned_at        date,
  warranty_start         date,
  warranty_end           date,
  defect_liability_until date,
  status                 text not null default 'active'
                         check (status in ('active','decommissioned')),
  notes                  text,
  created_by             uuid references app_users(id),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  version                int not null default 1,
  unique (org_id, tag),
  constraint asset_warranty_window
    check (warranty_end is null or warranty_start is null or warranty_end >= warranty_start),
  constraint asset_dlp_after_commission
    check (defect_liability_until is null or commissioned_at is null or defect_liability_until >= commissioned_at)
);
create index idx_assets_org on assets(org_id, status);
create index idx_assets_project on assets(project_id);

create trigger trg_assets_updated before update on assets
  for each row execute function set_updated_at();

create table asset_defects (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  asset_id        uuid not null references assets(id) on delete cascade,
  title           text not null,
  description     text,
  severity        text not null default 'medium'
                  check (severity in ('low','medium','high','critical')),
  status          text not null default 'open'
                  check (status in ('open','acknowledged','resolved','closed')),
  -- Point-in-time coverage captured when the defect was reported.
  within_warranty boolean not null default false,
  within_dlp      boolean not null default false,
  reported_at     timestamptz not null default now(),
  reported_by     uuid references app_users(id),
  resolution      text,
  resolved_at     timestamptz,
  resolved_by     uuid references app_users(id),
  closed_at       timestamptz,
  closed_by       uuid references app_users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         int not null default 1,
  -- A resolved/closed defect must carry its resolution text.
  constraint defect_resolution_when_resolved
    check (status not in ('resolved','closed') or resolution is not null),
  -- Maker-checker: whoever recorded the resolution cannot also close (verify) it.
  constraint defect_close_is_second_person
    check (closed_by is null or resolved_by is null or closed_by <> resolved_by)
);
create index idx_asset_defects_asset on asset_defects(asset_id, status);

create trigger trg_asset_defects_updated before update on asset_defects
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['assets','asset_defects'];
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
