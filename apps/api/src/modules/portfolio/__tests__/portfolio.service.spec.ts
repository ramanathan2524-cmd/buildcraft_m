import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { PortfolioService } from '../portfolio.service';
import { DbService } from '../../../db/db.service';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * The portfolio overview folds several grouped aggregate queries into one
 * per-project rollup + org totals. This fake client answers each query by the
 * table it reads (counts returned as strings, as pg returns bigints), so the
 * tests pin the assembly maths and the "active projects only" rule with no
 * database. The booted-app e2e exercises the real SQL against Postgres.
 */
function fakeDbMatching(answers: { match: string; rows: Record<string, unknown>[] }[]) {
  const client = {
    query: async (sql: string) => {
      const hit = answers.find((a) => sql.includes(a.match));
      return { rows: hit ? hit.rows : [] };
    },
  };
  return {
    withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client),
  } as unknown as DbService;
}

describe('PortfolioService.overview', () => {
  it('rolls up per-project metrics and org totals, ignoring non-active projects', async () => {
    const db = fakeDbMatching([
      { match: 'from projects', rows: [{ id: 'P1', name: 'Alpha' }, { id: 'P2', name: 'Beta' }] },
      {
        match: 'from assets group by',
        rows: [
          { project_id: 'P1', total: '3', active: '2', warranty_exp: '1', dlp_exp: '0' },
          { project_id: 'P2', total: '1', active: '1', warranty_exp: '0', dlp_exp: '1' },
          // An archived project's assets — must be ignored (not in the active set).
          { project_id: 'P3', total: '9', active: '9', warranty_exp: '9', dlp_exp: '9' },
        ],
      },
      {
        match: 'from asset_defects',
        rows: [{ project_id: 'P1', open: '2', critical: '1', high: '1', medium: '0', low: '0' }],
      },
      { match: 'from maintenance_schedules', rows: [{ project_id: 'P1', active: '2', overdue: '1' }] },
      { match: 'from maintenance_work_orders', rows: [{ project_id: 'P1', open: '3', overdue: '2' }] },
      { match: 'from handover_packages', rows: [{ project_id: 'P1', draft: '1', issued: '1', accepted: '0', rejected: '0' }] },
      { match: 'from ncrs', rows: [{ project_id: 'P1', open: '4' }] },
      { match: 'from issues', rows: [{ project_id: 'P2', open: '5' }] },
    ]);
    const out = await new PortfolioService(db).overview(CTX);

    expect(out.horizonDays).toBe(90);
    expect(out.byProject).toHaveLength(2); // P3 excluded
    expect(out.byProject.map((p) => p.projectId).sort()).toEqual(['P1', 'P2']);

    expect(out.totals.projects).toBe(2);
    expect(out.totals.assets).toBe(4); // 3 + 1, not the archived 9
    expect(out.totals.assetsActive).toBe(3);
    expect(out.totals.warrantyExpiring).toBe(1);
    expect(out.totals.dlpExpiring).toBe(1);
    expect(out.totals.openDefects).toBe(2);
    expect(out.totals.defectsBySeverity).toEqual({ critical: 1, high: 1, medium: 0, low: 0 });
    expect(out.totals.schedulesActive).toBe(2);
    expect(out.totals.overdueSchedules).toBe(1);
    expect(out.totals.openWorkOrders).toBe(3);
    expect(out.totals.overdueWorkOrders).toBe(2);
    expect(out.totals.handover).toEqual({ draft: 1, issued: 1, accepted: 0, rejected: 0 });
    expect(out.totals.openNcrs).toBe(4);
    expect(out.totals.openIssues).toBe(5);

    const p1 = out.byProject.find((p) => p.projectId === 'P1')!;
    expect(p1.projectName).toBe('Alpha');
    expect(p1.openNcrs).toBe(4);
    expect(p1.overdueWorkOrders).toBe(2);
    const p2 = out.byProject.find((p) => p.projectId === 'P2')!;
    expect(p2.openIssues).toBe(5);
    expect(p2.openNcrs).toBe(0);
  });

  it('refuses when there is no active organization', async () => {
    await expect(new PortfolioService(fakeDbMatching([])).overview({ orgId: null, userId: 'u1' }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});
