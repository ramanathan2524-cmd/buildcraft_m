/**
 * Pure helpers for RFQ (request-for-quotation) sourcing analytics — of a
 * project's RFQs, what is still in draft, what has been sent and is awaiting an
 * award (the live sourcing queue), what is overdue (past its quote-due date and
 * still unawarded), how many invited vendors actually quoted (the response
 * rate), and the awarded value. No NestJS/DB so it unit-tests directly,
 * mirroring the other analytics utilities. This is the procurement-sourcing
 * health surface, upstream of PO commitment.
 *
 * An RFQ has a status of draft | sent | awarded | cancelled, an optional
 * quote-due date, a count of invited vendors and of those that quoted, and —
 * once awarded — the awarded quotation's total. For reporting:
 *   • open  = sent and awaiting an award (the queue)
 *   • overdue = sent, past due_date and still not awarded
 *   • response rate = Σ quoted / Σ invited over sent+awarded RFQs
 *   • awarded value = Σ awarded quotation totals.
 *
 * Day-granular, matching the rest of the app: an RFQ due today is not overdue.
 * due_date should be a YYYY-MM-DD(…) value; an unparseable/absent date is never
 * overdue.
 */

const DAY_MS = 86_400_000;

function dayEpoch(value: string | null | undefined): number {
  if (!value) return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export interface RfqRow {
  status: string;
  due_date: string | null;
  invited: number | string;
  quoted: number | string;
  awarded_total: number | string | null;
}

export interface RfqStatusMix {
  draft: number;
  sent: number;
  awarded: number;
  cancelled: number;
}

export interface RfqAnalytics {
  total: number;
  byStatus: RfqStatusMix;
  open: number; // sent, awaiting award
  overdue: number; // sent, past due and unawarded
  awardedValue: number; // Σ awarded quotation totals
  invitedTotal: number; // vendors invited across sent + awarded RFQs
  quotedTotal: number; // vendors that quoted across sent + awarded RFQs
  responseRate: number | null; // quotedTotal / invitedTotal, 0–100 to 1dp; null if nobody invited
}

function round2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}
function num(v: number | string | null): number {
  if (v === null) return 0;
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}
function emptyStatus(): RfqStatusMix {
  return { draft: 0, sent: 0, awarded: 0, cancelled: 0 };
}
function pct(n: number, d: number): number | null {
  return d <= 0 ? null : Math.round((n / d) * 1000) / 10;
}

/**
 * Roll a project's RFQs up into the status mix, the open/overdue sourcing
 * queue, the vendor response rate and the awarded value. The response rate is
 * measured only over RFQs that actually left the door (sent + awarded), so
 * drafts don't dilute it. Unknown statuses count toward the total but no
 * bucket. `nowIso` and each `due_date` are compared at day granularity.
 * Pure — unit-testable.
 */
export function rfqAnalytics(rows: RfqRow[], nowIso: string): RfqAnalytics {
  const byStatus = emptyStatus();
  const now = dayEpoch(nowIso);
  let open = 0;
  let overdue = 0;
  let awardedValue = 0;
  let invitedTotal = 0;
  let quotedTotal = 0;

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof RfqStatusMix] += 1;

    if (r.status === 'sent' || r.status === 'awarded') {
      invitedTotal += num(r.invited);
      quotedTotal += num(r.quoted);
    }

    if (r.status === 'sent') {
      open += 1;
      const due = dayEpoch(r.due_date);
      if (!Number.isNaN(due) && !Number.isNaN(now) && Math.floor((now - due) / DAY_MS) > 0) {
        overdue += 1;
      }
    } else if (r.status === 'awarded') {
      awardedValue += num(r.awarded_total);
    }
  }

  return {
    total: rows.length,
    byStatus,
    open,
    overdue,
    awardedValue: round2(awardedValue),
    invitedTotal,
    quotedTotal,
    responseRate: pct(quotedTotal, invitedTotal),
  };
}
