import { describe, it, expect } from 'vitest';
import { buildReportSnapshot, type PipelineSummaryInput } from '../reports.util';
import type { PortfolioOverview } from '../../portfolio/portfolio.service';

function overview(partialTotals: Partial<PortfolioOverview['totals']> = {}): PortfolioOverview {
  return {
    generatedAt: '2026-12-06T10:00:00.000Z',
    horizonDays: 90,
    totals: {
      projects: 4,
      assets: 20,
      assetsActive: 18,
      warrantyExpiring: 2,
      dlpExpiring: 1,
      openDefects: 5,
      defectsBySeverity: { critical: 1, high: 1, medium: 2, low: 1 },
      schedulesActive: 6,
      overdueSchedules: 3,
      openWorkOrders: 7,
      overdueWorkOrders: 4,
      handover: { draft: 1, issued: 2, accepted: 3, rejected: 0 },
      openNcrs: 2,
      openIssues: 9,
      ...partialTotals,
    },
    byProject: [],
  };
}

const pipeline: PipelineSummaryInput = {
  stages: [
    { stage: 'new', count: 3, value: 300, weighted: 30 },
    { stage: 'qualified', count: 2, value: 200, weighted: 60 },
    { stage: 'proposal', count: 1, value: 100, weighted: 60 },
    { stage: 'won', count: 4, value: 900, weighted: 900 },
    { stage: 'lost', count: 2, value: 50, weighted: 0 },
  ],
  totalValue: 1550,
  totalWeighted: 1050,
};

describe('reports.util — buildReportSnapshot', () => {
  it('folds portfolio totals and pipeline into one payload', () => {
    const snap = buildReportSnapshot(overview(), pipeline);
    expect(snap.generatedAt).toBe('2026-12-06T10:00:00.000Z');
    expect(snap.projects).toBe(4);
    expect(snap.totals.assets).toBe(20);
    expect(snap.totals.openDefects).toBe(5);
    expect(snap.totals.handoverAccepted).toBe(3);
    expect(snap.pipeline.open).toBe(6); // 3 + 2 + 1
    expect(snap.pipeline.won).toBe(4);
    expect(snap.pipeline.lost).toBe(2);
    expect(snap.pipeline.totalValue).toBe(1550);
    expect(snap.pipeline.totalWeighted).toBe(1050);
  });

  it('derives attentionItems = overdue WOs + overdue schedules + expiring warranty + expiring DLP', () => {
    const snap = buildReportSnapshot(overview(), pipeline);
    expect(snap.headline.attentionItems).toBe(4 + 3 + 2 + 1); // 10
    expect(snap.headline.openDefects).toBe(5);
    expect(snap.headline.pipelineWeighted).toBe(1050);
  });

  it('treats a missing stage as zero and handles an empty pipeline', () => {
    const empty: PipelineSummaryInput = { stages: [], totalValue: 0, totalWeighted: 0 };
    const snap = buildReportSnapshot(overview({ overdueWorkOrders: 0, overdueSchedules: 0, warrantyExpiring: 0, dlpExpiring: 0 }), empty);
    expect(snap.pipeline.open).toBe(0);
    expect(snap.pipeline.won).toBe(0);
    expect(snap.headline.attentionItems).toBe(0);
  });
});
