import { describe, it, expect } from 'vitest';
import { invoiceAging, type InvoiceAgingRow } from '../billing.util';

const NOW = '2026-03-31T12:00:00.000Z';
const inv = (
  status: string,
  amount: number | string,
  opts: { tax?: number | string; tds?: number | string; due?: string | null; paid?: number | string } = {},
): InvoiceAgingRow => ({
  status,
  amount,
  tax_amount: opts.tax ?? 0,
  tds_amount: opts.tds ?? 0,
  due_date: 'due' in opts ? (opts.due ?? null) : null,
  paid: opts.paid ?? 0,
});

describe('billing.util — invoiceAging', () => {
  it('only approved invoices are liabilities', () => {
    const a = invoiceAging(
      [inv('draft', 1000), inv('submitted', 2000), inv('rejected', 3000), inv('approved', 500)],
      NOW,
    );
    expect(a.approvedCount).toBe(1);
    expect(a.totalPayable).toBe(500);
  });

  it('net payable is amount + tax − TDS', () => {
    const a = invoiceAging([inv('approved', 1000, { tax: 180, tds: 100 })], NOW);
    expect(a.totalPayable).toBe(1080); // 1000 + 180 − 100
    expect(a.outstanding).toBe(1080);
    expect(a.unpaid).toBe(1);
  });

  it('splits fully / partially / unpaid and caps paid at net', () => {
    const a = invoiceAging(
      [
        inv('approved', 1000, { paid: 1000 }), // fully
        inv('approved', 1000, { paid: 400 }), // partial
        inv('approved', 1000, { paid: 0 }), // unpaid
        inv('approved', 1000, { paid: 5000 }), // overpaid → capped, fully
      ],
      NOW,
    );
    expect(a.fullyPaid).toBe(2);
    expect(a.partiallyPaid).toBe(1);
    expect(a.unpaid).toBe(1);
    expect(a.outstanding).toBe(1600); // partial's 600 + the unpaid 1000
    expect(a.totalPaid).toBe(1000 + 400 + 0 + 1000); // overpayment capped at net 1000
  });

  it('ages the outstanding amount into current / 1-30 / 31-60 / 60+ past due', () => {
    const a = invoiceAging(
      [
        inv('approved', 100, { due: '2026-04-15' }), // future → current
        inv('approved', 100, { due: '2026-03-31' }), // due today (0) → current
        inv('approved', 100, { due: '2026-03-20' }), // 11 days → 1-30
        inv('approved', 100, { due: '2026-02-20' }), // 39 days → 31-60
        inv('approved', 100, { due: '2026-01-01' }), // 89 days → 60+
      ],
      NOW,
    );
    expect(a.aging.current).toEqual({ amount: 200, count: 2 });
    expect(a.aging.d1_30).toEqual({ amount: 100, count: 1 });
    expect(a.aging.d31_60).toEqual({ amount: 100, count: 1 });
    expect(a.aging.d60plus).toEqual({ amount: 100, count: 1 });
    expect(a.overdueOutstanding).toBe(300); // everything past due
  });

  it('bucket boundaries: 1 → 1-30, 30 → 1-30, 31 → 31-60, 60 → 31-60, 61 → 60+', () => {
    const a = invoiceAging(
      [
        inv('approved', 10, { due: '2026-03-30' }), // 1
        inv('approved', 10, { due: '2026-03-01' }), // 30
        inv('approved', 10, { due: '2026-02-28' }), // 31
        inv('approved', 10, { due: '2026-01-30' }), // 60
        inv('approved', 10, { due: '2026-01-29' }), // 61
      ],
      NOW,
    );
    expect(a.aging.d1_30.count).toBe(2);
    expect(a.aging.d31_60.count).toBe(2);
    expect(a.aging.d60plus.count).toBe(1);
  });

  it('an approved invoice with no due date and outstanding sits in current', () => {
    const a = invoiceAging([inv('approved', 500)], NOW);
    expect(a.aging.current).toEqual({ amount: 500, count: 1 });
    expect(a.overdueOutstanding).toBe(0);
  });

  it('a fully-paid invoice contributes to no aging bucket', () => {
    const a = invoiceAging([inv('approved', 500, { due: '2026-01-01', paid: 500 })], NOW);
    expect(a.fullyPaid).toBe(1);
    expect(a.outstanding).toBe(0);
    expect(a.aging.d60plus).toEqual({ amount: 0, count: 0 });
    expect(a.overdueOutstanding).toBe(0);
  });

  it('is decimal-safe and parses pg numeric strings', () => {
    const a = invoiceAging([inv('approved', '0.1', { tax: '0.2' })], NOW);
    expect(a.totalPayable).toBe(0.3);
    expect(a.outstanding).toBe(0.3);
  });

  it('is empty-safe', () => {
    const a = invoiceAging([], NOW);
    expect(a).toEqual({
      approvedCount: 0,
      totalPayable: 0,
      totalPaid: 0,
      outstanding: 0,
      overdueOutstanding: 0,
      fullyPaid: 0,
      partiallyPaid: 0,
      unpaid: 0,
      aging: { current: { amount: 0, count: 0 }, d1_30: { amount: 0, count: 0 }, d31_60: { amount: 0, count: 0 }, d60plus: { amount: 0, count: 0 } },
    });
  });
});
