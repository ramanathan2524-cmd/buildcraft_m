-- ============================================================================
-- BuildCraft 0042 — tokenized client handover links (phase 7).
-- An external client often has no login. An owner can mint a one-off share link
-- for an issued handover package; the client opens it, reviews the contents and
-- accepts or rejects — capturing their name/email as the external signatory
-- (accepted_by stays null, so the maker-checker check is satisfied). Only a
-- sha-256 HASH of the token is stored, with an expiry. A SECURITY DEFINER
-- resolver maps a token hash to (org, package) so the unauthenticated public
-- endpoint can find the package across tenants without a session; it exposes
-- nothing beyond those two ids and respects the expiry.
-- ============================================================================

alter table handover_packages
  add column share_token_hash       text,
  add column share_token_expires_at timestamptz,
  add column signed_by_name         text,
  add column signed_by_email        text;

-- A token hash is looked up on every public open; index the non-null ones.
create index idx_handover_share_token on handover_packages(share_token_hash)
  where share_token_hash is not null;

-- Resolve a live share-token hash to its (org, package), bypassing RLS so the
-- public (session-less) endpoint can locate the package. Returns nothing for an
-- unknown, revoked (null hash) or expired token.
create or replace function resolve_handover_token(tok_hash text)
  returns table(org_id uuid, package_id uuid)
  language sql
  security definer
  set search_path = public
  as $$
    select hp.org_id, hp.id
      from handover_packages hp
     where hp.share_token_hash is not null
       and hp.share_token_hash = tok_hash
       and hp.share_token_expires_at is not null
       and hp.share_token_expires_at > now()
  $$;

revoke all on function resolve_handover_token(text) from public;
grant execute on function resolve_handover_token(text) to buildcraft_runtime;
