-- ============================================================================
-- BuildCraft 0041 — extend project-scoped client access to field modules (phase 7).
-- 0039 confined project-scoped clients (via can_access_project) to their enrolled
-- projects for projects/assets/handover. A client portal also needs read access
-- to day-to-day progress on their own project: daily reports, site media, RFIs
-- and inspections. Here we add the matching RESTRICTIVE select policies (AND'd
-- with each table's permissive org policy) so that — once a client is granted the
-- read permission (seed) — they see these records ONLY for projects they are
-- enrolled on. Non-scoped members (owner, engineer) are unaffected.
-- ============================================================================

create policy daily_reports_project_scope on daily_reports
  as restrictive for select using (can_access_project(project_id));

create policy media_assets_project_scope on media_assets
  as restrictive for select using (can_access_project(project_id));

create policy rfis_project_scope on rfis
  as restrictive for select using (can_access_project(project_id));

create policy inspections_project_scope on inspections
  as restrictive for select using (can_access_project(project_id));
