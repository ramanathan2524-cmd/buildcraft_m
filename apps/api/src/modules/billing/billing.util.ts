/**
 * Pure helpers for accounts-payable aging — of the vendor invoices that have
 * been *approved* (a committed liability), how much is still outstanding, how
 * much is overdue, and how the outstanding money ages past its due date. No
 * NestJS/DB so it unit-tests directly, mirroring the other analytics utilities.
 *
 * Only `approved` invoices are liabilities; draft / submitted / rejected carry
 * no payable. The net payable of an invoice is amount + tax − TDS withheld
 * (TDS is deducted at source, so it is not paid to the vendor). `paid` is the
 * sum of that invoice's approved payments. Outstanding = max(net − paid, 0).
 * Aging buckets the OUTSTANDING amount by whole days past the due date, the
 * classic current / 1–30 / 31–60 / 60+ ladder; an invoice with no due date (or
 * not yet due) sits in `current`.
 */

export interface InvoiceAgingRow {
  status: string;
  amount: number | string;
  tax_amount: number | string;
  tds_amount: number | string;
  due_date: string | null; // YYYY-MM-DD / ISO, or null
  paid: number | string; // sum of approved payments against this invoice
}

export interface AgingBucket {
  amount: number; // outstanding money in this bucket
  count: number; // invoices with outstanding money in this bucket
}

export interface InvoiceAging {
  approvedCount: number;
  totalPayable: number; // net over approved invoices
  totalPaid: number; // paid over approved (capped at net per invoice)
  outstanding: number; // sum of max(net − paid, 0)
  overdueOutstanding: number; // outstanding that is past due
  fullyPaid: number; // approved invoices with nothing left to pay
  partiallyPaid: number; // some paid, some outstanding
  unpaid: number; // nothing paid, all outstanding
  aging: { current: AgingBucket; d1_30: AgingBucket; d31_60: AgingBucket; d60plus: AgingBucket };
}

/** Midnight-UTC epoch of a YYYY-MM-DD (or the date part of an ISO timestamp); NaN if unparseable. */
function dayEpoch(value: string | null | undefined): number {
  if (!value) return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

const DAY_MS = 86_400_000;

function round2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}
function num(v: number | string): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}
function bucket(): AgingBucket {
  return { amount: 0, count: 0 };
}

/**
 * Accounts-payable aging over the given invoice rows at `nowIso` (day-granular).
 * Only approved invoices contribute; others are ignored. Pure — unit-testable.
 */
export function invoiceAging(rows: InvoiceAgingRow[], nowIso: string): InvoiceAging {
  const nowE = dayEpoch(nowIso);
  const aging = { current: bucket(), d1_30: bucket(), d31_60: bucket(), d60plus: bucket() };

  let approvedCount = 0;
  let totalPayable = 0;
  let totalPaid = 0;
  let outstanding = 0;
  let overdueOutstanding = 0;
  let fullyPaid = 0;
  let partiallyPaid = 0;
  let unpaid = 0;

  for (const r of rows) {
    if (r.status !== 'approved') continue;
    approvedCount += 1;

    const net = Math.max(0, round2(num(r.amount) + num(r.tax_amount) - num(r.tds_amount)));
    const paid = Math.max(0, num(r.paid));
    const paidCapped = Math.min(paid, net);
    const out = round2(Math.max(net - paid, 0));

    totalPayable += net;
    totalPaid += paidCapped;
    outstanding += out;

    if (out <= 0.005) fullyPaid += 1;
    else if (paidCapped > 0) partiallyPaid += 1;
    else unpaid += 1;

    if (out > 0) {
      // days past due; no due date or not yet due → current
      const dueE = dayEpoch(r.due_date);
      const overdueDays = Number.isFinite(dueE) && Number.isFinite(nowE)
        ? Math.round((nowE - dueE) / DAY_MS)
        : 0;
      let b: AgingBucket;
      if (overdueDays <= 0) b = aging.current;
      else if (overdueDays <= 30) b = aging.d1_30;
      else if (overdueDays <= 60) b = aging.d31_60;
      else b = aging.d60plus;
      b.amount = round2(b.amount + out);
      b.count += 1;
      if (overdueDays > 0) overdueOutstanding += out;
    }
  }

  return {
    approvedCount,
    totalPayable: round2(totalPayable),
    totalPaid: round2(totalPaid),
    outstanding: round2(outstanding),
    overdueOutstanding: round2(overdueOutstanding),
    fullyPaid,
    partiallyPaid,
    unpaid,
    aging,
  };
}
