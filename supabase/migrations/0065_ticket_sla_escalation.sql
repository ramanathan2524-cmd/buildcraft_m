-- ============================================================================
-- BuildCraft 0065 — support-ticket SLA escalation ladder (phase 7: support).
-- Closes the "no escalation ladder" gap flagged by the SLA-timers / breach-alert
-- slices. The daily breach sweep already notifies ticket:manage holders (agents);
-- escalation adds a HIGHER tier: once an actionable breach has been overdue
-- longer than a configurable grace period, it also alerts the Owner-only
-- `ticket:escalation` permission holders.
--
-- The grace period is a single per-org setting on the existing sla_settings row
-- (not per-priority — the priority already sets how soon the breach happens).
-- NULL (the default) disables escalation entirely, so it is strictly opt-in and
-- existing orgs see no new noise. Bounds 1h .. 8760h match the policy columns.
-- The `ticket:escalation` permission itself is seeded (see seed.sql), like every
-- other permission; Owner holds it automatically (Owner = all permissions).
-- ============================================================================

alter table sla_settings
  add column escalation_hours int
    check (escalation_hours is null or escalation_hours between 1 and 8760);

comment on column sla_settings.escalation_hours is
  'Grace hours after an actionable SLA breach before it escalates to ticket:escalation holders; NULL disables escalation.';
