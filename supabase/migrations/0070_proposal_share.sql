-- ============================================================================
-- BuildCraft 0070 — client-facing proposal portal: tokenized share links
-- (phase 7). A prospective client usually has no app login. Once a proposal is
-- SENT (0047), a staff member mints a one-off link; the client opens a
-- login-free page showing the priced offer (line items, totals, validity,
-- notes/terms, the firm's branding) and either ACCEPTS or REJECTS it online,
-- capturing their name as the external party. Mirrors the vendor PO-share
-- model (0067) and client handover sign-off (0042): only a sha-256 HASH of the
-- token is stored, with an expiry, and a SECURITY DEFINER resolver maps a token
-- hash to (org, proposal) so the unauthenticated endpoint can locate the row
-- across tenants without a session. A client acceptance flips the proposal to
-- accepted so staff can convert it to a project estimate (0069) — the close of
-- the sales→delivery loop.
-- ============================================================================

alter table proposals
  add column share_token_hash       text,
  add column share_token_expires_at timestamptz,
  -- the external party who accepted/rejected online (no app_user; decided_by
  -- stays null for a client decision — see the relaxed decider check below).
  add column client_decided_name    text;

-- A token hash is looked up on every public open; index the non-null ones.
create index idx_proposal_share_token on proposals(share_token_hash)
  where share_token_hash is not null;

-- Widen the decider rule: a decided proposal records EITHER a staff decider
-- (decided_by) OR an external client who decided online (client_decided_name).
alter table proposals drop constraint proposal_decided_has_decider;
alter table proposals
  add constraint proposal_decided_has_decider
    check (status in ('draft','sent')
           or decided_by is not null
           or client_decided_name is not null);

-- Resolve a live share-token hash to its (org, proposal), bypassing RLS so the
-- public (session-less) endpoint can locate the proposal. Returns nothing for
-- an unknown, revoked (null hash) or expired token.
create or replace function resolve_proposal_token(tok_hash text)
  returns table(org_id uuid, proposal_id uuid)
  language sql
  security definer
  set search_path = public
  as $$
    select p.org_id, p.id
      from proposals p
     where p.share_token_hash is not null
       and p.share_token_hash = tok_hash
       and p.share_token_expires_at is not null
       and p.share_token_expires_at > now()
  $$;

revoke all on function resolve_proposal_token(text) from public;
grant execute on function resolve_proposal_token(text) to buildcraft_runtime;
