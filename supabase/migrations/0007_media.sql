-- ============================================================================
-- BuildCraft 0007 — media assets (site photos/videos/documents).
--
-- Two-stage upload: the API RESERVES an object (status='reserved') and hands the
-- client a short-lived signed upload URL to PUT bytes directly to PRIVATE storage
-- (never proxied through the API). The API then FINALIZES after checking
-- existence, size, content-type, checksum and scan status. Unverified content is
-- quarantined and invisible to other users. Downloads use short-lived signed URLs
-- and are allowed only for verified assets. Buckets are never public.
-- ============================================================================

create table media_assets (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references organizations(id) on delete cascade,
  project_id          uuid not null references projects(id) on delete cascade,
  uploaded_by         uuid references app_users(id),
  kind                text not null check (kind in ('image','video','document')),
  bucket              text not null default 'media',
  storage_path        text not null unique,
  filename            text,
  content_type        text not null,
  reserved_size_bytes bigint,
  size_bytes          bigint,
  checksum_sha256     text,
  captured_at         timestamptz,
  received_at         timestamptz,
  geo                 geography(Point, 4326),
  status              text not null default 'reserved'
                      check (status in ('reserved','uploaded','verified','rejected','quarantined')),
  scan_status         text not null default 'pending'
                      check (scan_status in ('pending','clean','infected','skipped')),
  reject_reason       text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  version             int not null default 1
);
create index idx_media_project on media_assets(org_id, project_id, status, created_at desc);
create index idx_media_uploader on media_assets(uploaded_by);

create trigger trg_media_updated before update on media_assets
  for each row execute function set_updated_at();

alter table media_assets enable row level security;
alter table media_assets force row level security;
create policy media_tenant_sel on media_assets for select using (org_id = current_org_id());
create policy media_tenant_ins on media_assets for insert with check (org_id = current_org_id());
create policy media_tenant_upd on media_assets for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy media_tenant_del on media_assets for delete using (org_id = current_org_id());

grant select, insert, update, delete on media_assets to buildcraft_runtime;
