/**
 * Pure helpers for RA-bill (running-account bill) certification analytics — of a
 * project's progress bills, how much has been certified to date, how much is
 * pending certification, how much retention is being held, and the net
 * receivable certified. No NestJS/DB so it unit-tests directly, mirroring the
 * other analytics utilities. This is the revenue-certification side of the
 * financial picture, complementing PO commitment, AP aging and contract value.
 *
 * An RA bill has a status of draft | submitted | certified | rejected and a
 * stored money breakdown: gross, retention withheld, and the net receivable
 * (gross + GST − retention − TDS). For reporting:
 *   • certified = the committed, approved revenue certification to date
 *   • submitted = gross awaiting certification (in the approval pipeline)
 *   • draft     = gross still being prepared (pipeline)
 *   • rejected carries no value.
 * Retention held is the money withheld on certified bills, released later.
 */

export interface RaBillRow {
  status: string;
  gross_amount: number | string;
  retention_amount: number | string;
  net_receivable: number | string;
}

export interface RaBillStatusMix {
  draft: number;
  submitted: number;
  certified: number;
  rejected: number;
}

export interface RaBillAnalytics {
  total: number;
  byStatus: RaBillStatusMix;
  certifiedGross: number; // gross certified to date
  certifiedReceivable: number; // net receivable certified
  retentionHeld: number; // retention withheld on certified bills
  submittedGross: number; // gross pending certification
  draftGross: number; // gross still in draft
}

function round2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}
function num(v: number | string): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}
function emptyStatus(): RaBillStatusMix {
  return { draft: 0, submitted: 0, certified: 0, rejected: 0 };
}

/**
 * Roll a project's RA bills up into the status mix and the certified / submitted
 * / draft value buckets plus the retention held. Unknown statuses count toward
 * the total but no value bucket. Decimal-safe; parses pg numeric strings.
 * Pure — unit-testable.
 */
export function raBillAnalytics(rows: RaBillRow[]): RaBillAnalytics {
  const byStatus = emptyStatus();
  let certifiedGross = 0;
  let certifiedReceivable = 0;
  let retentionHeld = 0;
  let submittedGross = 0;
  let draftGross = 0;

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof RaBillStatusMix] += 1;

    const gross = num(r.gross_amount);
    if (r.status === 'certified') {
      certifiedGross += gross;
      certifiedReceivable += num(r.net_receivable);
      retentionHeld += num(r.retention_amount);
    } else if (r.status === 'submitted') {
      submittedGross += gross;
    } else if (r.status === 'draft') {
      draftGross += gross;
    }
  }

  return {
    total: rows.length,
    byStatus,
    certifiedGross: round2(certifiedGross),
    certifiedReceivable: round2(certifiedReceivable),
    retentionHeld: round2(retentionHeld),
    submittedGross: round2(submittedGross),
    draftGross: round2(draftGross),
  };
}
