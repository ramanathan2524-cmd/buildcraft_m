-- ============================================================================
-- BuildCraft 0039 — project-scoped read access for client users (phase 7).
-- Org-level RLS lets every active member see every project in the org. A builder
-- org serves several clients, so a Client must see ONLY the projects they are
-- enrolled on (project_members) — and the assets, defects and handover packages
-- under them. We mark such memberships `project_scoped` and add RESTRICTIVE
-- select policies (AND'd with the existing permissive org policy) that narrow a
-- scoped user to their projects. Non-scoped members (owner, engineer) are
-- unaffected because can_access_project() short-circuits to true for them.
-- ============================================================================

alter table memberships add column project_scoped boolean not null default false;

-- Is the current user a project-scoped member of the active org?
create or replace function current_user_is_project_scoped() returns boolean
  language sql stable as $$
    select exists (
      select 1 from memberships m
       where m.user_id = current_user_id()
         and m.org_id = current_org_id()
         and m.status = 'active'
         and m.project_scoped
    );
  $$;

-- May the current user see the given project? Full-access members: always.
-- Project-scoped members: only projects they are an active member of.
create or replace function can_access_project(pid uuid) returns boolean
  language sql stable as $$
    select (not current_user_is_project_scoped())
        or exists (
          select 1 from project_members pm
           where pm.user_id = current_user_id()
             and pm.org_id = current_org_id()
             and pm.project_id = pid
             and pm.status = 'active'
        );
  $$;

grant execute on function current_user_is_project_scoped() to buildcraft_runtime;
grant execute on function can_access_project(uuid) to buildcraft_runtime;

-- Restrictive SELECT policies: AND'd with the permissive org-scope policy, so a
-- project-scoped user sees only rows under projects they can access. Tables with
-- no direct project_id resolve it through their parent.
create policy projects_project_scope on projects
  as restrictive for select using (can_access_project(id));

create policy assets_project_scope on assets
  as restrictive for select using (can_access_project(project_id));

create policy asset_defects_project_scope on asset_defects
  as restrictive for select using (
    can_access_project((select a.project_id from assets a where a.id = asset_defects.asset_id))
  );

create policy handover_packages_project_scope on handover_packages
  as restrictive for select using (can_access_project(project_id));

create policy handover_items_project_scope on handover_items
  as restrictive for select using (
    can_access_project((select p.project_id from handover_packages p where p.id = handover_items.package_id))
  );
