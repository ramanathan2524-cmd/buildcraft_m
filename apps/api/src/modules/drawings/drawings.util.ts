/**
 * Pure helpers for the drawing register — the controlled-document view of a
 * project's drawings: for each drawing its current (approved) revision, the
 * latest revision raised, whether a newer revision is still in the pipeline, and
 * the revision counts; plus project totals by discipline. No NestJS/DB, so it
 * unit-tests directly.
 *
 * Revision lifecycle: draft → submitted → approved → superseded. Approving a
 * revision supersedes the previously approved one, so at most one revision is
 * ever `approved` (the current issue). A drawing with a draft/submitted revision
 * has a change "pending" — issued-for-construction may be behind the latest work.
 */

export interface DrawingRow {
  id: string;
  number: string;
  title: string;
  discipline: string;
  status: string; // draft | approved
  current_revision_id: string | null;
}

export interface DrawingRevisionRow {
  id: string;
  drawing_id: string;
  revision: string;
  status: string; // draft | submitted | approved | superseded
  created_at: string;
}

export interface DrawingRegisterItem {
  drawingId: string;
  number: string;
  title: string;
  discipline: string;
  status: string;
  /** Label of the approved current revision, or null if none approved yet. */
  currentRevision: string | null;
  currentRevisionId: string | null;
  /** Label of the most recently raised revision (any status), or null. */
  latestRevision: string | null;
  revisionCount: number;
  supersededCount: number;
  /** A draft/submitted revision exists — a change is in the pipeline. */
  pending: boolean;
}

export interface DrawingDisciplineMix {
  architectural: number;
  structural: number;
  mep: number;
  civil: number;
  other: number;
}

export interface DrawingRegister {
  totals: {
    drawings: number;
    approved: number; // drawings with an approved current revision
    draft: number; // drawings not yet approved
    withPending: number; // drawings with a change in the pipeline
    totalRevisions: number;
    superseded: number;
    byDiscipline: DrawingDisciplineMix;
  };
  drawings: DrawingRegisterItem[];
}

const DISCIPLINES = new Set(['architectural', 'structural', 'mep', 'civil', 'other']);
const PENDING_STATUSES = new Set(['draft', 'submitted']);

/** Sort key `a - b` for revisions by created_at then revision label (stable, deterministic). */
function revOrder(a: DrawingRevisionRow, b: DrawingRevisionRow): number {
  if (a.created_at < b.created_at) return -1;
  if (a.created_at > b.created_at) return 1;
  return a.revision.localeCompare(b.revision);
}

/**
 * Build the register from a project's drawings and all their revisions. Drawings
 * are returned sorted by number. Pure — unit-tests directly.
 */
export function buildDrawingRegister(
  drawings: DrawingRow[],
  revisions: DrawingRevisionRow[],
): DrawingRegister {
  const byDrawing = new Map<string, DrawingRevisionRow[]>();
  for (const r of revisions) {
    const bucket = byDrawing.get(r.drawing_id);
    if (bucket) bucket.push(r);
    else byDrawing.set(r.drawing_id, [r]);
  }

  const items: DrawingRegisterItem[] = drawings.map((d) => {
    const revs = (byDrawing.get(d.id) ?? []).slice().sort(revOrder);
    const current =
      revs.find((r) => r.id === d.current_revision_id) ?? revs.find((r) => r.status === 'approved') ?? null;
    const latest = revs.length ? revs[revs.length - 1] : null;
    return {
      drawingId: d.id,
      number: d.number,
      title: d.title,
      discipline: d.discipline,
      status: d.status,
      currentRevision: current ? current.revision : null,
      currentRevisionId: current ? current.id : null,
      latestRevision: latest ? latest.revision : null,
      revisionCount: revs.length,
      supersededCount: revs.filter((r) => r.status === 'superseded').length,
      pending: revs.some((r) => PENDING_STATUSES.has(r.status)),
    };
  });

  items.sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));

  const byDiscipline: DrawingDisciplineMix = { architectural: 0, structural: 0, mep: 0, civil: 0, other: 0 };
  let approved = 0;
  let withPending = 0;
  let superseded = 0;
  for (const it of items) {
    const disc = DISCIPLINES.has(it.discipline) ? (it.discipline as keyof DrawingDisciplineMix) : 'other';
    byDiscipline[disc] += 1;
    if (it.status === 'approved') approved += 1;
    if (it.pending) withPending += 1;
    superseded += it.supersededCount;
  }

  return {
    totals: {
      drawings: items.length,
      approved,
      draft: items.length - approved,
      withPending,
      totalRevisions: revisions.length,
      superseded,
      byDiscipline,
    },
    drawings: items,
  };
}
