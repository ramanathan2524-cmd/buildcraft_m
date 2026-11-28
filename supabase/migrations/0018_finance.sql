-- ============================================================================
-- BuildCraft 0018 — finance (phase 5, slice 1): cost codes, project budget lines,
-- and expenses. Money is numeric(18,4) (decimal-safe, never float). Approved
-- expenses are immutable — corrections go through a reversal entry, not an UPDATE.
-- Maker-checker (approver ≠ creator) and no self-approval are enforced in the API.
-- Tenant-scoped forced RLS.
-- ============================================================================

create table cost_codes (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  code        text not null,
  name        text not null,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now(),
  unique (org_id, code)
);
create index idx_costcode_org on cost_codes(org_id);

create table budget_lines (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  cost_code_id  uuid not null references cost_codes(id) on delete cascade,
  amount        numeric(18,4) not null default 0,
  updated_at    timestamptz not null default now(),
  unique (project_id, cost_code_id)
);
create index idx_budget_project on budget_lines(project_id);

create table expenses (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  cost_code_id  uuid references cost_codes(id) on delete set null,
  number        text not null,
  description   text not null,
  amount        numeric(18,4) not null,
  status        text not null default 'draft'
                check (status in ('draft','submitted','approved','rejected')),
  reverses_id   uuid references expenses(id) on delete set null,
  incurred_on   date,
  created_by    uuid references app_users(id),
  approved_by   uuid references app_users(id),
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (project_id, number)
);
create index idx_expense_project on expenses(org_id, project_id, status);

create trigger trg_expense_updated before update on expenses
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['cost_codes','budget_lines','expenses'];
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
