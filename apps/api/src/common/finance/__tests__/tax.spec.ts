import { describe, it, expect } from 'vitest';
import { computeTax } from '../tax';

/**
 * GST/TDS computation is pure and decimal-safe. The booted-app e2e covers the
 * net-payable payment cap and the tax-summary rollup against a real database;
 * these unit tests pin the split arithmetic with no DB:
 *   • intra-state GST → CGST + SGST (half each, odd paisa on CGST), always
 *     reconciling exactly to tax_amount;
 *   • inter-state GST → IGST only;
 *   • TDS computed on the taxable value, independent of GST;
 *   • legacy flat taxAmount passes through unsplit when no treatment is set.
 */
describe('computeTax — GST/TDS', () => {
  it('intra-state splits GST into equal CGST/SGST that reconcile to tax_amount', () => {
    const t = computeTax({ amount: 1000, gstRate: 18, gstTreatment: 'intra' });
    expect(t.gstTreatment).toBe('intra');
    expect(t.cgst).toBe(90);
    expect(t.sgst).toBe(90);
    expect(t.igst).toBe(0);
    expect(t.taxAmount).toBe(180);
    expect(t.cgst + t.sgst + t.igst).toBe(t.taxAmount);
  });

  it('puts the odd paisa on CGST so the split still reconciles', () => {
    // 5% of 1005 = 50.25 → half is 25.125; SGST rounds to 25.13, CGST takes the
    // remainder 25.12 so CGST + SGST == 50.25 exactly.
    const t = computeTax({ amount: 1005, gstRate: 5, gstTreatment: 'intra' });
    expect(t.taxAmount).toBe(50.25);
    expect(t.cgst + t.sgst).toBe(50.25);
    expect(t.sgst).toBe(25.13);
    expect(t.cgst).toBe(25.12);
  });

  it('inter-state puts all GST in IGST', () => {
    const t = computeTax({ amount: 1000, gstRate: 18, gstTreatment: 'inter' });
    expect(t.igst).toBe(180);
    expect(t.cgst).toBe(0);
    expect(t.sgst).toBe(0);
    expect(t.taxAmount).toBe(180);
  });

  it('a positive rate with no treatment defaults to intra-state', () => {
    const t = computeTax({ amount: 1000, gstRate: 12 });
    expect(t.gstTreatment).toBe('intra');
    expect(t.taxAmount).toBe(120);
  });

  it('computes TDS on the taxable value independently of GST', () => {
    const t = computeTax({ amount: 1000, gstRate: 18, gstTreatment: 'inter', tdsSection: '194C', tdsRate: 2 });
    expect(t.taxAmount).toBe(180); // GST on 1000
    expect(t.tdsAmount).toBe(20); // 2% of the taxable 1000, not of the gross
    expect(t.tdsSection).toBe('194C');
  });

  it('passes a legacy flat taxAmount through unsplit when no treatment is given', () => {
    const t = computeTax({ amount: 5000, taxAmount: 900 });
    expect(t.gstTreatment).toBe('none');
    expect(t.gstRate).toBe(0);
    expect(t.taxAmount).toBe(900);
    expect(t.cgst).toBe(0);
    expect(t.sgst).toBe(0);
    expect(t.igst).toBe(0);
  });

  it('is a no-op with no tax inputs at all', () => {
    const t = computeTax({ amount: 1000 });
    expect(t.taxAmount).toBe(0);
    expect(t.tdsAmount).toBe(0);
    expect(t.gstTreatment).toBe('none');
  });
});
