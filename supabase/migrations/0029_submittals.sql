-- ============================================================================
-- BuildCraft 0029 — submittals (phase 3, document management). The contractor
-- submits shop drawings / product data / samples / mock-ups against a spec
-- section for the design team's review; the reviewer returns a disposition
-- (approved · approved as noted · revise & resubmit · rejected). A rejected or
-- revise disposition is answered with a new REVISION (resubmittal); an approved
-- one closes the submittal and becomes its current revision. Review is
-- maker-checker — the reviewer may not be the person who submitted the revision.
-- Files are the verified media_assets from the two-stage upload pipeline.
-- A ball-in-court tracks who the submittal is currently with. Tenant-scoped
-- forced RLS; the API enforces membership / permissions / lifecycle.
-- ============================================================================

create table submittals (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references organizations(id) on delete cascade,
  project_id          uuid not null references projects(id) on delete cascade,
  number              text not null,                 -- SUB-NNN per project
  title               text not null,
  spec_section        text,                          -- e.g. "03 30 00"
  submittal_type      text not null default 'shop_drawing'
                      check (submittal_type in ('shop_drawing','product_data','samples','mockup','other')),
  status              text not null default 'open'
                      check (status in ('open','closed')),
  ball_in_court       uuid references app_users(id),  -- who it is currently with
  required_by         date,                           -- needed-on-site date (lead-time planning)
  current_revision_id uuid,                            -- the accepted current revision
  created_by          uuid references app_users(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  version             int not null default 1,
  unique (project_id, number)
);
create index idx_submittal_project on submittals(org_id, project_id, status, created_at desc);

create trigger trg_submittal_updated before update on submittals
  for each row execute function set_updated_at();

create table submittal_revisions (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  submittal_id   uuid not null references submittals(id) on delete cascade,
  revision       text not null,                       -- '0','1','2'… (auto, per submittal)
  media_asset_id uuid references media_assets(id) on delete set null,
  notes          text,                                -- contractor transmittal notes
  status         text not null default 'draft'
                 check (status in ('draft','submitted','reviewed')),
  disposition    text check (disposition in ('approved','approved_as_noted','revise_and_resubmit','rejected')),
  review_notes   text,
  submitted_by   uuid references app_users(id),
  submitted_at   timestamptz,
  reviewed_by    uuid references app_users(id),
  reviewed_at    timestamptz,
  created_by     uuid references app_users(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        int not null default 1,
  unique (submittal_id, revision),
  -- a disposition exists exactly when the revision has been reviewed
  constraint subrev_disposition_iff_reviewed
    check ((status = 'reviewed') = (disposition is not null))
);
create index idx_subrev_submittal on submittal_revisions(submittal_id, created_at);

create trigger trg_subrev_updated before update on submittal_revisions
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['submittals','submittal_revisions'];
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
