# ADR-0001 — Technology stack & free-tier strategy

- **Status:** Accepted
- **Date:** 2026-11-27
- **Context phase:** 0

## Context

BuildCraft must be a production-grade multi-tenant AEC SaaS, but initial
development is personal/non-commercial on free tiers. We need a stack that is
(a) secure and serverless-compatible, (b) runnable on Vercel Hobby + Supabase
Free, and (c) portable to commercial plans without rewriting Flutter or domain
logic.

## Decision

| Concern | Choice | Rationale |
|---------|--------|-----------|
| Mobile | Flutter + Riverpod + GoRouter + Dio + Drift | Single codebase, adaptive role nav, mandated by spec; strong offline story. |
| API | NestJS (TS) on Vercel Functions, `/api/v1` | Modular monolith with DI; official Vercel integration; OpenAPI generation. |
| Web portal | Next.js (TS), separate Vercel project | Same monorepo, independent deploy. |
| DB | Supabase Postgres | RLS, PostGIS, pgvector, Auth, Storage, Realtime in one free tier. |
| ORM | Prisma (+ narrow `pg` for advanced SQL) | One authoritative migration history incl. RLS/extensions. |
| Identity | Supabase Auth | Managed tokens, rotation, reuse protection; no custom hashing. |
| Pooling | Supavisor | Serverless-safe; tenant context set per-transaction, never session. |
| Jobs | Postgres jobs/outbox + protected cron | No in-memory queues; survives serverless. Redis optional later. |
| Files | Direct-to-Storage, private buckets, signed URLs | Vercel function limits unfit for large binaries. |
| AI | Provider abstraction, disabled by default | Cost/privacy control; no provider assumed free/unlimited. |
| Heavy ML | Python + FastAPI, local-first | Avoid paid GPU in early phases. |

## Consequences

**Positive:** free to develop; secure defaults; portable; serverless-safe.

**Constraints / risks (tracked in the free-tier register):**
- Hobby is non-commercial only; commercial use requires an upgrade + Phase 9.
- Hobby cron is coarse (no guaranteed sub-daily/exact timing) → jobs must be
  idempotent and not depend on precise firing.
- Function execution/time/body limits → no large-binary proxying, split long AI/
  OCR/export work into resumable batches or run on a local worker.
- Free DB/storage/egress/realtime quotas are operational limits, not unlimited.
- Prisma + transaction pooling compatibility (prepared statements) must be
  verified against Supavisor before relying on it.

## Free-tier exit strategy

Preserve portable Postgres schemas, file manifests, domain services, and API
contracts. Introduce dedicated workers, managed queues, higher quotas, stronger
observability, and enterprise controls only when needed and approved. **No AWS
migration is mandatory.**

## References to verify during implementation

- https://vercel.com/docs/frameworks/backend/nestjs
- https://vercel.com/docs/functions/limitations
- https://vercel.com/docs/cron-jobs/usage-and-pricing
- https://supabase.com/docs/guides/database/connecting-to-postgres
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/storage/security/access-control
- https://supabase.com/docs/guides/realtime/authorization
