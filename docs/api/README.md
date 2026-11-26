# BuildCraft API

- Base path: `/api/v1`
- Transport: HTTPS; JSON.
- Auth: `Authorization: Bearer <Supabase access token>` on all non-public routes.
- Tenant: `X-Org-Id: <org uuid>` required on tenant-scoped routes; membership is
  verified server-side (a claim alone never grants access).
- Idempotency: `Idempotency-Key` header honored on mutating routes.
- OpenAPI: generated from NestJS decorators → `packages/api-contracts` →
  Dart/TypeScript clients.

## Conventions

- Errors: RFC-7807-style problem+json `{ type, title, status, detail, errors[] }`.
- Pagination: cursor-based `?cursor=&limit=` (max 100).
- Concurrency: send `If-Match: <version>`; `409` on version conflict.
- Rate limits: `429` with `Retry-After`.

## Endpoints implemented so far (Phase 1 skeleton)

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| GET | `/api/v1/health` | none | Liveness; no secrets, no DB writes |
| GET | `/api/v1/health/ready` | none | Readiness (DB reachable) |
| GET | `/api/v1/me` | bearer | Current user + memberships (planned) |
| GET | `/api/v1/organizations` | bearer | Orgs the caller is an active member of (planned) |

> Endpoints marked "planned" have DTOs/contracts drafted; handlers are partial.
> See [PROJECT_STATUS.md](../../PROJECT_STATUS.md).

## Security notes

Every tenant-scoped handler runs inside a transaction that sets `app.current_org`
and `app.current_user` via `SET LOCAL` **before** the protected queries, so RLS
applies even under connection pooling. See
[../security/SECURITY.md](../security/SECURITY.md).
