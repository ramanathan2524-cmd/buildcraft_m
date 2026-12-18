-- ============================================================================
-- BuildCraft 0078 — self-service organization provisioning (phase 8).
--
-- Until now organizations existed only from the seed; there was no in-app way to
-- create a tenant. This adds the signup front door: an authenticated user with
-- no org creates one, becomes its OrganizationOwner, and the org is provisioned
-- with a subscription in a single atomic step.
--
-- The restricted runtime role cannot INSERT a brand-new organizations row (no
-- RLS insert policy, by design — there is no tenant context yet). So creation is
-- a SECURITY DEFINER function that performs the whole bootstrap — user row, org,
-- owner membership, the OrganizationOwner system role, and a default
-- subscription — with the owner's privileges, and is the only way the runtime
-- role can mint a tenant. It is idempotent on the user row and the subscription.
-- ============================================================================

create or replace function provision_organization(
  p_user_id uuid,
  p_email   text,
  p_name    text,
  p_slug    text,
  p_plan    text default 'free'
) returns uuid
  language plpgsql
  security definer
  set search_path = public
  as $$
  declare
    v_org        uuid;
    v_membership uuid;
    v_role       uuid;
    v_seats      int;
  begin
    if p_name is null or length(btrim(p_name)) < 2 then
      raise exception 'organization name too short' using errcode = '22023';
    end if;
    if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,59}$' then
      raise exception 'invalid organization slug' using errcode = '22023';
    end if;
    if not exists (select 1 from plans where code = p_plan and is_active) then
      raise exception 'unknown plan %', p_plan using errcode = '23503';
    end if;

    -- Ensure the signed-in user has an app_users row.
    insert into app_users (id, email)
      values (p_user_id, p_email)
      on conflict (id) do update set email = coalesce(app_users.email, excluded.email);

    -- Create the tenant (slug uniqueness enforced by the table; 23505 on clash).
    insert into organizations (name, slug) values (btrim(p_name), p_slug) returning id into v_org;

    -- Owner membership.
    insert into memberships (org_id, user_id, primary_role, status)
      values (v_org, p_user_id, 'OrganizationOwner', 'active')
      returning id into v_membership;

    -- Link the OrganizationOwner system role (org-less system role).
    select id into v_role from roles where key = 'OrganizationOwner' and org_id is null limit 1;
    if v_role is not null then
      insert into membership_roles (membership_id, role_id)
        values (v_membership, v_role) on conflict do nothing;
    end if;

    -- Provision a subscription on the chosen plan: active, seats = plan max
    -- (unlimited plans keep the default; entitlements treat their seat limit as
    -- unlimited regardless), one-month billing period.
    select coalesce(max_seats, 1) into v_seats from plans where code = p_plan;
    insert into subscriptions (org_id, plan_code, status, seats, current_period_start, current_period_end)
      values (v_org, p_plan, 'active', coalesce(v_seats, 1), now(), now() + interval '1 month')
      on conflict (org_id) do nothing;

    return v_org;
  end;
  $$;

revoke all on function provision_organization(uuid, text, text, text, text) from public;
grant execute on function provision_organization(uuid, text, text, text, text) to buildcraft_runtime;
