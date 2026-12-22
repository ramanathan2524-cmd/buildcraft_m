-- Regression: the public Supabase roles must hold no privileges on application
-- objects in `public`. Run as the ADMIN role after all migrations.
-- Extension-owned objects (PostGIS) are excluded: they are not ours to alter.
do $$
declare bad text;
begin
  select string_agg(format('%s on %s', a.rolname, c.relname), ', ') into bad
    from pg_class c cross join pg_roles a
   where a.rolname in ('anon', 'authenticated')
     and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and has_table_privilege(a.oid, c.oid, 'select,insert,update,delete,truncate')
     and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass
                      and d.objid = c.oid and d.deptype = 'e');
  if bad is not null then raise exception 'FAIL: public roles can reach tables: %', bad; end if;

  select string_agg(format('%s on %s', a.rolname, p.oid::regprocedure), ', ') into bad
    from pg_proc p cross join pg_roles a
   where a.rolname in ('anon', 'authenticated')
     and p.pronamespace = 'public'::regnamespace and p.prosecdef
     and has_function_privilege(a.oid, p.oid, 'execute')
     and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass
                      and d.objid = p.oid and d.deptype = 'e');
  if bad is not null then raise exception 'FAIL: public roles can run SECURITY DEFINER functions: %', bad; end if;

  select string_agg(c.relname, ', ') into bad
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity
     and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass
                      and d.objid = c.oid and d.deptype = 'e');
  if bad is not null then raise exception 'FAIL: tables without row level security: %', bad; end if;
  raise notice 'PASS: public Data API roles are locked out';
end $$;
