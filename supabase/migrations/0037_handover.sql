-- ============================================================================
-- BuildCraft 0037 — project handover packages (phase 7).
-- At project close the team assembles a handover / O&M package for the client:
-- the commissioned assets (with their warranties & defect-liability windows from
-- 0035), key documents (drawings, submittals) and notes. The package is DRAFTED,
-- ISSUED to the client, then ACCEPTED or REJECTED by the client — a maker-checker
-- sign-off: whoever issued the package cannot also accept it. Items are frozen
-- once the package is issued. Tenant-scoped forced RLS; the API enforces
-- permissions, the state machine and the maker-checker rule.
-- ============================================================================

create table handover_packages (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  project_id       uuid not null references projects(id) on delete cascade,
  code             text not null,                 -- HO-NNN per org
  title            text not null,
  description      text,
  status           text not null default 'draft'
                   check (status in ('draft','issued','accepted','rejected')),
  issued_at        timestamptz,
  issued_by        uuid references app_users(id),
  accepted_at      timestamptz,
  accepted_by      uuid references app_users(id),
  rejection_reason text,
  created_by       uuid references app_users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          int not null default 1,
  unique (org_id, code),
  -- A rejected package must say why.
  constraint handover_reason_when_rejected
    check (status <> 'rejected' or rejection_reason is not null),
  -- Maker-checker: whoever issued the package cannot also accept it.
  constraint handover_accept_is_second_person
    check (accepted_by is null or issued_by is null or accepted_by <> issued_by)
);
create index idx_handover_org on handover_packages(org_id, status);
create index idx_handover_project on handover_packages(project_id);

create trigger trg_handover_updated before update on handover_packages
  for each row execute function set_updated_at();

create table handover_items (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  package_id   uuid not null references handover_packages(id) on delete cascade,
  item_type    text not null
               check (item_type in ('asset','drawing','submittal','document','note')),
  ref_id       uuid,                              -- the referenced row (null for a free-text note)
  title        text not null,
  notes        text,
  created_at   timestamptz not null default now(),
  -- The same referenced item is not added twice (NULLs — notes — never collide).
  unique (package_id, item_type, ref_id)
);
create index idx_handover_items_pkg on handover_items(package_id);

do $$
declare t text;
  tbls text[] := array['handover_packages','handover_items'];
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
