-- ============================================================================
-- BuildCraft 0079 — platform (cross-tenant) operational overview (phase 8).
--
-- Running the SaaS needs a view ACROSS tenants: how many orgs, on which plans,
-- in which lifecycle states, the purge queue, and recurring revenue. The
-- restricted runtime role is RLS-confined to one tenant, so these aggregates are
-- SECURITY DEFINER functions (bypass RLS, EXECUTE granted to the runtime role
-- only). They are reached through the platform-key-guarded /platform endpoints —
-- never tenant-scoped, never exposed to an ordinary org user.
-- ============================================================================

-- Headline counts + estimated MRR (sum of monthly fees for active, priced plans).
create or replace function platform_overview()
  returns table(
    total_orgs      bigint,
    active_subs     bigint,
    trialing_subs   bigint,
    past_due_subs   bigint,
    suspended_subs  bigint,
    canceled_subs   bigint,
    pending_purges  bigint,
    mrr_cents       bigint
  )
  language sql
  security definer
  set search_path = public
  as $$
    select
      (select count(*) from organizations),
      (select count(*) from subscriptions where status = 'active'),
      (select count(*) from subscriptions where status = 'trialing'),
      (select count(*) from subscriptions where status = 'past_due'),
      (select count(*) from subscriptions where status = 'suspended'),
      (select count(*) from subscriptions where status = 'canceled'),
      (select count(*) from org_closures where status = 'pending'),
      (select coalesce(sum(p.monthly_price_cents), 0)::bigint
         from subscriptions s
         join plans p on p.code = s.plan_code
        where s.status = 'active' and p.monthly_price_cents is not null)
  $$;
revoke all on function platform_overview() from public;
grant execute on function platform_overview() to buildcraft_runtime;

-- Per-org roster: subscription, lifecycle and closure state, newest first.
create or replace function platform_organizations(p_limit int default 200)
  returns table(
    org_id         uuid,
    name           text,
    slug           text,
    plan_code      text,
    status         text,
    seats          int,
    created_at     timestamptz,
    closure_status text
  )
  language sql
  security definer
  set search_path = public
  as $$
    select o.id, o.name, o.slug, s.plan_code, s.status, s.seats, o.created_at,
           coalesce(c.status, 'none')
      from organizations o
      left join subscriptions s on s.org_id = o.id
      left join org_closures  c on c.org_id = o.id
     order by o.created_at desc
     limit greatest(1, least(coalesce(p_limit, 200), 500))
  $$;
revoke all on function platform_organizations(int) from public;
grant execute on function platform_organizations(int) to buildcraft_runtime;
