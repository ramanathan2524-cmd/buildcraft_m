-- ============================================================================
-- BuildCraft 0083 — chat: tagging, file attachments and voice messages.
--
-- Attachments are NOT media_assets: those belong to a project and are visible
-- org-wide, while a chat file must only be visible to that channel's members.
-- Upload is two-stage like media (reserve → direct upload → finalize); an
-- attachment stays private to its uploader until it is sent with a message.
-- ============================================================================

alter table messages add column mentions uuid[] not null default '{}';
alter table messages add column mention_all boolean not null default false;

create table chat_attachments (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  channel_id    uuid not null references chat_channels(id) on delete cascade,
  message_id    uuid references messages(id) on delete cascade,
  uploaded_by   uuid not null references app_users(id),
  kind          text not null check (kind in ('image','video','audio','document')),
  bucket        text not null default 'media',
  storage_path  text not null unique,
  filename      text not null,
  content_type  text not null,
  size_bytes    bigint not null check (size_bytes > 0),
  duration_ms   int check (duration_ms >= 0),
  status        text not null default 'reserved' check (status in ('reserved','ready')),
  created_at    timestamptz not null default now(),
  check (message_id is null or status = 'ready')
);
create index idx_chat_att_message on chat_attachments(message_id);
create index idx_chat_att_org on chat_attachments(org_id);
create index idx_chat_att_unsent on chat_attachments(uploaded_by, created_at) where message_id is null;

alter table chat_attachments enable row level security;
alter table chat_attachments force row level security;
create policy catt_sel on chat_attachments for select
  using (org_id = current_org_id() and app_is_channel_member(channel_id)
         and (message_id is not null or uploaded_by = current_user_id()));
create policy catt_ins on chat_attachments for insert
  with check (org_id = current_org_id() and uploaded_by = current_user_id()
              and message_id is null and app_is_channel_member(channel_id));
-- Only the uploader can change an attachment, and only until it is sent.
create policy catt_upd on chat_attachments for update
  using (org_id = current_org_id() and uploaded_by = current_user_id() and message_id is null)
  with check (org_id = current_org_id() and uploaded_by = current_user_id()
              and app_is_channel_member(channel_id));
create policy catt_del on chat_attachments for delete
  using (org_id = current_org_id() and uploaded_by = current_user_id() and message_id is null);
grant select, insert, update, delete on chat_attachments to buildcraft_runtime;

-- Plan storage usage must count every channel's files, including channels the
-- caller cannot read, so the total (only) is exposed through a definer function.
create or replace function chat_storage_bytes() returns bigint
  language sql stable security definer set search_path = public as $$
    select coalesce(sum(size_bytes), 0)::bigint from chat_attachments where org_id = current_org_id();
$$;
revoke all on function chat_storage_bytes() from public;
grant execute on function chat_storage_bytes() to buildcraft_runtime;

-- The private bucket the API stores files in. Skipped where Supabase Storage is
-- not installed; if it cannot be created here, create it in the dashboard.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('media', 'media', false)
      on conflict do nothing;
  end if;
exception when others then
  raise notice 'could not create the private "media" storage bucket: %', sqlerrm;
end $$;
