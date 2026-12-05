-- ============================================================================
-- BuildCraft 0048 — QR asset tags (phase 7: QR assets). A physical QR sticker on
-- a commissioned asset resolves to a read-only status page anyone on site can
-- open without a login — live warranty / defect-liability coverage and open
-- defect count. Unlike the one-off handover link (0042) the tag is PERSISTENT
-- (the sticker is physical): only a sha-256 HASH of the token is stored, with no
-- expiry, and minting again rotates it. A SECURITY DEFINER resolver maps a token
-- hash to (org, asset) so the session-less public endpoint can locate the asset
-- across tenants while revealing nothing but those two ids.
-- ============================================================================

alter table assets
  add column qr_token_hash text,
  add column qr_token_at    timestamptz;

create index idx_asset_qr_token on assets(qr_token_hash) where qr_token_hash is not null;

-- Resolve a live QR-token hash to its (org, asset), bypassing RLS for the public
-- (session-less) endpoint. Returns nothing for an unknown or revoked (null) hash.
create or replace function resolve_asset_qr(tok_hash text)
  returns table(org_id uuid, asset_id uuid)
  language sql
  security definer
  set search_path = public
  as $$
    select a.org_id, a.id
      from assets a
     where a.qr_token_hash is not null
       and a.qr_token_hash = tok_hash
  $$;

revoke all on function resolve_asset_qr(text) from public;
grant execute on function resolve_asset_qr(text) to buildcraft_runtime;
