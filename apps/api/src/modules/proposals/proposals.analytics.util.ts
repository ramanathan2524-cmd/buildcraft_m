/**
 * Pure helpers for sales-proposal pipeline analytics — across an organisation's
 * proposals/quotations, how much value is live in the pipeline (draft + sent),
 * how much has been won, the win rate over decided proposals, and how many
 * issued proposals have lapsed past their validity and need chasing. No
 * NestJS/DB so it unit-tests directly, mirroring the other analytics utilities
 * (and the leads pipeline it complements — leads → proposals → project).
 *
 * A proposal has a status of draft | sent | accepted | rejected | withdrawn, a
 * total, and an optional valid_until date. For reporting:
 *   • open value   = Σ total of draft + sent (still in play)
 *   • won value    = Σ total of accepted
 *   • win rate     = accepted / (accepted + rejected) — withdrawn proposals are
 *     neither won nor lost, so they are excluded from the rate
 *   • expired-open = sent proposals whose valid_until has passed (day-granular;
 *     one valid today is not yet expired).
 *
 * Kept in its own file (proposals.util.ts already holds the lifecycle/totals
 * helpers) so this analytics concern is isolated and unit-tested on its own.
 */

const DAY_MS = 86_400_000;

function dayEpoch(value: string | null | undefined): number {
  if (!value) return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export interface ProposalPipelineRow {
  status: string;
  total: number | string;
  valid_until: string | null;
}

export interface ProposalStatusMix {
  draft: number;
  sent: number;
  accepted: number;
  rejected: number;
  withdrawn: number;
}

export interface ProposalPipelineAnalytics {
  total: number;
  byStatus: ProposalStatusMix;
  openValue: number; // Σ total of draft + sent
  wonValue: number; // Σ total of accepted
  winRate: number | null; // accepted / (accepted + rejected), 0–100 to 1dp; null if nothing decided
  expiredOpen: number; // sent proposals past valid_until
}

function round2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}
function num(v: number | string): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}
function emptyStatus(): ProposalStatusMix {
  return { draft: 0, sent: 0, accepted: 0, rejected: 0, withdrawn: 0 };
}
function pct(n: number, d: number): number | null {
  return d <= 0 ? null : Math.round((n / d) * 1000) / 10;
}

/**
 * Roll an org's proposals up into the status mix, the open/won value, the win
 * rate over decided proposals and the count of expired-but-still-open (sent)
 * proposals. Unknown statuses count toward the total but no bucket. `nowIso`
 * and each `valid_until` compare at day granularity. Decimal-safe; parses pg
 * numeric strings. Pure — unit-testable.
 */
export function proposalPipelineAnalytics(rows: ProposalPipelineRow[], nowIso: string): ProposalPipelineAnalytics {
  const byStatus = emptyStatus();
  const now = dayEpoch(nowIso);
  let openValue = 0;
  let wonValue = 0;
  let expiredOpen = 0;

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof ProposalStatusMix] += 1;

    const total = num(r.total);
    if (r.status === 'draft' || r.status === 'sent') openValue += total;
    if (r.status === 'accepted') wonValue += total;

    if (r.status === 'sent') {
      const until = dayEpoch(r.valid_until);
      if (!Number.isNaN(until) && !Number.isNaN(now) && Math.floor((now - until) / DAY_MS) > 0) {
        expiredOpen += 1;
      }
    }
  }

  return {
    total: rows.length,
    byStatus,
    openValue: round2(openValue),
    wonValue: round2(wonValue),
    winRate: pct(byStatus.accepted, byStatus.accepted + byStatus.rejected),
    expiredOpen,
  };
}
