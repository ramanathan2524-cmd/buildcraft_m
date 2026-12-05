-- ============================================================================
-- BuildCraft 0069 — convert an accepted proposal to a project estimate (phase 7).
-- The sales→delivery handoff: once a client accepts a priced proposal (0047),
-- the team turns it into a project-scoped, maker-checker ESTIMATE (0023) to plan
-- and cost the work, seeded from the proposal's line items (which share the
-- exact shape: description/unit/quantity/rate/amount/sort_order). Mirrors the
-- lead→project convert (0046): atomic, one-time, and the proposal keeps a
-- pointer to what it became.
-- ============================================================================

alter table proposals
  add column converted_estimate_id uuid references estimates(id) on delete set null;

-- A proposal can only have become an estimate if it was accepted (and stays so).
alter table proposals
  add constraint proposal_converted_was_accepted
    check (converted_estimate_id is null or status = 'accepted');
