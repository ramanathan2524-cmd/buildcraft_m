# BuildCraft — Master Spec (condensed)

This is the condensed, living reference. The full source specification is the
`BuildCraft_Full_Development_Prompt.txt` the project was commissioned from; this
file summarizes it and must stay consistent with the detailed docs under `docs/`.

## Product

An all-in-one digital operating system for the Architecture, Engineering &
Construction (AEC) industry, covering the full project lifecycle from lead
generation through facility management. Multi-tenant SaaS. India-first,
internationally configurable (currency, language, tax, units, time zone).

**Tagline:** Build smarter. Deliver better.

## Non-negotiable principles

1. **Real product, not a prototype.** No fake buttons, no placeholder screens
   presented as done, no hardcoded dashboard data. (Spec §23)
2. **Security from Phase 1.** Deny-by-default, backend-enforced authorization,
   tenant isolation + RLS as defense in depth. Hiding a UI button is not a
   control. (Spec §14)
3. **Phase by phase.** Never implement everything in one pass. Each phase ships
   functional, tested, documented, integrated features. (Spec §1, §24)
4. **Honesty.** Never claim tests passed without running them; never claim
   unsupported integrations are operational; distinguish verified findings from
   assumptions. (Spec §23, §25)
5. **Free-tier first, commercial gated.** Vercel Hobby + Supabase Free for
   personal/non-commercial dev only. Commercial release requires eligible plans
   and Phase 9 controls. (Spec §5)

## Architecture at a glance

- **Mobile:** single Flutter app, adaptive role-based nav (no per-role codebases).
- **Backend:** NestJS modular monolith on Vercel Functions, `/api/v1`, OpenAPI.
- **Data:** Supabase Postgres (RLS, PostGIS, pgvector), restricted runtime role.
- **Realtime:** Supabase Realtime (private channels, authorization policies).
- **Files:** direct-to-Supabase-Storage, private buckets, signed URLs, two-stage
  reserve→finalize with validation/scan gating.
- **Jobs:** durable Postgres jobs/outbox table; protected cron endpoint; local
  worker in dev. No in-memory queues, no long-running processes.
- **AI:** provider-abstracted gateway (OpenAI/Anthropic/Gemini), disabled by
  default, server-side credentials, RAG with tenant+doc-level authorization,
  prompt-injection defenses, budgets.

## Tenancy hierarchy

`Platform → Organization → Business Unit → Project → Site → Block → Floor → Zone
→ Work Package → Activity → Task`

Every tenant-owned record carries an enforceable organization relationship.
Missing org context **denies** access — it never bypasses filtering.

## Roadmap

See [docs/phases/BACKLOG.md](docs/phases/BACKLOG.md) and
[PROJECT_STATUS.md](PROJECT_STATUS.md). Phases 0–9 as in the source spec §13.

## Related docs

- Architecture → [docs/architecture/ARCHITECTURE.md](docs/architecture/ARCHITECTURE.md)
- Security → [docs/security/SECURITY.md](docs/security/SECURITY.md)
- Data model → [docs/architecture/data-model.md](docs/architecture/data-model.md)
- Threat model → [docs/security/threat-model.md](docs/security/threat-model.md)
- Roles → [docs/security/role-permission-matrix.md](docs/security/role-permission-matrix.md)
