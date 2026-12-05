-- ============================================================================
-- BuildCraft 0064 — pause the resolution SLA clock while a ticket is `waiting`
-- on the requester (phase 7: support). Closes the "no pause while waiting on
-- the requester" gap flagged by the SLA-timers slice.
--
-- While a ticket sits in `waiting`, the ball is in the requester's court, so the
-- resolution window should not keep ticking down. We track paused time with two
-- columns and offset the computed resolution due-time by it in app code (one
-- source of truth — the ticket module and the alerts sweep both read these):
--   • waiting_ms    — accumulated milliseconds of COMPLETED `waiting` segments,
--                     banked each time the ticket leaves `waiting`;
--   • waiting_since  — set when the ticket enters `waiting` (null otherwise), so
--                     the current, still-open segment can be added live on read.
-- The first-response window is deliberately NOT paused (that milestone precedes
-- any `waiting` state). No new table / RLS — same tenant scoping as 0045.
-- ============================================================================

alter table support_tickets
  add column waiting_ms    bigint      not null default 0 check (waiting_ms >= 0),
  add column waiting_since timestamptz;

comment on column support_tickets.waiting_ms is
  'Accumulated milliseconds the ticket has spent in `waiting` (completed segments only); the resolution SLA clock is paused by this total.';
comment on column support_tickets.waiting_since is
  'When the ticket most recently entered `waiting` (null unless currently waiting); the open segment is added to waiting_ms on read.';
