-- ============================================================================
-- BuildCraft 0054 — time-off / leave requests (phase 7: HR ops).
-- Sits beside attendance (0005) and payroll (0052): org-defined leave types
-- with an annual quota, and per-worker requests that a manager approves.
--
-- A request spans an inclusive date range; its billable working-day count
-- (weekends excluded) is computed in the application and stored. It walks
-- pending → approved / rejected (decision recorded) and may be cancelled by the
-- requester. Approval is maker-checker: the decider may not be the requester
-- (DB check). Balances are derived (quota − approved working days per year).
-- Tenant-scoped forced RLS; the API enforces permissions.
-- ============================================================================

create table leave_types (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references organizations(id) on delete cascade,
  code               text not null,                 -- e.g. annual, sick, unpaid
  name               text not null,
  paid               boolean not null default true,
  annual_quota_days  numeric(5,1) not null default 0,  -- 0 = no quota (e.g. unpaid)
  active             boolean not null default true,
  created_by         uuid references app_users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            int not null default 1,
  unique (org_id, code),
  check (annual_quota_days >= 0)
);
create index idx_leave_types_org on leave_types(org_id, active);

create trigger trg_leave_types_updated before update on leave_types
  for each row execute function set_updated_at();

create table leave_requests (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  user_id       uuid not null references app_users(id) on delete cascade,
  leave_type_id uuid not null references leave_types(id) on delete restrict,
  start_date    date not null,
  end_date      date not null,
  working_days  numeric(5,1) not null,
  reason        text,
  status        text not null default 'pending'
                  check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by    uuid references app_users(id),
  decided_at    timestamptz,
  decision_note text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  check (end_date >= start_date),
  check (working_days > 0),
  constraint leave_decided_has_decider
    check (status not in ('approved', 'rejected') or decided_by is not null),
  constraint leave_approver_not_requester
    check (decided_by is null or decided_by <> user_id)
);
create index idx_leave_requests_user on leave_requests(org_id, user_id, start_date desc);
create index idx_leave_requests_status on leave_requests(org_id, status);

create trigger trg_leave_requests_updated before update on leave_requests
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['leave_types','leave_requests'];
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
