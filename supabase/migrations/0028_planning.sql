-- ============================================================================
-- BuildCraft 0028 — resource / Gantt planning (phase 5, slice 12). The project
-- schedule: a WBS of activities, the dependency network between them, and the
-- resources assigned to each. The critical path, early/late dates and float are
-- COMPUTED on read by the CPM engine (common/planning/cpm.ts) from durations +
-- dependencies, so they never go stale in storage; only the inputs, progress,
-- actuals and an optional captured baseline are persisted.
--
--   • schedule_activities   — the Gantt rows (WBS hierarchy, duration, %, dates)
--   • activity_dependencies — FS/SS/FF/SF links with lag (the CPM network)
--   • activity_resources    — labour/equipment/material/subcontractor + cost
--
-- Durations and lags are whole days (int); money/units are numeric. All three
-- tables are tenant-scoped with forced RLS.
-- ============================================================================

create table schedule_activities (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  project_id       uuid not null references projects(id) on delete cascade,
  parent_id        uuid references schedule_activities(id) on delete cascade, -- WBS / summary task
  wbs_code         text,
  name             text not null,
  duration_days    int  not null default 1 check (duration_days >= 0),
  is_milestone     boolean not null default false,
  percent_complete numeric(5,2) not null default 0 check (percent_complete >= 0 and percent_complete <= 100),
  status           text not null default 'not_started'
                   check (status in ('not_started','in_progress','completed')),
  actual_start     date,
  actual_finish    date,
  baseline_start   date,
  baseline_finish  date,
  sort_order       int not null default 0,
  created_by       uuid references app_users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          int not null default 1,
  constraint act_milestone_zero_duration check (is_milestone = false or duration_days = 0),
  constraint act_actual_window check (actual_finish is null or actual_start is null or actual_finish >= actual_start),
  constraint act_baseline_window check (baseline_finish is null or baseline_start is null or baseline_finish >= baseline_start)
);
create index idx_act_project on schedule_activities(org_id, project_id, sort_order);
create index idx_act_parent on schedule_activities(parent_id);

create trigger trg_act_updated before update on schedule_activities
  for each row execute function set_updated_at();

alter table schedule_activities enable row level security;
alter table schedule_activities force row level security;
create policy schedule_activities_sel on schedule_activities for select using (org_id = current_org_id());
create policy schedule_activities_ins on schedule_activities for insert with check (org_id = current_org_id());
create policy schedule_activities_upd on schedule_activities for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy schedule_activities_del on schedule_activities for delete using (org_id = current_org_id());
grant select, insert, update, delete on schedule_activities to buildcraft_runtime;

-- --- Dependency network (the CPM edges) -------------------------------------
create table activity_dependencies (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  project_id     uuid not null references projects(id) on delete cascade,
  predecessor_id uuid not null references schedule_activities(id) on delete cascade,
  successor_id   uuid not null references schedule_activities(id) on delete cascade,
  dep_type       text not null default 'FS' check (dep_type in ('FS','SS','FF','SF')),
  lag_days       int  not null default 0,
  created_at     timestamptz not null default now(),
  unique (predecessor_id, successor_id),
  constraint dep_not_self check (predecessor_id <> successor_id)
);
create index idx_dep_project on activity_dependencies(org_id, project_id);
create index idx_dep_pred on activity_dependencies(predecessor_id);
create index idx_dep_succ on activity_dependencies(successor_id);

alter table activity_dependencies enable row level security;
alter table activity_dependencies force row level security;
create policy activity_dependencies_sel on activity_dependencies for select using (org_id = current_org_id());
create policy activity_dependencies_ins on activity_dependencies for insert with check (org_id = current_org_id());
create policy activity_dependencies_upd on activity_dependencies for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy activity_dependencies_del on activity_dependencies for delete using (org_id = current_org_id());
grant select, insert, update, delete on activity_dependencies to buildcraft_runtime;

-- --- Resource assignments ---------------------------------------------------
create table activity_resources (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  activity_id   uuid not null references schedule_activities(id) on delete cascade,
  resource_type text not null check (resource_type in ('labor','equipment','material','subcontractor')),
  name          text not null,
  user_id       uuid references app_users(id),   -- an assigned person, if any
  vendor_id     uuid references vendors(id),      -- a supplier/subcontractor, if any
  units         numeric(12,3) not null default 1 check (units >= 0),
  rate          numeric(18,4) not null default 0 check (rate >= 0),   -- cost per unit per day
  planned_cost  numeric(18,4) not null default 0 check (planned_cost >= 0), -- units × rate × duration
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1
);
create index idx_ares_activity on activity_resources(activity_id);
create index idx_ares_project on activity_resources(org_id, project_id);

create trigger trg_ares_updated before update on activity_resources
  for each row execute function set_updated_at();

alter table activity_resources enable row level security;
alter table activity_resources force row level security;
create policy activity_resources_sel on activity_resources for select using (org_id = current_org_id());
create policy activity_resources_ins on activity_resources for insert with check (org_id = current_org_id());
create policy activity_resources_upd on activity_resources for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy activity_resources_del on activity_resources for delete using (org_id = current_org_id());
grant select, insert, update, delete on activity_resources to buildcraft_runtime;
