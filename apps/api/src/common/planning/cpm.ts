/**
 * Critical Path Method (CPM) — the pure scheduling engine behind the project
 * Gantt. Given activities (each with a whole-day duration) and the dependency
 * network between them, it computes, for every activity:
 *   • early start / early finish  (forward pass — the soonest it can happen);
 *   • late start / late finish    (backward pass — the latest without slipping
 *     the project);
 *   • total float                 (late − early slack);
 *   • critical                    (zero float — on the critical path).
 * and the overall project duration.
 *
 * Time is modelled continuously in DAY OFFSETS from a data date of 0: an
 * activity of duration d occupying [ES, ES + d]. The caller turns offsets into
 * calendar dates against an anchor. Durations and lags are whole days (ints),
 * so the arithmetic is exact — no binary-float drift. A milestone is simply a
 * zero-duration activity (ES == EF).
 *
 * Four dependency types are supported with an (optionally negative) lag:
 *   FS finish→start · SS start→start · FF finish→finish · SF start→finish.
 *
 * If the network contains a cycle the schedule is undefined; the engine reports
 * `hasCycle` rather than looping or inventing dates. Edges that reference an
 * unknown activity are ignored (the caller validates membership separately).
 */

export type DependencyType = 'FS' | 'SS' | 'FF' | 'SF';

export interface CpmActivity {
  id: string;
  duration: number; // whole days, >= 0
}

export interface CpmDependency {
  predecessor: string;
  successor: string;
  type: DependencyType;
  lag: number; // whole days, may be negative
}

export interface CpmNode {
  earlyStart: number;
  earlyFinish: number;
  lateStart: number;
  lateFinish: number;
  totalFloat: number;
  critical: boolean;
}

export interface CpmResult {
  projectDuration: number;
  hasCycle: boolean;
  nodes: Record<string, CpmNode>;
}

/** Topological order of the activity ids (Kahn). null if the graph has a cycle. */
function topoOrder(ids: string[], edges: CpmDependency[]): string[] | null {
  const indeg = new Map<string, number>(ids.map((id) => [id, 0]));
  const out = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of edges) {
    out.get(e.predecessor)!.push(e.successor);
    indeg.set(e.successor, (indeg.get(e.successor) ?? 0) + 1);
  }
  const queue = ids.filter((id) => (indeg.get(id) ?? 0) === 0);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const nxt of out.get(id)!) {
      const d = (indeg.get(nxt) ?? 0) - 1;
      indeg.set(nxt, d);
      if (d === 0) queue.push(nxt);
    }
  }
  return order.length === ids.length ? order : null;
}

export function computeCpm(activities: CpmActivity[], dependencies: CpmDependency[]): CpmResult {
  const dur = new Map<string, number>(activities.map((a) => [a.id, Math.max(0, a.duration)]));
  // Keep only edges whose endpoints both exist (defensive; caller validates).
  const edges = dependencies.filter((e) => dur.has(e.predecessor) && dur.has(e.successor));
  const ids = activities.map((a) => a.id);

  const order = topoOrder(ids, edges);
  if (!order) return { projectDuration: 0, hasCycle: true, nodes: {} };

  const es = new Map<string, number>(ids.map((id) => [id, 0]));
  const ef = new Map<string, number>();

  const incoming = new Map<string, CpmDependency[]>(ids.map((id) => [id, []]));
  const outgoing = new Map<string, CpmDependency[]>(ids.map((id) => [id, []]));
  for (const e of edges) {
    incoming.get(e.successor)!.push(e);
    outgoing.get(e.predecessor)!.push(e);
  }

  // Forward pass — earliest dates, in topological order.
  for (const id of order) {
    const d = dur.get(id)!;
    let start = 0;
    for (const e of incoming.get(id)!) {
      const pEs = es.get(e.predecessor)!;
      const pEf = ef.get(e.predecessor)!;
      let lower: number;
      switch (e.type) {
        case 'FS': lower = pEf + e.lag; break;
        case 'SS': lower = pEs + e.lag; break;
        case 'FF': lower = pEf + e.lag - d; break;
        case 'SF': lower = pEs + e.lag - d; break;
      }
      if (lower > start) start = lower;
    }
    if (start < 0) start = 0; // the data date floors every activity
    es.set(id, start);
    ef.set(id, start + d);
  }

  const projectDuration = ids.reduce((m, id) => Math.max(m, ef.get(id)!), 0);

  // Backward pass — latest dates, in reverse topological order.
  const lf = new Map<string, number>();
  const ls = new Map<string, number>();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const d = dur.get(id)!;
    let finish = projectDuration;
    for (const e of outgoing.get(id)!) {
      const sLs = ls.get(e.successor)!;
      const sLf = lf.get(e.successor)!;
      let upper: number;
      switch (e.type) {
        case 'FS': upper = sLs - e.lag; break;
        case 'SS': upper = sLs - e.lag + d; break;
        case 'FF': upper = sLf - e.lag; break;
        case 'SF': upper = sLf - e.lag + d; break;
      }
      if (upper < finish) finish = upper;
    }
    lf.set(id, finish);
    ls.set(id, finish - d);
  }

  const nodes: Record<string, CpmNode> = {};
  for (const id of ids) {
    const totalFloat = ls.get(id)! - es.get(id)!;
    nodes[id] = {
      earlyStart: es.get(id)!,
      earlyFinish: ef.get(id)!,
      lateStart: ls.get(id)!,
      lateFinish: lf.get(id)!,
      totalFloat,
      critical: totalFloat <= 0,
    };
  }
  return { projectDuration, hasCycle: false, nodes };
}

/** Does adding predecessor→successor to these edges create a cycle? */
export function wouldCycle(
  ids: string[],
  edges: { predecessor: string; successor: string }[],
  add: { predecessor: string; successor: string },
): boolean {
  const asDeps = [...edges, add].map((e) => ({ ...e, type: 'FS' as const, lag: 0 }));
  return topoOrder(ids, asDeps) === null;
}
