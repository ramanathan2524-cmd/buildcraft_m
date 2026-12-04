-- ============================================================================
-- BuildCraft 0025 — GST / TDS on RA bills (phase 5, slice 9): the accounts-
-- receivable counterpart of 0024. An RA bill is a tax invoice to the client, so
-- GST here is an OUTPUT liability (what we owe the government on the sale) and
-- the TDS is deducted BY the client from our payment (a credit we can claim).
-- All money is numeric(18,4); the breakdown is STORED so a certified bill stays
-- immutable exactly as certified.
--
-- Model (server-computed from gross_amount = the taxable work value):
--   • GST output is ADDED on top of the gross. gst_amount = cgst + sgst + igst,
--     split by place of supply (intra → CGST+SGST, inter → IGST).
--   • Retention (0021) is still withheld on the pre-GST gross.
--   • TDS is deducted by the client on the gross, reducing the cash we receive.
--   • net_receivable = gross + GST − retention − TDS. This is what receipts
--     (0022) settle against. With the defaults (no GST, no TDS) it collapses to
--     the existing net_amount (gross − retention), so pre-0025 bills, receipts,
--     and every existing test are untouched.
-- ============================================================================

alter table ra_bills
  add column gst_rate       numeric(6,3)  not null default 0 check (gst_rate >= 0 and gst_rate <= 100),
  add column gst_treatment  text          not null default 'none'
                                           check (gst_treatment in ('none','intra','inter')),
  add column cgst           numeric(18,4) not null default 0 check (cgst >= 0),
  add column sgst           numeric(18,4) not null default 0 check (sgst >= 0),
  add column igst           numeric(18,4) not null default 0 check (igst >= 0),
  add column gst_amount     numeric(18,4) not null default 0 check (gst_amount >= 0),
  add column tds_section    text,
  add column tds_rate       numeric(6,3)  not null default 0 check (tds_rate >= 0 and tds_rate <= 100),
  add column tds_amount     numeric(18,4) not null default 0 check (tds_amount >= 0),
  add column net_receivable numeric(18,4) not null default 0;

-- Backfill the receivable for any pre-existing bills: with no GST/TDS it is just
-- the net of retention already stored.
update ra_bills set net_receivable = net_amount;

alter table ra_bills
  add constraint rabill_gst_split_reconciles
    check (gst_treatment = 'none' or cgst + sgst + igst = gst_amount),
  add constraint rabill_gst_none_no_split
    check (gst_treatment <> 'none' or (cgst = 0 and sgst = 0 and igst = 0 and gst_amount = 0)),
  add constraint rabill_tds_within_gross
    check (tds_amount <= gross_amount + gst_amount),
  add constraint rabill_net_receivable_derived
    check (net_receivable = gross_amount + gst_amount - retention_amount - tds_amount);
