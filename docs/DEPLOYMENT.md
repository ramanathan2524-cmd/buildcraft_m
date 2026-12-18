# BuildCraft — Deployment & Hosting Runbook

Operational, step-by-step guide to standing up BuildCraft on the intended stack:
**Supabase** (Postgres + Auth + Storage) and **Vercel** (two projects: the
Next.js admin web and the NestJS API). Consistent with
[ADR-0001](architecture/ADR-0001-stack.md) and the Phase 0 limitations register.

> Security spine: the API connects to Postgres as the **restricted
> `buildcraft_runtime` role** (RLS-enforced), never the Supabase superuser.
> Getting this right is the single most important step — see §3.

---

## 1. Prerequisites

- A Supabase account + one project per environment (staging, production).
- A Vercel account (Hobby is **non-commercial only**; upgrade before charging
  customers — commercial launch is gated to Phase 9).
- Local tools: Node 24, pnpm 10, Docker, the Supabase CLI. (Flutter for mobile.)
- The repo cloned, `pnpm install` run, and all suites green locally:
  `bash scripts/validate-db.sh && bash scripts/validate-e2e.sh && pnpm -r typecheck`.

---

## 2. Create the Supabase project

1. Create a new Supabase project; note the **project ref**, **region**, and the
   **database password** (the `postgres` superuser password).
2. From **Project Settings → API**, copy:
   - `Project URL` → `SUPABASE_URL`
   - `anon`/publishable key → `SUPABASE_PUBLISHABLE_KEY` (safe for clients)
   - `service_role`/secret key → `SUPABASE_SECRET_KEY` (**server only**)
3. From **Project Settings → Database**, copy both connection strings:
   - **Session / direct** (port 5432) → used for migrations.
   - **Transaction pooler / Supavisor** (port 6543) → used by the API at runtime.

---

## 3. Apply migrations, seed reference data, and lock down the runtime role

Migrations are plain SQL in `supabase/migrations/`, applied in zero-padded
filename order. Two equivalent ways to apply them:

**Option A — Supabase CLI (recommended):**
```bash
supabase link --project-ref <your-project-ref>
supabase db push            # applies every migration in order
```

**Option B — psql glob (what CI does):**
```bash
export ADMIN="psql '<SESSION_DIRECT_CONNECTION_STRING>'"
for f in supabase/migrations/*.sql; do $ADMIN -v ON_ERROR_STOP=1 -f "$f"; done
```

Then load the **reference data** the app needs (permission catalog, system roles,
plan catalog is already in the migration; the plan catalog + permissions are
required in every environment). The demo orgs/users in `seed.sql` are for
dev/staging only — do **not** seed them into production:

```bash
# Dev/staging only — includes demo orgs Acme & Globex:
$ADMIN -f supabase/seed.sql
```

> For production, extract just the `permissions`, system `roles`,
> `role_permissions`, and `plans` inserts from `seed.sql` into a `seed.prod.sql`
> (no demo orgs/users/subscriptions) and load that instead. The permission
> catalog and the plan catalog are not optional — the app authorizes against them.

**Create the runtime role's password and enable login.** Migration `0003`
creates `buildcraft_runtime` as `nologin noinherit nosuperuser`. Give it a strong
password and login right (run as the `postgres` superuser):

```sql
alter role buildcraft_runtime with login password '<STRONG_RANDOM_SECRET>';
```

Build the API's `DATABASE_URL` from the **Supavisor transaction** host, as the
`buildcraft_runtime` user, with that password:

```
postgresql://buildcraft_runtime:<STRONG_RANDOM_SECRET>@<pooler-host>:6543/postgres?pgbouncer=true
```

> Why: tenant context is set per-transaction with `SET LOCAL` (never per
> session), which is Supavisor-transaction-pooling safe. The superuser bypasses
> RLS — using it at runtime would break tenant isolation.

---

## 4. Storage buckets

Create **private** buckets for the modules that store binaries (site media,
drawings, documents, handover packages). Access is always via short-lived signed
URLs minted by the API — never public buckets. (Direct-to-Storage upload keeps
large binaries off the serverless function path.)

---

## 5. Vercel project 1 — admin web (`apps/admin-web`)

- New Vercel project, **Root Directory** = `apps/admin-web`, framework **Next.js**.
- Build uses the monorepo install; ensure pnpm is detected (it is, from the root
  `pnpm-lock.yaml`).
- Environment variables:

  | Variable | Value |
  |----------|-------|
  | `NEXT_PUBLIC_API_BASE_URL` | the API project's URL (see §6), e.g. `https://api.yourdomain.com` |
  | `NEXT_PUBLIC_SUPABASE_URL` | `SUPABASE_URL` |
  | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `SUPABASE_PUBLISHABLE_KEY` |

  (Match the exact names in `apps/admin-web/src/lib/env.ts`.)

---

## 6. Vercel project 2 — API (`apps/api`)

- New Vercel project, **Root Directory** = `apps/api`, using Vercel's official
  NestJS backend integration (see ADR-0001 references).
- Environment variables (server-side; never prefixed `NEXT_PUBLIC_`):

  | Variable | Value / notes |
  |----------|---------------|
  | `APP_ENV` | `production` |
  | `DATABASE_URL` | runtime role via **Supavisor transaction** pooler (§3) |
  | `MIGRATION_DATABASE_URL` | session/direct connection (used by CI/migrations, not the running app) |
  | `SUPABASE_URL` | project URL |
  | `SUPABASE_SECRET_KEY` | service role — server only |
  | `AUTH_JWT_ISSUER` | `<SUPABASE_URL>/auth/v1` |
  | `AUTH_JWT_AUDIENCE` | `authenticated` |
  | `ALLOWED_ORIGINS` | the admin-web origin(s), comma-separated |
  | `CRON_SECRET` | strong secret stored for the cron caller (see §7) |
  | `JOB_BATCH_SIZE` / `JOB_TIME_BUDGET_MS` | keep defaults unless tuning |
  | `MOCK_PAYMENT_WEBHOOK_SECRET` | signing secret for the built-in mock payment provider's webhooks (see §7a). Replace the whole provider when going live on a real gateway. |
  | `PLATFORM_ADMIN_KEY` | strong secret authorizing the cross-tenant account-purge sweep (see §7b). The endpoint fails closed when unset. |
  | `FCM_*`, `SMTP_URL`, `SENTRY_DSN`, `AI_*` | optional; leave blank/`AI_ENABLED=false` to keep disabled |

- The API serves everything under `/api/v1` and emits baseline security headers
  on every response (CSP, HSTS over HTTPS, nosniff, DENY framing).

---

## 7. Background jobs & cron

Durable work (PPM generation, the portfolio alerts sweep, webhook dispatch,
retention prune, report snapshots) runs via Postgres-backed jobs drained by a
**tick** endpoint — no in-memory queues, so it survives serverless:

```
POST /api/v1/scheduled-jobs/tick        (requires the `jobs:run` permission)
```

Wire a scheduler (Vercel Cron, or any external cron) to call it on a cadence
(e.g. every 15 min). Authenticate the caller with a **scoped API key** minted in
the app (API keys → scope `jobs:run`); send it as `Authorization: Bearer <key>`
and the org via the key's binding. Jobs are idempotent, so exact firing time is
not required (Hobby cron is coarse).

The tick is **per-org**: schedule one caller per org whose jobs run. Job kinds:
`ppm_run`, `portfolio_alerts`, `webhook_dispatch`, `retention_sweep`,
`report_snapshot`, and `subscription_billing` (auto-renews a subscription once
its billing period closes, issuing the next invoice).

### 7a. Payments webhook (provider → API)

Settling a subscription invoice is asynchronous. A client opens a checkout
(`POST /api/v1/subscription/invoices/:id/checkout`, `subscription:manage`), which
returns a provider intent + client secret; the provider later confirms with a
signed callback to the **public** endpoint:

```
POST /api/v1/public/payments/webhook    (no auth; authenticity is the signed body)
```

The built-in **mock** provider signs `${t}.${rawBody}` with HMAC-SHA256 under
`MOCK_PAYMENT_WEBHOOK_SECRET`, carried as `x-payment-signature: t=<unix>,v1=<hex>`
— the same shape Stripe uses. To go live, implement the `PaymentProvider`
interface for your gateway and bind it to `PAYMENT_PROVIDER` in
`payments.module.ts`; the schema, routes, service and tests are unchanged.
Point the gateway's webhook at the URL above and set its signing secret.

### 7b. Account-purge sweep (cross-tenant; platform)

A closed account (`POST /api/v1/account/close`) is reversible for a 30-day grace
period, after which it may be **irreversibly purged** (the org row is deleted;
ON DELETE CASCADE erases the whole tenant). Purge is cross-tenant, so it is NOT
part of the per-org tick. Drive it with a platform cron calling:

```
POST /api/v1/platform/account-purge/tick   (header: x-platform-key: <PLATFORM_ADMIN_KEY>)
```

It purges every grace-lapsed org and fails closed when `PLATFORM_ADMIN_KEY` is
unset. (An org owner can also purge their own org once eligible from
`/dashboard/subscription`.) Schedule it daily. A SECURITY DEFINER function
re-checks the precondition, so a live or in-grace tenant can never be erased.

### 7c. Platform operator console (cross-tenant, read)

The same `PLATFORM_ADMIN_KEY` authorizes read-only cross-tenant reporting for
running the SaaS:

```
GET /api/v1/platform/overview        (header: x-platform-key: <PLATFORM_ADMIN_KEY>)
GET /api/v1/platform/organizations   (same header; ?limit=1..500)
```

`overview` returns org/subscription counts, the purge queue size and estimated
MRR; `organizations` lists every tenant with its plan, lifecycle and closure
state. These are **not** part of any tenant and are never exposed to an org
user — call them from an internal operator tool, not the tenant admin web.

---

## 8. Go-live checklist (Phase 9)

- [ ] Migrations applied; `buildcraft_runtime` password set; API uses the pooler
      URL as that role (verify a tenant cannot read another tenant's data).
- [ ] Production reference data loaded (permissions, roles, role_permissions,
      plans) **without** demo orgs.
- [ ] Both Vercel projects deploy green; admin-web can sign in and reach the API.
- [ ] CORS `ALLOWED_ORIGINS` set to the real web origin(s) only.
- [ ] Storage buckets private; signed-URL flows verified.
- [ ] Cron hitting `/scheduled-jobs/tick` with a `jobs:run`-scoped key.
- [ ] Platform cron hitting `/platform/account-purge/tick` with `PLATFORM_ADMIN_KEY`
      (fails closed if the key is unset), if automatic purge is desired.
- [ ] Payment provider wired: either a real adapter bound to `PAYMENT_PROVIDER`
      with its gateway webhook pointed at `/public/payments/webhook`, or the mock
      provider with `MOCK_PAYMENT_WEBHOOK_SECRET` set (non-production only).
- [ ] `SENTRY_DSN` (or your monitor) set; alerting on 5xx and job failures.
- [ ] Subscription plans reviewed; each real org provisioned with a subscription
      (see Phase 8 — `/dashboard/subscription`).
- [ ] Upgrade Vercel off Hobby before any commercial/paid use.
- [ ] Backup/restore and a tenant-isolation spot-check rehearsed.
- [ ] Remaining Phase 9 activities (pen test, load/perf test, DR drill,
      accessibility & app-store compliance, pilot) scheduled — these are human/ops
      activities, not code, and are tracked in the backlog.

---

## 9. Mobile (`apps/mobile`, Flutter)

The Flutter app analyzes clean and its tests pass. To ship:
```bash
cd apps/mobile
flutter pub get
flutter analyze && flutter test
flutter build apk   # Android; or: flutter build ipa (needs macOS + Apple signing)
```
Point the app at production via its `--dart-define`d env (`apps/mobile/lib/core/env.dart`):
`API_BASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`. Keep FCM/service-account
credentials out of the client build.

---

## 10. Rollback

Each deploy is a Vercel immutable deployment — roll back by promoting a previous
deployment. For the database, migrations are forward-only: to undo a schema
change, write a new higher-numbered compensating migration (never edit or delete
an applied one). Take a Supabase backup before a risky migration.
