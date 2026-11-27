-- ============================================================================
-- BuildCraft 0012 — tighten notification visibility to the OWNER of the row.
-- The 0003 generic policies scoped notifications to the whole org; a user must
-- only see/modify their own. INSERT stays org-scoped so a service can create a
-- notification for another user in the same transaction as the business event.
-- (device_tokens already has owner-only RLS from 0003.)
-- ============================================================================

drop policy notifications_tenant_sel on notifications;
drop policy notifications_tenant_upd on notifications;
drop policy notifications_tenant_del on notifications;

create policy notif_self_sel on notifications for select
  using (user_id = current_user_id());
create policy notif_self_upd on notifications for update
  using (user_id = current_user_id()) with check (user_id = current_user_id());
create policy notif_self_del on notifications for delete
  using (user_id = current_user_id());
-- notifications_tenant_ins (org-scoped WITH CHECK) is kept for service inserts.
