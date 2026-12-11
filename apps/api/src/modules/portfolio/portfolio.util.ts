/**
 * Pure aggregation for the portfolio "action rollup" — the overdue / due-soon
 * counts across the three date-driven work cycles (RFI responses, submittal
 * reviews, NCR close-outs), per project and in total.
 *
 * It reuses the very same worklist builders the per-module endpoints and the
 * daily alert sweep use, so what a project's own worklist shows as overdue is
 * exactly what this rolls up — one source of truth. No NestJS/DB, so it
 * unit-tests directly.
 */
import { buildRfiResponseWorklist, type RfiWorklistRow } from '../rfis/rfis.util';
import { buildSubmittalReviewWorklist, type SubmittalWorklistRow } from '../submittals/submittals.util';
import { buildNcrCloseWorklist, type NcrWorklistRow } from '../ncrs/ncrs.util';

export interface ActionCounts {
  overdue: number;
  dueSoon: number;
}

export interface ProjectActionRollup {
  projectId: string;
  projectName: string;
  rfis: ActionCounts;
  submittals: ActionCounts;
  ncrs: ActionCounts;
  /** Sums across the three cycles. */
  overdue: number;
  dueSoon: number;
}

export interface ActionRollup {
  totals: {
    rfis: ActionCounts;
    submittals: ActionCounts;
    ncrs: ActionCounts;
    overdue: number;
    dueSoon: number;
  };
  byProject: ProjectActionRollup[];
}

export interface ActionRollupInput {
  /** The live book of work; rows for any other project are ignored. */
  projects: { id: string; name: string }[];
  rfis: RfiWorklistRow[];
  submittals: SubmittalWorklistRow[];
  ncrs: NcrWorklistRow[];
}

const zero = (): ActionCounts => ({ overdue: 0, dueSoon: 0 });

/**
 * Roll the three worklists up per project (active projects only — rows pointing
 * at any other project are dropped, matching the overview's live-book rule).
 * Projects are ordered worst-first: most overdue, then most due-soon, then name.
 */
export function buildActionRollup(input: ActionRollupInput, nowIso: string): ActionRollup {
  const map = new Map<string, ProjectActionRollup>();
  for (const p of input.projects) {
    map.set(p.id, {
      projectId: p.id,
      projectName: p.name,
      rfis: zero(),
      submittals: zero(),
      ncrs: zero(),
      overdue: 0,
      dueSoon: 0,
    });
  }

  const tally = (
    projectId: string,
    kind: 'rfis' | 'submittals' | 'ncrs',
    state: 'overdue' | 'due_soon',
  ) => {
    const row = map.get(projectId);
    if (!row) return; // not an active project → ignored
    const bucket = state === 'overdue' ? 'overdue' : 'dueSoon';
    row[kind][bucket] += 1;
    row[bucket] += 1;
  };

  for (const i of buildRfiResponseWorklist(input.rfis, nowIso)) tally(i.projectId, 'rfis', i.state);
  for (const i of buildSubmittalReviewWorklist(input.submittals, nowIso)) tally(i.projectId, 'submittals', i.state);
  for (const i of buildNcrCloseWorklist(input.ncrs, nowIso)) tally(i.projectId, 'ncrs', i.state);

  const byProject = [...map.values()].sort(
    (a, b) => b.overdue - a.overdue || b.dueSoon - a.dueSoon || a.projectName.localeCompare(b.projectName),
  );

  const totals = {
    rfis: zero(),
    submittals: zero(),
    ncrs: zero(),
    overdue: 0,
    dueSoon: 0,
  };
  for (const p of byProject) {
    for (const kind of ['rfis', 'submittals', 'ncrs'] as const) {
      totals[kind].overdue += p[kind].overdue;
      totals[kind].dueSoon += p[kind].dueSoon;
    }
    totals.overdue += p.overdue;
    totals.dueSoon += p.dueSoon;
  }

  return { totals, byProject };
}
