# BuildCraft — Prioritized Engineering Backlog

_Phase 0 deliverable. Each item becomes a feature slice with: functional
frontend + backend + DB + permission checks + validation + loading/error/empty
states + offline behavior (where applicable) + audit logging + tests + docs._

## Phase 1 — Core foundation (current)

- [x] Monorepo structure (spec §6)
- [x] Root tooling: pnpm workspace, tsconfig, `.env.example`, `.nvmrc`
- [x] Supabase `config.toml`
- [x] Core schema: orgs, business units, users, memberships, roles, permissions
- [x] Project hierarchy: projects → sites → blocks → floors → zones → WP → activity → task
- [x] RLS policies + restricted runtime role
- [x] Platform tables: audit_log, outbox, jobs, notifications, device_tokens, sync_operations
- [x] Seed: 2 isolated orgs with distinct users/projects
- [x] API skeleton: health, Supabase auth guard, tenant-context interceptor
- [x] Design tokens package
- [ ] Organizations + memberships modules (full handlers)
- [ ] Auth flows (invite, onboarding, org/project switching)
- [ ] Role management + permission registry service + custom-role builder
- [ ] Profile & settings; basic project creation; dashboard framework
- [ ] Secure direct-to-storage upload (reserve→finalize)
- [ ] Audit logging middleware; notification infrastructure
- [ ] Offline storage foundation + sync infrastructure (Flutter)
- [ ] Flutter app foundation; Next.js admin shell
- [ ] CI/CD within allowances
- [ ] **Tests:** tenant-isolation, permission-matrix, auth (completion gate)

## Phase 2 — Core construction site operations

Project management · attendance/workforce (GPS, geofence, selfie, shifts, leave) ·
tasks (checklists, deps, recurring) · site photos/videos (real uploads,
before/after, offline capture) · daily reports (auto-consolidated) · progress
tracking (planned vs actual, weighted) · issues/snags · inspections (checklists,
signatures) · safety (incidents, near-miss, toolbox, hazards) · communication
(chat, voice notes, mentions) · notifications · unified approvals inbox.

## Phase 3 — Architecture, engineering & document management

Drawing registers (arch/structural/MEP) · revisions · PDF/image viewer
(zoom/pan/annotate/measure with calibrated scale) · side-by-side compare ·
transmittals · superseded warnings · design decisions · RFIs · submittals · NCRs ·
change requests · material/finish selections · room data sheets · version
history · e-sign · client design approvals · offline drawing downloads ·
BIM-ready (IFC later; licensed SDKs for DWG/RVT — no fake rendering).

## Phase 4 — Procurement, inventory & equipment

MR → approval → RFQ → vendor compare → PO → delivery → GRN → inspection →
inventory → invoice reconciliation. Transaction-based stock ledger (no overwrite).
Vendors · quotations · challans · partial deliveries · returns · transfers ·
batch/lot · barcode/QR · low-stock alerts · supplier performance · equipment
register/allocation/maintenance/fuel/rental · gate pass.

## Phase 5 — Planning, estimation, contracts & finance

WBS · calendars · Gantt · dependencies · baselines · CPM · look-ahead · resource
planning · delays · milestones · EVM. BOQ · rate analysis · takeoff assist ·
tenders · work orders · contracts · change orders. Finance: budgets · cost codes ·
commitments · expenses · petty cash · vendor/client invoices · RA bills ·
contractor bills · certifications · retention · advances · credit notes ·
payments · receivables/payables · cash flow · profitability · cost-to-complete ·
GST/TDS. Decimal-safe; immutable approved records; maker-checker; no
self-approval; tablet/web for complex entry.

## Phase 6 — BuildCraft Intelligence (AI) 🔒 gated

Provider abstraction (OpenAI/Anthropic/Gemini), disabled by default. AI1 copilot ·
AI2 report generator · AI3 voice field assistant · AI4 document intelligence ·
AI5 drawing intelligence · AI6 photo intelligence · AI7 risk/delay prediction
(stats for numbers, LLM to explain) · AI8 financial intelligence · AI9
procurement · AI10 design assistant · AI11 RAG knowledge (tenant+doc ACL) · AI12
controlled agents (schema-validated, permissioned, human approval for high-impact).
Gateway · prompt registry · structured output validation · embeddings/vector
search · citations · injection defenses · budgets · cost tracking · audit.

## Phase 7 — Enterprise, client & advanced operations

Portfolio · multi-company · custom approval builder · configurable forms ·
analytics · scheduled reports · client & vendor portals · HR/payroll export ·
CRM/leads · proposals · meetings · SSO · custom branding · webhooks · public APIs ·
accounting/BIM/IoT/weather integrations · site maps · QR assets · handover ·
asset/warranty registers · defect liability · facility maintenance · support tickets.

## Phase 8 — Commercial SaaS platform

Subscriptions · trials · plans · per-seat · entitlements · AI credits · storage
quotas · billing/payments · subscription invoices · provisioning · platform admin
(time-limited audited customer access) · support · feature flags · suspension ·
exports · account deletion · offboarding · enterprise contracts.

## Phase 9 — Production readiness & release

Security + pen testing · permission regression · performance/load · accessibility ·
localization · offline sync · device compat · backup restore · DR drills · store
compliance · privacy disclosures · monitoring · ops docs · pilot · commercial
hosting verification · production deploy (replace Hobby) · incident response ·
post-release feedback.
