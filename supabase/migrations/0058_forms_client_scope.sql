-- ============================================================================
-- BuildCraft 0058 — client-facing custom forms (phase 7).
-- Custom forms (0051) were an internal tool. A builder org often wants clients
-- to fill in forms too (satisfaction surveys, snag reports, sign-off checklists)
-- against the project they're enrolled on. We grant the Client role form:read /
-- form:submit (in seed) and add RESTRICTIVE select policies — AND'd with the
-- existing permissive org policy, like 0039 — so a project-scoped user sees:
--   • only PUBLISHED templates (never drafts/archived), and
--   • only submissions on a project they can access (never org-wide / null).
-- Non-scoped members (owner, engineer) are unaffected: the scoped predicate
-- short-circuits to true via current_user_is_project_scoped() / can_access_project().
-- ============================================================================

create policy form_templates_client_scope on form_templates
  as restrictive for select using (
    not current_user_is_project_scoped() or status = 'published'
  );

create policy form_submissions_client_scope on form_submissions
  as restrictive for select using (
    can_access_project(project_id)
  );
