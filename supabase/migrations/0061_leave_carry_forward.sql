-- ============================================================================
-- BuildCraft 0061 — leave carry-forward (phase 7: HR ops).
-- Builds on accrual (0059). A leave type may let a worker carry unused days from
-- the previous year into the current one, up to a cap. `carry_forward_cap` is
-- the maximum number of prior-year unused days that roll over (0 = none, the
-- existing behaviour and default). The carried amount is derived per worker in
-- the application (prior-year quota − prior-year approved days, clamped to the
-- cap) and added to this year's available entitlement.
-- ============================================================================

alter table leave_types
  add column carry_forward_cap numeric(5,1) not null default 0
    check (carry_forward_cap >= 0);
