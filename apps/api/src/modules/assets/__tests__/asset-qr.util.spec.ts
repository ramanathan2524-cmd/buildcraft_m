import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { hashToken, toPublicAssetView, type AssetScanRow } from '../asset-qr.util';

describe('asset-qr.util', () => {
  it('hashes a token with sha-256 and never returns the raw value', () => {
    const raw = 'some-opaque-token';
    expect(hashToken(raw)).toBe(createHash('sha256').update(raw).digest('hex'));
    expect(hashToken(raw)).not.toContain(raw);
    expect(hashToken('a')).not.toBe(hashToken('b'));
  });

  describe('toPublicAssetView', () => {
    const row = {
      tag: 'ASSET-001', name: 'Chiller', category: 'hvac', location: 'Roof', manufacturer: 'Acme',
      model: 'X1', serial_no: 'SN-9', status: 'in_service', commissioned_at: '2026-01-01',
      warranty_end: '2027-01-01', defect_liability_until: '2027-06-01',
      within_warranty_now: true, within_dlp_now: true, warranty_days_left: '30', dlp_days_left: '90',
      open_defect_count: '2', project_name: 'Tower A',
      // sensitive / internal columns that must NOT surface:
      id: 'asset-uuid', org_id: 'org-uuid', created_by: 'user-uuid', qr_token_hash: 'deadbeef', version: 7,
    } as unknown as AssetScanRow;

    it('exposes only the whitelisted, scanner-safe fields', () => {
      const view = toPublicAssetView(row);
      expect(Object.keys(view).sort()).toEqual([
        'branding', 'category', 'commissioned_at', 'defect_liability_until', 'dlp_days_left', 'location',
        'manufacturer', 'model', 'name', 'open_defect_count', 'project_name', 'serial_no',
        'status', 'tag', 'warranty_days_left', 'warranty_end', 'within_dlp_now', 'within_warranty_now',
      ]);
      // no internal identifiers / token leak through
      const keys = Object.keys(view) as string[];
      for (const leaky of ['id', 'org_id', 'created_by', 'qr_token_hash', 'version']) {
        expect(keys).not.toContain(leaky);
      }
    });

    it('attaches the default branding block when the org has none', () => {
      const view = toPublicAssetView(row);
      expect(view.branding.brandColor).toMatch(/^#[0-9a-f]{6}$/);
      expect(['#000000', '#ffffff']).toContain(view.branding.textColor);
      expect(view.branding.displayName).toBeNull();
    });

    it('surfaces the org branding when supplied (no internal columns)', () => {
      const view = toPublicAssetView(row, { display_name: 'Acme', brand_color: '#ffff00', support_email: 'h@a.test', support_url: null });
      expect(view.branding).toEqual({
        displayName: 'Acme', brandColor: '#ffff00', textColor: '#000000', supportEmail: 'h@a.test', supportUrl: null,
      });
    });

    it('coerces numeric strings to numbers', () => {
      const view = toPublicAssetView(row);
      expect(view.warranty_days_left).toBe(30);
      expect(view.dlp_days_left).toBe(90);
      expect(view.open_defect_count).toBe(2);
    });

    it('preserves null coverage when no warranty window is set', () => {
      const view = toPublicAssetView({ ...row, warranty_days_left: null, dlp_days_left: null } as AssetScanRow);
      expect(view.warranty_days_left).toBeNull();
      expect(view.dlp_days_left).toBeNull();
    });
  });
});
