-- ============================================================================
-- BuildCraft 0056 — paid leave flows into payroll (phase 7: HR ops).
-- Ties the HR trio together: approved PAID leave (0054) that falls inside a
-- pay run's period (0052) is paid at the worker's flat daily rate and added to
-- the line's gross. Weekends and public holidays (0055) are already excluded
-- from a leave request's working days, and the in-period portion is recomputed
-- holiday-aware at generation, so the figures stay consistent.
--
-- Like hours, leave is SNAPSHOT onto each line at generation; a draft run can
-- be regenerated, an approved one is frozen. Only paid leave types contribute.
-- ============================================================================

alter table payroll_lines
  add column leave_days numeric(10,2) not null default 0,
  add column leave_pay  numeric(18,4) not null default 0,
  add constraint payroll_lines_leave_days_nonneg check (leave_days >= 0);

alter table payroll_runs
  add column total_leave_days numeric(12,2) not null default 0;
