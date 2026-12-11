import { describe, it, expect } from 'vitest';
import { inspectionAnalytics, type InspectionAnalyticsRow } from '../inspections.util';

const row = (
  status: string,
  opts: { template_id?: string | null; parent_inspection_id?: string | null } = {},
): InspectionAnalyticsRow => ({
  status,
  template_id: 'template_id' in opts ? (opts.template_id ?? null) : 'T1',
  parent_inspection_id: opts.parent_inspection_id ?? null,
});

describe('inspections.util — inspectionAnalytics', () => {
  it('counts the status mix and splits open vs decided', () => {
    const { overall } = inspectionAnalytics([
      row('draft'),
      row('submitted'),
      row('passed'),
      row('failed'),
      row('reinspect'),
    ]);
    expect(overall.total).toBe(5);
    expect(overall.open).toBe(2); // draft + submitted
    expect(overall.decided).toBe(3); // passed + failed + reinspect
    expect(overall.byStatus).toEqual({ draft: 1, submitted: 1, passed: 1, failed: 1, reinspect: 1 });
  });

  it('computes pass rate over decided inspections only (1dp percent)', () => {
    // 3 passed, 1 failed → decided 4 → 75.0%. Drafts/submitted excluded.
    const { overall } = inspectionAnalytics([
      row('passed'), row('passed'), row('passed'), row('failed'), row('draft'), row('submitted'),
    ]);
    expect(overall.passRate).toBe(75);
    expect(overall.decided).toBe(4);
  });

  it('judges first-pass yield over ORIGINAL inspections only', () => {
    // Originals: one passed first time, one failed then re-inspected (reinspect).
    // The re-inspection (has a parent) passed — but must NOT count toward first-pass.
    const { overall } = inspectionAnalytics([
      row('passed'),                                            // original, first-time pass
      row('reinspect'),                                         // original, failed → superseded
      row('passed', { parent_inspection_id: 'orig-2' }),        // re-inspection of the above
    ]);
    // originals decided = 2 (passed + reinspect); originals passed = 1 → 50%
    expect(overall.firstPassRate).toBe(50);
    // one re-inspection raised per 2 decided originals → 50%
    expect(overall.reinspectionRate).toBe(50);
    // overall pass rate counts all decided: passed(2) / decided(3) = 66.7
    expect(overall.passRate).toBe(66.7);
  });

  it('returns null rates when there is nothing decided', () => {
    const { overall } = inspectionAnalytics([row('draft'), row('submitted')]);
    expect(overall.passRate).toBeNull();
    expect(overall.firstPassRate).toBeNull();
    expect(overall.reinspectionRate).toBeNull();
  });

  it('breaks down per template, most-inspections first', () => {
    const { byTemplate } = inspectionAnalytics([
      row('passed', { template_id: 'A' }),
      row('failed', { template_id: 'A' }),
      row('passed', { template_id: 'A' }),
      row('passed', { template_id: 'B' }),
    ]);
    expect(byTemplate.map((t) => t.templateId)).toEqual(['A', 'B']); // A has 3, B has 1
    expect(byTemplate[0]).toMatchObject({ templateId: 'A', total: 3, decided: 3, passRate: 66.7 });
    expect(byTemplate[1]).toMatchObject({ templateId: 'B', total: 1, passRate: 100 });
  });

  it('buckets inspections with no template under a null template id', () => {
    const { byTemplate } = inspectionAnalytics([row('passed', { template_id: null })]);
    expect(byTemplate).toHaveLength(1);
    expect(byTemplate[0].templateId).toBeNull();
  });

  it('is empty-safe', () => {
    const a = inspectionAnalytics([]);
    expect(a.overall.total).toBe(0);
    expect(a.overall.passRate).toBeNull();
    expect(a.byTemplate).toEqual([]);
  });
});
