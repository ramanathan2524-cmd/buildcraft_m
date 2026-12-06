/**
 * Pure assembly for a report snapshot — folds a portfolio overview and the lead
 * pipeline into one compact, normalized payload with a derived "headline" an
 * operator reads first. Kept free of db/services so it unit-tests directly.
 */
import type { PortfolioOverview } from '../portfolio/portfolio.service';

/** The shape LeadsService.pipeline() returns — redeclared to avoid a db import. */
export interface PipelineSummaryInput {
  stages: { stage: string; count: number; value: number; weighted: number }[];
  totalValue: number;
  totalWeighted: number;
}

export interface ReportSnapshotPayload {
  generatedAt: string;
  projects: number;
  totals: {
    assets: number;
    openDefects: number;
    overdueWorkOrders: number;
    overdueSchedules: number;
    warrantyExpiring: number;
    dlpExpiring: number;
    openNcrs: number;
    openIssues: number;
    handoverAccepted: number;
  };
  pipeline: {
    open: number;
    won: number;
    lost: number;
    totalValue: number;
    totalWeighted: number;
  };
  headline: {
    attentionItems: number; // overdue work orders + overdue schedules + expiring warranty + expiring DLP
    openDefects: number;
    pipelineWeighted: number;
  };
}

/** Lead stages still in play (not won/lost). */
const OPEN_STAGES = ['new', 'qualified', 'proposal'];

export function buildReportSnapshot(overview: PortfolioOverview, pipeline: PipelineSummaryInput): ReportSnapshotPayload {
  const t = overview.totals;
  const stageCount = (stage: string): number => pipeline.stages.find((x) => x.stage === stage)?.count ?? 0;
  const open = OPEN_STAGES.reduce((sum, s) => sum + stageCount(s), 0);
  const attentionItems = t.overdueWorkOrders + t.overdueSchedules + t.warrantyExpiring + t.dlpExpiring;

  return {
    generatedAt: overview.generatedAt,
    projects: t.projects,
    totals: {
      assets: t.assets,
      openDefects: t.openDefects,
      overdueWorkOrders: t.overdueWorkOrders,
      overdueSchedules: t.overdueSchedules,
      warrantyExpiring: t.warrantyExpiring,
      dlpExpiring: t.dlpExpiring,
      openNcrs: t.openNcrs,
      openIssues: t.openIssues,
      handoverAccepted: t.handover.accepted,
    },
    pipeline: {
      open,
      won: stageCount('won'),
      lost: stageCount('lost'),
      totalValue: pipeline.totalValue,
      totalWeighted: pipeline.totalWeighted,
    },
    headline: {
      attentionItems,
      openDefects: t.openDefects,
      pipelineWeighted: pipeline.totalWeighted,
    },
  };
}
