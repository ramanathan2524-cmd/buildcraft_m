-- Phase 2 (richer sub-features): task collaboration comments.
-- A lightweight discussion thread hung off a task. Authored by anyone who can
-- read the task (task:read) — field workers included — since commenting is
-- collaboration, not a mutation of the task itself. Authorship is recorded via
-- created_by for accountability. Org-scoped force RLS, mirroring
-- task_checklist_items.

create table task_comments (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  task_id     uuid not null references tasks(id) on delete cascade,
  body        text not null,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now(),
  edited_at   timestamptz
);
create index idx_task_comments_task on task_comments(task_id, created_at);

alter table task_comments enable row level security;
alter table task_comments force row level security;
create policy tc_tenant_sel on task_comments for select using (org_id = current_org_id());
create policy tc_tenant_ins on task_comments for insert with check (org_id = current_org_id());
create policy tc_tenant_upd on task_comments for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy tc_tenant_del on task_comments for delete using (org_id = current_org_id());

grant select, insert, update, delete on task_comments to buildcraft_runtime;
