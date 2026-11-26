# BuildCraft — Threat Model

_Phase 0 deliverable. Method: STRIDE over the main data flows + AEC/SaaS-specific
abuse cases. Revisited each phase._

## Assets

- Tenant business data (projects, finances, drawings, attendance, chat).
- Identity & session tokens; device push tokens.
- Files in Storage (drawings, invoices, site photos).
- AI credentials, embeddings, and org documents.
- Platform-admin capabilities.

## Trust boundaries

1. Mobile/web client ↔ API (untrusted client input).
2. API ↔ Postgres (restricted role; RLS boundary).
3. API/worker ↔ Supabase Storage (signed-URL boundary).
4. API ↔ AI providers (data egress boundary).
5. Platform admin ↔ tenant data (privileged-access boundary).
6. Uploaded documents / AI-retrieved text ↔ model (prompt-injection boundary).

## STRIDE summary

| Threat | Example | Mitigation |
|--------|---------|------------|
| **S**poofing | Forged/guessed tokens; enumeration | Supabase Auth, verify sig/iss/aud/exp; independent membership check; enumeration protection |
| **T**ampering | IDOR, cross-tenant id swap, client-set org | Ownership checks per resource; `SET LOCAL` tenant ctx + RLS; server-authoritative org resolution |
| **R**epudiation | "I didn't approve that" | Append-only `audit_log`; approval_events; maker-checker |
| **I**nfo disclosure | Public file URLs; cross-tenant reads; AI leakage | Private buckets + signed URLs; RLS; tenant+doc ACL in RAG query; sensitive-data filtering pre-provider |
| **D**oS | Upload floods, expensive queries, cron loops | Rate limits (atomic, Postgres); request size limits; bounded jobs; recursion guards on cron |
| **E**levation | Role escalation; self-approval; admin over-reach | Deny-by-default RBAC + permission registry; no self-approval; time-limited, audited platform access |

## High-priority AEC/SaaS abuse cases

| # | Abuse case | Control / test |
|---|-----------|----------------|
| A1 | New OTP user auto-joins an org | No auto-assign; restricted onboarding; regression test (§15.1) |
| A2 | Missing org context → unscoped query | Deny on missing context; RLS; test (§15.2) |
| A3 | Client reads internal costs/margins | Field-level restrictions; curated client views; test (§15.3) |
| A4 | Contractor reads other projects | project_members gate; test (§15.7) |
| A5 | Cross-tenant file download via guessed id | Ownership check before signed URL; test (§15.17) |
| A6 | Revoked member keeps syncing offline queue | Reauth on reconnect; membership check; test (§15.18) |
| A7 | Prompt injection in uploaded invoice/drawing | Treat as data; injection defenses; test suite |
| A8 | GPS spoofing to fake attendance | Risk signal (not proof); exception workflow; review |
| A9 | Platform admin browses customer data freely | Time-limited, explicit, audited access (Phase 8) |
| A10 | Realtime subscribe to another tenant's channel | Private channels + authz policy; test unauthorized subscribe |

## Residual risks / assumptions (to track)

- Free-tier lacks managed malware scanning → shared-file feature gated until a
  scanning integration exists (do not claim clean scans).
- Hobby cron timing is coarse → integrity must not depend on exact firing.
- Prisma + transaction pooling needs compatibility verification.
- Indian DPDP/employment/DLT obligations require legal review before production.
