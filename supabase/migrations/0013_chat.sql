-- ============================================================================
-- BuildCraft 0013 — chat: channels, members (with read receipts), messages.
-- Access is membership-gated at the DATABASE via RLS: you can only read/post in a
-- channel you belong to. A SECURITY DEFINER helper checks membership without
-- recursing (channel_members policies cannot query channel_members directly).
-- Live fan-out is Supabase Realtime (hosted); this layer is the authoritative
-- persistence + authorization.
-- ============================================================================

create table chat_channels (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  project_id  uuid references projects(id) on delete cascade,
  type        text not null default 'group' check (type in ('project','group','direct')),
  name        text,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now()
);
create index idx_channel_org on chat_channels(org_id, project_id);

create table channel_members (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  channel_id    uuid not null references chat_channels(id) on delete cascade,
  user_id       uuid not null references app_users(id) on delete cascade,
  last_read_at  timestamptz,
  created_at    timestamptz not null default now(),
  unique (channel_id, user_id)
);
create index idx_cm_user on channel_members(user_id);
create index idx_cm_channel on channel_members(channel_id);

create table messages (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  channel_id  uuid not null references chat_channels(id) on delete cascade,
  sender_id   uuid references app_users(id),
  body        text not null,
  reply_to    uuid references messages(id) on delete set null,
  created_at  timestamptz not null default now(),
  edited_at   timestamptz,
  deleted_at  timestamptz
);
create index idx_msg_channel on messages(channel_id, created_at desc);

-- Membership check that bypasses RLS (function owner has BYPASSRLS) so the
-- channel_members policy can use it without recursion.
create or replace function app_is_channel_member(p_channel uuid) returns boolean
  language sql stable security definer set search_path = public as $$
    select exists (
      select 1 from channel_members m
       where m.channel_id = p_channel and m.user_id = current_user_id()
    );
$$;
revoke all on function app_is_channel_member(uuid) from public;
grant execute on function app_is_channel_member(uuid) to buildcraft_runtime;

alter table chat_channels enable row level security;
alter table chat_channels force row level security;
create policy channel_sel on chat_channels for select
  using (org_id = current_org_id() and (created_by = current_user_id() or app_is_channel_member(id)));
create policy channel_ins on chat_channels for insert
  with check (org_id = current_org_id() and created_by = current_user_id());
grant select, insert, update, delete on chat_channels to buildcraft_runtime;

alter table channel_members enable row level security;
alter table channel_members force row level security;
create policy cm_sel on channel_members for select
  using (org_id = current_org_id() and app_is_channel_member(channel_id));
create policy cm_ins on channel_members for insert
  with check (
    org_id = current_org_id() and (
      exists (select 1 from chat_channels c where c.id = channel_id and c.created_by = current_user_id())
      or app_is_channel_member(channel_id)
    ));
create policy cm_upd on channel_members for update
  using (org_id = current_org_id() and user_id = current_user_id())
  with check (org_id = current_org_id() and user_id = current_user_id());
grant select, insert, update, delete on channel_members to buildcraft_runtime;

alter table messages enable row level security;
alter table messages force row level security;
create policy msg_sel on messages for select
  using (org_id = current_org_id() and app_is_channel_member(channel_id));
create policy msg_ins on messages for insert
  with check (org_id = current_org_id() and sender_id = current_user_id() and app_is_channel_member(channel_id));
grant select, insert, update, delete on messages to buildcraft_runtime;
