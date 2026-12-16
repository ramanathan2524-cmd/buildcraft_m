-- ============================================================================
-- BuildCraft 0077 — account purge & subscription auto-renew (phase 8).
--
-- Completes the offboarding lifecycle opened by 0075. A closed account is
-- reversible during its grace window; once the window lapses it becomes
-- eligible for an irreversible PURGE that erases the tenant. Because 52 tables
-- cascade from `organizations` (and org-less grandchildren such as
-- approval_steps / membership_roles exist only under their parents), the one
-- correct, order-safe way to erase a tenant is to delete its organizations row
-- and let ON DELETE CASCADE walk the whole graph.
--
-- The restricted runtime role deliberately has no DELETE on organizations, so
-- the purge is a SECURITY DEFINER function that (a) re-checks the precondition
-- — a *pending* closure whose grace has lapsed — so it can never erase a live
-- tenant, and (b) writes a durable tombstone to `org_purge_log` (a platform
-- table with no FK to the org, so it survives the cascade) before deleting.
--
-- A second SECURITY DEFINER function lists purge-eligible orgs for the platform
-- sweep. This is a cross-tenant operation and therefore lives outside the
-- per-org scheduled-jobs runner (whose own bookkeeping assumes the tenant still
-- exists after a job). Subscription auto-renew, by contrast, keeps the tenant
-- intact, so it is added here as a per-org scheduled-jobs kind.
-- ============================================================================

-- ── Platform tombstone (survives the tenant it records) ─────────────────────
create table org_purge_log (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,            -- plain uuid: no FK, so it outlives the org
  org_name       text,
  requested_at   timestamptz,              -- when closure was requested
  purged_at      timestamptz not null default now(),
  row_counts     jsonb not null default '{}'::jsonb
);
create index idx_org_purge_log_purged on org_purge_log(purged_at desc);
-- Platform-only audit: RLS on with no policy and no runtime grant means the
-- restricted role cannot read or write it directly — only the SECURITY DEFINER
-- purge function (running as the owner) writes rows.
alter table org_purge_log enable row level security;
alter table org_purge_log force row level security;

-- ── List orgs whose closure grace has lapsed (cross-tenant; bypasses RLS) ────
create or replace function list_purgeable_orgs()
  returns table(org_id uuid, org_name text, requested_at timestamptz, scheduled_purge_at timestamptz)
  language sql
  security definer
  set search_path = public
  as $$
    select c.org_id, o.name, c.requested_at, c.scheduled_purge_at
      from org_closures c
      join organizations o on o.id = c.org_id
     where c.status = 'pending'
       and c.scheduled_purge_at <= now()
     order by c.scheduled_purge_at
  $$;
revoke all on function list_purgeable_orgs() from public;
grant execute on function list_purgeable_orgs() to buildcraft_runtime;

-- ── Purge one tenant (irreversible) — precondition-guarded, tombstoned ───────
create or replace function purge_closed_org(target uuid)
  returns table(purged boolean, org_name text, row_counts jsonb)
  language plpgsql
  security definer
  set search_path = public
  as $$
  declare
    v_closure  org_closures%rowtype;
    v_name     text;
    v_counts   jsonb;
  begin
    select * into v_closure from org_closures where org_id = target;

    -- Only a pending closure whose grace has lapsed may be purged. Anything else
    -- (no closure, already reopened/canceled, already purged, or still in grace)
    -- is a safe no-op — the function can never erase a live or protected tenant.
    if v_closure.org_id is null
       or v_closure.status <> 'pending'
       or v_closure.scheduled_purge_at > now() then
      return query select false, null::text, '{}'::jsonb;
      return;
    end if;

    select name into v_name from organizations where id = target;

    -- A small evidence snapshot for the tombstone (counts, not content).
    v_counts := jsonb_build_object(
      'projects',             (select count(*) from projects where org_id = target),
      'media_assets',         (select count(*) from media_assets where org_id = target),
      'subscription_invoices',(select count(*) from subscription_invoices where org_id = target)
    );

    insert into org_purge_log (org_id, org_name, requested_at, row_counts)
      values (target, v_name, v_closure.requested_at, v_counts);

    -- Erase the tenant: ON DELETE CASCADE from organizations walks the full
    -- graph in dependency order, including org-less grandchildren.
    delete from organizations where id = target;

    return query select true, v_name, v_counts;
  end;
  $$;
revoke all on function purge_closed_org(uuid) from public;
grant execute on function purge_closed_org(uuid) to buildcraft_runtime;

-- ── Sixth scheduled-jobs kind: per-org subscription auto-renew ───────────────
-- renew() advances the billing period and issues an invoice while keeping the
-- tenant intact, so it fits the per-org runner cleanly.
alter table scheduled_jobs drop constraint scheduled_jobs_kind_check;
alter table scheduled_jobs add constraint scheduled_jobs_kind_check
  check (kind in ('ppm_run', 'portfolio_alerts', 'webhook_dispatch', 'retention_sweep',
                  'report_snapshot', 'subscription_billing'));
