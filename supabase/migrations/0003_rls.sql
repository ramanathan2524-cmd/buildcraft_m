-- ============================================================================
-- BuildCraft 0003 — Row-Level Security (defense in depth) + restricted runtime
-- role. Tenant context comes from current_org_id()/current_user_id(), which the
-- API sets per-transaction with SET LOCAL. Missing context => NULL => deny.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Restricted runtime role used by the API for ordinary requests.
-- NOT the owner, NOT service_role, NOT BYPASSRLS, NOT superuser.
-- Password is set out-of-band (never in migrations/source):
--   ALTER ROLE buildcraft_runtime WITH LOGIN PASSWORD '<from secret store>';
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'buildcraft_runtime') then
    create role buildcraft_runtime nologin noinherit nosuperuser
      nocreatedb nocreaterole nobypassrls;
  end if;
end $$;

grant usage on schema public to buildcraft_runtime;
-- Table-level grants; RLS still filters rows. No grants on audit_log UPDATE/DELETE.
grant select, insert, update, delete on all tables in schema public to buildcraft_runtime;
revoke update, delete on audit_log from buildcraft_runtime;   -- append-only
grant usage, select on all sequences in schema public to buildcraft_runtime;
grant execute on function current_org_id(), current_user_id() to buildcraft_runtime;
alter default privileges in schema public
  grant select, insert, update, delete on tables to buildcraft_runtime;

-- ----------------------------------------------------------------------------
-- Helper: enable + FORCE RLS (FORCE so even a table owner is subject to it).
-- ----------------------------------------------------------------------------
do $$
declare t text;
  tenant_tables text[] := array[
    'organizations','business_units','memberships','projects','project_members',
    'sites','blocks','floors','zones','work_packages','activities','tasks',
    'access_grants','notifications','sync_operations','outbox','jobs',
    'workflows','approval_requests','audit_log'
  ];
begin
  foreach t in array tenant_tables loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- organizations: a member of the org can see it.
-- ----------------------------------------------------------------------------
create policy org_select on organizations for select
  using (id = current_org_id());
-- Also let a user see the orgs they are an active member of, even before an
-- active org is selected (needed to list orgs for org-switching via withUser).
create policy org_member_select on organizations for select
  using (exists (
    select 1 from memberships m
     where m.org_id = organizations.id
       and m.user_id = current_user_id()
       and m.status = 'active'));
create policy org_mutate on organizations for update
  using (id = current_org_id()) with check (id = current_org_id());

-- Generic org-scoped tables: USING + WITH CHECK on org_id = current_org_id()
do $$
declare t text;
  org_scoped text[] := array[
    'business_units','memberships','projects','project_members','sites','blocks',
    'floors','zones','work_packages','activities','tasks','access_grants',
    'notifications','sync_operations','outbox','jobs','workflows','approval_requests'
  ];
begin
  foreach t in array org_scoped loop
    execute format(
      'create policy %1$s_tenant_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format(
      'create policy %1$s_tenant_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format(
      'create policy %1$s_tenant_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format(
      'create policy %1$s_tenant_del on %1$s for delete using (org_id = current_org_id())', t);
  end loop;
end $$;

-- memberships: a user may always read their OWN membership rows (any org) so
-- the API can resolve which orgs they belong to at auth time (bootstrap).
create policy memberships_self_sel on memberships for select
  using (user_id = current_user_id());

-- audit_log: append-only within tenant (select + insert only; no upd/del policy)
create policy audit_sel on audit_log for select using (org_id = current_org_id());
create policy audit_ins on audit_log for insert with check (org_id = current_org_id());

-- ----------------------------------------------------------------------------
-- Tables without a direct org_id — scope via relationships / ownership.
-- ----------------------------------------------------------------------------
-- app_users: self, or users sharing the active org.
alter table app_users enable row level security;
alter table app_users force row level security;
create policy users_sel on app_users for select using (
  id = current_user_id()
  or exists (select 1 from memberships m
             where m.user_id = app_users.id and m.org_id = current_org_id())
);
create policy users_self_upd on app_users for update
  using (id = current_user_id()) with check (id = current_user_id());

-- device_tokens: owner only.
alter table device_tokens enable row level security;
alter table device_tokens force row level security;
create policy devtok_all on device_tokens for all
  using (user_id = current_user_id()) with check (user_id = current_user_id());

-- roles: org roles of the active org + global system roles (org_id is null).
alter table roles enable row level security;
alter table roles force row level security;
create policy roles_sel on roles for select
  using (org_id = current_org_id() or org_id is null);
create policy roles_mut on roles for all
  using (org_id = current_org_id()) with check (org_id = current_org_id());

-- permissions: global read-only registry.
alter table permissions enable row level security;
alter table permissions force row level security;
create policy perms_sel on permissions for select using (true);

-- role_permissions: visible when the role is visible.
alter table role_permissions enable row level security;
alter table role_permissions force row level security;
create policy rp_sel on role_permissions for select using (
  exists (select 1 from roles r where r.id = role_permissions.role_id
          and (r.org_id = current_org_id() or r.org_id is null)));
create policy rp_mut on role_permissions for all using (
  exists (select 1 from roles r where r.id = role_permissions.role_id
          and r.org_id = current_org_id()))
  with check (
  exists (select 1 from roles r where r.id = role_permissions.role_id
          and r.org_id = current_org_id()));

-- membership_roles: visible when the membership is in the active org.
alter table membership_roles enable row level security;
alter table membership_roles force row level security;
create policy mr_all on membership_roles for all using (
  exists (select 1 from memberships m where m.id = membership_roles.membership_id
          and m.org_id = current_org_id()))
  with check (
  exists (select 1 from memberships m where m.id = membership_roles.membership_id
          and m.org_id = current_org_id()));

-- approval_steps / approval_events: visible when parent request is in-tenant.
alter table approval_steps enable row level security;
alter table approval_steps force row level security;
create policy astep_all on approval_steps for all using (
  exists (select 1 from approval_requests a where a.id = approval_steps.request_id
          and a.org_id = current_org_id()))
  with check (
  exists (select 1 from approval_requests a where a.id = approval_steps.request_id
          and a.org_id = current_org_id()));

alter table approval_events enable row level security;
alter table approval_events force row level security;
create policy aevt_sel on approval_events for select using (
  exists (select 1 from approval_requests a where a.id = approval_events.request_id
          and a.org_id = current_org_id()));
create policy aevt_ins on approval_events for insert with check (
  exists (select 1 from approval_requests a where a.id = approval_events.request_id
          and a.org_id = current_org_id()));
