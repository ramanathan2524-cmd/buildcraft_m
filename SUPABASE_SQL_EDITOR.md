# Supabase setup — the no-terminal way (paste one file)

This is the simplest path: **no `psql`, no scripts, no terminal.** You paste one
SQL file into the Supabase dashboard and everything is created — all 126 tables,
row-level security, the permission catalog, system roles, and demo data.

> Verified end-to-end: this exact file was run against a fresh database and
> produced 127 tables (126 with RLS), 147 permissions, 4 system roles, 2 demo
> orgs, and the restricted login — with no errors.

---

## Step 1 — Create the project

1. https://supabase.com/dashboard → **New project**.
2. Choose a name, a strong **database password** (save it), a region.
3. Wait ~2 minutes for it to provision.

## Step 2 — Open the file

Open [`supabase/bundle/buildcraft_full_setup.sql`](supabase/bundle/buildcraft_full_setup.sql)
in this repo. Before you paste it, change **one line** at the very bottom:

```sql
alter role buildcraft_runtime with login password 'CHANGE_ME_TO_A_STRONG_PASSWORD';
```

Replace `CHANGE_ME_TO_A_STRONG_PASSWORD` with a strong password and **save it** —
this is the password the app uses to connect.

## Step 3 — Run it

1. In the Supabase dashboard: **SQL Editor** → **New query**.
2. Paste the whole file. Click **Run**.
3. It finishes in a few seconds. You may see a harmless yellow notice about
   `pgcrypto already exists` and a few PostGIS `spatial_ref_sys` warnings —
   those are expected and safe. As long as there's no red **ERROR**, you're done.

That's it — the database is fully built.

### Turn off the Data API

BuildCraft never uses Supabase's auto-generated table API, so switch it off:
**Project Settings → Data API → disable**. Login and file storage keep working.
The SQL also removes the public roles' access to every BuildCraft table, but it
cannot change PostGIS's `spatial_ref_sys` table, which Supabase owns.

### Database already set up?

Do not paste the full file again. Run the ones you have not run yet, in this
order. None of them deletes data.

1. [`0082_lock_down_data_api.sql`](supabase/migrations/0082_lock_down_data_api.sql):
   closes public access to your tables. Safe to run twice.
2. [`0083_chat_tags_and_files.sql`](supabase/migrations/0083_chat_tags_and_files.sql):
   tags, files and voice messages in chat. Run once.
3. [`0084_land_register.sql`](supabase/migrations/0084_land_register.sql):
   the land map. Run once.
4. [`0085_building_plans.sql`](supabase/migrations/0085_building_plans.sql):
   building cost and rules plans. Run once.
5. [`0086_permits.sql`](supabase/migrations/0086_permits.sql):
   government permits. Run once.
6. [`0087_studio_tools.sql`](supabase/migrations/0087_studio_tools.sql):
   project progress, Vastu, quotation checks, vendor scores, investors and
   property radar. Run once.

### Check the storage bucket

Chat files and site photos use a **private** bucket named `media`. The SQL
creates it. If **Storage** does not list it, create it there with **Public
bucket** switched off.

## Step 4 — Create your first login user

Auth is **email + password**.

1. Dashboard → **Authentication → Users → Add user** → email + password, tick
   **Auto Confirm User**.
2. Click the user and copy their **UUID** (`id`).
3. SQL Editor → **New query** → paste this (replace the two placeholders) → Run:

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

This makes you the owner of the demo **Acme** organization. (Prefer a clean org?
Skip this, sign in, and use the app's **"Start a new organization"** flow.)

## Step 5 — Point the apps at Supabase

From **Project Settings → API** copy the **Project URL**, **anon key**, and
**service_role key**. From **Project Settings → Database → Connection string**
copy the **Session pooler** URI (works over IPv4) and swap the username/password
for `buildcraft_runtime` + the password you set in step 2:

```
postgresql://buildcraft_runtime.<project-ref>:<YOUR-RUNTIME-PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres
```

Then fill the env files (see [`SETUP.md`](SETUP.md) §5–§7):

- **API** `apps/api/.env`: `DATABASE_URL` (the runtime URL above), `SUPABASE_URL`,
  `SUPABASE_JWKS_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PORT=3000`.
- **Admin web** `apps/admin-web/.env.local`: `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_API_BASE_URL`.
- **Mobile**: `--dart-define` the Supabase URL + anon key + API base URL.

> ⚠️ The app must connect as **`buildcraft_runtime`**, never the `postgres`
> superuser — RLS/tenant isolation only applies to the restricted role.

---

## Prefer one command instead of pasting?

If you have a terminal with `psql`, `scripts/db-setup.sh` does steps 2–3 (and
derives the runtime URL for you) in a single command. See [`SETUP.md`](SETUP.md) §3.

## Want me (Claude) to run it for you?

I can — see the note in the chat. The trade-off: you'd paste a database
connection string into the chat, so you should **rotate that password afterward**.
The paste-one-file method above keeps your credentials entirely on your side.
