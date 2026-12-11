import { describe, it, expect } from 'vitest';
import { safetyAnalytics, type SafetyAnalyticsRow } from '../safety.util';

const row = (type: string, severity: string, status: string): SafetyAnalyticsRow => ({ type, severity, status });

describe('safety.util — safetyAnalytics', () => {
  it('counts the type / severity / status mix', () => {
    const a = safetyAnalytics([
      row('incident', 'high', 'reported'),
      row('near_miss', 'low', 'investigating'),
      row('hazard', 'medium', 'actioned'),
      row('incident', 'critical', 'closed'),
    ]);
    expect(a.total).toBe(4);
    expect(a.byType).toEqual({ incident: 2, near_miss: 1, hazard: 1 });
    expect(a.bySeverity).toEqual({ low: 1, medium: 1, high: 1, critical: 1 });
    expect(a.byStatus).toEqual({ reported: 1, investigating: 1, actioned: 1, closed: 1 });
  });

  it('splits open vs closed with reported/investigating/actioned all open', () => {
    const a = safetyAnalytics([
      row('incident', 'low', 'reported'),
      row('incident', 'low', 'investigating'),
      row('incident', 'low', 'actioned'),
      row('incident', 'low', 'closed'),
    ]);
    expect(a.open).toBe(3);
    expect(a.closed).toBe(1);
  });

  it('flags open high/critical events as the serious queue, excluding closed and low/medium', () => {
    const a = safetyAnalytics([
      row('incident', 'critical', 'reported'), // serious + open ✓
      row('incident', 'high', 'investigating'), // serious + open ✓
      row('incident', 'critical', 'closed'), // serious but closed ✗
      row('incident', 'medium', 'reported'), // open but not serious ✗
    ]);
    expect(a.openSerious).toBe(2);
  });

  it('computes the closure rate as a 0–100 percent to 1dp', () => {
    const a = safetyAnalytics([
      row('incident', 'low', 'closed'),
      row('incident', 'low', 'closed'),
      row('incident', 'low', 'reported'),
    ]);
    expect(a.closureRate).toBe(66.7); // 2/3
  });

  it('computes the near-miss ratio over actual events only (hazards excluded)', () => {
    // incidents 2 + near_miss 2 = 4 actual events → 2/4 = 50.0; the hazard is ignored
    const a = safetyAnalytics([
      row('incident', 'low', 'closed'),
      row('incident', 'low', 'closed'),
      row('near_miss', 'low', 'closed'),
      row('near_miss', 'low', 'closed'),
      row('hazard', 'low', 'closed'),
    ]);
    expect(a.nearMissRatio).toBe(50);
  });

  it('is empty-safe — null rates, zero counts', () => {
    const a = safetyAnalytics([]);
    expect(a.total).toBe(0);
    expect(a.open).toBe(0);
    expect(a.closed).toBe(0);
    expect(a.openSerious).toBe(0);
    expect(a.closureRate).toBeNull();
    expect(a.nearMissRatio).toBeNull();
  });

  it('null near-miss ratio when there are only hazards (no actual events)', () => {
    const a = safetyAnalytics([row('hazard', 'high', 'reported'), row('hazard', 'low', 'closed')]);
    expect(a.nearMissRatio).toBeNull();
    expect(a.closureRate).toBe(50);
  });

  it('ignores unknown type/severity/status in buckets but still counts the total', () => {
    const a = safetyAnalytics([row('spill', 'catastrophic', 'escalated')]);
    expect(a.total).toBe(1);
    expect(a.byType).toEqual({ incident: 0, near_miss: 0, hazard: 0 });
    expect(a.bySeverity).toEqual({ low: 0, medium: 0, high: 0, critical: 0 });
    expect(a.byStatus).toEqual({ reported: 0, investigating: 0, actioned: 0, closed: 0 });
    expect(a.open).toBe(0);
    expect(a.closed).toBe(0);
  });
});
