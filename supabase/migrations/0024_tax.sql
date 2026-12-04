-- ============================================================================
-- BuildCraft 0024 — GST / TDS on vendor invoices (phase 5, slice 8): India-first
-- indirect-tax and withholding handling layered onto the existing accounts-
-- payable module (0019). All money is numeric(18,4) (decimal-safe) and the tax
-- breakdown is STORED (not recomputed on read) so an approved invoice stays
-- immutable exactly as certified.
--
-- Model (all server-computed from the taxable value = vendor_invoices.amount):
--   • GST is an INPUT tax ADDED to what is payable to the vendor. gst_amount is
--     mirrored into the pre-existing tax_amount column so invoice gross
--     (amount + tax_amount) is unchanged for every caller that predates this
--     migration. Treatment splits the GST:
--        intra-state → CGST + SGST (half each; any rounding paisa lands on CGST)
--        inter-state → IGST (full)
--        none        → no GST (gst_amount = 0)
--   • TDS is tax DEDUCTED AT SOURCE: withheld from the vendor and remitted to the
--     government, so it REDUCES the vendor's net payable. tds_amount is computed
--     on the taxable value (standard Indian treatment) under a section code.
--   • net payable to the vendor = amount + tax_amount − tds_amount. Payments
--     (0019) are capped at this net, not at the gross.
--
-- Defaults (rate 0, treatment 'none') make this a no-op for existing invoices
-- and for every existing billing test: net payable collapses back to the gross.
-- ============================================================================

alter table vendor_invoices
  add column gst_rate      numeric(6,3)  not null default 0 check (gst_rate >= 0 and gst_rate <= 100),
  add column gst_treatment text          not null default 'none'
                                          check (gst_treatment in ('none','intra','inter')),
  add column cgst          numeric(18,4) not null default 0 check (cgst >= 0),
  add column sgst          numeric(18,4) not null default 0 check (sgst >= 0),
  add column igst          numeric(18,4) not null default 0 check (igst >= 0),
  add column tds_section   text,
  add column tds_rate      numeric(6,3)  not null default 0 check (tds_rate >= 0 and tds_rate <= 100),
  add column tds_amount    numeric(18,4) not null default 0 check (tds_amount >= 0);

-- Integrity: when a GST treatment is set, the split must reconcile exactly to
-- the mirrored tax_amount; under 'none' the split stays zero while tax_amount
-- may still hold a legacy flat tax. TDS (withheld) can never exceed the gross.
alter table vendor_invoices
  add constraint vinv_gst_split_reconciles
    check (gst_treatment = 'none' or cgst + sgst + igst = tax_amount),
  add constraint vinv_gst_none_no_split
    check (gst_treatment <> 'none' or (cgst = 0 and sgst = 0 and igst = 0)),
  add constraint vinv_tds_within_gross
    check (tds_amount <= amount + tax_amount);
