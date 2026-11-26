-- ============================================================================
-- Tenant isolation regression test (spec §15.2, §15.17).
--
-- IMPORTANT: run this while CONNECTED AS the restricted runtime role
-- (buildcraft_runtime), exactly how the API connects, so RLS is in force:
--   PGPASSWORD=... psql -v ON_ERROR_STOP=1 -U buildcraft_runtime -d postgres \
--     -f tests/db/tenant_isolation.sql
--
-- (We connect as the role rather than SET ROLE — the supabase/postgres image's
-- role-management hooks make SET ROLE/GRANT unsuitable in tests.)
-- Any failure raises an exception => non-zero psql exit with ON_ERROR_STOP=1.
-- ============================================================================
\set ON_ERROR_STOP on

do $$ begin
  if current_user <> 'buildcraft_runtime' then
    raise exception 'Run this test AS buildcraft_runtime (current_user=%).', current_user;
  end if;
end $$;

-- --- Acme context --------------------------------------------------------
select set_config('app.current_org','11111111-1111-1111-1111-111111111111', false);
select set_config('app.current_user','aaaaaaa1-0000-0000-0000-000000000001', false);

do $$
declare n int;
begin
  select count(*) into n from projects;
  if n <> 1 then raise exception 'EXPECTED 1 Acme project, got %', n; end if;

  select count(*) into n from tasks;
  if n <> 1 then raise exception 'EXPECTED 1 Acme task, got %', n; end if;

  -- IDOR: direct reference to a Globex row must return nothing.
  select count(*) into n from tasks
    where project_id = 'bbbb0003-0000-0000-0000-000000000001';
  if n <> 0 then raise exception 'LEAK: Acme saw % Globex task(s) by id', n; end if;

  -- Cross-tenant write must be rejected by WITH CHECK / RLS.
  begin
    insert into tasks (org_id, project_id, title)
      values ('22222222-2222-2222-2222-222222222222',
              'bbbb0003-0000-0000-0000-000000000001','evil');
    raise exception 'LEAK: cross-tenant insert succeeded';
  exception when insufficient_privilege or check_violation then
    null; -- expected
  end;
end $$;

-- --- Globex context ------------------------------------------------------
select set_config('app.current_org','22222222-2222-2222-2222-222222222222', false);
select set_config('app.current_user','bbbbbbb2-0000-0000-0000-000000000001', false);

do $$
declare n int;
begin
  select count(*) into n from projects;
  if n <> 1 then raise exception 'EXPECTED 1 Globex project, got %', n; end if;

  select count(*) into n from tasks
    where project_id = 'aaaa0003-0000-0000-0000-000000000001';
  if n <> 0 then raise exception 'LEAK: Globex saw Acme task(s) by id'; end if;
end $$;

-- --- Missing org context denies (spec §15.2) -----------------------------
select set_config('app.current_org','', false);
do $$
declare n int;
begin
  select count(*) into n from projects;
  if n <> 0 then raise exception 'LEAK: missing org context returned % rows', n; end if;
end $$;

\echo 'PASS: tenant_isolation.sql'
