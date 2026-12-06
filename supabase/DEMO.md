# BuildCraft — demo setup (make login work)

This gets a fresh Supabase database to the point where you can **sign in** to the
admin web app with a seeded account.

## Why login needs three steps, not just migrations

- `supabase/migrations/*.sql` build the **schema + RLS** (the restricted
  `buildcraft_runtime` role the API runs as — created `NOLOGIN`).
- `supabase/seed.sql` inserts the **orgs, app_users, roles and sample data** with
  **fixed UUIDs**.
- Supabase **Auth (GoTrue)** issues the JWT at login. The API trusts the JWT
  `sub` and matches it to `memberships.user_id`, so `auth.users.id` **must equal**
  the seeded `app_users.id`. The main seed does *not* create auth identities —
  `supabase/seed_auth.sql` does, with the matching UUIDs and one demo password.

## Demo accounts

All share the password **`demo123456`**:

| Email | Role | Org |
|---|---|---|
| `owner@acme.test` | Organization owner (full access) | Acme |
| `engineer@acme.test` | Site engineer | Acme |
| `client@acme.test` | Client (project-scoped read) | Acme |
| `worker@acme.test` | Field worker | Acme |
| `owner@globex.test` | Owner (second tenant, for isolation demos) | Globex |

---

## Option A — Local Supabase (recommended for a dev demo)

Needs **Docker Desktop** running and the **Supabase CLI**
(`brew install supabase/tap/supabase`).

```bash
cd /Users/ram/buildcraft
supabase start                 # boots Postgres + Auth + Studio in Docker
supabase db reset              # runs ALL migrations, then seed.sql + seed_auth.sql
```

`supabase start` prints the local **API URL**, **anon key** and **service_role
key**. Then point the apps at it:

```bash
# apps/admin-web/.env.local
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key from `supabase start`>
NEXT_PUBLIC_API_BASE_URL=http://localhost:3000

# .env  (API — repo root; copy from .env.example and fill)
SUPABASE_URL=http://127.0.0.1:54321
AUTH_JWT_ISSUER=http://127.0.0.1:54321/auth/v1
DATABASE_URL=postgresql://buildcraft_runtime:<pw>@127.0.0.1:54322/postgres
MIGRATION_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

The runtime role is created `NOLOGIN`; give it a login + password once:

```bash
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  -c "alter role buildcraft_runtime with login password 'runtime-demo';"
# then use that password in DATABASE_URL above
```

Start the API and web app, open the login page, sign in as `owner@acme.test` /
`demo123456`.

---

## Option B — Hosted Supabase project (for a shared demo URL)

1. Create a project at <https://supabase.com> (free tier is fine).
2. **Project settings → Database → Connection string → URI** (the direct
   `:5432` one, *not* the `:6543` pooler). That is your privileged `postgres`
   connection.
3. Apply everything:

   ```bash
   cd /Users/ram/buildcraft
   DATABASE_URL='postgresql://postgres:<pw>@db.<ref>.supabase.co:5432/postgres' \
     ./scripts/demo-migrate.sh
   ```

   (Or paste `supabase/migrations/*.sql` in order, then `seed.sql`, then
   `seed_auth.sql`, into the **SQL Editor** — the script just does this for you.)
4. Enable the API's restricted role to log in, and set its password:

   ```sql
   -- in the SQL Editor
   alter role buildcraft_runtime with login password 'runtime-demo';
   ```
5. Configure the apps:
   - `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_URL` → `https://<ref>.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` → Project settings → API → anon key
   - `AUTH_JWT_ISSUER` → `https://<ref>.supabase.co/auth/v1`
   - `DATABASE_URL` → `postgresql://buildcraft_runtime:runtime-demo@db.<ref>.supabase.co:5432/postgres`
6. In **Authentication → URL Configuration**, add your web app origin to the
   redirect URLs. Sign in as `owner@acme.test` / `demo123456`.

---

## Notes

- `seed_auth.sql` is **demo-only** — it sets a shared, known password. Never load
  it against a real tenant database. Change the password in the file (or rotate
  it in the dashboard) for anything shared publicly.
- It is idempotent (re-asserts the password on re-run) and **no-ops** when the
  `auth` schema is absent, so it is safe in the plain-Postgres RLS test harness.
- Email confirmation is enabled in `config.toml`; the seeded users are inserted
  **pre-confirmed** (`email_confirmed_at` set), so no inbox step is needed.
