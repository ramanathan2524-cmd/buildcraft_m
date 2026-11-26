# BuildCraft — System Architecture

_Phase 0 deliverable. Status: baseline established._

## 1. Goals & constraints

- Multi-tenant SaaS for AEC, offline-first mobile, AI-embedded.
- Free-tier-compatible (Vercel Hobby + Supabase Free) for non-commercial dev.
- Serverless-first: bounded requests, no long-running processes, durable
  external state, no reliance on local filesystem or in-memory queues.
- Portable: domain logic isolated from hosting/identity/storage/AI adapters so
  the stack can be upgraded without rewriting Flutter or business logic.

## 2. Component diagram (logical)

```
                         ┌────────────────────────────┐
                         │   Flutter app (mobile/tab)  │
                         │  Riverpod · GoRouter · Dio  │
                         │  Drift (encrypted offline)  │
                         └──────────────┬──────────────┘
                                        │ HTTPS /api/v1 (+ Supabase SDK for auth/realtime/storage)
          ┌─────────────────────────────┼──────────────────────────────┐
          │                             │                               │
 ┌────────▼─────────┐        ┌──────────▼───────────┐        ┌──────────▼──────────┐
 │ admin-web (Next) │        │  api (NestJS)        │        │ Supabase Realtime   │
 │  Vercel project1 │        │  Vercel project2     │        │ (private channels)  │
 └──────────────────┘        │  modular monolith    │        └─────────────────────┘
                             │  /api/v1 + OpenAPI   │
                             └─────┬───────────┬────┘
                                   │           │
                     ┌─────────────▼──┐   ┌────▼───────────────┐
                     │ Supabase       │   │ Supabase Storage   │
                     │ Postgres       │   │ (private buckets,   │
                     │ RLS·PostGIS·   │   │  signed URLs)       │
                     │ pgvector       │   └────────────────────┘
                     │ + outbox/jobs  │
                     └───────┬────────┘
                             │ claimed in bounded batches
              ┌──────────────▼───────────────┐      ┌──────────────────────┐
              │ background-worker             │      │ services/ai-processing│
              │ (protected endpoint / cron /  │─────▶│ (FastAPI, local-first │
              │  local poller)                │      │  OCR/CV/ML)           │
              └──────────────┬────────────────┘      └──────────────────────┘
                             │
                     ┌───────▼────────┐
                     │ AI gateway     │  OpenAI / Anthropic / Gemini
                     │ (disabled by   │  (server-side keys, budgets,
                     │  default)      │   prompt-injection defenses)
                     └────────────────┘
```

## 3. Layering (backend)

```
HTTP (controllers, DTO validation, OpenAPI)
  → Application services (use-cases, transactions, authorization)
    → Domain (entities, invariants, workflow state machines)
      → Ports/adapters: db (Prisma/pg), identity (Supabase Auth),
        storage (Supabase Storage), ai (provider abstraction),
        messaging (outbox/realtime)
```

Infrastructure concerns sit behind ports so Supabase/Vercel can be swapped.

## 4. Request → tenant-context flow (security-critical)

1. Client sends `Authorization: Bearer <supabase access token>`.
2. `SupabaseAuthGuard` verifies signature, issuer, audience, expiry.
3. `TenantContextInterceptor` resolves the active org from an explicit
   `X-Org-Id` header (or route) and **independently verifies an active
   membership** in the DB — never trusting a claim alone.
4. Every DB read/write runs inside a transaction that sets
   `SET LOCAL app.current_org = <org>` and `app.current_user` in the **same
   transaction** as the queries, so pooling can't leak context.
5. RLS policies enforce org scoping as defense in depth; the runtime DB role is
   restricted and cannot bypass RLS.
6. Missing/ambiguous org context → **403 deny**, never an unscoped query.

See [docs/security/SECURITY.md](../security/SECURITY.md).

## 5. Offline-first (mobile)

- Encrypted Drift/SQLite local DB; platform secure storage for credentials.
- Local mutation queue with client-generated op IDs + idempotency keys.
- Record versioning, tombstones, dependency-aware processing, exponential
  backoff; conflict detection (no silent overwrite of financial/approval/
  inspection/attendance records).
- Honest sync states: Saved on device · Pending · Uploading · Synced · Requires
  attention · Conflict · Rejected by server. Failed server ops are never
  labeled "saved offline."
- Reauthorization on reconnect; high-risk approvals/finance require online.

## 6. Serverless jobs & scheduling

- Durable `jobs` + `outbox` tables (tenant, actor, type, idempotency key,
  status, attempts, scheduled_at, lease_expires_at, failure_reason).
- Transactional claim of bounded batches; retries; dead-letter; stale-lease
  recovery. Protected cron endpoint (CRON_SECRET) within Hobby limits; local
  poller for dev. Core integrity never depends on exact-time firing.

## 7. Environments

Local (Supabase CLI + Docker) · hosted dev/preview · staging · production.
If free allowances are insufficient for separate hosted envs, local is used for
dev/tests and the hosted free project only for synthetic-data integration.
Never attach untrusted previews to a live customer database.

## 8. ADRs

- [ADR-0001 — Stack selection & free-tier strategy](ADR-0001-stack.md)
