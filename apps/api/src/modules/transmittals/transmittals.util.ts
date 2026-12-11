/**
 * Pure helpers for transmittal (document-control) analytics — of a project's
 * outgoing document transmittals, what is still being prepared, what has been
 * issued and is awaiting the recipient's acknowledgement, and what has been
 * acknowledged. No NestJS/DB so it unit-tests directly, mirroring the other
 * analytics utilities. This is a document-control health surface: a transmittal
 * issued "for approval" or "for construction" that is never acknowledged is a
 * real project risk (drawings the recipient may not be building to).
 *
 * A transmittal has a status of draft | issued | acknowledged, a purpose
 * (for_construction / for_approval / …), and an issued_at instant. For
 * reporting:
 *   • awaiting acknowledgement = issued but not yet acknowledged
 *   • a "stale" awaiting-ack transmittal is one issued more than `staleDays`
 *     ago — the recipient has had the window and still not confirmed receipt
 *   • ackRate = acknowledged / (issued + acknowledged) — of everything that
 *     left the door, how much the recipient has confirmed.
 *
 * Day-granular, matching the rest of the app: "issued today" is 0 days old, not
 * stale. issued_at should be the UTC calendar day (YYYY-MM-DD…); unparseable
 * dates are ignored for aging.
 */

const DAY_MS = 86_400_000;

/** UTC midnight epoch of a YYYY-MM-DD(…) value, or NaN if unparseable. */
function dayEpoch(value: string | null | undefined): number {
  if (!value) return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export interface TransmittalRow {
  status: string;
  purpose: string;
  issued_at: string | null;
}

export interface TransmittalStatusMix {
  draft: number;
  issued: number;
  acknowledged: number;
}

export interface TransmittalPurposeCount {
  purpose: string;
  count: number;
}

export interface TransmittalAnalytics {
  total: number;
  byStatus: TransmittalStatusMix;
  byPurpose: TransmittalPurposeCount[]; // all transmittals, biggest first
  awaitingAck: number; // issued, not yet acknowledged
  acknowledged: number;
  staleAwaitingAck: number; // issued > staleDays ago, still not acknowledged
  oldestAwaitingAckDays: number; // age of the oldest awaiting-ack transmittal (0 if none)
  ackRate: number | null; // acknowledged / (issued + acknowledged), 0–100 to 1dp; null if nothing left the door
}

function emptyStatus(): TransmittalStatusMix {
  return { draft: 0, issued: 0, acknowledged: 0 };
}
function pct(n: number, d: number): number | null {
  return d <= 0 ? null : Math.round((n / d) * 1000) / 10;
}

/**
 * Roll a project's transmittals up into the status mix, the purpose mix, and
 * the awaiting-acknowledgement queue with its staleness aging. Unknown statuses
 * count toward the total but no status bucket. `nowIso` and each `issued_at`
 * are compared at day granularity. Pure — unit-testable.
 */
export function transmittalAnalytics(
  rows: TransmittalRow[],
  nowIso: string,
  staleDays = 7,
): TransmittalAnalytics {
  const byStatus = emptyStatus();
  const purposeMap = new Map<string, number>();
  const now = dayEpoch(nowIso);
  let awaitingAck = 0;
  let acknowledged = 0;
  let staleAwaitingAck = 0;
  let oldestAwaitingAckDays = 0;

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof TransmittalStatusMix] += 1;
    const purpose = r.purpose || 'unknown';
    purposeMap.set(purpose, (purposeMap.get(purpose) ?? 0) + 1);

    if (r.status === 'acknowledged') {
      acknowledged += 1;
    } else if (r.status === 'issued') {
      awaitingAck += 1;
      const issued = dayEpoch(r.issued_at);
      if (!Number.isNaN(issued) && !Number.isNaN(now)) {
        const ageDays = Math.floor((now - issued) / DAY_MS);
        if (ageDays > oldestAwaitingAckDays) oldestAwaitingAckDays = ageDays;
        if (ageDays >= staleDays) staleAwaitingAck += 1;
      }
    }
  }

  const byPurpose = [...purposeMap.entries()]
    .map(([purpose, count]) => ({ purpose, count }))
    .sort((a, b) => b.count - a.count || a.purpose.localeCompare(b.purpose));

  return {
    total: rows.length,
    byStatus,
    byPurpose,
    awaitingAck,
    acknowledged,
    staleAwaitingAck,
    oldestAwaitingAckDays,
    ackRate: pct(acknowledged, awaitingAck + acknowledged),
  };
}
