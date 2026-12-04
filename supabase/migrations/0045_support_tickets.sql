-- ============================================================================
-- BuildCraft 0045 — support tickets (phase 7: support). An internal help-desk:
-- any member raises a ticket (auto TKT-NNN per org, optionally tagged to a
-- project), an agent triages/assigns it and walks it open → in_progress →
-- waiting → resolved → closed (reopenable), and both sides exchange threaded
-- comments. A comment may be INTERNAL (agent-only note) or public (visible to
-- the requester). Resolving requires a resolution note. Tenant-scoped forced
-- RLS; the API enforces membership / permissions / the state machine / the
-- internal-note visibility split.
-- ============================================================================

create table support_tickets (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references organizations(id) on delete cascade,
  project_id        uuid references projects(id) on delete set null,  -- optional tag
  number            text not null,                                     -- TKT-NNN per org
  subject           text not null,
  body              text not null,
  category          text not null default 'question'
                      check (category in ('incident','bug','request','question','other')),
  priority          text not null default 'medium'
                      check (priority in ('low','medium','high','urgent')),
  status            text not null default 'open'
                      check (status in ('open','in_progress','waiting','resolved','closed')),
  requester_id      uuid references app_users(id),
  assignee_id       uuid references app_users(id),
  resolution        text,
  first_response_at timestamptz,
  resolved_by       uuid references app_users(id),
  resolved_at       timestamptz,
  closed_by         uuid references app_users(id),
  closed_at         timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  version           int not null default 1,
  unique (org_id, number),
  -- a resolved ticket must carry a resolution note (closed/cancelled need not)
  constraint ticket_resolution_when_resolved check (status <> 'resolved' or resolution is not null)
);
create index idx_support_tickets_org on support_tickets(org_id, status, created_at desc);
create index idx_support_tickets_assignee on support_tickets(assignee_id, status);

create trigger trg_support_tickets_updated before update on support_tickets
  for each row execute function set_updated_at();

create table support_ticket_comments (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  ticket_id   uuid not null references support_tickets(id) on delete cascade,
  author_id   uuid references app_users(id),
  body        text not null,
  internal    boolean not null default false,   -- agent-only note, hidden from the requester
  created_at  timestamptz not null default now()
);
create index idx_support_ticket_comments on support_ticket_comments(ticket_id, created_at);

do $$
declare t text;
  tbls text[] := array['support_tickets','support_ticket_comments'];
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
