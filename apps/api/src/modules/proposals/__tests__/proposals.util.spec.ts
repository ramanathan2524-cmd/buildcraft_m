import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  canRevise,
  canShareProposal,
  computeTotals,
  convertError,
  decisionTarget,
  hashToken,
  isDraft,
  isExpired,
  type ProposalShareItemRow,
  type ProposalShareRow,
  publicDecisionError,
  round4,
  toPublicProposalView,
} from '../proposals.util';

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

  describe('client portal (0070)', () => {
    it('hashes a token with sha-256 and never returns the raw value', () => {
      expect(hashToken('tok')).toBe(createHash('sha256').update('tok').digest('hex'));
      expect(hashToken('tok')).not.toContain('tok');
    });

    describe('canShareProposal', () => {
      it('allows only a sent proposal', () => {
        expect(canShareProposal('sent')).toBe(true);
        for (const s of ['draft', 'accepted', 'rejected', 'withdrawn']) {
          expect(canShareProposal(s)).toBe(false);
        }
      });
    });

    describe('publicDecisionError', () => {
      it('is null only for a sent, unexpired proposal with accept/reject', () => {
        expect(publicDecisionError('sent', 'accept', false)).toBeNull();
        expect(publicDecisionError('sent', 'reject', false)).toBeNull();
      });
      it('refuses a non-sent status, an expired proposal, or a non-accept/reject decision', () => {
        expect(publicDecisionError('accepted', 'accept', false)).toMatch(/no longer open/);
        expect(publicDecisionError('draft', 'accept', false)).toMatch(/no longer open/);
        expect(publicDecisionError('sent', 'accept', true)).toMatch(/expired/);
        expect(publicDecisionError('sent', 'withdraw', false)).toMatch(/accept or reject/);
      });
    });

    describe('toPublicProposalView', () => {
      const row = {
        number: 'PROP-004', title: 'Fit-out', status: 'sent', client_name: 'Zenith Co', currency: 'INR',
        tax_percent: '18', subtotal: '200000', tax_amount: '36000', total: '236000',
        valid_until: '2027-01-01', notes: 'Payment 50% upfront', terms: 'Net 30',
        decided_at: null, decision_note: null, client_decided_name: null,
        // internal columns that must NOT surface:
        id: 'prop-uuid', org_id: 'org-uuid', lead_id: 'lead-uuid', created_by: 'user-uuid',
        decided_by: 'staff-uuid', share_token_hash: 'deadbeef', version: 3, converted_estimate_id: null,
      } as unknown as ProposalShareRow;
      const items: ProposalShareItemRow[] = [
        { description: 'Design', unit: 'lot', quantity: '1', rate: '100000', amount: '100000' },
        { description: 'Supervision', unit: 'month', quantity: '2', rate: '50000', amount: '999999' },
      ];

      it('projects only whitelisted fields and re-derives each line amount', () => {
        const view = toPublicProposalView(row, items, false);
        expect(Object.keys(view).sort()).toEqual([
          'branding', 'clientName', 'currency', 'decidedAt', 'decidedByName', 'decisionNote',
          'isExpired', 'items', 'notes', 'number', 'status', 'subtotal', 'taxAmount', 'taxPercent',
          'terms', 'title', 'total', 'validUntil',
        ]);
        expect(view.total).toBe(236000);
        expect(view.items[0]).toEqual({ description: 'Design', unit: 'lot', quantity: 1, rate: 100000, amount: 100000 });
        expect(view.items[1].amount).toBe(100000); // 2 × 50000, derived not trusted (row said 999999)
      });

      it('never leaks an internal column even though the row carries them', () => {
        const keys = Object.keys(toPublicProposalView(row, items, false)) as string[];
        for (const leaky of ['id', 'org_id', 'lead_id', 'created_by', 'decided_by', 'share_token_hash', 'version', 'converted_estimate_id']) {
          expect(keys).not.toContain(leaky);
        }
      });

      it('carries the expiry flag and a default branding block', () => {
        const view = toPublicProposalView(row, items, true);
        expect(view.isExpired).toBe(true);
        expect(view.branding.brandColor).toMatch(/^#[0-9a-f]{6}$/);
        expect(['#000000', '#ffffff']).toContain(view.branding.textColor);
      });

      it('surfaces a client decision once made', () => {
        const decided = toPublicProposalView(
          { ...row, status: 'accepted', decided_at: '2026-12-01T10:00:00Z', client_decided_name: 'Sam Client', decision_note: 'Looks good' },
          items, false,
        );
        expect(decided.status).toBe('accepted');
        expect(decided.decidedByName).toBe('Sam Client');
        expect(decided.decisionNote).toBe('Looks good');
      });
    });
  });
});
