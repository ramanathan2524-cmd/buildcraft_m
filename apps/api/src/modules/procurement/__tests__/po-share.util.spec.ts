import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  acknowledgeError,
  canSharePo,
  hashToken,
  toPublicPoView,
  toPublicVendorView,
  type PoShareItemRow,
  type PoShareRow,
  type VendorPoSummaryRow,
} from '../po-share.util';

describe('po-share.util', () => {
  it('hashes a token with sha-256 and never returns the raw value', () => {
    expect(hashToken('tok')).toBe(createHash('sha256').update('tok').digest('hex'));
    expect(hashToken('tok')).not.toContain('tok');
  });

  describe('canSharePo', () => {
    it('allows issued/received, refuses draft/cancelled', () => {
      expect(canSharePo('issued')).toBe(true);
      expect(canSharePo('received')).toBe(true);
      expect(canSharePo('draft')).toBe(false);
      expect(canSharePo('cancelled')).toBe(false);
    });
  });

  describe('acknowledgeError', () => {
    it('is null only for a shareable, not-yet-acknowledged PO', () => {
      expect(acknowledgeError('issued', false)).toBeNull();
      expect(acknowledgeError('received', false)).toBeNull();
    });
    it('refuses a non-shareable status or a repeat acknowledgement', () => {
      expect(acknowledgeError('draft', false)).toMatch(/can no longer be acknowledged/);
      expect(acknowledgeError('issued', true)).toMatch(/already been acknowledged/);
    });
  });

  describe('toPublicPoView', () => {
    const po = {
      number: 'PO-007', status: 'issued', total: '1500.0000', issued_at: '2026-02-01T00:00:00Z',
      vendor_ack_at: null, vendor_ack_name: null, vendor_ack_note: null,
      // internal columns that must NOT surface:
      id: 'po-uuid', org_id: 'org-uuid', project_id: 'proj-uuid', created_by: 'user-uuid',
      share_token_hash: 'deadbeef', version: 4,
    } as unknown as PoShareRow;
    const items: PoShareItemRow[] = [
      { description: 'Cement bags', quantity: '100', unit: 'bag', unit_price: '12.5', received_qty: '40' },
      { description: 'Rebar', quantity: '2', unit: 'tonne', unit_price: '125', received_qty: '0' },
    ];

    it('projects only whitelisted fields and derives each line amount', () => {
      const view = toPublicPoView(po, items, 'Acme Supplies');
      expect(Object.keys(view).sort()).toEqual([
        'acknowledgedAt', 'acknowledgedByName', 'acknowledgementNote', 'branding',
        'issuedAt', 'items', 'number', 'status', 'total', 'vendorName',
      ]);
      expect(view.vendorName).toBe('Acme Supplies');
      expect(view.total).toBe(1500);
      expect(view.items[0]).toEqual({
        description: 'Cement bags', quantity: 100, unit: 'bag', unitPrice: 12.5, amount: 1250, receivedQty: 40,
      });
      expect(view.items[1].amount).toBe(250); // 2 × 125, derived not trusted
    });

    it('never leaks an internal column even though the row carries them', () => {
      const keys = Object.keys(toPublicPoView(po, items, null)) as string[];
      for (const leaky of ['id', 'org_id', 'project_id', 'created_by', 'share_token_hash', 'version']) {
        expect(keys).not.toContain(leaky);
      }
    });

    it('attaches a default branding block (defaulted when the org has none)', () => {
      const view = toPublicPoView(po, items, null);
      expect(view.branding.brandColor).toMatch(/^#[0-9a-f]{6}$/);
      expect(['#000000', '#ffffff']).toContain(view.branding.textColor);
    });

    it('surfaces the acknowledgement once set', () => {
      const acked = toPublicPoView(
        { ...po, vendor_ack_at: '2026-02-03T10:00:00Z', vendor_ack_name: 'Sam Vendor', vendor_ack_note: 'Will ship Monday' },
        items, 'Acme Supplies',
      );
      expect(acked.acknowledgedByName).toBe('Sam Vendor');
      expect(acked.acknowledgementNote).toBe('Will ship Monday');
    });
  });

  describe('toPublicVendorView', () => {
    const pos: VendorPoSummaryRow[] = [
      { number: 'PO-010', status: 'issued', total: '5000', issued_at: '2026-03-01T00:00:00Z', vendor_ack_at: null, item_count: '3' },
      { number: 'PO-011', status: 'received', total: '250.5', issued_at: '2026-02-10T00:00:00Z', vendor_ack_at: '2026-02-11T00:00:00Z', item_count: 1 },
    ];

    it('summarises each PO with coerced numbers and an acknowledged flag', () => {
      const view = toPublicVendorView('Acme Supplies', pos);
      expect(view.vendorName).toBe('Acme Supplies');
      expect(view.purchaseOrders).toHaveLength(2);
      expect(view.purchaseOrders[0]).toEqual({ number: 'PO-010', status: 'issued', total: 5000, issuedAt: '2026-03-01T00:00:00Z', acknowledged: false, itemCount: 3 });
      expect(view.purchaseOrders[1].acknowledged).toBe(true);
      expect(view.purchaseOrders[1].itemCount).toBe(1);
    });

    it('attaches a branding block and holds no line-item detail', () => {
      const view = toPublicVendorView('Acme Supplies', pos);
      expect(view.branding.brandColor).toMatch(/^#[0-9a-f]{6}$/);
      expect((view.purchaseOrders[0] as unknown as Record<string, unknown>).items).toBeUndefined();
    });
  });
});
