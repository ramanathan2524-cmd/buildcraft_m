import { describe, expect, it } from 'vitest';
import { assetAnalytics, type AssetRow, type AssetDefectRow } from '../assets.util';

const NOW = '2026-02-10';
function asset(status: string, warrantyEnd: string | null = null, dlpUntil: string | null = null): AssetRow {
  return { status, warranty_end: warrantyEnd, defect_liability_until: dlpUntil };
}
function defect(status: string, severity = 'medium', withinWarranty = false, withinDlp = false): AssetDefectRow {
  return { status, severity, within_warranty: withinWarranty, within_dlp: withinDlp };
}

describe('assetAnalytics', () => {
  it('returns zeroed buckets for no data', () => {
    const a = assetAnalytics([], [], NOW);
    expect(a).toEqual({
      totalAssets: 0, active: 0, decommissioned: 0, underWarranty: 0, warrantyExpiringSoon: 0,
      inDlp: 0, dlpExpiringSoon: 0, defectsTotal: 0, openDefects: 0, openSerious: 0, recoverableOpenDefects: 0,
    });
  });

  it('counts active vs decommissioned assets', () => {
    const a = assetAnalytics([asset('active'), asset('active'), asset('decommissioned')], [], NOW);
    expect(a.totalAssets).toBe(3);
    expect(a.active).toBe(2);
    expect(a.decommissioned).toBe(1);
  });

  it('counts warranty coverage and flags soon-to-expire, day-granular', () => {
    const a = assetAnalytics([
      asset('active', '2026-02-20'), // 10 days left — under warranty & soon (<=30)
      asset('active', '2026-06-01'), // ~111 days — under warranty, not soon
      asset('active', '2026-02-10'), // today — still in force (0 left) & soon
      asset('active', '2026-02-09'), // expired yesterday — not under warranty
      asset('active', null), // no warranty
    ], [], NOW, 30);
    expect(a.underWarranty).toBe(3);
    expect(a.warrantyExpiringSoon).toBe(2);
  });

  it('counts DLP coverage separately and ignores decommissioned assets', () => {
    const a = assetAnalytics([
      asset('active', null, '2026-02-25'), // in DLP, soon
      asset('active', null, '2027-01-01'), // in DLP, not soon
      asset('decommissioned', null, '2027-01-01'), // ignored for coverage
    ], [], NOW, 30);
    expect(a.inDlp).toBe(2);
    expect(a.dlpExpiringSoon).toBe(1);
  });

  it('counts open defects, serious ones, and those still recoverable under coverage', () => {
    const a = assetAnalytics([], [
      defect('open', 'critical', true, false), // open + serious + recoverable
      defect('acknowledged', 'high', false, true), // open + serious + recoverable
      defect('open', 'low', false, false), // open, not serious, not recoverable
      defect('resolved', 'critical', true, true), // not open → excluded
      defect('closed', 'high', true, true), // not open → excluded
    ], NOW);
    expect(a.defectsTotal).toBe(5);
    expect(a.openDefects).toBe(3);
    expect(a.openSerious).toBe(2);
    expect(a.recoverableOpenDefects).toBe(2);
  });

  it('treats an unknown asset status as total-only (no coverage)', () => {
    const a = assetAnalytics([asset('archived' as string, '2027-01-01', '2027-01-01')], [], NOW);
    expect(a.totalAssets).toBe(1);
    expect(a.active).toBe(0);
    expect(a.decommissioned).toBe(0);
    expect(a.underWarranty).toBe(0);
    expect(a.inDlp).toBe(0);
  });
});
