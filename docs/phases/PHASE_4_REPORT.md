# Phase 4 Report — Procurement, Inventory & Equipment (in progress)

_Date: 2026-11-27 · Status: **In progress** — vendors, MRs, POs, GRNs + stock ledger delivered._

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
| HTTP e2e `inventory.e2e.ts` (4) | ✅ PASS |
| Full e2e suite (`scripts/validate-e2e.sh`) | ✅ 105 PASS |
| DB `tenant_isolation` + `permissions` (with `0016`) | ✅ PASS |
| API unit (vitest) + admin-web `next build` (20 routes) | ✅ PASS |

Proves: vendor create permission gate + duplicate 409; MR raise + items; client
without `mr:read` blocked; cannot approve a draft (400); engineer cannot approve
(403) / owner approves; reject records a reason; stale `If-Match` → 409;
cross-tenant isolation (§15.17).

## Delivered: Purchase orders, goods receipt & stock ledger

- **Migration `0017_inventory`** — `purchase_orders`/`purchase_order_items`,
  `goods_receipts`/`goods_receipt_items`, and an **append-only `stock_ledger`**
  (in/out/adjust, `balance_after`). The runtime role has no UPDATE/DELETE on the
  ledger. Seed adds po/grn/inventory permissions.
- **PO** create (items, total computed, auto `PO-NNN`) + issue (`If-Match`).
- **Goods receipt** against an issued PO: validates remaining quantity (over-
  receipt → 400), bumps `received_qty`, writes a ledger `in` row with a fresh
  `balance_after`, and flips the PO to `received` when fully received.
- **Inventory** balances derived from the ledger; **consumption** writes a ledger
  `out` row and refuses to go negative.
- **Admin web** — `/dashboard/inventory` (PO create/issue/receive-all, balances, consume).

## Not yet (tracked in backlog)

RFQ, vendor comparison, delivery challans, returns/transfers, batch/QR, equipment
register, and invoice reconciliation. The MR approval here is a direct `mr:approve`; it can be re-wired
to the unified approval engine for multi-step/threshold rules.
