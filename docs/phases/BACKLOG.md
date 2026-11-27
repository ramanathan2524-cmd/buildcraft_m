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
- [x] Organizations module (list my orgs / active org)
- [x] Permission registry + effective-permissions service + `@RequirePermission` guard
- [x] Basic project creation + listing (permissioned, audited)
- [x] CI within allowances (typecheck, unit tests, DB isolation + permissions)
- [x] Audit logging on writes (same-transaction insert into `audit_log`)
- [x] **DB tests:** tenant-isolation + effective-permissions (run & passing)
- [x] **API unit tests:** guards, permissions service, error filter (13 passing)
- [x] Invitations (create/list/revoke) + onboarding (accept by token, §15.1) — API + e2e + admin UI
- [ ] Org/project switching in mobile; project-member management endpoints
- [ ] Custom-role builder UI/endpoints
- [ ] Profile & settings; dashboard framework
- [ ] Secure direct-to-storage upload (reserve→finalize)
- [ ] Notification infrastructure (persist in txn + bounded push)
- [x] Next.js admin shell (login, session middleware, org switcher, projects list/create) — `next build` passes
- [x] **HTTP e2e:** permission-matrix + auth against a booted app (8 passing)
- [ ] Offline storage foundation + sync infrastructure (Flutter)
- [ ] Flutter app foundation
- [ ] Admin web: invitations/onboarding, role builder, dashboards per role

## Phase 2 — Core construction site operations

- [x] Attendance: GPS check-in/out, geofence evidence (PostGIS), no-GPS exception
      workflow, own-vs-crew access — API + e2e (§15.4/15.5) + admin view
- [ ] Attendance: shifts, breaks, overtime, timesheets, leave, manual corrections
- [x] Tasks: create/list/detail/update, checklist, optimistic concurrency
      (If-Match), offline-idempotent create (Idempotency-Key), server-validated
      status transitions, assignment — API + e2e + admin UI
- [ ] Tasks: dependencies, recurring, reminders, comments, verification evidence
- [x] Site photos/videos: two-stage reserve→finalize to private storage (storage
      port), validation + scan gating + quarantine, short-lived signed downloads
      (verified only) — API + e2e (§15.11) + admin gallery
- [ ] Media: before/after comparison, albums, tags, markup, offline capture queue
- [x] Daily progress reports: auto-consolidated metrics (attendance/tasks/issues/
      safety/inspections/media), editable draft, supervisor submit (report:submit),
      no-overwrite of submitted — API + e2e + admin console
- [ ] Progress tracking (planned vs actual, weighted)
- [x] Issues/snags: raise (photo + location) → assign → resolve (corrective action)
      → verify (issue:verify) → close; state machine, optimistic concurrency,
      idempotent create — API + e2e + admin board
- [x] Inspections: configurable checklist templates, instances, pass/fail/NA +
      comments/evidence, submit (all-answered gate), signed approval (pass/fail),
      reinspection (linked follow-up) — API + e2e + admin console
- [x] Safety: incident/near-miss/hazard reporting (any site member — §15.8),
      investigation lifecycle (safety:manage), always-available emergency contacts
      — API + e2e + admin board
- [ ] Safety: toolbox talks, hazard registers, PPE/compliance tracking
- [x] Notifications: emitted in the same transaction as business events (wired
      into the approval engine), per-user feed (own-only RLS), unread count +
      read/mark-all, secure device-token register/revoke (§15.9) — API + e2e +
      admin feed + header badge
- [x] Chat: channels, membership-gated messages (RLS), read receipts, mentions →
      notifications — API + e2e + admin console (live Realtime fan-out = hosted)
- [ ] Chat: voice notes, reactions, pinned messages; push delivery (FCM/APNs)
- [x] Unified approval engine + inbox: configurable workflows (single/multi-step
      sequential, role/user approvers, amount thresholds), maker-checker / no
      self-approval, approve/reject/revise, audited events — API + e2e + admin inbox

## Phase 3 — Architecture, engineering & document management

- [x] Drawing register (number unique per project) + revisions with verified files
      (reuses media pipeline) + approval with automatic superseding + superseded
      warnings — API + e2e + admin register
- [x] RFIs: raise (auto-numbered, optional drawing link) → answer (rfi:answer) →
      close/reopen; If-Match concurrency — API + e2e + admin console
- [ ] Submittals · NCRs · change requests · transmittals
- [ ] PDF/image viewer (zoom/pan/annotate/measure with calibrated scale) · side-by-side compare
- [ ] design decisions · material/finish selections · room data sheets · e-sign ·
      client design approvals · offline drawing downloads
- [ ] BIM-ready (IFC later; licensed SDKs for DWG/RVT — no fake rendering)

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
