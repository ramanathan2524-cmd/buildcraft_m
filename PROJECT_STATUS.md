# BuildCraft — Project Status

**Authoritative, honest status of every phase.** Updated at the end of each work session. If something is not listed as "Done ✅", it is not done. Nothing here is claimed as production-ready.

_Last updated: 2026-12-04_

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
| 3 | Architecture, engineering & document management | 🟡 Backlog complete; e2e in CI (drawing register + revisions + approval/superseding + mobile viewer; RFIs; submittals; NCRs; transmittals) |
| 4 | Procurement, inventory & equipment | 🟢 Backlog complete; e2e in CI (vendors + material requests + PO/GRN/stock ledger + equipment register + RFQ/vendor-comparison/award + invoice reconciliation / three-way match) |
| 5 | Planning, estimation, contracts & finance | 🟡 In progress (estimates/BOQ + cost codes + budgets + expenses + vendor invoices/payments + GST/TDS + contracts/change orders + RA bills + receipts + contractor bills/payments + resource/Gantt planning with CPM + financial summary, all maker-checker) |
| 6 | BuildCraft Intelligence AI platform | 🔒 Gated (AI_ENABLED=false by default) |
| 7 | Enterprise, client & advanced operations | 🟡 Started (asset & warranty register with defect-liability tracking; planned preventive maintenance with work-order maker-checker; client handover packages with issue/accept sign-off; cross-project portfolio dashboard; warranty/PPM expiry & overdue alerts sweep; project-scoped client read access; scheduled-jobs runner for PPM & alerts; client read scoping extended to field modules; tokenized client handover links; meeting minutes & action items) |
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
| API unit tests (guards, permissions, error filter, maker-checker across Phase-3/4/5 modules; GST/TDS computation; CPM scheduling; equipment state guards; RFQ quote math; 3-way match; member-admin invariants; audit query assembly; sync reconciliation + detail-id extraction; asset defect state machine + maker-checker; PPM work-order state machine + maker-checker; handover package state machine + sign-off maker-checker; portfolio rollup assembly maths + active-projects-only rule; alerts sweep recipient fan-out + per-day dedupe counting; project member-management guards; scheduled-jobs tick dispatch + claim/log + error capture; handover share-link token-flow guards + safe public projection; meeting-minutes draft-only guards + issue/reopen state machine + action-status-moves-after-issue) | ✅ | **143 tests passing** (vitest) — incl. decimal-safe GST/TDS split, contractor-bill / submittal / NCR / invoice-reconciliation maker-checker, transmittal + equipment state guards, RFQ per-line amount/total + invited-vendor/award guards, three-way-match classification (matched / over_ordered / over_received / under_billed), member self-protection + last-owner guards, audit limit-clamp + hasMore + filter building, sync reconcile batch mapping (known/applied/unknown) + per-module resource-id extraction + de-dupe/order preservation, and critical-path / cycle-detection math |
| HTTP e2e (booted app + JWKS JWT + RLS) | 🟡 | **161 previously passing** (`scripts/validate-e2e.sh`) — Phase 2 modules + drawings/RFIs + procurement (MR + PO/GRN/stock ledger) + estimates/BOQ + finance (cost codes/budgets/expenses/summary rollup) + billing (vendor invoices/payments) + contracts (change orders/revised value) + RA bills (progress billing/retention/cap) + receipts (cash-in/settlement); §15.1/15.4/15.5/15.8/15.9/15.11/15.13/15.17, §16, §17. **New `tax.e2e.ts` (input GST split, TDS net-payable cap, tax-summary rollup), `ra-bill-tax.e2e.ts` (output GST split, net-receivable receipts cap, project GST position) `contractor-bills.e2e.ts` (payable running-account bills: retention+GST+TDS, certify lifecycle, subcontract cap) `contractor-bill-payments.e2e.ts` (cash-out maker-checker lifecycle + net-payable cap + settlement) `planning.e2e.ts` (CPM dates + critical path + calendar mapping, cycle rejection, resource planned-cost rollup, duration-weighted progress, baseline permission gate) and `submittals.e2e.ts` (prepare → submit → review disposition, maker-checker reviewer ≠ submitter, revise/approve ball-in-court, one-in-flight guard) `ncrs.e2e.ts` (raise → resolve with disposition/CAPA → maker-checker verify → close, invalid-transition + stale-If-Match guards) and `transmittals.e2e.ts` (draft → add items → issue ≥1-item rule → acknowledge, missing-document + frozen-after-issue + stale-If-Match guards) `equipment.e2e.ts` (register → full state machine available→assigned→released→maintenance→returned→retired with the assign/project invariant, invalid-transition + stale-If-Match guards, usage/breakdown logs, manage-vs-assign permission split, cross-tenant isolation) `rfqs.e2e.ts` (create → send ≥1-item/≥1-vendor rule → per-line quotations with server-computed amount/total → cheapest-first comparison → award under the award biconditional, frozen-after-draft items, non-invited-vendor + duplicate-quote + withdraw-awarded guards, manage-vs-quote permission split, cross-tenant isolation) `invoice-reconciliation.e2e.ts` (PO → issue → goods receipt → PO-linked invoice → three-way-match view classifying matched / over_received / over_ordered with live ordered/received/invoiced, accept + dispute-needs-note, invoice:reconcile permission gate, maker-checker creator-cannot-reconcile, no-PO-link rejection, cross-tenant isolation) `auth-permissions.e2e.ts` (guard-chain matrix — bearer-without-scheme, valid-but-unknown user with zero access, no-active-org, forged cross-tenant claim both ways, membership re-check, per-permission enforcement) `memberships.e2e.ts` (member admin: role change takes effect through the guard chain, suspend cuts access + reactivate restores it, self-protection, unknown-role/non-member guards, tenant isolation) `audit.e2e.ts` (audit:read gate, an action is recorded with its resolved actor and found by resource + action-family filters, offset pagination with hasMore, facets, cross-tenant isolation) `sync.e2e.ts` (offline reconciliation — a task created with an Idempotency-Key reports applied with its resource type + server id, an unseen op-id reports unknown so the client replays, reconciliation scoped per-caller so another user never sees the op, `/sync/operations` lists the caller's own ops, non-member refused 403) `assets.e2e.ts` (asset:manage gate; invalid warranty window 400; live coverage within-warranty/past-DLP; defect lifecycle open→acknowledged→resolved→closed capturing coverage at report time; engineer lacks asset:verify so cannot close; maker-checker resolver-cannot-close; open-defect blocks decommission then closed allows it; cross-tenant isolation) `maintenance.e2e.ts` (PPM: maintenance:plan gates schedule creation + the run; decommissioned-asset rejection; a run materialises a due work order + advances next_due, a second run doesn't duplicate; work order open→completed→verified with maker-checker completer-cannot-verify + engineer-lacks-verify gate; cross-tenant isolation) `handover.e2e.ts` (handover:manage gates creation; empty-issue rejected; asset-ref validated then items frozen on issue; issue→accept maker-checker issuer-cannot-accept + engineer-lacks-accept gate + client accepts; reject-with-reason→reopen→re-issue→accept; cross-tenant isolation) `portfolio.e2e.ts` (portfolio:read gate; the overview rolls up live data — freshly created assets, open defects, active/overdue PPM and draft handover move the owning project's rollup and the org totals) `portfolio-alerts.e2e.ts` (portfolio:alerts gate; a sweep alerts the members who can act — a warranty expiring within the horizon + an overdue PPM schedule land in the owner's feed; idempotent per day — two sweeps leave exactly one alert for the same subject) `client-scope.e2e.ts` (project-scoped client confinement via restrictive RLS — a client sees only the projects they're enrolled on and the assets/handover beneath them; a non-enrolled project and its data are invisible, not 403; project:members gates enrolment; enrolling grants visibility and removing revokes it; owner sees all throughout) `scheduled-jobs.e2e.ts` (jobs:manage/jobs:run gates; a tick claims both due jobs, runs their handlers — PPM materialises a work order, the alerts sweep notifies — logs each run + last status and advances next_run_at; an immediate second tick runs nothing) `client-scope-field.e2e.ts` (a project-scoped client now reads daily reports & RFIs (200, not 403) but only for projects they're enrolled on — another project's field data is invisible; enrolling reveals it; owner sees all) `handover-share.e2e.ts` (handover:manage gates minting a link; the public endpoints need NO session — a valid token returns a safe view and an external signatory accepts (name captured), an invalid token is 404, a non-issued package can't be signed off; accepting consumes the token so a second open is 404; reject needs a reason) `meetings.e2e.ts` (meeting:manage gates authoring; action items are frozen on issue yet their status still advances afterwards — a terminal status stamps closed_at; issued minutes reopen → edit → re-issue; cross-tenant isolation) are written but NOT yet run here (Docker + PostGIS/pgvector unavailable this session); they run in CI.** Migrations `0024`–`0043` — DDL + all check constraints (incl. the submittal `disposition ⇔ reviewed` biconditional, the NCR `disposition-when-resolved` guard, the transmittal `typed-item-needs-id` guard, the equipment `equip_project_iff_assigned` biconditional, the RFQ `rfq_award_iff_awarded` biconditional, the reconciliation `recon_dispute_needs_note` guard and the asset `warranty_window` / `dlp_after_commission` / `defect_resolution_when_resolved` / `defect_close_is_second_person` constraints, and the maintenance `frequency_days` range / unique `(schedule_id, due_date)` occurrence / `wo_notes_when_completed` / `wo_verify_is_second_person` constraints, and the handover `reason_when_rejected` / `accept_is_second_person` + item `item_type` enum / unique `(package_id, item_type, ref_id)` constraints), and the `0025` backfill — were verified against a throwaway local Postgres (the `0032` run exercised the assign/project invariant, category/status enums, per-org code uniqueness and tenant RLS isolation; the `0033` run exercised the award biconditional, per-project RFQ-number + one-quote-per-vendor + duplicate-invite uniqueness and tenant RLS isolation; the `0034` run exercised the dispute-needs-note guard, one-reconciliation-per-invoice uniqueness, the result enum and tenant RLS isolation; the `0035` run exercised both warranty/DLP date checks, the resolution-required and maker-checker close checks, point-in-time coverage capture, and tenant RLS isolation; the `0036` run exercised the frequency-range check, the duplicate-occurrence `on conflict` guard, the completion-notes-required and maker-checker verify checks, ad-hoc (null schedule) non-collision, and tenant RLS isolation through the runtime role; the `0037` run exercised the reason-when-rejected and maker-checker accept checks, the item-type enum, duplicate-item suppression with note (null-ref) non-collision, and tenant RLS isolation through the runtime role; the `0038` run exercised the `notifications.dedupe_key` partial unique index — same-key `on conflict do nothing` no-op, a new-day key inserting, and null-key event notifications exempt from the index; the `0039` run exercised the restrictive project-scope policies through the runtime role — a non-scoped owner sees every project and asset, a project-scoped client sees only their enrolled project and its assets via `can_access_project()`; the `0040` run exercised the kind & frequency-range checks, the `(org,kind)` uniqueness, the atomic claim UPDATE advancing next_run_at so an immediate re-claim returns nothing, and tenant RLS isolation; the `0041` run exercised the field-module restrictive policies through the runtime role — a non-scoped owner sees every project's daily reports & RFIs, a project-scoped client sees only their enrolled project's; the `0042` run exercised the `resolve_handover_token` SECURITY DEFINER function — a session-less runtime role with no org context is blocked from reading `handover_packages` directly, yet the resolver returns the package by token hash, and an unknown / expired / revoked (null-hash) token resolves to nothing; the `0043` run exercised the meeting `status` enum, the `meeting_issued_has_issuer` check, the action-item `action_closed_iff_terminal` biconditional (both directions), unique `(meeting_id, seq)`, and tenant RLS isolation through the runtime role — Globex sees none of Acme's minutes, Acme sees only its own). |
| Admin web pages (incl. Submittals, NCRs, Estimates, Planning, Financials, Finance, Billing, Contracts, RA bills, Receipts, Contractor bills) | ✅ | `next build` passes (31 routes) |

## Phase 3 — Progress 🟡

| Item | Status | Notes |
|------|--------|-------|
| Drawing register (number unique per project) | ✅ | `0014`, `modules/drawings/*` |
| Revisions with verified file (reuses media pipeline) | ✅ | attach verified media_asset |
| Approval + automatic superseding of prior revision | ✅ | `drawing:approve`; current_revision tracked |
| Admin web drawing register | ✅ | `/dashboard/drawings` |
| RFIs: raise/answer/close lifecycle, ball-in-court | ✅ | `0015`, `modules/rfis/*` |
| Admin web RFI console | ✅ | `/dashboard/rfis` |
| Submittals: shop drawings / product data / samples / mock-ups, revisions (resubmittals), maker-checker review with disposition | ✅ | `0029`, `modules/submittals/*`; auto SUB-NNN; spec section + ball-in-court + required-by; verified-media link; approved/approved-as-noted closes & sets current revision, revise/reject sends the ball back; one revision in flight at a time; If-Match |
| Admin web submittals log | ✅ | `/dashboard/submittals` (log + revision timeline + review dispositions) |
| NCRs: raise (off a failed inspection / observation) → disposition + root cause + corrective/preventive action → resolve → verify → close | ✅ | `0030`, `modules/ncrs/*`; auto NCR-NNN; severity/source; state machine; resolve needs a disposition + corrective action; **verify is maker-checker** (`ncr:verify` and verifier ≠ raiser); verified-media + inspection links; If-Match; audited |
| Admin web NCR register | ✅ | `/dashboard/ncrs` (register + disposition/CAPA editor + lifecycle) |
| Transmittals: issue controlled documents (drawings/submittals/NCRs/other) to a recipient; draft → issued (frozen, ≥1 item) → acknowledged | ✅ | `0031`, `modules/transmittals/*`; auto TRN-NNN; polymorphic items validated per type; purpose/method; If-Match; audited |
| **Transmittals frontend — Flutter (first Phase-3 feature on mobile)** | ✅ | `apps/mobile/lib/features/transmittals/*` — project-scoped register + create + detail (add/remove 'other' items, issue, acknowledge); home tile (non-worker). `flutter analyze` clean, tests pass. (No admin-web page — this slice's frontend is mobile per direction.) |
| Drawing viewer (mobile) | ✅ | `apps/mobile/lib/features/drawings/{drawing_detail,drawing_viewer}_screen.dart` — tap a drawing → revision history (current marked) → open a revision's file: images render inline (pinch-zoom), PDF/other open externally (`url_launcher`). Uses a fresh short-lived signed URL (`GET /media/:id/download`, enriched with `contentType`/`filename`). `flutter analyze` 0 issues + tests pass |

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
| Equipment / plant register (owned & hired fleet) | ✅ | `0032`, `modules/equipment/*`; auto EQP-NNN per org; org-level resource with state machine available → assigned → maintenance → retired + `equip_project_iff_assigned` biconditional; If-Match on every transition; permissions `equipment:read/manage/assign/log` (SiteEngineer: read+assign+log) |
| Equipment usage/maintenance logs | ✅ | `equipment_logs` append-only (usage/maintenance/breakdown/transfer); project defaults to the assigned one; hours/cost decimal-safe |
| **Equipment frontend — Flutter** | ✅ | `apps/mobile/lib/features/equipment/*` — status-filtered fleet list + register + detail (assign/release/maintenance/return/retire transitions, add log); home tile (non-worker). `flutter analyze` 0 issues, tests pass |
| RFQ + vendor comparison + award | ✅ | `0033`, `modules/rfqs/*`; auto RFQ-NNN per project; draft → sent (≥1 item & ≥1 vendor) → awarded under the `rfq_award_iff_awarded` biconditional; one quotation per invited vendor (per-line unit price → amount qty×price → total, decimal-safe round4); cheapest-first comparison; If-Match on send/cancel/award; permissions `rfq:read/manage/quote` (SiteEngineer: read+quote) |
| **RFQ frontend — Flutter** | ✅ | `apps/mobile/lib/features/rfqs/*` (+ `procurement/vendors_repository`) — project-scoped register + create (items + invite vendors) + detail with record-quotation form and side-by-side comparison matrix (cheapest flagged) + award; home tile (non-worker). `flutter analyze` 0 issues, tests pass |
| Invoice reconciliation (three-way match) | ✅ | `0034`, `modules/reconciliation/*`; derives ordered (Σ PO qty×price) vs received (Σ GRN qty×price) vs invoiced (this invoice + other committed invoices on the PO) live; classifies matched / over_ordered / over_received / under_billed within a money tolerance; records an accept/dispute decision (dispute needs a note, enforced by `recon_dispute_needs_note`) with a snapshot of the figures; maker-checker (invoice creator ≠ reconciler); permission `invoice:reconcile` (Owner-only, segregated from `invoice:create`) |
| **Invoice-reconciliation frontend — admin-web** | ✅ | `/dashboard/billing` — PO picker on the raise-invoice form; a 3-way-match panel on the selected invoice (ordered/received/invoiced, variances, vendor-mismatch flag, result chip) with Accept / Dispute. `pnpm build` passes |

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
| GST on vendor invoices (CGST/SGST intra · IGST inter), decimal-safe, stored split | ✅ | `0024`, `modules/billing/*`; computed server-side, mirrored into `tax_amount`; split reconciles under DB check constraints |
| TDS withheld at source (section + rate); net payable = gross − TDS | ✅ | payments capped at net payable, not gross; approved-invoice immutability preserved |
| Project GST/TDS summary (input GST split + TDS by section, approved only) | ✅ | `GET /billing/tax-summary`; admin web GST/TDS card + per-invoice breakdown |
| Output GST on RA bills (CGST/SGST/IGST), decimal-safe, stored split | ✅ | `0025`, `modules/ra-bills/*`; shared `common/finance/tax.ts` reused by both sides; DB check constraints |
| Net receivable = gross + output GST − retention − client TDS; receipts settle against it | ✅ | stored `net_receivable`; `modules/receipts/*` cap updated (no-op when GST/TDS are zero) |
| Project GST position (output − input credit) + both TDS flows | ✅ | `GET /finance/gst-position`; admin web financials "GST / TDS position" group |
| Contractor (subcontractor) bills: payable-side running-account billing | ✅ | `0026`, `modules/contractor-bills/*`; auto CB-NNNN; vendor + optional subcontract link; project-member gated; If-Match |
| Contractor bill retention + input GST split + TDS; net payable stored | ✅ | reuses `common/finance/tax.ts`; `net_payable = gross + GST − retention − TDS`; DB check constraints |
| Contractor bill certify → maker-checker; certified immutable; cumulative cap vs revised subcontract value | ✅ | submit → certify/reject; cap only when a contract is linked; audited |
| Admin web contractor-bills console | ✅ | `/dashboard/contractor-bills` (retention/GST/TDS split + subcontract valuation) |
| Contractor-bill payments: cash-out against certified bills (auto CBP-NNNN) | ✅ | `0027`, `modules/contractor-bills/*`; only on certified bills; submit → approve/reject (maker-checker) |
| Over-payment guard (Σ approved payments ≤ bill net payable) + settlement summary | ✅ | enforced at approval; `GET /contractor-bills/:id/settlement` (paid/outstanding); admin web payments panel |
| Resource/Gantt planning: WBS activities (duration, %, milestones), FS/SS/FF/SF dependencies with lag | ✅ | `0028`, `modules/planning/*`; project-member gated; If-Match; dependency add rejects cycles (and self-links) |
| Critical-path method computed on read (early/late dates, total float, critical flag, project duration) | ✅ | pure `common/planning/cpm.ts` (unit-tested); `GET /planning/projects/:id/schedule` maps day-offsets to calendar dates against a start anchor. **Honest gap:** continuous calendar-days — no working-day/holiday calendar yet |
| Resource assignment (labour/equipment/material/subcontractor) + planned cost rollup | ✅ | `activity_resources`; planned cost = units × rate × duration, re-derived when duration changes; schedule returns Σ planned cost |
| Duration-weighted progress + schedule baseline (freeze computed dates) | ✅ | `GET /schedule` rolls up percent complete; `POST /planning/projects/:id/baseline` gated by `schedule:baseline` (owner-side; engineer builds, a different role baselines), refuses a cyclic network; audited |
| Admin web planning console | ✅ | `/dashboard/planning` (Gantt table with critical-path bars, inline duration/%, dependency editor, per-activity resources, baseline) |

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
| Flutter app foundation | ✅ | `apps/mobile` — Riverpod/GoRouter/Dio/Supabase; login, onboarding, role-home, attendance, tasks, safety, + document/quality/field screens (see backfill rows below). **`flutter analyze` 0 issues + tests pass**; platforms generated; device run pending |
| Flutter field/document screens (backfill, batch 1) | ✅ | `apps/mobile/lib/features/{issues,rfis,drawings,submittals,ncrs,transmittals}` — shared project picker (`core/selected_project`, `features/common/project_picker`); Issues (raise + lifecycle), RFIs (raise/answer/close), Drawings (register + add), Submittals (list + revisions + submit/review), NCRs (raise + disposition/lifecycle), Transmittals (issue/acknowledge). Role-adaptive home tiles. **`flutter analyze` 0 issues + tests pass** |
| Flutter field/quality screens (backfill, batch 2) | ✅ | `apps/mobile/lib/features/{inspections,daily_reports}` — Inspections (create from template, pass/fail/NA item responses, submit, sign-off approve pass/fail, re-inspect) and Daily reports (generate today's, consolidated metrics view, edit summary/weather, submit). Home tiles added. **`flutter analyze` 0 issues + tests pass** |
| Flutter screens for finance/planning desk modules | ⬜ | Deferred — desk-oriented (estimates, billing, contracts, RA bills, receipts, contractor bills, GST position, planning/Gantt); admin-web remains their primary UI |
| Member & role administration | ✅ | `modules/memberships/*` (controller/service/dto — the previously-empty placeholder is now implemented); list members (with resolved roles), list assignable roles, change role (replaces `membership_roles`, syncs `primary_role`), suspend/reactivate/revoke; invariants: cannot act on your own membership, cannot remove/demote the last active owner; all gated by `membership:administer`, audited. Admin-web: Members section on `/dashboard/team` (role dropdown + suspend/reactivate/revoke) |
| Audit-log viewer | ✅ | `modules/audit/*` (read-only); the append-only `audit_log` every module writes to is now queryable — filter by resource type / resource id / actor / action family / date range, offset pagination with `hasMore`, actor resolved via `app_users`, `facets` endpoint for filter UIs; gated by `audit:read` (Owner-only), tenant-scoped by RLS. Admin-web: `/dashboard/audit` (filters + table + before/after drill-down + pager) |
| Offline-sync reconciliation surface | ✅ | `modules/sync/*` (controller/service/dto); the mobile offline queue's server-side contract — `POST /sync/reconcile` takes a batch of client op-ids and reports, per id, whether it landed (`applied`/`rejected`/`conflict`) with the server-assigned `resourceId` extracted from each module's own `sync_operations.detail` shape (`{ taskId }`, `{ incidentId }`, `{ issueId }`…), or `unknown` so the client replays; `GET /sync/operations` lists the caller's own committed ops (filterable by resource/status, offset-paged). Reads the existing `sync_operations` table (from `0002`, no new migration); scoped to the caller by `current_user_id()` + RLS, so no resource permission — auth + org membership suffice. Unit: reconcile mapping + detail-id extraction + de-dupe/order + list clamp/filters. e2e `sync.e2e.ts`. Flutter client now built (row below) |
| Flutter offline write-queue (client of the above) | ✅ | `apps/mobile/lib/core/offline/*` — a durable, idempotent outbox. `QueuedOp` carries a client-generated UUID sent as `Idempotency-Key`; `OfflineQueue` (StateNotifier) accepts a mutation immediately, persists it (via `flutter_secure_storage`, no new dep), and `flush()` replays pending ops in submission order, then calls `POST /sync/reconcile` to confirm any op whose response was lost actually landed — resolving the lost-ack case without duplicating. 4xx (≠408/429) → permanent rejection surfaced for the user to discard; 5xx/timeout/offline → stop and keep for the next attempt. Store + sender are injectable interfaces. Wired into safety-incident report + issue raise (offline-safe creates); Sync screen (`features/sync/`, pending/needs-attention lists + Sync-now + discard) + home app-bar badge. **`flutter analyze` 0 issues; 7 queue unit tests pass** (applied-drain+persist, offline-survives-restart→reconnect-drain, 4xx-rejection-doesn't-block, reconcile-recovers-lost-ack, unknown-stays-pending, discard, uuid-v4) |
| Auth flows / uploads / sync (remaining) | ✅ | All closed: role management, audit viewer, the sync reconciliation contract, uploads (media reserve/finalize/scan-gating/signed download), and the Flutter offline write-queue are done |
| **Phase 7** — Asset & warranty register | ✅ | `modules/assets/*` + migration `0035_assets`. The commissioned/handed-over assets of a project (distinct from movable `equipment`): warranty window + defect-liability period per asset, auto-numbered `ASSET-NNN`, decommission lifecycle. Live coverage (within-warranty-now / within-DLP-now + days-left) computed against the DB clock. Defects walk open→acknowledged→resolved→closed and **capture their coverage at report time** (a point-in-time commercial fact), with maker-checker on close (resolver ≠ closer, enforced in service + a DB check) and If-Match concurrency. An asset with any non-closed defect cannot be decommissioned. Permissions `asset:read/manage/defect/verify` (SiteEngineer: read+defect; Client: read). Audited. Admin-web: `/dashboard/assets` (register + list + coverage chips + defect lifecycle). Migration verified on throwaway Postgres (both date checks, resolution-required + maker-checker close checks, coverage capture, RLS isolation). Unit: defect state guards + maker-checker + asset guards. e2e `assets.e2e.ts` |
| **Phase 7** — Planned preventive maintenance (PPM) | ✅ | `modules/maintenance/*` + migration `0036_maintenance`. Recurring maintenance schedules against assets (auto `PPM-NNN`, frequency + next-due, pause/resume). **A PPM run** (`POST /maintenance/run`) materialises a work order (`WO-NNN`) for every active schedule that has come due (`next_due <= today`) and advances each schedule by one period; idempotent per occurrence via a unique `(schedule_id, due_date)` constraint. Work orders walk open→completed→verified (+ cancel), with completion notes required and **maker-checker on verification** (completer ≠ verifier, enforced in service + a DB check) and If-Match concurrency; ad-hoc work orders can be raised directly against an asset. Scheduling/raising against a decommissioned asset is refused. Permissions `maintenance:read/plan/perform/verify` (SiteEngineer: read+perform). Audited. Admin-web: `/dashboard/maintenance` (schedule create/list + pause/resume, Run-PPM, work-order list with complete/verify/cancel). Migration verified on throwaway Postgres (frequency range, duplicate-occurrence guard, notes-required + maker-checker verify, ad-hoc non-collision, RLS through the runtime role). Unit: work-order state guards + maker-checker + schedule guards. e2e `maintenance.e2e.ts` |
| **Phase 7** — Client handover packages | ✅ | `modules/handover/*` + migration `0037_handover`. At project close the team assembles a handover / O&M package (auto `HO-NNN`) of the project's commissioned assets, documents (drawings/submittals) and notes, then **issues** it to the client, who **accepts** or **rejects** (with reason) it — a maker-checker sign-off (issuer ≠ acceptor, enforced in service + a DB check). Items are validated by type (asset/drawing/submittal refs must exist) and **frozen once issued**; a package can't be issued empty; a rejected package can be **reopened** to draft, fixed and re-issued. `for update` row locks + If-Match concurrency. Permissions `handover:read/manage/accept` (SiteEngineer: read+manage; **Client: read+accept** — the client-side sign-off). Audited. Admin-web: `/dashboard/handover` (assemble items, issue, accept/reject/reopen). Migration verified on throwaway Postgres (reason-when-rejected, maker-checker accept, item-type enum, duplicate-item suppression + note non-collision, RLS through the runtime role). Unit: state guards + sign-off maker-checker. e2e `handover.e2e.ts` |
| **Phase 7** — Portfolio alerts sweep | ✅ | `modules/portfolio/alerts.service.ts` + migration `0038_notification_dedupe`. `POST /portfolio/alerts/run` sweeps the org for warranty / DLP expiring within 90 days and overdue PPM (open work orders past due, active schedules past next-due), and notifies the members who can act — **asset managers** (`asset:manage`) for warranties, **PPM planners** (`maintenance:plan`) for maintenance — reusing the notifications module. **Idempotent per day**: a new nullable `notifications.dedupe_key` + partial unique index lets `emitDeduped` insert at most once per (org, user, key) via `on conflict do nothing`, so a daily run alerts at most once per subject per recipient (existing event notifications leave the key null and are unaffected). Returns a summary (recipients, subjects found, notifications created). Permission `portfolio:alerts` (Owner only; intended for a scheduled/service caller). Admin-web: a Run-alerts-sweep button on `/dashboard/portfolio`. Migration + dedupe behaviour verified on throwaway Postgres (same-key no-op, new-day new row, null-key rows exempt). Unit: recipient fan-out + per-day dedupe counting (fake db + notifications). e2e `portfolio-alerts.e2e.ts` |
| **Phase 7** — Project-scoped client access | ✅ | migration `0039_project_scope` + `modules/projects/*` (member management). Org-level RLS let every member see every project; a Client must see only the projects they're enrolled on (`project_members`). Memberships carry a `project_scoped` flag (set for clients in seed); two SQL helpers `current_user_is_project_scoped()` / `can_access_project(pid)` back **restrictive SELECT policies** (AND'd with the permissive org policy) on `projects`, `assets`, `asset_defects`, `handover_packages`, `handover_items` — tables without a direct `project_id` resolve it through their parent. A scoped user is narrowed to their projects; non-scoped members (owner/engineer) short-circuit to full access. Enrolment API `GET/POST /projects/:id/members` + `DELETE /projects/:id/members/:userId` (permission `project:members`, Owner), validating org membership and auditing. Admin-web: an inline members manager on `/dashboard/projects` (enrol/remove, picker of org members). Migration + restrictive scoping verified on throwaway Postgres through the runtime role (owner sees all; scoped client sees only their enrolled project + its assets). Unit: member-management guards (project-not-visible 404, non-member 400, remove-none 404, no-org). e2e `client-scope.e2e.ts` |
| **Phase 7** — Scheduled-jobs runner | ✅ | `modules/scheduled-jobs/*` + migration `0040_scheduled_jobs`. Runs the PPM run and the portfolio alerts sweep on a cadence instead of only on demand. `scheduled_jobs` (one row per `(org, kind)`: enabled, frequency_hours, next_run_at) + an append-only `scheduled_job_runs` log. `PUT /scheduled-jobs` upserts a kind's schedule; `POST /scheduled-jobs/tick` (called per-org by a platform scheduler) **atomically claims** every due, enabled job — the claiming UPDATE advances next_run_at in the same statement, so an overlapping tick can't double-run it — dispatches each to its handler (`MaintenanceService.run` / `AlertsService.run`, each its own transaction), captures a handler error as a failed run without aborting the others, and appends a run-log row + the job's last status. Permissions `jobs:manage` (configure/list) + `jobs:run` (tick), Owner only. Admin-web: `/dashboard/jobs` (per-kind enable/pause + cadence, next/last run, run-now, recent-runs log). Migration + atomic claim + RLS verified on throwaway Postgres (kind/frequency checks, `(org,kind)` uniqueness, claim advances so an immediate re-claim returns nothing). Unit: tick dispatch mapping + claim/log + error capture (fake db + fake handlers). e2e `scheduled-jobs.e2e.ts` |
| **Phase 7** — Tokenized client handover links | ✅ | migration `0042_handover_share` + `modules/handover/*` (public controller). Lets the team hand an **issued** package to an external client who has no app login: `POST /handover/:id/share` mints a one-time, 14-day URL token (only the **SHA-256 hash** + expiry are stored — the raw token is returned once and never persisted) and `DELETE /handover/:id/share` revokes it (both `handover:manage`). Three `@Public()` (unauthenticated, no org header) endpoints under `/public/handover/:token` — view, accept, reject — resolve the token via a `security definer` function `resolve_handover_token(hash)` (the only way a session-less runtime role reaches the row, scoped to a live, non-expired, non-revoked hash), then run under `withSettings` with just the org set. The public view is a **safe projection** (code/title/description/status/items + sign-off name only — never `created_by` / `issued_by` / the token hash). Sign-off captures the external signatory's **name + email** (reject needs a reason), flips status, and **consumes the token** (clears the hash) so the link is single-use; audited with a null actor. Maker-checker stays satisfied (no internal `accepted_by`). Admin-web: a Share-link button on `/dashboard/handover` (issued packages) showing the once-only URL with copy/revoke. Migration + resolver verified on throwaway Postgres through the runtime role (direct read blocked; resolver returns by hash; unknown/expired/revoked → nothing). Unit: token-flow guards + safe public projection (`handover.share.spec.ts`). e2e `handover-share.e2e.ts` |
| **Phase 7** — Meeting minutes & action items | ✅ | `modules/meetings/*` + migration `0043_meetings`. Records the minutes of a site / coordination meeting (auto `MOM-NNN`) — title, date, location, agenda, attendees — with a list of **action items** (description, free-text assignee, due date). Minutes are **drafted** then **issued** (frozen): once issued the minute text and the *set* of action items can no longer be edited, but each action item's **status still moves** (`open → in_progress → done / cancelled`) so follow-up is tracked after the meeting — a terminal status stamps `closed_at/by`, reopening clears it (DB `action_closed_iff_terminal` biconditional). Issued minutes can be **reopened** to draft, corrected and re-issued. `for update` row locks + If-Match concurrency on the meeting; action items numbered per-meeting with a retry loop. Permissions `meeting:read` / `meeting:manage` (Owner + SiteEngineer; not Client — minutes are internal). Audited. Admin-web: `/dashboard/meetings` (assemble action items, issue/reopen, advance each item's status). Migration verified on throwaway Postgres (status enum, issued-needs-issuer, the closed-iff-terminal biconditional both ways, unique seq, RLS through the runtime role). Unit: draft-only guards + issue/reopen state machine + status-moves-after-issue. e2e `meetings.e2e.ts` |
| **Phase 7** — Client scoping → field modules | ✅ | migration `0041_client_scope_field` + seed grants. Extends the 0039 project-scope mechanism to the day-to-day records a client portal needs: **restrictive SELECT policies** `can_access_project(project_id)` on `daily_reports`, `media_assets`, `rfis`, `inspections` (AND'd with each table's permissive org policy). The Client role is granted `report:read` / `media:read` / `rfi:read` / `inspection:read`, so a client now **reads these for their own projects only** — records under a project they're not enrolled on are invisible (empty, not 403). Non-scoped members (owner/engineer) unaffected. No new module/endpoints (pure RLS + seed). Verified on throwaway Postgres through the runtime role (owner sees every project's reports/RFIs; a scoped client sees only their enrolled project's). e2e `client-scope-field.e2e.ts` |
| **Phase 7** — Cross-project portfolio dashboard | ✅ | `modules/portfolio/*` (read-only; no migration). One endpoint `GET /portfolio/overview` folds several grouped aggregates — within a single tenant transaction — into a per-project rollup + org totals: active assets, warranty/DLP expiring within 90 days, open asset defects (with an org-wide severity breakdown), active & overdue PPM schedules, open & overdue work orders, handover status counts (draft/issued/accepted/rejected), and open NCRs & issues. Seeded from active, non-deleted projects (metrics for archived/other projects are ignored); bigint counts coerced; totals summed from the per-project rows so they stay consistent. Permission `portfolio:read` (Owner + SiteEngineer; not Client). Admin-web: `/dashboard/portfolio` (stat tiles + severity chips + per-project table with warning/danger emphasis). Unit: rollup assembly maths + active-projects-only rule (SQL-matching fake client). e2e `portfolio.e2e.ts` |
| API permission + auth e2e tests | ✅ | `auth-flow.e2e.ts` (public health, unauth 401, garbage-token 401, list-own-orgs, non-member denial, site-engineer read-vs-create split) + `auth-permissions.e2e.ts` (guard-chain matrix: bearer-without-scheme 401; valid-but-unknown user → zero orgs + zero access; no-X-Org-Id on a gated route → 403; forged/cross-tenant claim refused both directions; membership re-checked on `/organizations/active`; per-permission enforcement via the Client role). **Written; run in CI** (Docker unavailable locally) |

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
