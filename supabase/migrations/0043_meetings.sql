-- ============================================================================
-- BuildCraft 0043 — meeting minutes & action items (phase 7).
-- The team records the minutes of a site / coordination meeting (auto MOM-NNN):
-- agenda, attendees and a list of ACTION ITEMS (owner + due date). Minutes are
-- DRAFTED and then ISSUED (frozen): once issued, the minute text and the set of
-- action items can no longer be edited — but each action item's STATUS keeps
-- moving (open → in_progress → done / cancelled) as the work is tracked after
-- the meeting. A frozen set of minutes can be REOPENED to draft to correct it.
-- Tenant-scoped forced RLS; the API enforces permissions and the state machine.
-- ============================================================================

create table meetings (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  project_id    uuid not null references projects(id) on delete cascade,
  code          text not null,                 -- MOM-NNN per org
  title         text not null,
  meeting_date  date not null,
  location      text,
  status        text not null default 'draft'
                check (status in ('draft','issued')),
  agenda        text,
  attendees     text,                          -- free-text roster (one per line / comma list)
  issued_at     timestamptz,
  issued_by     uuid references app_users(id),
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1,
  unique (org_id, code),
  -- Issued minutes must carry who issued them (set together by the API).
  constraint meeting_issued_has_issuer
    check (status <> 'issued' or issued_by is not null)
);
create index idx_meetings_org on meetings(org_id, status);
create index idx_meetings_project on meetings(project_id);

create trigger trg_meetings_updated before update on meetings
  for each row execute function set_updated_at();

create table meeting_action_items (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  meeting_id   uuid not null references meetings(id) on delete cascade,
  seq          int not null,                   -- 1-based within the meeting
  description  text not null,
  assignee     text,                           -- free-text owner (name / role)
  due_date     date,
  status       text not null default 'open'
               check (status in ('open','in_progress','done','cancelled')),
  closed_at    timestamptz,
  closed_by    uuid references app_users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (meeting_id, seq),
  -- A closed (done/cancelled) item records when it closed; an open one does not.
  constraint action_closed_iff_terminal
    check ((status in ('done','cancelled')) = (closed_at is not null))
);
create index idx_meeting_actions_meeting on meeting_action_items(meeting_id);

create trigger trg_meeting_actions_updated before update on meeting_action_items
  for each row execute function set_updated_at();

do $$
declare t text;
  tbls text[] := array['meetings','meeting_action_items'];
begin
  foreach t in array tbls loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %1$s_sel on %1$s for select using (org_id = current_org_id())', t);
    execute format('create policy %1$s_ins on %1$s for insert with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_upd on %1$s for update using (org_id = current_org_id()) with check (org_id = current_org_id())', t);
    execute format('create policy %1$s_del on %1$s for delete using (org_id = current_org_id())', t);
    execute format('grant select, insert, update, delete on %I to buildcraft_runtime', t);
  end loop;
end $$;
