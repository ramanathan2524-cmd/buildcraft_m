-- Earlier invitation acceptance used the membership default (organization-wide).
-- Preserve all project assignments and never broaden an existing restriction.
update public.memberships
   set project_scoped = true, updated_at = now()
 where primary_role = 'Client' and not project_scoped;
