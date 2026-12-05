-- ============================================================================
-- BuildCraft 0068 — vendor-wide portal: a tokenized link per VENDOR (phase 7).
-- Extends the per-PO share link (0067) to an ongoing supplier relationship: one
-- link shows a vendor *all* their issued/received purchase orders across the org
-- (read-only summary), so a supplier can self-serve their order book without a
-- login or a fresh link per PO. Same security model as 0042/0067 — only a
-- sha-256 HASH + expiry are stored; a SECURITY DEFINER resolver maps the hash to
-- (org, vendor). The default TTL is longer (an ongoing relationship, renewable
-- by re-minting) and the link is revocable.
-- ============================================================================

alter table vendors
  add column share_token_hash       text,
  add column share_token_expires_at timestamptz;

create index idx_vendor_share_token on vendors(share_token_hash)
  where share_token_hash is not null;

-- Resolve a live vendor share-token hash to its (org, vendor), bypassing RLS so
-- the public (session-less) endpoint can locate the vendor. Returns nothing for
-- an unknown, revoked (null hash) or expired token.
create or replace function resolve_vendor_token(tok_hash text)
  returns table(org_id uuid, vendor_id uuid)
  language sql
  security definer
  set search_path = public
  as $$
    select v.org_id, v.id
      from vendors v
     where v.share_token_hash is not null
       and v.share_token_hash = tok_hash
       and v.share_token_expires_at is not null
       and v.share_token_expires_at > now()
  $$;

revoke all on function resolve_vendor_token(text) from public;
grant execute on function resolve_vendor_token(text) to buildcraft_runtime;
