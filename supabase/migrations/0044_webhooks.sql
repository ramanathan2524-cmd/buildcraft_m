-- ============================================================================
-- BuildCraft 0044 — outbound webhooks (phase 7: webhooks · public APIs).
-- Lets a tenant subscribe external systems to its domain events. The
-- `audit_log` (written by every module) is the event stream: a dispatch run
-- fans new audit rows out to each enabled endpoint whose event filter matches,
-- creating one delivery per (endpoint, audit row), then POSTs each pending
-- delivery with an HMAC-SHA256 signature and retries failures with backoff.
--
-- The signing secret is RETAINED (not just hashed like a handover bearer token)
-- because the server must recompute the HMAC on every attempt; it is surfaced
-- to `webhook:manage` holders only on create/rotate, and tenant-scoped by
-- forced RLS. Delivery runs on the scheduled-jobs runner (kind webhook_dispatch)
-- or on demand via POST /webhooks/dispatch (webhook:deliver).
-- ============================================================================

-- A per-endpoint cursor over audit_log advances past rows already fanned out.
-- (created_at, id) is a stable total order; a fresh endpoint starts at now() so
-- registering an endpoint never replays historical events.
create table webhook_endpoints (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references organizations(id) on delete cascade,
  url                  text not null,
  description          text,
  secret               text not null,                 -- HMAC signing secret (whsec_…)
  event_types          text[] not null default '{}',  -- empty = every action
  enabled              boolean not null default true,
  disabled_reason      text,
  cursor_ts            timestamptz not null default now(),
  cursor_id            uuid,
  consecutive_failures int not null default 0,
  last_delivery_at     timestamptz,
  created_by           uuid references app_users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              int not null default 1,
  check (url ~* '^https?://')
);
create index idx_webhook_endpoints_org on webhook_endpoints(org_id);

create trigger trg_webhook_endpoints_updated before update on webhook_endpoints
  for each row execute function set_updated_at();

create table webhook_deliveries (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  endpoint_id      uuid not null references webhook_endpoints(id) on delete cascade,
  audit_id         uuid references audit_log(id) on delete set null,
  event_type       text not null,
  resource_type    text,
  resource_id      uuid,
  payload          jsonb not null,
  status           text not null default 'pending'
                     check (status in ('pending','success','failed','exhausted')),
  attempts         int not null default 0,
  max_attempts     int not null default 6,
  next_attempt_at  timestamptz not null default now(),
  last_status_code int,
  last_error       text,
  created_at       timestamptz not null default now(),
  delivered_at     timestamptz,
  -- one delivery per endpoint per source audit row — fan-out is idempotent.
  unique (endpoint_id, audit_id)
);
create index idx_webhook_deliveries_due
  on webhook_deliveries(org_id, status, next_attempt_at)
  where status in ('pending', 'failed');
create index idx_webhook_deliveries_endpoint
  on webhook_deliveries(endpoint_id, created_at desc);

-- The scheduled-jobs runner gains a third kind so dispatch can run on a cadence.
alter table scheduled_jobs drop constraint scheduled_jobs_kind_check;
alter table scheduled_jobs add constraint scheduled_jobs_kind_check
  check (kind in ('ppm_run', 'portfolio_alerts', 'webhook_dispatch'));

do $$
declare t text;
  tbls text[] := array['webhook_endpoints','webhook_deliveries'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;
