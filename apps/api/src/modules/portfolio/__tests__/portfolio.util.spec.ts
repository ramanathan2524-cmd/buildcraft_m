import { describe, it, expect } from 'vitest';
import { buildActionRollup, type ActionRollupInput } from '../portfolio.util';
import type { RfiWorklistRow } from '../../rfis/rfis.util';
import type { SubmittalWorklistRow } from '../../submittals/submittals.util';
import type { NcrWorklistRow } from '../../ncrs/ncrs.util';

const NOW = '2026-01-10T12:00:00.000Z';
const day = (d: number) => {
  const base = Date.UTC(2026, 0, 10); // 2026-01-10
  return new Date(base + d * 86_400_000).toISOString().slice(0, 10);
};

const rfi = (project_id: string, due: number, id: string): RfiWorklistRow => ({
  id, number: `RFI-${id}`, subject: 's', project_id, priority: 'medium',
  assignee_id: null, status: 'open', due_date: day(due), answered_at: null,
});
const sub = (project_id: string, due: number, id: string): SubmittalWorklistRow => ({
  id, number: `SUB-${id}`, title: 't', project_id, submittal_type: 'shop_drawing',
  ball_in_court: null, status: 'open', required_by: day(due),
});
const ncr = (project_id: string, due: number, id: string): NcrWorklistRow => ({
  id, number: `NCR-${id}`, title: 't', project_id, severity: 'major',
  assignee_id: null, status: 'open', due_date: day(due),
});

describe('portfolio.util — buildActionRollup', () => {
  it('tallies overdue / due-soon per project and per cycle, with summed rows and totals', () => {
    const input: ActionRollupInput = {
      projects: [{ id: 'P1', name: 'Alpha' }, { id: 'P2', name: 'Beta' }],
      rfis: [rfi('P1', -2, '1'), rfi('P1', 2, '2'), rfi('P1', 30, '3')], // overdue, due_soon, on_track(excluded)
      submittals: [sub('P1', -1, '1'), sub('P2', 1, '1')], // P1 overdue, P2 due_soon
      ncrs: [ncr('P2', -5, '1')], // P2 overdue
    };
    const out = buildActionRollup(input, NOW);

    const p1 = out.byProject.find((p) => p.projectId === 'P1')!;
    const p2 = out.byProject.find((p) => p.projectId === 'P2')!;

    expect(p1.rfis).toEqual({ overdue: 1, dueSoon: 1 });
    expect(p1.submittals).toEqual({ overdue: 1, dueSoon: 0 });
    expect(p1.ncrs).toEqual({ overdue: 0, dueSoon: 0 });
    expect(p1.overdue).toBe(2); // rfi + submittal
    expect(p1.dueSoon).toBe(1);

    expect(p2.submittals).toEqual({ overdue: 0, dueSoon: 1 });
    expect(p2.ncrs).toEqual({ overdue: 1, dueSoon: 0 });
    expect(p2.overdue).toBe(1);
    expect(p2.dueSoon).toBe(1);

    expect(out.totals.rfis).toEqual({ overdue: 1, dueSoon: 1 });
    expect(out.totals.submittals).toEqual({ overdue: 1, dueSoon: 1 });
    expect(out.totals.ncrs).toEqual({ overdue: 1, dueSoon: 0 });
    expect(out.totals.overdue).toBe(3);
    expect(out.totals.dueSoon).toBe(2);
  });

  it('orders projects worst-first (most overdue, then due-soon, then name)', () => {
    const input: ActionRollupInput = {
      projects: [{ id: 'P1', name: 'Alpha' }, { id: 'P2', name: 'Beta' }, { id: 'P3', name: 'Gamma' }],
      rfis: [rfi('P2', -1, '1'), rfi('P2', -1, '2'), rfi('P3', -1, '1')], // P2:2 overdue, P3:1 overdue
      submittals: [sub('P1', 1, '1')], // P1: 0 overdue, 1 due_soon
      ncrs: [],
    };
    const out = buildActionRollup(input, NOW);
    expect(out.byProject.map((p) => p.projectId)).toEqual(['P2', 'P3', 'P1']);
  });

  it('ignores rows pointing at a project not in the active list', () => {
    const input: ActionRollupInput = {
      projects: [{ id: 'P1', name: 'Alpha' }],
      rfis: [rfi('GHOST', -3, '1')], // archived/unknown project → dropped
      submittals: [],
      ncrs: [],
    };
    const out = buildActionRollup(input, NOW);
    expect(out.totals.overdue).toBe(0);
    expect(out.byProject).toHaveLength(1);
    expect(out.byProject[0].overdue).toBe(0);
  });

  it('is empty-safe', () => {
    const out = buildActionRollup({ projects: [], rfis: [], submittals: [], ncrs: [] }, NOW);
    expect(out.byProject).toEqual([]);
    expect(out.totals).toEqual({
      rfis: { overdue: 0, dueSoon: 0 },
      submittals: { overdue: 0, dueSoon: 0 },
      ncrs: { overdue: 0, dueSoon: 0 },
      overdue: 0,
      dueSoon: 0,
    });
  });
});
