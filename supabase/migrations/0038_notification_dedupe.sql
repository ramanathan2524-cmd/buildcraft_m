-- ============================================================================
-- BuildCraft 0038 — notification idempotency key (phase 7).
-- Recurring sweeps (the portfolio alerts job: warranty / DLP expiry and overdue
-- PPM) must not spam a user with the same alert every time they run. An optional
-- dedupe_key lets an emitter make a notification idempotent: a partial unique
-- index means "insert … on conflict do nothing" quietly skips a duplicate for the
-- same (org, user, key). Existing event notifications leave dedupe_key null and
-- are unaffected (nulls are exempt from the index).
-- ============================================================================

alter table notifications add column dedupe_key text;

create unique index uq_notifications_dedupe
  on notifications (org_id, user_id, dedupe_key)
  where dedupe_key is not null;
