-- ============================================================================
-- BuildCraft 0030 — non-conformance reports (NCRs) (phase 3, quality). A record
-- that executed work or delivered material does not conform to the drawings,
-- specification or an agreed standard. Raised (often off a failed inspection),
-- assigned to a responsible party, given a disposition (rework · repair · use as
-- is · scrap · reject) with a corrective & preventive action, then VERIFIED and
-- closed. Verification is maker-checker — the verifier may not be the person who
-- raised the NCR, and needs `ncr:verify`. Photo evidence is a verified
-- media_asset; an NCR may reference the inspection that spawned it. Tenant-scoped
-- forced RLS; the API enforces membership / permissions / the state machine.
-- ============================================================================

create table ncrs (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references organizations(id) on delete cascade,
  project_id         uuid not null references projects(id) on delete cascade,
  number             text not null,                  -- NCR-NNN per project
  title              text not null,
  description        text not null,                  -- the nonconformity
  severity           text not null default 'major'
                     check (severity in ('minor','major','critical')),
  source             text not null default 'observation'
                     check (source in ('inspection','survey','audit','observation','other')),
  inspection_id      uuid references inspections(id) on delete set null,
  media_asset_id     uuid references media_assets(id) on delete set null,
  raised_by          uuid references app_users(id),
  assignee_id        uuid references app_users(id),   -- responsible party
  root_cause         text,
  disposition        text check (disposition in ('rework','repair','use_as_is','scrap','reject')),
  corrective_action  text,
  preventive_action  text,
  due_date           date,
  status             text not null default 'open'
                     check (status in ('open','in_progress','resolved','verified','closed')),
  resolved_by        uuid references app_users(id),
  resolved_at        timestamptz,
  verified_by        uuid references app_users(id),
  verified_at        timestamptz,
  closed_by          uuid references app_users(id),
  closed_at          timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            int not null default 1,
  unique (project_id, number),
  -- a disposition must accompany anything past in_progress
  constraint ncr_disposition_when_resolved
    check (status in ('open','in_progress') or disposition is not null)
);
create index idx_ncr_project on ncrs(org_id, project_id, status, created_at desc);
create index idx_ncr_assignee on ncrs(assignee_id, status);

create trigger trg_ncr_updated before update on ncrs
  for each row execute function set_updated_at();

alter table ncrs enable row level security;
alter table ncrs force row level security;
create policy ncr_sel on ncrs for select using (org_id = current_org_id());
create policy ncr_ins on ncrs for insert with check (org_id = current_org_id());
create policy ncr_upd on ncrs for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy ncr_del on ncrs for delete using (org_id = current_org_id());
grant select, insert, update, delete on ncrs to buildcraft_runtime;
