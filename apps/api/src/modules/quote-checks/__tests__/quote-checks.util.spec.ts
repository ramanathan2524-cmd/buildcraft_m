import { describe, expect, it } from 'vitest';
import { checkQuote } from '../quote-checks.util';

const seen = [380, 400, 420].map((rate) => ({ item: 'OPC Cement, 53 grade', unit: 'bag', rate, source: 'order' as const }));
const kinds = (r: ReturnType<typeof checkQuote>) => r.findings.map((f) => f.kind);

describe('quotation check', () => {
  it('passes a clean quotation', () => {
    const r = checkQuote([{ description: 'opc cement 53 grade', unit: 'Bags', quantity: 100, rate: 410, amount: 41000 }], 18, 48380, seen);
    expect(r).toMatchObject({ findings: [], subtotal: 41000, tax: 7380, total: 48380, compared: 1, saving: 0 });
  });
  it('finds wrong sums, repeats, high and low prices, lump sums and missing GST', () => {
    const r = checkQuote([
      { description: 'OPC cement 53 grade', unit: 'bags', quantity: 100, rate: 500, amount: 52000 },
      { description: 'OPC cement (53 grade)', unit: 'bag', quantity: 10, rate: 200 },
      { description: 'Plumbing', unit: 'LS', quantity: 1, rate: 90000 },
    ], null, 150000, seen);
    expect(kinds(r)).toEqual(['sum', 'high', 'duplicate', 'low', 'vague', 'tax', 'total']);
    expect(r.saving).toBe(10000);
    expect(r.findings[0].amount).toBe(2000);
    expect(r.total).toBe(144000);
  });
  it('does not compare different units, or allow for rounding of a rupee', () => {
    const r = checkQuote([{ description: 'OPC cement 53 grade', unit: 'tonne', quantity: 3, rate: 8000.333, amount: 24001 }], 0, 24001, seen);
    expect(r).toMatchObject({ findings: [], compared: 0 });
  });
});
