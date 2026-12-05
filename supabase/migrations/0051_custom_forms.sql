-- ============================================================================
-- BuildCraft 0051 — configurable custom forms (phase 7: enterprise ops).
-- Lets a tenant define its own typed forms (checklists, inspections, surveys)
-- and collect validated submissions against them — without a code change.
--
-- A form_template owns an ordered, typed field schema (JSONB). It is authored
-- in DRAFT (schema editable), then PUBLISHED (schema frozen — only published
-- templates accept submissions), and may be ARCHIVED (no new submissions). Each
-- submission stores its answers (JSONB keyed by field key) plus the template
-- VERSION it was filled against, so later template edits never reinterpret
-- historical answers. Validation of both the schema and each submission is done
-- in the application (pure, unit-tested) — the DB holds shape + tenant RLS.
-- ============================================================================

create table form_templates (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  code        text not null,                 -- FORM-NNN per org
  title       text not null,
  description text,
  fields      jsonb not null default '[]',   -- [{key,label,type,required,options,min,max}]
  status      text not null default 'draft'
                check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_by  uuid references app_users(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     int not null default 1,
  unique (org_id, code)
);
create index idx_form_templates_org on form_templates(org_id, status);

create trigger trg_form_templates_updated before update on form_templates
  for each row execute function set_updated_at();

create table form_submissions (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  template_id      uuid not null references form_templates(id) on delete cascade,
  template_version int not null,             -- the template version answered
  project_id       uuid references projects(id) on delete set null,
  data             jsonb not null default '{}',
  submitted_by     uuid references app_users(id),
  created_at       timestamptz not null default now()
);
create index idx_form_submissions_template on form_submissions(template_id, created_at desc);
create index idx_form_submissions_project on form_submissions(project_id) where project_id is not null;

do $$
declare t text;
  tbls text[] := array['form_templates','form_submissions'];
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
