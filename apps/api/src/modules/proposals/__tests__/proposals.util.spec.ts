import { describe, it, expect } from 'vitest';
import { canRevise, computeTotals, convertError, decisionTarget, isDraft, isExpired, round4 } from '../proposals.util';

describe('proposals.util', () => {
  describe('computeTotals', () => {
    it('sums line amounts and applies tax, decimal-safe', () => {
      const t = computeTotals([{ quantity: 3, rate: 10.005 }, { quantity: 2, rate: 1.1 }], 18);
      // 3×10.005=30.015, 2×1.1=2.2 → subtotal 32.215; tax 18% = 5.7987; total 38.0137
      expect(t.subtotal).toBe(32.215);
      expect(t.taxAmount).toBe(round4(32.215 * 0.18));
      expect(t.total).toBe(round4(t.subtotal + t.taxAmount));
    });
    it('handles no tax and no items', () => {
      expect(computeTotals([{ quantity: 2, rate: 5 }], 0)).toEqual({ subtotal: 10, taxAmount: 0, total: 10 });
      expect(computeTotals([], 18)).toEqual({ subtotal: 0, taxAmount: 0, total: 0 });
    });
  });

  it('allows editing only in draft', () => {
    expect(isDraft('draft')).toBe(true);
    expect(isDraft('sent')).toBe(false);
  });

  it('maps decisions to target statuses', () => {
    expect(decisionTarget('accept')).toBe('accepted');
    expect(decisionTarget('reject')).toBe('rejected');
    expect(decisionTarget('withdraw')).toBe('withdrawn');
    expect(decisionTarget('nope')).toBeNull();
  });

  it('can revise from sent/rejected/withdrawn but not draft/accepted', () => {
    expect(canRevise('sent')).toBe(true);
    expect(canRevise('rejected')).toBe(true);
    expect(canRevise('withdrawn')).toBe(true);
    expect(canRevise('draft')).toBe(false);
    expect(canRevise('accepted')).toBe(false);
  });

  describe('isExpired', () => {
    it('is true only for a sent proposal past its validity', () => {
      expect(isExpired('sent', '2026-01-01', '2026-06-01')).toBe(true);
      expect(isExpired('sent', '2026-12-31', '2026-06-01')).toBe(false);
      expect(isExpired('draft', '2020-01-01', '2026-06-01')).toBe(false);
      expect(isExpired('accepted', '2020-01-01', '2026-06-01')).toBe(false);
      expect(isExpired('sent', null, '2026-06-01')).toBe(false);
    });
  });

  describe('convertError', () => {
    it('allows only an accepted, not-yet-converted proposal', () => {
      expect(convertError('accepted', null)).toBeNull();
    });
    it('refuses a non-accepted status', () => {
      for (const s of ['draft', 'sent', 'rejected', 'withdrawn']) {
        expect(convertError(s, null)).toMatch(/Only an accepted proposal/);
      }
    });
    it('refuses a proposal already converted', () => {
      expect(convertError('accepted', 'est-uuid')).toMatch(/already been converted/);
    });
  });
});
