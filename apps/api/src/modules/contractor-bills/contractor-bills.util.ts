/**
 * Pure helpers for contractor-bill (subcontractor payable) certification
 * analytics — of a project's incoming subcontractor running-account bills, how
 * much has been certified as payable to date, how much is pending certification,
 * how much retention is being held back from subcontractors, and the net
 * payable certified. No NestJS/DB so it unit-tests directly, mirroring the other
 * analytics utilities. This is the cost-certification side of the financial
 * picture — the payable mirror of RA-bill certification (the revenue side).
 *
 * A contractor bill has a status of draft | submitted | certified | rejected
 * and a stored money breakdown: gross, retention withheld, and the net payable
 * (gross + input GST − retention − TDS). For reporting:
 *   • certified = the committed, approved cost certification to date (payable)
 *   • submitted = gross awaiting certification (in the approval pipeline)
 *   • draft     = gross still being prepared (pipeline)
 *   • rejected carries no value.
 * Retention held is the money withheld from subcontractors on certified bills,
 * released later.
 */

export interface ContractorBillRow {
  status: string;
  gross_amount: number | string;
  retention_amount: number | string;
  net_payable: number | string;
}

export interface ContractorBillStatusMix {
  draft: number;
  submitted: number;
  certified: number;
  rejected: number;
}

export interface ContractorBillAnalytics {
  total: number;
  byStatus: ContractorBillStatusMix;
  certifiedGross: number; // gross certified to date
  certifiedPayable: number; // net payable certified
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
function emptyStatus(): ContractorBillStatusMix {
  return { draft: 0, submitted: 0, certified: 0, rejected: 0 };
}

/**
 * Roll a project's contractor bills up into the status mix and the certified /
 * submitted / draft value buckets plus the retention held. Unknown statuses
 * count toward the total but no value bucket. Decimal-safe; parses pg numeric
 * strings. Pure — unit-testable.
 */
export function contractorBillAnalytics(rows: ContractorBillRow[]): ContractorBillAnalytics {
  const byStatus = emptyStatus();
  let certifiedGross = 0;
  let certifiedPayable = 0;
  let retentionHeld = 0;
  let submittedGross = 0;
  let draftGross = 0;

  for (const r of rows) {
    if (r.status in byStatus) byStatus[r.status as keyof ContractorBillStatusMix] += 1;

    const gross = num(r.gross_amount);
    if (r.status === 'certified') {
      certifiedGross += gross;
      certifiedPayable += num(r.net_payable);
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
    certifiedPayable: round2(certifiedPayable),
    retentionHeld: round2(retentionHeld),
    submittedGross: round2(submittedGross),
    draftGross: round2(draftGross),
  };
}
