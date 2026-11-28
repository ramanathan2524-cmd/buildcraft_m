# BuildCraft — Project Status

**Authoritative, honest status of every phase.** Updated at the end of each work session. If something is not listed as "Done ✅", it is not done. Nothing here is claimed as production-ready.

_Last updated: 2026-11-27_

---

## Legend

- ✅ Done — implemented, reviewed, and (where claimed) tested
- 🟡 In progress — partially implemented
- ⬜ Not started
- 🔒 Gated — deliberately deferred/disabled pending credentials, approval, or a prerequisite

---

## Phase overview

| Phase | Title | Status |
|-------|-------|--------|
| 0 | Discovery, architecture & security audit | ✅ Done |
| 1 | Core foundation | 🟡 In progress (scaffold + DB/RLS + API skeleton) |
| 2 | Core construction site operations | 🟡 Core modules done (attendance, tasks, media, issues, safety, inspections, daily reports, approvals, notifications, chat); push delivery + richer sub-features remain |
| 3 | Architecture, engineering & document management | 🟡 In progress (drawing register + revisions + approval/superseding) |
| 4 | Procurement, inventory & equipment | 🟡 In progress (vendors + material requests + approval) |
| 5 | Planning, estimation, contracts & finance | 🟡 In progress (estimates/BOQ + cost codes + budgets + expenses + vendor invoices/payments + contracts/change orders + RA bills + receipts + financial summary, all maker-checker) |
| 6 | BuildCraft Intelligence AI platform | 🔒 Gated (AI_ENABLED=false by default) |
| 7 | Enterprise, client & advanced operations | ⬜ Not started |
| 8 | Commercial SaaS platform | ⬜ Not started |
| 9 | Production readiness & release | ⬜ Not started |

---

## Phase 0 — Delivered artifacts ✅

| Deliverable | Location |
|-------------|----------|
| Existing-repo audit | [docs/phases/PHASE_0_REPORT.md](docs/phases/PHASE_0_REPORT.md#1-existing-repository-audit) |
| Architecture + ADRs | [docs/architecture/ARCHITECTURE.md](docs/architecture/ARCHITECTURE.md), [ADR-0001](docs/architecture/ADR-0001-stack.md) |
| Data model + ERD (textual) | [docs/architecture/data-model.md](docs/architecture/data-model.md) |
| Threat model | [docs/security/threat-model.md](docs/security/threat-model.md) |
| Role & permission matrix | [docs/security/role-permission-matrix.md](docs/security/role-permission-matrix.md) |
| Security architecture | [docs/security/SECURITY.md](docs/security/SECURITY.md) |
| Phased backlog | [docs/phases/BACKLOG.md](docs/phases/BACKLOG.md) |
| Free-tier limitations register | [docs/phases/PHASE_0_REPORT.md](docs/phases/PHASE_0_REPORT.md#6-free-tier-limitations-register) |

## Phase 1 — Progress 🟡

| Item | Status | Notes |
|------|--------|-------|
| Monorepo structure | ✅ | Section 6 layout created |
| Root tooling (pnpm, tsconfig, env schema) | ✅ | `package.json`, `.env.example`, `.nvmrc` |
| Supabase config | ✅ | `supabase/config.toml` |
| Core DB migration (tenancy, users, projects, hierarchy) | ✅ | `supabase/migrations/0001_core.sql` |
| Platform tables (audit, outbox, jobs, workflow engine) | ✅ | `supabase/migrations/0002_platform.sql` |
| RLS policies + restricted runtime role | ✅ | `supabase/migrations/0003_rls.sql` |
| Seed data (2 isolated orgs) | ✅ | `supabase/seed.sql` |
| NestJS API skeleton | ✅ | `apps/api` — health, token verification guard, tenant-context interceptor |
| Organizations module (list my orgs / active org) | ✅ | tenant-scoped via RLS |
| Permission registry + effective-permissions service | ✅ | `modules/auth/permissions.service.ts` |
| Guard chain: auth → tenant → permission | ✅ | `@RequirePermission` enforced backend-side |
| Projects module (list/create, permissioned, audited) | ✅ | `modules/projects/*` |
| Invitations (create/list/revoke, admin-only) | ✅ | `modules/invitations/*` + `0004` |
| Onboarding (restricted; accept invite, §15.1) | ✅ | `modules/onboarding/*` — token+email bound |
| Design tokens package | ✅ | `packages/design-tokens` |
| CI workflow | ✅ | `.github/workflows/ci.yml` (API typecheck/test + DB isolation & permissions) |
| DB tenant-isolation test | ✅ | **Written AND run — passing** (`tests/db/tenant_isolation.sql`) |
| DB effective-permissions test | ✅ | **Written AND run — passing** (`tests/db/permissions.sql`) |
| API unit tests (guards, permissions, error filter, maker-checker across all Phase-5 modules) | ✅ | **29 tests passing** (vitest) |
| HTTP e2e (booted app + JWKS JWT + RLS) | ✅ | **161 tests passing** (`scripts/validate-e2e.sh`) — Phase 2 modules + drawings/RFIs + procurement (MR + PO/GRN/stock ledger) + estimates/BOQ + finance (cost codes/budgets/expenses/summary rollup) + billing (vendor invoices/payments) + contracts (change orders/revised value) + RA bills (progress billing/retention/cap) + receipts (cash-in/settlement); §15.1/15.4/15.5/15.8/15.9/15.11/15.13/15.17, §16, §17 |
| Admin web pages (incl. Estimates, Financials, Finance, Billing, Contracts, RA bills, Receipts) | ✅ | `next build` passes (28 routes) |

## Phase 3 — Progress 🟡

| Item | Status | Notes |
|------|--------|-------|
| Drawing register (number unique per project) | ✅ | `0014`, `modules/drawings/*` |
| Revisions with verified file (reuses media pipeline) | ✅ | attach verified media_asset |
| Approval + automatic superseding of prior revision | ✅ | `drawing:approve`; current_revision tracked |
| Admin web drawing register | ✅ | `/dashboard/drawings` |
| RFIs: raise/answer/close lifecycle, ball-in-court | ✅ | `0015`, `modules/rfis/*` |
| Admin web RFI console | ✅ | `/dashboard/rfis` |
| Submittals, NCRs, transmittals, viewer | ⬜ | Not started |

## Phase 4 — Progress 🟡

| Item | Status | Notes |
|------|--------|-------|
| Vendor directory | ✅ | `0016`, `modules/procurement/*` |
| Material requests (items) + submit/approve/reject | ✅ | auto-numbered MR-NNN; If-Match concurrency |
| Admin web procurement console | ✅ | `/dashboard/procurement` |
| Purchase orders (create/issue) | ✅ | `0017`, `modules/procurement/inventory.*` |
| Goods receipt → transaction-based stock ledger | ✅ | append-only; partial/over-receipt guards |
| Inventory balances + consumption (no negative) | ✅ | ledger-derived balances |
| Admin web inventory/PO console | ✅ | `/dashboard/inventory` |
| RFQ, vendor comparison, equipment, invoice reconciliation | ⬜ | Not started |

## Phase 5 — Progress 🟡

| Item | Status | Notes |
|------|--------|-------|
| Cost codes (unique per org) | ✅ | `0018`, `modules/finance/*` |
| Project budget lines (budget per cost code) | ✅ | upsert; one line per project+cost code |
| Budget vs actual (actual = Σ approved expenses, incl. reversals) | ✅ | `GET /finance/budget-vs-actual` |
| Expenses: create/edit draft, auto-numbered EXP-NNNN | ✅ | If-Match optimistic concurrency; project-member gated |
| Expense lifecycle: submit → approve/reject | ✅ | server-validated state machine; audited |
| Maker-checker: creator ≠ approver (no self-approval) | ✅ | enforced in service; unit-tested |
| Approved expenses immutable; corrections via reversal | ✅ | `reverse` posts a linked negative, approved entry; no double-reversal |
| Tenant-scoped forced RLS on all finance tables | ✅ | `org_id = current_org_id()` |
| Admin web finance console | ✅ | `/dashboard/finance` (cost codes, budget vs actual, expenses) |
| Vendor invoices (create/edit draft, auto INV-NNNN, optional PO link) | ✅ | `0019`, `modules/billing/*`; project-member gated; If-Match |
| Invoice lifecycle: submit → approve/reject (maker-checker) | ✅ | approved invoices immutable; audited |
| Payments against approved invoices (auto PAY-NNNN) | ✅ | only on approved invoice; submit → approve/reject (maker-checker) |
| Over-payment guard (Σ approved payments ≤ invoice total) | ✅ | enforced at approval; paid/outstanding summary |
| Admin web billing console | ✅ | `/dashboard/billing` (invoices + payments, settlement summary) |
| Contracts (auto CON-NNNN) + lifecycle draft→active→closed/cancelled | ✅ | `0020`, `modules/contracts/*`; project-member gated; If-Match |
| Change orders (auto CO-NNNN, ± amounts) only on active contracts | ✅ | submit → approve/reject (maker-checker); approved COs immutable; audited |
| Revised contract value (original + Σ approved change orders) | ✅ | `GET /contracts/:id` returns original/adjustments/revised |
| Admin web contracts console | ✅ | `/dashboard/contracts` (contracts + change orders, valuation) |
| RA (running-account) bills: progress billing against a contract | ✅ | `0021`, `modules/ra-bills/*`; auto RA-NNNN; project-member gated; If-Match |
| Retention split (gross → retention → net), stored for immutability | ✅ | decimal-safe round to 4dp |
| RA bill certify → maker-checker; certified bills immutable | ✅ | submit → certify/reject; audited |
| Cumulative cap: Σ certified gross ≤ revised contract value | ✅ | enforced at certify; an approved change order lifts the cap |
| Admin web RA-bills console | ✅ | `/dashboard/ra-bills` (retention split + contract valuation) |
| Client receipts: cash-in against certified RA bills | ✅ | `0022`, `modules/receipts/*`; auto RCP-NNNN; project-member gated |
| Receipt approve → maker-checker; Σ approved receipts ≤ bill net | ✅ | over-receipt guard at approve; settlement (received/outstanding) |
| Admin web receipts console | ✅ | `/dashboard/receipts` (settlement summary) |
| Project financial summary (read-only rollup across all modules) | ✅ | `GET /finance/summary`; budget/commitments/payable/contracts/receivable/profitability/cash |
| Admin web financials dashboard | ✅ | `/dashboard/financials` (profit, budget, AR, AP, cash stat cards) |
| Estimates / BOQ: priced line items (qty × rate), total = Σ amounts | ✅ | `0023`, `modules/estimates/*`; auto EST-NNNN; draft-only item editing |
| Estimate lifecycle: submit → approve/reject (maker-checker) | ✅ | approved estimates immutable; audited |
| Admin web estimates console | ✅ | `/dashboard/estimates` (BOQ line-item editor + totals) |
| Contractor bills, GST/TDS, resource/Gantt planning | ⬜ | Not started |

## Phase 2 — Progress 🟡

| Item | Status | Notes |
|------|--------|-------|
| Attendance: GPS check-in/out | ✅ | `0005_attendance`, `modules/attendance/*` |
| Geofence evidence (PostGIS ST_Covers) | ✅ | within-geofence flag on check-in |
| No-GPS exception workflow | ✅ | requires a reason; records within=null |
| Own vs crew access (§15.4/15.5) | ✅ | workers see own; `attendance:administer` sees org |
| Admin web attendance view | ✅ | `/dashboard/attendance` |
| Tasks: create/list/detail/update, checklist | ✅ | `0006`, `modules/tasks/*` |
| Tasks: optimistic concurrency (If-Match/version) | ✅ | 409 on stale write |
| Tasks: offline-idempotent create (Idempotency-Key) | ✅ | via `sync_operations` |
| Tasks: server-validated status transitions + assignment | ✅ | state machine; `task:assign` for reassign |
| Admin web tasks view | ✅ | `/dashboard/tasks` |
| Media: two-stage reserve→finalize, private storage | ✅ | `0007`, `modules/media/*` (storage port) |
| Media: validation + scan gating + quarantine | ✅ | size/content-type/checksum; gated until clean |
| Media: short-lived signed download (verified only) | ✅ | never public URLs (§15.11) |
| Admin web media gallery | ✅ | `/dashboard/media` |
| Issues/snags: raise→assign→resolve→verify→close | ✅ | `0008`, `modules/issues/*` |
| Issues: corrective-action + `issue:verify` gating, photo link | ✅ | state machine; optimistic concurrency |
| Admin web issues board | ✅ | `/dashboard/issues` |
| Safety: incident/near-miss/hazard reporting (§15.8) | ✅ | `0009`, `modules/safety/*` — any site member can report |
| Safety: investigation lifecycle + emergency contacts | ✅ | manage gated by `safety:manage`; contacts readable by all members |
| Admin web safety board | ✅ | `/dashboard/safety` |
| Inspections: configurable templates + instances | ✅ | `0010`, `modules/inspections/*` |
| Inspections: pass/fail/NA, submit, signed approval, reinspect | ✅ | state machine; all-answered gate; signature |
| Admin web inspections console | ✅ | `/dashboard/inspections` |
| Daily reports: auto-consolidated metrics + supervisor submit | ✅ | `0011`, `modules/daily-reports/*` |
| Admin web daily-report console | ✅ | `/dashboard/reports` |
| Unified approval engine (workflows, steps, maker-checker) | ✅ | `modules/approvals/*` on `0002` tables |
| Approvals inbox (admin web) | ✅ | `/dashboard/approvals` |
| Notifications: in-txn emit, per-user feed, unread, device tokens | ✅ | `0012`, `modules/notifications/*`; wired into approvals |
| Notifications (admin web) + header unread badge | ✅ | `/dashboard/notifications` |
| Chat: channels, membership-gated messages, read receipts, mentions | ✅ | `0013`, `modules/chat/*` (RLS membership; mentions→notifications) |
| Chat (admin web) | ✅ | `/dashboard/chat` |
| API typecheck | ✅ | `tsc --noEmit` passes |
| Admin web (Next.js) shell | ✅ | Login (Supabase auth), session middleware, org switcher, projects list/create — **`next build` passes** |
| Flutter app foundation | ✅ | `apps/mobile` — Riverpod/GoRouter/Dio/Supabase; login, onboarding, role-home, attendance, tasks, safety. **analyze 0 issues + test pass + `flutter build web` compiles**; platforms generated; device run pending |
| Auth flows / role mgmt / uploads / sync | 🟡 | DB + API foundation ready; feature handlers pending |
| API permission + auth e2e tests | ⬜ | **Required for Phase 1 completion** |

### Verified in this environment ✅

- Migrations `0001`–`0003` apply cleanly to `supabase/postgres:15.8.1.060`
  (via `scripts/validate-db.sh`, Docker).
- Seed loads two isolated orgs (Acme, Globex).
- Tenant-isolation test **passes** connected as the restricted `buildcraft_runtime`
  role: cross-org reads return 0 rows, IDOR-by-id returns 0, cross-tenant insert
  is rejected, and missing org context denies all rows.
- Effective-permissions test **passes**: owner has `project:create`/`payment:approve`;
  site engineer has `project:read`/`safety:create` but NOT `project:create` or
  `payment:approve` (§15.5/§15.8).
- API **unit tests pass** (13): tenant guard (deny without membership, allow with),
  permission guard (deny-by-default), permissions service, error filter (no leak).
- `@buildcraft/api` passes `tsc --noEmit`.
- `@buildcraft/admin-web` `next build` **passes** (7 routes + middleware, types
  checked), consuming the shared `@buildcraft/design-tokens` package.

### Not yet verified (honest gaps)

- HTTP e2e now runs against a local JWKS server (mimicking Supabase's endpoint)
  with genuinely-signed tokens; it has NOT yet been run against an actual hosted
  Supabase project/issuer. That remains for cloud integration.
- No deployment to Vercel/Supabase cloud has been performed.
- Flutter and Next.js apps are reserved directories only.
- Feature handlers beyond org list + project list/create (invites, onboarding,
  role builder, uploads, notifications, sync) not yet implemented.

---

## How to move Phase 1 to ✅

1. `supabase start && supabase db reset` — confirm migrations + seed apply cleanly.
2. Run the tenant-isolation / permission / auth test suite (to be written under `tests/`).
3. Scaffold Flutter foundation + Next.js admin shell.
4. Wire CI (lint, typecheck, test, Flutter build) within GitHub Actions allowances.
5. Record results in `docs/phases/PHASE_1_REPORT.md`.
