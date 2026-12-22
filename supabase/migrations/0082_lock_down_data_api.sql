-- ============================================================================
-- BuildCraft 0082 — lock the public Supabase Data API roles out of the database
--
-- Supabase grants `anon` and `authenticated` ALL privileges on every table,
-- sequence and function created in `public`. The anon key ships in the web and
-- mobile apps, so anyone can reach whatever those roles can reach. The earlier
-- `revoke ... from public` statements do NOT undo those grants (they are made to
-- the roles directly), which left SECURITY DEFINER functions such as
-- purge_closed_org() callable through /rest/v1/rpc.
--
-- The apps use Supabase only for Auth and Storage; all table access goes through
-- the API as buildcraft_runtime. So these roles need nothing in `public`.
--
-- Idempotent, deletes no data, and safe to paste into the Supabase SQL Editor.
-- ============================================================================

do $$
declare
  r record;
  api_role text;
begin
  -- 1. Row-level security on any application table that is missing it.
  for r in
    select c.oid::regclass as obj
      from pg_class c
     where c.relnamespace = 'public'::regnamespace
       and c.relkind in ('r', 'p')
       and not c.relrowsecurity
       and not exists (select 1 from pg_depend d
                        where d.classid = 'pg_class'::regclass
                          and d.objid = c.oid and d.deptype = 'e')
  loop
    raise notice 'enabling row level security on %', r.obj;
    execute format('alter table %s enable row level security', r.obj);
  end loop;

  foreach api_role in array array['anon', 'authenticated'] loop
    -- Plain Postgres (no Supabase) does not have these roles.
    continue when not exists (select 1 from pg_roles where rolname = api_role);

    -- 2. Existing tables, views and sequences. Extension-owned objects are
    --    skipped: on Supabase they belong to supabase_admin, not to us.
    for r in
      select c.oid::regclass as obj,
             case when c.relkind = 'S' then 'sequence' else 'table' end as kind
        from pg_class c
       where c.relnamespace = 'public'::regnamespace
         and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
         and not exists (select 1 from pg_depend d
                          where d.classid = 'pg_class'::regclass
                            and d.objid = c.oid and d.deptype = 'e')
    loop
      execute format('revoke all on %s %s from %I', r.kind, r.obj, api_role);
    end loop;

    -- 3. Existing functions.
    for r in
      select p.oid::regprocedure as obj
        from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and not exists (select 1 from pg_depend d
                          where d.classid = 'pg_proc'::regclass
                            and d.objid = p.oid and d.deptype = 'e')
    loop
      execute format('revoke all on routine %s from %I', r.obj, api_role);
    end loop;

    -- 4. Anything created later by this role.
    execute format('alter default privileges in schema public revoke all on tables from %I', api_role);
    execute format('alter default privileges in schema public revoke all on sequences from %I', api_role);
    execute format('alter default privileges in schema public revoke all on functions from %I', api_role);
  end loop;
end $$;
