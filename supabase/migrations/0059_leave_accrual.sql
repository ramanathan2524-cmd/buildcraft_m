-- ============================================================================
-- BuildCraft 0059 — leave accrual mode (phase 7: HR ops).
-- Enriches the flat annual quota (0054). A leave type now accrues its quota
-- either 'annual' (the whole quota available from the start of the year, the
-- existing behaviour and default) or 'monthly' (1/12 of the quota per elapsed
-- month, so entitlement builds through the year). Balances derive the
-- accrued-to-date figure in the application; the stored annual quota is kept.
-- ============================================================================

alter table leave_types
  add column accrual text not null default 'annual'
    check (accrual in ('annual', 'monthly'));
