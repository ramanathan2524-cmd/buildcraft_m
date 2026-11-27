-- ============================================================================
-- BuildCraft 0006 — task checklist items (tasks table itself is in 0001_core).
-- Tenant-scoped RLS; the API enforces project membership / permissions.
-- ============================================================================

create table task_checklist_items (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  task_id     uuid not null references tasks(id) on delete cascade,
  text        text not null,
  done        boolean not null default false,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now()
);
create index idx_checklist_task on task_checklist_items(task_id);

alter table task_checklist_items enable row level security;
alter table task_checklist_items force row level security;
create policy tci_tenant_sel on task_checklist_items for select using (org_id = current_org_id());
create policy tci_tenant_ins on task_checklist_items for insert with check (org_id = current_org_id());
create policy tci_tenant_upd on task_checklist_items for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy tci_tenant_del on task_checklist_items for delete using (org_id = current_org_id());

grant select, insert, update, delete on task_checklist_items to buildcraft_runtime;
