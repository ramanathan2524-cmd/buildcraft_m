-- ============================================================================
-- BuildCraft — demo AUTH identities (sign-in enablement).
--
-- The main seed (seed.sql) creates app_users + memberships with FIXED UUIDs,
-- but Supabase Auth (GoTrue) has no login identities for them, so nobody can
-- actually sign in. This file inserts an `auth.users` + `auth.identities` row
-- for each seeded user, with the SAME fixed UUID (app_users.id == auth.users.id
-- is a hard invariant — the API trusts the JWT `sub` as the user id) and one
-- shared demo password.
--
--   • Idempotent — safe to re-run (re-asserts the password).
--   • Safely SKIPS when the GoTrue `auth` schema is absent (e.g. the plain
--     Postgres used by scripts/validate-db.sh for the RLS regression tests),
--     so it can be appended to the normal seed flow without breaking anything.
--   • FOR DEMO / LOCAL ONLY. Change DEMO_PASSWORD below (or override the psql
--     variable `demo_password`) and never load this against a real tenant DB.
--
-- Demo accounts (all share the one password):
--   owner@acme.test      — Acme organization owner (full access)
--   engineer@acme.test   — Acme site engineer
--   client@acme.test     — Acme client (project-scoped read)
--   worker@acme.test     — Acme field worker
--   owner@globex.test    — Globex owner (second tenant, for isolation demos)
-- ============================================================================

-- Resolve crypt()/gen_salt() whether pgcrypto lives in public (plain Postgres)
-- or extensions (hosted Supabase).
set search_path = public, extensions, auth;

do $$
declare
  -- Shared demo password. Change this one line to use a different one.
  demo_password text := 'demo123456';
  rec record;
begin
  if to_regclass('auth.users') is null then
    raise notice 'auth schema not present — skipping demo auth seed (RLS-only database)';
    return;
  end if;

  for rec in
    select * from (values
      ('aaaaaaa1-0000-0000-0000-000000000001'::uuid, 'owner@acme.test'),
      ('aaaaaaa1-0000-0000-0000-000000000002'::uuid, 'engineer@acme.test'),
      ('aaaaaaa1-0000-0000-0000-000000000003'::uuid, 'client@acme.test'),
      ('aaaaaaa1-0000-0000-0000-000000000005'::uuid, 'worker@acme.test'),
      ('bbbbbbb2-0000-0000-0000-000000000001'::uuid, 'owner@globex.test')
    ) as v(id, email)
  loop
    -- The identity row. Empty-string token columns (not NULL) avoid a known
    -- GoTrue "converting NULL to string is unsupported" sign-in error on some
    -- versions.
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data,
      confirmation_token, recovery_token, email_change_token_new, email_change
    ) values (
      '00000000-0000-0000-0000-000000000000', rec.id, 'authenticated', 'authenticated', rec.email,
      crypt(demo_password, gen_salt('bf')),
      now(), now(), now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
      '', '', '', ''
    )
    on conflict (id) do update set
      encrypted_password = excluded.encrypted_password,
      email_confirmed_at = coalesce(auth.users.email_confirmed_at, excluded.email_confirmed_at),
      updated_at = now();

    -- The email-provider link GoTrue looks up on sign-in. Guarded with
    -- NOT EXISTS (rather than ON CONFLICT) so it does not depend on a specific
    -- unique-constraint name, which has varied across GoTrue versions.
    if not exists (
      select 1 from auth.identities i where i.user_id = rec.id and i.provider = 'email'
    ) then
      insert into auth.identities (
        provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
      ) values (
        rec.id::text, rec.id,
        jsonb_build_object('sub', rec.id::text, 'email', rec.email, 'email_verified', true),
        'email', now(), now(), now()
      );
    end if;
  end loop;

  raise notice 'BuildCraft demo auth users seeded — password: %', demo_password;
end $$;

reset search_path;
