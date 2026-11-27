-- ============================================================================
-- BuildCraft 0004 — invitations & onboarding.
--
-- An org admin (membership:administer) invites by email + role (optionally for a
-- project). A verified user with NO membership has restricted onboarding only:
-- they can see invitations addressed to THEIR verified email and accept them.
--
-- Acceptance is done by the API inside one transaction that sets, via SET LOCAL:
--   app.invite_token  — lets the invitee read exactly the invite they hold
--   app.invite_email  — lets the invitee list invites to their verified email
--   app.current_user  — the accepting user
--   app.current_org   — set to the invite's org just before writing membership
-- No SECURITY DEFINER / BYPASSRLS needed; every write still passes RLS.
-- ============================================================================

create table invitations (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  email        text not null,
  role_key     text not null,
  project_id   uuid references projects(id) on delete set null,
  token        text not null unique,
  status       text not null default 'pending'
               check (status in ('pending','accepted','revoked','expired')),
  invited_by   uuid references app_users(id),
  accepted_by  uuid references app_users(id),
  accepted_at  timestamptz,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default (now() + interval '14 days')
);
create index idx_inv_org on invitations(org_id, status);
create index idx_inv_email on invitations(lower(email)) where status = 'pending';

alter table invitations enable row level security;
alter table invitations force row level security;

-- Admin management within the active org.
create policy inv_admin_sel on invitations for select using (org_id = current_org_id());
create policy inv_admin_ins on invitations for insert with check (org_id = current_org_id());
create policy inv_admin_upd on invitations for update
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy inv_admin_del on invitations for delete using (org_id = current_org_id());

-- Invitee reads the one invite matching the token they present.
create policy inv_by_token on invitations for select
  using (token = nullif(current_setting('app.invite_token', true), ''));

-- Invitee lists invites addressed to their verified email.
create policy inv_by_email on invitations for select
  using (lower(email) = lower(nullif(current_setting('app.invite_email', true), '')));

-- Allow a user to create/update their OWN app_users row (needed on first
-- acceptance, when the Supabase user has no mirrored profile yet).
create policy users_self_ins on app_users for insert
  with check (id = current_user_id());
