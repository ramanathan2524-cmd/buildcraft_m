# BuildCraft

**Build smarter. Deliver better.**

An AI-powered, multi-tenant construction & architecture management platform (SaaS).

> **Status:** Phase 0 complete (discovery, architecture, security design). Phase 1 foundation scaffolding in progress. This is **not** production-ready. See [PROJECT_STATUS.md](./PROJECT_STATUS.md) for the authoritative, honest state of every phase.

---

## What this repo is

A monorepo for the BuildCraft product ecosystem, built on a **free-tier-compatible Vercel + Supabase stack** for personal/non-commercial development. Commercial deployment is gated — see [docs/architecture/ADR-0001-stack.md](./docs/architecture/ADR-0001-stack.md) and the free-tier exit strategy.

## Layout

| Path | Purpose | Stack |
|------|---------|-------|
| `apps/mobile` | Single Flutter app, adaptive role-based | Flutter / Dart, Riverpod, GoRouter, Dio, Drift |
| `apps/admin-web` | Admin & management web portal | Next.js + TypeScript |
| `apps/api` | Modular monolith HTTP API (`/api/v1`) | NestJS + TypeScript (Vercel Functions) |
| `apps/background-worker` | Durable job runner (invoked by protected endpoint / local worker) | TypeScript |
| `services/ai-processing` | Heavy ML / OCR / CV workloads (local-first) | Python + FastAPI |
| `packages/api-contracts` | Shared OpenAPI + generated clients | TypeScript / Dart |
| `packages/design-tokens` | Brand tokens shared by web + mobile | JSON + TS |
| `packages/localization` | ARB / i18n source strings | ARB |
| `packages/shared-config` | Shared lint/tsconfig/env schema | TS |
| `supabase/` | Authoritative migrations, RLS policies, seed data | SQL |
| `docs/` | Architecture, security, API, phase reports | Markdown |

## Quick start (local)

Prerequisites: Node 24 (`.nvmrc`), pnpm 10, Docker, Supabase CLI, Flutter (for mobile).

```bash
pnpm install
cp .env.example .env            # fill in local values — never commit .env
supabase start                  # local Postgres + Auth + Storage
supabase db reset               # apply migrations + seed
pnpm --filter @buildcraft/api dev
```

See [docs/phases/PHASE_0_REPORT.md](./docs/phases/PHASE_0_REPORT.md) for the full setup and the free-tier limitations register.

## Core documents

- [PROJECT_STATUS.md](./PROJECT_STATUS.md) — live status of all phases
- [MASTER_SPEC.md](./MASTER_SPEC.md) — condensed product spec + source reference
- [docs/architecture/ARCHITECTURE.md](./docs/architecture/ARCHITECTURE.md)
- [docs/security/SECURITY.md](./docs/security/SECURITY.md)
- [docs/security/threat-model.md](./docs/security/threat-model.md)
- [docs/security/role-permission-matrix.md](./docs/security/role-permission-matrix.md)
- [docs/architecture/data-model.md](./docs/architecture/data-model.md)

## License & commercial use

Vercel Hobby and Supabase Free are used for **personal, non-commercial development only**. Commercial release requires an eligible hosting plan and the production controls listed in Phase 9.
