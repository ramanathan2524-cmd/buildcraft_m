-- ============================================================================
-- BuildCraft 0002 — platform cross-cutting tables:
-- audit log, reliable-event outbox, durable jobs, notifications, device tokens,
-- sync operations, and the reusable approval/workflow engine (spec §17).
-- ============================================================================

-- Append-only audit log (no updates/deletes permitted via RLS)
create table audit_log (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid references organizations(id) on delete set null,
  actor_id      uuid references app_users(id),
  action        text not null,
  resource_type text not null,
  resource_id   uuid,
  before        jsonb,
  after         jsonb,
  ip            inet,
  created_at    timestamptz not null default now()
);
create index idx_audit_org on audit_log(org_id, created_at desc);

-- Transactional outbox for reliable async events
create table outbox (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid references organizations(id) on delete cascade,
  event_type    text not null,
  payload       jsonb not null,
  status        text not null default 'pending'
                check (status in ('pending','published','failed')),
  created_at    timestamptz not null default now(),
  published_at  timestamptz
);
create index idx_outbox_pending on outbox(status, created_at) where status = 'pending';

-- Durable jobs: claimed in bounded batches, idempotent, lease-based
create table jobs (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid references organizations(id) on delete cascade,
  type             text not null,
  idempotency_key  text unique,
  status           text not null default 'pending'
                   check (status in ('pending','claimed','done','failed','dead')),
  attempts         int not null default 0,
  max_attempts     int not null default 5,
  payload          jsonb not null default '{}'::jsonb,
  scheduled_at     timestamptz not null default now(),
  lease_expires_at timestamptz,
  failure_reason   text,
  created_at       timestamptz not null default now()
);
create index idx_jobs_claimable on jobs(status, scheduled_at)
  where status in ('pending','claimed');

create table notifications (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  user_id     uuid not null references app_users(id) on delete cascade,
  type        text not null,
  payload     jsonb not null default '{}'::jsonb,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index idx_notif_user on notifications(user_id, read_at);

create table device_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references app_users(id) on delete cascade,
  platform    text not null check (platform in ('android','ios','web')),
  token       text not null,
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  unique (user_id, token)
);

create table sync_operations (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  user_id       uuid not null references app_users(id) on delete cascade,
  client_op_id  text not null,
  resource_type text not null,
  status        text not null default 'pending'
                check (status in ('pending','applied','rejected','conflict')),
  detail        jsonb,
  created_at    timestamptz not null default now(),
  unique (user_id, client_op_id)   -- idempotent replay protection
);

-- --------------------------------------------------------------------------
-- Reusable approval / workflow engine (explicit state machines)
-- --------------------------------------------------------------------------
create table workflows (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  key         text not null,
  definition  jsonb not null,            -- states, transitions, approver rules
  created_at  timestamptz not null default now(),
  unique (org_id, key)
);

create table approval_requests (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  workflow_key  text not null,
  resource_type text not null,
  resource_id   uuid not null,
  state         text not null default 'pending',
  amount        numeric(18,4),
  created_by    uuid references app_users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       int not null default 1
);
create index idx_appr_org on approval_requests(org_id, state);
create trigger trg_appr_updated before update on approval_requests
  for each row execute function set_updated_at();

create table approval_steps (
  id            uuid primary key default gen_random_uuid(),
  request_id    uuid not null references approval_requests(id) on delete cascade,
  step_index    int not null,
  approver_type text not null check (approver_type in ('role','user')),
  approver_ref  text not null,            -- role key or user id
  state         text not null default 'pending'
                check (state in ('pending','approved','rejected','skipped')),
  acted_by      uuid references app_users(id),
  acted_at      timestamptz,
  comment       text,
  unique (request_id, step_index)
);

create table approval_events (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references approval_requests(id) on delete cascade,
  from_state  text,
  to_state    text not null,
  actor_id    uuid references app_users(id),
  at          timestamptz not null default now()
);
