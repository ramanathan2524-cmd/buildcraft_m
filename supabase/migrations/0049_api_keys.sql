-- ============================================================================
-- BuildCraft 0049 — scoped API keys (phase 7: webhooks · public APIs).
-- Long-lived, org-bound bearer credentials for server-to-server integrations,
-- authenticated ALONGSIDE the Supabase JWT path. A key carries an explicit
-- subset of permission keys (its `scopes`); the guard chain treats a presented
-- key as the creating user acting in the key's org, limited to those scopes.
--
-- Only the SHA-256 HASH of the secret is stored (like a handover bearer token):
-- the raw `bck_live_…` secret is shown once at mint and never recoverable. A
-- SECURITY DEFINER resolver maps hash → (org, creator, scopes) for the
-- session-less auth guard, returning only keys that are neither revoked nor
-- expired; a companion function stamps last_used_at (throttled) so listing can
-- show recency without a write on every request.
-- ============================================================================

create table api_keys (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  name         text not null,
  prefix       text not null,                 -- non-secret display hint, e.g. bck_live_ab12…
  token_hash   text not null unique,          -- sha-256 hex of the raw secret
  scopes       text[] not null default '{}',  -- permission keys this key may exercise
  created_by   uuid references app_users(id),
  last_used_at timestamptz,
  expires_at   timestamptz,                   -- null = no expiry
  revoked_at   timestamptz,
  revoked_by   uuid references app_users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      int not null default 1,
  check (array_length(scopes, 1) is null or array_position(scopes, 'apikey:manage') is null),
  check (array_length(scopes, 1) is null or array_position(scopes, 'apikey:read') is null)
);
create index idx_api_keys_org on api_keys(org_id);

create trigger trg_api_keys_updated before update on api_keys
  for each row execute function set_updated_at();

do $$
begin
  execute 'alter table api_keys enable row level security';
  execute 'alter table api_keys force row level security';
  execute 'create policy api_keys_sel on api_keys for select using (org_id = current_org_id())';
  execute 'create policy api_keys_ins on api_keys for insert with check (org_id = current_org_id())';
  execute 'create policy api_keys_upd on api_keys for update using (org_id = current_org_id()) with check (org_id = current_org_id())';
  execute 'create policy api_keys_del on api_keys for delete using (org_id = current_org_id())';
  execute 'grant select, insert, update, delete on api_keys to buildcraft_runtime';
end $$;

-- Session-less resolution for the auth guard: a presented key has no tenant
-- context yet, so RLS would hide its row. This SECURITY DEFINER function is the
-- ONLY way the restricted runtime role reads a key by hash, and it returns a
-- key only while it is live (not revoked, not expired).
create or replace function resolve_api_key(tok_hash text)
returns table(id uuid, org_id uuid, created_by uuid, scopes text[])
language sql
security definer
set search_path = public
as $$
  select k.id, k.org_id, k.created_by, k.scopes
    from api_keys k
   where k.token_hash = tok_hash
     and k.revoked_at is null
     and (k.expires_at is null or k.expires_at > now())
$$;
revoke all on function resolve_api_key(text) from public;
grant execute on function resolve_api_key(text) to buildcraft_runtime;

-- Throttled last-used stamp (at most once a minute) so recency is visible
-- without amplifying every API request into a write.
create or replace function touch_api_key(key_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update api_keys
     set last_used_at = now()
   where id = key_id
     and (last_used_at is null or last_used_at < now() - interval '60 seconds')
$$;
revoke all on function touch_api_key(uuid) from public;
grant execute on function touch_api_key(uuid) to buildcraft_runtime;
