-- ============================================================================
-- Effective-permission regression test. Mirrors PermissionsService's SQL against
-- the real schema + seed, as the restricted runtime role (RLS in force).
-- Run CONNECTED AS buildcraft_runtime (see tenant_isolation.sql header).
-- Verifies deny-by-default and role scoping (spec §8, §15.5, §15.6).
-- ============================================================================
\set ON_ERROR_STOP on

do $$ begin
  if current_user <> 'buildcraft_runtime' then
    raise exception 'Run this test AS buildcraft_runtime (current_user=%).', current_user;
  end if;
end $$;

-- helper: does (current org, $1 user) have permission $2 ?
create or replace function pg_temp.eff_has(p_user uuid, p_perm text) returns boolean
language sql stable as $$
  select exists (
    select 1
      from memberships m
      join membership_roles mr on mr.membership_id = m.id
      join role_permissions rp on rp.role_id = mr.role_id
      join permissions p on p.id = rp.permission_id
     where m.org_id = current_org_id() and m.user_id = p_user
       and m.status = 'active' and p.key = p_perm
    union
    select 1 from access_grants ag
     where ag.org_id = current_org_id() and ag.user_id = p_user
       and ag.permission_key = p_perm
       and (ag.expires_at is null or ag.expires_at > now())
  );
$$;

select set_config('app.current_org','11111111-1111-1111-1111-111111111111', false);

do $$
declare owner uuid := 'aaaaaaa1-0000-0000-0000-000000000001';
        eng   uuid := 'aaaaaaa1-0000-0000-0000-000000000002';
begin
  -- Owner has broad permissions.
  if not pg_temp.eff_has(owner,'project:create') then raise exception 'owner missing project:create'; end if;
  if not pg_temp.eff_has(owner,'payment:approve') then raise exception 'owner missing payment:approve'; end if;

  -- Site engineer: read yes; create/approve NO (§15.5 — no manager privileges).
  if not pg_temp.eff_has(eng,'project:read') then raise exception 'engineer missing project:read'; end if;
  if pg_temp.eff_has(eng,'project:create') then raise exception 'LEAK: engineer has project:create'; end if;
  if pg_temp.eff_has(eng,'payment:approve') then raise exception 'LEAK: engineer has payment:approve'; end if;
  if not pg_temp.eff_has(eng,'safety:create') then raise exception 'engineer missing safety:create (§15.8)'; end if;
end $$;

\echo 'PASS: permissions.sql'
