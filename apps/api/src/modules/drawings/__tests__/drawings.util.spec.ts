import { describe, it, expect } from 'vitest';
import {
  buildDrawingRegister,
  type DrawingRow,
  type DrawingRevisionRow,
} from '../drawings.util';

const drawing = (over: Partial<DrawingRow> & Pick<DrawingRow, 'id' | 'number'>): DrawingRow => ({
  title: `Sheet ${over.number}`,
  discipline: 'architectural',
  status: 'draft',
  current_revision_id: null,
  ...over,
});

let seq = 0;
const rev = (
  drawing_id: string,
  revision: string,
  status: string,
  id = `r${++seq}`,
  created_at = `2026-01-${String((seq % 27) + 1).padStart(2, '0')}T00:00:00Z`,
): DrawingRevisionRow => ({ id, drawing_id, revision, status, created_at });

describe('drawings.util — buildDrawingRegister', () => {
  it('reports the current approved revision, latest revision and pending flag', () => {
    const drawings = [
      drawing({ id: 'D1', number: 'A-101', status: 'approved', current_revision_id: 'rB' }),
    ];
    const revisions = [
      rev('D1', 'A', 'superseded', 'rA', '2026-01-01T00:00:00Z'),
      rev('D1', 'B', 'approved', 'rB', '2026-01-02T00:00:00Z'),
      rev('D1', 'C', 'submitted', 'rC', '2026-01-03T00:00:00Z'), // newer change in the pipeline
    ];
    const { drawings: items } = buildDrawingRegister(drawings, revisions);
    expect(items[0]).toMatchObject({
      number: 'A-101',
      currentRevision: 'B',
      currentRevisionId: 'rB',
      latestRevision: 'C',
      revisionCount: 3,
      supersededCount: 1,
      pending: true,
    });
  });

  it('falls back to the approved revision when current_revision_id is unset', () => {
    const { drawings: items } = buildDrawingRegister(
      [drawing({ id: 'D1', number: 'A-101', status: 'approved', current_revision_id: null })],
      [rev('D1', 'A', 'approved', 'rA')],
    );
    expect(items[0].currentRevision).toBe('A');
    expect(items[0].pending).toBe(false);
  });

  it('leaves currentRevision null for a drawing with no approved revision', () => {
    const { drawings: items } = buildDrawingRegister(
      [drawing({ id: 'D1', number: 'A-101', status: 'draft' })],
      [rev('D1', 'A', 'draft', 'rA')],
    );
    expect(items[0].currentRevision).toBeNull();
    expect(items[0].latestRevision).toBe('A');
    expect(items[0].pending).toBe(true);
  });

  it('sorts drawings by number (numeric-aware) and rolls up totals + discipline mix', () => {
    const drawings = [
      drawing({ id: 'D2', number: 'A-20', discipline: 'structural', status: 'approved', current_revision_id: 'r2' }),
      drawing({ id: 'D1', number: 'A-3', discipline: 'mep', status: 'draft' }),
      drawing({ id: 'D3', number: 'A-100', discipline: 'architectural', status: 'approved', current_revision_id: 'r3' }),
    ];
    const revisions = [
      rev('D2', '1', 'approved', 'r2'),
      rev('D1', '0', 'draft', 'r1'),
      rev('D3', '1', 'approved', 'r3'),
      rev('D3', '0', 'superseded', 'r3b'),
    ];
    const reg = buildDrawingRegister(drawings, revisions);
    expect(reg.drawings.map((d) => d.number)).toEqual(['A-3', 'A-20', 'A-100']); // numeric order, not lexical
    expect(reg.totals).toMatchObject({
      drawings: 3,
      approved: 2,
      draft: 1,
      withPending: 1, // only D1 has a draft/submitted rev
      totalRevisions: 4,
      superseded: 1,
    });
    expect(reg.totals.byDiscipline).toEqual({ architectural: 1, structural: 1, mep: 1, civil: 0, other: 0 });
  });

  it('buckets an unknown discipline under other', () => {
    const reg = buildDrawingRegister(
      [drawing({ id: 'D1', number: 'A-1', discipline: 'landscape' })],
      [],
    );
    expect(reg.totals.byDiscipline.other).toBe(1);
    expect(reg.drawings[0].latestRevision).toBeNull();
  });

  it('is empty-safe', () => {
    const reg = buildDrawingRegister([], []);
    expect(reg.drawings).toEqual([]);
    expect(reg.totals.drawings).toBe(0);
    expect(reg.totals.byDiscipline).toEqual({ architectural: 0, structural: 0, mep: 0, civil: 0, other: 0 });
  });
});
