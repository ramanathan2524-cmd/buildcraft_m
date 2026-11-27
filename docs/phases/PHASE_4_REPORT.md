# Phase 4 Report — Procurement, Inventory & Equipment (in progress)

_Date: 2026-11-27 · Status: **In progress** — vendors + material requests delivered._

## Delivered: Vendors + Material Requests

- **Migration `0016_procurement`** — `vendors` (unique name per org),
  `material_requests` (auto-numbered per project, status draft/submitted/approved/
  rejected, approval + reject audit, version) and `material_request_items`
  (decimal quantity, unit). Tenant-scoped forced RLS. Seed adds
  vendor:read/manage and mr:create/read/approve.
- **Vendor directory** — create (`vendor:manage`, unique name → 409) / list
  (`vendor:read`).
- **Material request lifecycle** — create with line items (`mr:create` + project
  membership, auto `MR-NNN`); submit (`mr:create`); approve/reject (`mr:approve`),
  reject records a reason; invalid transitions rejected; optimistic concurrency
  (`If-Match`).
- **Admin web** — `/dashboard/procurement` (vendors + MR create + submit/approve/
  reject).

## Tests actually executed

| Test | Result |
|------|--------|
| HTTP e2e `procurement.e2e.ts` (6) | ✅ PASS |
| Full e2e suite (`scripts/validate-e2e.sh`) | ✅ 101 PASS |
| DB `tenant_isolation` + `permissions` (with `0016`) | ✅ PASS |
| API unit (vitest) + admin-web `next build` (20 routes) | ✅ PASS |

Proves: vendor create permission gate + duplicate 409; MR raise + items; client
without `mr:read` blocked; cannot approve a draft (400); engineer cannot approve
(403) / owner approves; reject records a reason; stale `If-Match` → 409;
cross-tenant isolation (§15.17).

## Not yet (tracked in backlog)

RFQ, vendor comparison, purchase orders, delivery challans, goods-receipt notes,
the transaction-based **stock ledger**, inventory, equipment register, and invoice
reconciliation. The MR approval here is a direct `mr:approve`; it can be re-wired
to the unified approval engine for multi-step/threshold rules.
