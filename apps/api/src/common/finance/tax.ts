/**
 * Shared, decimal-safe GST/TDS computation for Indian indirect tax and
 * withholding. Used on both sides of the ledger:
 *   • accounts payable — vendor invoices (GST is an INPUT credit; see billing);
 *   • accounts receivable — RA bills to the client (GST is an OUTPUT liability).
 *
 * GST splits by place of supply: intra-state → CGST + SGST (half each, any odd
 * paisa on CGST so the split reconciles exactly), inter-state → IGST. TDS is
 * computed on the taxable value (standard Indian treatment) under a section
 * code. When no treatment is supplied a legacy flat taxAmount passes through
 * unsplit, so records predating the GST model are untouched.
 */

/** Inputs the tax breakdown is derived from. */
export interface TaxInputs {
  amount: number; // the taxable value
  taxAmount?: number; // legacy flat tax (used only when no GST treatment)
  gstRate?: number;
  gstTreatment?: 'none' | 'intra' | 'inter';
  tdsSection?: string | null;
  tdsRate?: number;
}

/** Stored, decimal-safe GST/TDS breakdown (all 2-dp, in rupees). */
export interface TaxBreakdown {
  taxAmount: number; // total GST (cgst + sgst + igst), or the legacy flat tax
  gstRate: number;
  gstTreatment: 'none' | 'intra' | 'inter';
  cgst: number;
  sgst: number;
  igst: number;
  tdsSection: string | null;
  tdsRate: number;
  tdsAmount: number;
}

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export function computeTax(i: TaxInputs): TaxBreakdown {
  const amount = i.amount;
  const rate = i.gstRate ?? 0;
  // GST applies when a treatment is chosen, or a positive rate implies one
  // (defaulting to intra-state). Otherwise we stay in legacy flat-tax mode and
  // pass taxAmount through unsplit, so pre-GST records are untouched.
  const gstTreatment: 'none' | 'intra' | 'inter' = i.gstTreatment ?? (rate > 0 ? 'intra' : 'none');
  const gstMode = gstTreatment !== 'none';

  let taxAmount = 0;
  let gstRate = 0;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;

  if (gstMode) {
    gstRate = rate;
    const gst = round2((amount * gstRate) / 100);
    if (gstTreatment === 'intra') {
      sgst = round2(gst / 2);
      cgst = round2(gst - sgst); // any odd paisa lands on CGST; cgst + sgst == gst
    } else {
      igst = gst;
    }
    taxAmount = round2(cgst + sgst + igst);
  } else {
    taxAmount = round2(i.taxAmount ?? 0); // legacy flat tax, unsplit
  }

  const tdsRate = i.tdsRate ?? 0;
  const tdsAmount = round2((amount * tdsRate) / 100);
  return {
    taxAmount,
    gstRate,
    gstTreatment,
    cgst,
    sgst,
    igst,
    tdsSection: i.tdsSection ?? null,
    tdsRate,
    tdsAmount,
  };
}
