-- ============================================================================
-- BuildCraft 0066 — per-org custom branding (phase 7: enterprise). Lets a tenant
-- brand the login-free, client-facing surfaces (the handover share page 0042 and
-- the QR asset status page 0048) with its own display name, colour and support
-- contacts, instead of the generic defaults.
--
-- One row per org (org_id PK). Every column is nullable — a missing row (or a
-- missing field) falls back to the neutral default in app code. The colour is
-- stored normalised as #rrggbb; a lenient DB check backs up the app validation.
-- Tenant-scoped forced RLS; the public projections read it under org context
-- only (app.current_org set by the token resolver), never exposing ids.
-- ============================================================================

create table org_branding (
  org_id        uuid primary key references organizations(id) on delete cascade,
  display_name  text check (display_name is null or length(display_name) between 1 and 120),
  brand_color   text check (brand_color is null or brand_color ~ '^#[0-9a-f]{6}$'),
  support_email text check (support_email is null or length(support_email) between 3 and 200),
  support_url   text check (support_url is null or length(support_url) between 1 and 500),
  updated_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1
);

create trigger trg_org_branding_updated before update on org_branding
  for each row execute function set_updated_at();

alter table org_branding enable row level security;
alter table org_branding force row level security;
create policy org_branding_sel on org_branding for select using (org_id = current_org_id());
create policy org_branding_ins on org_branding for insert with check (org_id = current_org_id());
create policy org_branding_upd on org_branding for update using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy org_branding_del on org_branding for delete using (org_id = current_org_id());
grant select, insert, update, delete on org_branding to buildcraft_runtime;
