/**
 * Pure helpers for client-handover readiness analytics — of a project's
 * handover packages, how many are still in preparation, how many have been
 * issued to the client and are awaiting their sign-off, how many were accepted,
 * and how many were rejected. No NestJS/DB so it unit-tests directly, mirroring
 * the other analytics utilities. This is a project-closeout health surface: a
 * package issued to the client but never signed off stalls handover, and a high
 * rejection rate signals quality problems at closeout.
 *
 * A package has a status of draft | issued | accepted | rejected. For
 * reporting:
 *   • in preparation      = draft
 *   • awaiting acceptance  = issued (client sign-off pending — the queue)
 *   • accepted / rejected  = the client's decisions
 *   • acceptance rate = accepted / (accepted + rejected) — of the packages the
 *     client has actually ruled on, how many they accepted.
 */

export interface HandoverRow {
  status: string;
}

export interface HandoverStatusMix {
  draft: number;
  issued: number;
  accepted: number;
  rejected: number;
}

export interface HandoverAnalytics {
  total: number;
  byStatus: HandoverStatusMix;
  inPreparation: number; // draft
  awaitingAcceptance: number; // issued, client sign-off pending
  accepted: number;
  rejected: number;
  acceptanceRate: number | null; // accepted / (accepted + rejected), 0–100 to 1dp; null if nothing decided
}

function emptyStatus(): HandoverStatusMix {
  return { draft: 0, issued: 0, accepted: 0, rejected: 0 };
}
function pct(n: number, d: number): number | null {
  return d <= 0 ? null : Math.round((n / d) * 1000) / 10;
}

/**
 * Roll a project's handover packages up into the status mix, the preparation /
 * awaiting-acceptance queues and the client's accept/reject decisions, plus the
 * acceptance rate over decided packages (so undecided ones don't drag it down).
 * Unknown statuses count toward the total but no bucket. Pure — unit-testable.
 */
export function handoverAnalytics(rows: HandoverRow[]): HandoverAnalytics {
  const byStatus = emptyStatus();
  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof HandoverStatusMix] += 1;
  }

  return {
    total: rows.length,
    byStatus,
    inPreparation: byStatus.draft,
    awaitingAcceptance: byStatus.issued,
    accepted: byStatus.accepted,
    rejected: byStatus.rejected,
    acceptanceRate: pct(byStatus.accepted, byStatus.accepted + byStatus.rejected),
  };
}
