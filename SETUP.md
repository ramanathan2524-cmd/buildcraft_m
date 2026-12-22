# BuildCraft — Setup (zero → running)

One file, every step. Follow top to bottom. Most of the database work is a
**single command** (`scripts/db-setup.sh`); the rest is pasting connection
strings into env files.

There are three apps:

| App | Folder | What it is |
|-----|--------|-----------|
| **API** | `apps/api` | NestJS backend (connects to Postgres as the restricted role) |
| **Admin web** | `apps/admin-web` | Next.js office/admin console |
| **Mobile** | `apps/mobile` | Flutter app for site teams |

All three talk to **one Supabase project** (Postgres + Auth).

---

## 0. Prerequisites (install once)

- **Node 20+** and **pnpm** (`npm i -g pnpm`)
- **PostgreSQL client (`psql`)** — `brew install libpq && brew link --force libpq` (macOS) or `sudo apt-get install -y postgresql-client` (Linux)
- **Flutter** (only if you want to run the mobile app)
- A free **Supabase** account → https://supabase.com

From the repo root, install JS deps once:

```bash
pnpm install
```

---

## 1. Create the Supabase project

1. Go to https://supabase.com/dashboard → **New project**.
2. Pick a name, a strong **database password** (save it), and a region.
3. Wait ~2 minutes for it to provision.

---

## 2. Get your connection string

In the dashboard: **Project Settings → Database → Connection string**.

You'll see two kinds. Pick based on your machine's network:

- **Direct connection** (`db.<project-ref>.supabase.co:5432`) — simplest, but
  Supabase now serves this over **IPv6 only**. Use it only if your network has
  IPv6 (many home/office/CI networks don't).
- **Session pooler** (`...pooler.supabase.com:5432`, username
  `postgres.<project-ref>`) — **works over IPv4**, so this is the safe default
  for most machines. Select **Mode: Session** (not Transaction) for setup.

```
# Direct (IPv6):
postgresql://postgres:<YOUR-DB-PASSWORD>@db.<project-ref>.supabase.co:5432/postgres
# Session pooler (IPv4 — recommended):
postgresql://postgres.<project-ref>:<YOUR-DB-PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres
```

Copy whichever you'll use — this is the **admin** URL (used once, for setup
only). The setup script handles both forms, including the pooler's
`.<project-ref>` username suffix, and prints a matching runtime URL.

> If `db-setup.sh` or the API hangs then fails with "network unreachable" or a
> connection timeout, you're on the IPv6 direct URL without IPv6 — switch to the
> Session pooler URL above.

> Also grab, from **Project Settings → API**: the **Project URL**, the **anon
> (publishable) key**, and the **service_role key**. You'll need these below.

---

## 3. Set up the database — one command

From the repo root, run the setup script with your admin URL. Choose a strong
runtime password (this is what the app itself will use):

```bash
RUNTIME_PASSWORD="<pick-a-strong-password>" \
scripts/db-setup.sh "postgresql://postgres:<YOUR-DB-PASSWORD>@db.<project-ref>.supabase.co:5432/postgres"
```

This applies all 80 migrations, seeds the permission catalog + system roles, and
enables the **`buildcraft_runtime`** login (the restricted role the app connects
as — RLS enforces tenant isolation on it).

When it finishes it prints the **runtime connection string**:

```
postgresql://buildcraft_runtime:<RUNTIME_PASSWORD>@db.<project-ref>.supabase.co:5432/postgres
```

Copy that — it's the API's `DATABASE_URL`.

> ⚠️ The app must connect as **`buildcraft_runtime`**, never the `postgres`
> superuser. RLS/tenant isolation only applies to the restricted role.

---

## 4. Create your first login user (Supabase Auth)

Auth is **email + password** via Supabase.

1. Dashboard → **Authentication → Users → Add user** → give an email + password,
   and tick **Auto Confirm User**.
2. Copy that user's **UUID** (click the user; it's the `id`).

To make that user an **organization owner** of the demo org (Acme), run:

```sql
insert into app_users (id, email, display_name)
values ('<USER-UUID>', '<their-email>', 'Owner')
on conflict (id) do nothing;

with m as (
  insert into memberships (org_id, user_id, status, primary_role)
  values ('11111111-1111-1111-1111-111111111111', '<USER-UUID>', 'active', 'OrganizationOwner')
  on conflict (org_id, user_id) do update set status = 'active', primary_role = 'OrganizationOwner'
  returning id
)
insert into membership_roles (membership_id, role_id)
select m.id, '00000000-0000-0000-0000-0000000000a1' from m
on conflict do nothing;
```

> Prefer a clean org instead of the demo data? Skip the SQL above, sign in, and
> use the in-app **"Start a new organization"** flow — it provisions a fresh org
> with you as owner.

---

## 5. Configure & run the API (`apps/api`)

Create `apps/api/.env`:

```bash
# Restricted runtime connection string from step 3
DATABASE_URL=postgresql://buildcraft_runtime:<RUNTIME_PASSWORD>@db.<project-ref>.supabase.co:5432/postgres

# From Supabase → Project Settings → API
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_JWKS_URL=https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json
SUPABASE_SERVICE_ROLE_KEY=<service_role key>

# The address the admin web runs on; the browser is blocked without it
ALLOWED_ORIGINS=http://localhost:3001

PORT=3000
```

Run it:

```bash
pnpm --filter @buildcraft/api dev
# API on http://localhost:3000  (routes under /api/v1)
```

---

## 6. Configure & run the admin web (`apps/admin-web`)

Create `apps/admin-web/.env.local`:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon/publishable key>
NEXT_PUBLIC_API_BASE_URL=http://localhost:3000
```

Run it:

```bash
pnpm --filter @buildcraft/admin-web dev
# Admin on http://localhost:3001  (or whatever Next prints)
```

---

## 7. Run the mobile app (`apps/mobile`)

Live data (needs the API + Supabase from above):

```bash
cd apps/mobile
flutter run -d chrome \
  --dart-define=SUPABASE_URL=https://<project-ref>.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=<anon/publishable key> \
  --dart-define=API_BASE_URL=http://localhost:3000
```

Just want to see the UI with no backend? Preview mode bypasses auth:

```bash
cd apps/mobile
flutter run -d chrome --dart-define=PREVIEW=true
```

---

## 8. Sign in

Open the mobile app or admin web, sign in with the email/password from step 4,
and you're in as the organization owner.

---

## Troubleshooting

| Symptom | Fix |
|--------|-----|
| `psql: command not found` | Install the Postgres client (step 0). |
| Script stops on a migration | You're pointing at a **non-empty** DB. Migrations need a fresh database — use a new Supabase project (or a fresh schema). |
| API starts but every request is empty / 403 | You're connecting as `postgres` instead of `buildcraft_runtime`, or the JWT issuer/JWKS URL doesn't match your project. |
| Login fails | The user isn't **confirmed** in Supabase Auth, or `SUPABASE_URL`/anon key don't match the project. |
| "No active organization" after login | The user has no membership — run the SQL in step 4, or use "Start a new organization". |

For production hosting (Vercel + Supabase, cron, storage, go-live checklist) see
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).
