-- ============================================================================
-- BuildCraft 0067 — vendor portal: tokenized PO share links (phase 7).
-- A supplier usually has no app login. An owner can mint a one-off share link
-- for an ISSUED purchase order; the vendor opens it, reviews the order (line
-- items, quantities, delivery progress) and acknowledges it — capturing their
-- name as the external party. Mirrors the client handover-share model (0042):
-- only a sha-256 HASH of the token is stored, with an expiry, and a SECURITY
-- DEFINER resolver maps a token hash to (org, po) so the unauthenticated public
-- endpoint can locate the PO across tenants without a session, exposing nothing
-- beyond those two ids and respecting the expiry. Unlike handover sign-off the
-- token is NOT consumed on acknowledge, so the vendor keeps a link to track
-- delivery; re-acknowledging is refused in the service.
-- ============================================================================

alter table purchase_orders
  add column share_token_hash       text,
  add column share_token_expires_at timestamptz,
  add column vendor_ack_at          timestamptz,
  add column vendor_ack_name        text,
  add column vendor_ack_note        text;

-- A token hash is looked up on every public open; index the non-null ones.
create index idx_po_share_token on purchase_orders(share_token_hash)
  where share_token_hash is not null;

-- Resolve a live share-token hash to its (org, po), bypassing RLS so the public
-- (session-less) endpoint can locate the PO. Returns nothing for an unknown,
-- revoked (null hash) or expired token.
create or replace function resolve_po_share_token(tok_hash text)
  returns table(org_id uuid, po_id uuid)
  language sql
  security definer
  set search_path = public
  as $$
    select po.org_id, po.id
      from purchase_orders po
     where po.share_token_hash is not null
       and po.share_token_hash = tok_hash
       and po.share_token_expires_at is not null
       and po.share_token_expires_at > now()
  $$;

revoke all on function resolve_po_share_token(text) from public;
grant execute on function resolve_po_share_token(text) to buildcraft_runtime;
