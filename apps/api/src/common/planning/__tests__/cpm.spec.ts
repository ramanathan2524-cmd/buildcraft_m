import { describe, it, expect } from 'vitest';
import { computeCpm, wouldCycle, type CpmDependency } from '../cpm';

/**
 * CPM is pure and integer-exact. The booted-app e2e exercises the /schedule
 * endpoint against a real database; these unit tests pin the scheduling math
 * with no DB:
 *   • forward pass sets early start/finish from finish-to-start chains;
 *   • backward pass sets late dates and total float;
 *   • the longest chain is the critical path (zero float);
 *   • SS / FF / lag constraints shift dependents correctly;
 *   • a milestone is a zero-duration activity;
 *   • a dependency cycle is reported, never looped on.
 */
const fs = (predecessor: string, successor: string, lag = 0): CpmDependency => ({ predecessor, successor, type: 'FS', lag });

describe('computeCpm', () => {
  it('a simple FS chain schedules back-to-back and is entirely critical', () => {
    // A(2) → B(3) → C(1): duration 6, no slack anywhere.
    const r = computeCpm(
      [{ id: 'A', duration: 2 }, { id: 'B', duration: 3 }, { id: 'C', duration: 1 }],
      [fs('A', 'B'), fs('B', 'C')],
    );
    expect(r.hasCycle).toBe(false);
    expect(r.projectDuration).toBe(6);
    expect(r.nodes.A).toMatchObject({ earlyStart: 0, earlyFinish: 2 });
    expect(r.nodes.B).toMatchObject({ earlyStart: 2, earlyFinish: 5 });
    expect(r.nodes.C).toMatchObject({ earlyStart: 5, earlyFinish: 6 });
    expect(r.nodes.A.critical && r.nodes.B.critical && r.nodes.C.critical).toBe(true);
    expect(r.nodes.A.totalFloat).toBe(0);
  });

  it('parallel paths: the longer path is critical, the shorter has float', () => {
    // START(0) → A(5) → END ; START → B(2) → END. A is critical; B floats by 3.
    const r = computeCpm(
      [
        { id: 'S', duration: 0 },
        { id: 'A', duration: 5 },
        { id: 'B', duration: 2 },
        { id: 'E', duration: 0 },
      ],
      [fs('S', 'A'), fs('S', 'B'), fs('A', 'E'), fs('B', 'E')],
    );
    expect(r.projectDuration).toBe(5);
    expect(r.nodes.A.critical).toBe(true);
    expect(r.nodes.A.totalFloat).toBe(0);
    expect(r.nodes.B.critical).toBe(false);
    expect(r.nodes.B.totalFloat).toBe(3); // can start as late as day 3
    expect(r.nodes.B.lateStart).toBe(3);
  });

  it('a positive FS lag pushes the successor out', () => {
    // A(2) → [lag 3] → B(1): B cannot start before day 5.
    const r = computeCpm(
      [{ id: 'A', duration: 2 }, { id: 'B', duration: 1 }],
      [fs('A', 'B', 3)],
    );
    expect(r.nodes.B.earlyStart).toBe(5);
    expect(r.projectDuration).toBe(6);
  });

  it('start-to-start and finish-to-finish constraints shift dependents', () => {
    // SS: B starts no earlier than A's start + 1.
    const ss = computeCpm(
      [{ id: 'A', duration: 4 }, { id: 'B', duration: 2 }],
      [{ predecessor: 'A', successor: 'B', type: 'SS', lag: 1 }],
    );
    expect(ss.nodes.B.earlyStart).toBe(1);
    // FF: B finishes no earlier than A's finish; with B shorter it is pulled right.
    const ff = computeCpm(
      [{ id: 'A', duration: 4 }, { id: 'B', duration: 2 }],
      [{ predecessor: 'A', successor: 'B', type: 'FF', lag: 0 }],
    );
    expect(ff.nodes.B.earlyFinish).toBe(4);
    expect(ff.nodes.B.earlyStart).toBe(2);
  });

  it('a milestone is a zero-duration activity on the chain', () => {
    const r = computeCpm(
      [{ id: 'A', duration: 3 }, { id: 'M', duration: 0 }],
      [fs('A', 'M')],
    );
    expect(r.nodes.M.earlyStart).toBe(3);
    expect(r.nodes.M.earlyFinish).toBe(3);
    expect(r.projectDuration).toBe(3);
  });

  it('reports a dependency cycle instead of looping', () => {
    const r = computeCpm(
      [{ id: 'A', duration: 1 }, { id: 'B', duration: 1 }],
      [fs('A', 'B'), fs('B', 'A')],
    );
    expect(r.hasCycle).toBe(true);
    expect(r.nodes).toEqual({});
  });

  it('ignores edges that reference an unknown activity', () => {
    const r = computeCpm([{ id: 'A', duration: 2 }], [fs('A', 'ghost')]);
    expect(r.hasCycle).toBe(false);
    expect(r.projectDuration).toBe(2);
  });
});

describe('wouldCycle', () => {
  const ids = ['A', 'B', 'C'];
  const edges = [{ predecessor: 'A', successor: 'B' }, { predecessor: 'B', successor: 'C' }];

  it('detects a back-edge that would close a loop', () => {
    expect(wouldCycle(ids, edges, { predecessor: 'C', successor: 'A' })).toBe(true);
  });

  it('allows an edge that keeps the graph acyclic', () => {
    expect(wouldCycle(ids, edges, { predecessor: 'A', successor: 'C' })).toBe(false);
  });
});
