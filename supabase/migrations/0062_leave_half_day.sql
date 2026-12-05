-- ============================================================================
-- BuildCraft 0062 — half-day leave (phase 7: HR ops).
-- Closes the whole-day-only limitation in 0054. A request may be a half day:
-- it must cover a single date (start = end) and, if that date is a working day
-- (weekday, not a public holiday), counts 0.5 working days. The 0.5 figure is
-- computed in the application and stored in working_days as before; the flag is
-- kept so the UI and exports can show it.
-- ============================================================================

alter table leave_requests
  add column half_day boolean not null default false,
  add constraint leave_half_day_single_date check (not half_day or start_date = end_date);
