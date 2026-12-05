-- ============================================================================
-- BuildCraft 0060 — API-key IP allowlist (phase 7: platform security).
-- A server-to-server key (0049) authenticates from a known host. An org may now
-- pin a key to one or more source networks (IPv4 addresses or CIDR blocks); a
-- request presenting the key from outside the list is rejected at the auth
-- guard. An empty/null list means "any source" (the existing behaviour).
--
-- The list is enforced in the application (the guard has the request IP), not
-- in SQL, so the resolver simply returns it alongside the rest of the key.
-- ============================================================================

alter table api_keys add column allowed_cidrs text[] not null default '{}';
comment on column api_keys.allowed_cidrs is
  'IPv4 addresses / CIDR blocks the key may be used from; empty = any source.';

-- Return signature changes, so drop before recreate.
drop function if exists resolve_api_key(text);
create function resolve_api_key(tok_hash text)
returns table(id uuid, org_id uuid, created_by uuid, scopes text[], rate_limit_per_min int, allowed_cidrs text[])
language sql
security definer
set search_path = public
as $$
  select k.id, k.org_id, k.created_by, k.scopes, k.rate_limit_per_min, k.allowed_cidrs
    from api_keys k
   where k.token_hash = tok_hash
     and k.revoked_at is null
     and (k.expires_at is null or k.expires_at > now())
$$;
revoke all on function resolve_api_key(text) from public;
grant execute on function resolve_api_key(text) to buildcraft_runtime;
