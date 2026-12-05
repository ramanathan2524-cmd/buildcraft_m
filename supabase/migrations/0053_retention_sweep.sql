-- ============================================================================
-- BuildCraft 0053 — retention sweep job kind (phase 7).
-- Adds a fourth scheduled-jobs kind, `retention_sweep`, which prunes the org's
-- high-volume, append-only operational tables past their retention horizon
-- (API-key usage counters, terminal webhook deliveries, scheduled-job run log).
-- No new tables — the sweep DELETEs existing rows under tenant RLS; this only
-- widens the kind constraint so a schedule can be configured for it.
-- ============================================================================

alter table scheduled_jobs drop constraint scheduled_jobs_kind_check;
alter table scheduled_jobs add constraint scheduled_jobs_kind_check
  check (kind in ('ppm_run', 'portfolio_alerts', 'webhook_dispatch', 'retention_sweep'));
