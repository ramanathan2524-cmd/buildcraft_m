-- ============================================================================
-- BuildCraft 0071 — lead follow-up reminders (phase 7: CRM/leads). A lead
-- (0046) being pursued often needs a dated nudge — "call back next Tuesday".
-- A single next-follow-up instant per lead drives a worklist of what is due or
-- overdue, so an owner never lets an opportunity go cold. No cross-stage
-- constraint: a follow-up left on a lead that is later won/lost simply drops
-- off the worklist (which is scoped to open stages), keeping the terminal
-- transitions (convert / lost) untouched.
-- ============================================================================

alter table leads
  add column next_follow_up_at timestamptz;

-- The worklist scans the non-null follow-ups by due time.
create index idx_leads_follow_up on leads(org_id, next_follow_up_at)
  where next_follow_up_at is not null;
