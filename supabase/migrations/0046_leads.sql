-- ============================================================================
-- BuildCraft 0046 — CRM leads / sales pipeline (phase 7: CRM/leads). A potential
-- project tracked before it exists in delivery: captured (auto LEAD-NNN per org),
-- qualified, taken to proposal, then WON — by CONVERTING it into a real project
-- — or lost (with a reason). An activity timeline (calls/meetings/emails/notes)
-- records the pursuit. A lead is "won" only through conversion, so a won lead
-- always points at the project it became. Tenant-scoped forced RLS; the API
-- enforces permissions, the stage state machine, and project:create on convert.
-- ============================================================================

create table leads (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references organizations(id) on delete cascade,
  number               text not null,                      -- LEAD-NNN per org
  title                text not null,                      -- opportunity name
  company              text,
  contact_name         text,
  contact_email        text,
  contact_phone        text,
  source               text not null default 'other'
                         check (source in ('referral','website','tender','cold','other')),
  stage                text not null default 'new'
                         check (stage in ('new','qualified','proposal','won','lost')),
  estimated_value      numeric(18,4) not null default 0 check (estimated_value >= 0),
  currency             text not null default 'INR',
  owner_id             uuid references app_users(id),
  expected_close_date  date,
  notes                text,
  lost_reason          text,
  converted_project_id uuid references projects(id) on delete set null,
  created_by           uuid references app_users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              int not null default 1,
  unique (org_id, number),
  -- a lost lead records why; a won lead always carries the project it became
  constraint lead_lost_needs_reason check (stage <> 'lost' or lost_reason is not null),
  constraint lead_won_needs_project check (stage <> 'won' or converted_project_id is not null)
);
create index idx_leads_org on leads(org_id, stage, created_at desc);
create index idx_leads_owner on leads(owner_id, stage);

create trigger trg_leads_updated before update on leads
  for each row execute function set_updated_at();

create table lead_activities (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  lead_id     uuid not null references leads(id) on delete cascade,
  kind        text not null default 'note'
                check (kind in ('note','call','meeting','email','task')),
  body        text not null,
  occurred_at timestamptz not null default now(),
  author_id   uuid references app_users(id),
  created_at  timestamptz not null default now()
);
create index idx_lead_activities on lead_activities(lead_id, occurred_at desc);

do $$
declare t text;
  tbls text[] := array['leads','lead_activities'];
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
