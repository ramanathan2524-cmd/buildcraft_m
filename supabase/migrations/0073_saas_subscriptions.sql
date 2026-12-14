-- ============================================================================
-- BuildCraft 0073 — commercial SaaS subscriptions (phase 8).
--
-- Turns the platform into a product that can be sold: a catalog of plans
-- (platform-level reference data, org_id-less, readable by everyone), one
-- subscription per organization carrying a lifecycle status (trialing → active,
-- past_due, suspended, canceled), a purchased seat count, trial/renewal periods,
-- and an append-only audit of every lifecycle transition.
--
-- Entitlements (seat / project / storage limits and the enabled feature set) are
-- derived from the plan in application code (billing.util), so the policy lives
-- in one tested place; this migration only persists the catalog, the per-org
-- subscription, and the event trail. Tenant tables are force-RLS org-scoped; the
-- plans catalog is global read-only to the runtime role. The API enforces the
-- subscription:read / subscription:manage permissions.
-- ============================================================================

-- --- Plan catalog (platform reference data; org_id-less) --------------------
-- A NULL limit means "unlimited". `features` is the set of feature flags the
-- plan unlocks (gated in app code / the FeatureGuard). Prices are in minor
-- units (paise/cents); NULL price = "contact us" (enterprise).
create table plans (
  code               text primary key,
  name               text not null,
  max_seats          int,
  max_projects       int,
  storage_gb         int,
  features           text[] not null default '{}',
  monthly_price_cents int,
  is_active          boolean not null default true,
  sort_order         int not null default 0,
  created_at         timestamptz not null default now()
);

insert into plans (code, name, max_seats, max_projects, storage_gb, features, monthly_price_cents, is_active, sort_order) values
  ('free',       'Free',           3,    1,    1,    '{}',                                                                 0,     true, 10),
  ('starter',    'Starter',        10,   5,    10,   '{analytics}',                                                        490000, true, 20),
  ('pro',        'Pro',            50,   25,   100,  '{analytics,api_access,webhooks,custom_branding}',                    1990000,true, 30),
  ('enterprise', 'Enterprise',     null, null, null, '{analytics,api_access,webhooks,custom_branding,sso,ai}',             null,   true, 40)
on conflict (code) do nothing;

-- Plans are global read-only reference data. Enable RLS and grant SELECT only to
-- the runtime role, with a permissive read policy (no tenant scoping). Writes
-- are a platform/migration concern, never the tenant runtime role.
alter table plans enable row level security;
alter table plans force row level security;
create policy plans_read on plans for select using (true);
grant select on plans to buildcraft_runtime;

-- --- Per-org subscription ---------------------------------------------------
create table subscriptions (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null unique references organizations(id) on delete cascade,
  plan_code            text not null references plans(code),
  status               text not null default 'trialing'
                         check (status in ('trialing','active','past_due','suspended','canceled')),
  seats                int not null default 1 check (seats >= 0),
  trial_ends_at        timestamptz,
  current_period_start timestamptz not null default now(),
  current_period_end   timestamptz,
  canceled_at          timestamptz,
  suspended_at         timestamptz,
  suspension_reason    text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index idx_subscriptions_org on subscriptions(org_id);
create trigger trg_subscriptions_updated before update on subscriptions
  for each row execute function set_updated_at();

alter table subscriptions enable row level security;
alter table subscriptions force row level security;
create policy subscriptions_sel on subscriptions for select using (org_id = current_org_id());
create policy subscriptions_ins on subscriptions for insert with check (org_id = current_org_id());
create policy subscriptions_upd on subscriptions for update using (org_id = current_org_id()) with check (org_id = current_org_id());
grant select, insert, update on subscriptions to buildcraft_runtime;

-- --- Append-only lifecycle audit --------------------------------------------
create table subscription_events (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  subscription_id uuid not null references subscriptions(id) on delete cascade,
  event           text not null
                    check (event in ('created','trial_started','activated','plan_changed',
                                     'seats_changed','renewed','past_due','suspended','resumed','canceled')),
  from_status     text,
  to_status       text,
  detail          jsonb not null default '{}',
  actor_id        uuid references app_users(id),
  created_at      timestamptz not null default now()
);
create index idx_subscription_events_recent on subscription_events(org_id, created_at desc);

alter table subscription_events enable row level security;
alter table subscription_events force row level security;
create policy subscription_events_sel on subscription_events for select using (org_id = current_org_id());
create policy subscription_events_ins on subscription_events for insert with check (org_id = current_org_id());
grant select, insert on subscription_events to buildcraft_runtime;
