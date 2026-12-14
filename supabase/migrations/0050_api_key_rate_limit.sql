-- ============================================================================
-- BuildCraft 0050 — API-key rate limiting & usage metering (phase 7).
-- Makes the 0049 scoped API keys production-credible: each key gets a
-- per-minute request budget, enforced by a DISTRIBUTED fixed-window counter in
-- Postgres (correct under horizontal scaling, unlike an in-process limiter)
-- that doubles as usage metering.
--
-- A per-key, per-minute row is upserted atomically on each request; when the
-- post-increment count exceeds the key's budget the request is refused 429.
-- resolve_api_key is extended to also return the budget so the rate-limit guard
-- needs no extra query per request.
-- ============================================================================

alter table api_keys
  add column rate_limit_per_min int,
  add constraint api_keys_rate_limit_positive
    check (rate_limit_per_min is null or rate_limit_per_min > 0);
comment on column api_keys.rate_limit_per_min is
  'Per-minute request budget; null falls back to the application default.';

-- One row per (key, minute). The counter is advanced with an idempotent upsert;
-- unique (api_key_id, window_start) makes the increment safe under concurrency.
create table api_key_usage (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  api_key_id   uuid not null references api_keys(id) on delete cascade,
  window_start timestamptz not null,
  count        int not null default 0,
  unique (api_key_id, window_start)
);
create index idx_api_key_usage_key on api_key_usage(api_key_id, window_start desc);

do $$
begin
  execute 'alter table api_key_usage enable row level security';
  execute 'alter table api_key_usage force row level security';
  execute 'create policy api_key_usage_sel on api_key_usage for select using (org_id = current_org_id())';
  execute 'create policy api_key_usage_ins on api_key_usage for insert with check (org_id = current_org_id())';
  execute 'create policy api_key_usage_upd on api_key_usage for update using (org_id = current_org_id()) with check (org_id = current_org_id())';
  execute 'create policy api_key_usage_del on api_key_usage for delete using (org_id = current_org_id())';
  execute 'grant select, insert, update, delete on api_key_usage to buildcraft_runtime';
end $$;

-- Extend the session-less resolver to also surface the budget, so the auth path
-- carries it into the request context (no per-request key re-read).
-- Return signature changes (adds rate_limit_per_min), so drop before recreate:
-- CREATE OR REPLACE cannot change a function's OUT/return-table row type.
drop function if exists resolve_api_key(text);
create function resolve_api_key(tok_hash text)
returns table(id uuid, org_id uuid, created_by uuid, scopes text[], rate_limit_per_min int)
language sql
security definer
set search_path = public
as $$
  select k.id, k.org_id, k.created_by, k.scopes, k.rate_limit_per_min
    from api_keys k
   where k.token_hash = tok_hash
     and k.revoked_at is null
     and (k.expires_at is null or k.expires_at > now())
$$;
revoke all on function resolve_api_key(text) from public;
grant execute on function resolve_api_key(text) to buildcraft_runtime;
