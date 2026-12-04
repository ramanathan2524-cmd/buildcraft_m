import { describe, it, expect } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ReconciliationService } from '../reconciliation.service';
import { DbService } from '../../../db/db.service';

const CTX = { orgId: 'org1', userId: 'reviewer' };

/**
 * The three-way match derives ordered / received / invoiced from live PO & GRN
 * data. These tests use a small SQL-dispatching client to feed those figures and
 * then assert the classification (matched / over_ordered / over_received /
 * under_billed) and the control guards. The booted-app e2e drives it end to end.
 */
function svc(opts: {
  poId?: string | null;
  createdBy?: string;
  ordered?: number;
  received?: number;
  otherInvoiced?: number;
  thisAmount?: number;
  reconRow?: Record<string, unknown> | null;
}): ReconciliationService {
  const client = {
    async query(sql: string, _params?: unknown[]) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('select id, project_id, vendor_id, po_id')) {
        return { rows: [{ id: 'inv1', project_id: 'p1', vendor_id: 'v1', po_id: opts.poId === undefined ? 'po1' : opts.poId, number: 'INV-001', amount: String(opts.thisAmount ?? 0), created_by: opts.createdBy ?? 'maker' }] };
      }
      if (q.startsWith('select number, project_id, vendor_id from purchase_orders')) {
        return { rows: [{ number: 'PO-001', project_id: 'p1', vendor_id: 'v1' }] };
      }
      if (q.includes('from purchase_order_items')) {
        return { rows: [{ ordered: String(opts.ordered ?? 0), received: String(opts.received ?? 0) }] };
      }
      if (q.includes('from vendor_invoices') && q.includes("status in ('submitted','approved')")) {
        return { rows: [{ s: String(opts.otherInvoiced ?? 0) }] };
      }
      if (q.startsWith('select id, invoice_id, po_id') ) return { rows: opts.reconRow ? [opts.reconRow] : [] };
      if (q.startsWith('insert into invoice_reconciliations')) return { rows: [{ id: 'r1', result: 'matched', decision: 'accepted' }] };
      return { rows: [] };
    },
  };
  const db = { withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client) } as unknown as DbService;
  return new ReconciliationService(db);
}

describe('ReconciliationService — three-way match', () => {
  it('classifies an exact match', async () => {
    const v = await svc({ ordered: 1000, received: 1000, thisAmount: 1000 }).view(CTX, 'inv1');
    expect(v.computed.result).toBe('matched');
    expect(v.computed.invoiced_amount).toBe('1000.0000');
    expect(v.computed.received_variance).toBe('0.0000');
  });

  it('flags billing beyond the PO as over_ordered', async () => {
    // ordered 1000, received 1000, this invoice 1200 → invoiced 1200 > ordered 1000
    const v = await svc({ ordered: 1000, received: 1000, thisAmount: 1200 }).view(CTX, 'inv1');
    expect(v.computed.result).toBe('over_ordered');
    expect(v.computed.ordered_variance).toBe('200.0000');
  });

  it('flags billing beyond goods received as over_received', async () => {
    // within PO (ordered 1000) but received only 400; billed 600 > 400
    const v = await svc({ ordered: 1000, received: 400, thisAmount: 600 }).view(CTX, 'inv1');
    expect(v.computed.result).toBe('over_received');
    expect(v.computed.received_variance).toBe('200.0000');
  });

  it('flags goods received but not yet billed as under_billed', async () => {
    const v = await svc({ ordered: 1000, received: 1000, thisAmount: 400 }).view(CTX, 'inv1');
    expect(v.computed.result).toBe('under_billed');
  });

  it('counts other committed invoices on the same PO toward the billed total', async () => {
    // other invoices already billed 900, this one 200 → 1100 > ordered 1000
    const v = await svc({ ordered: 1000, received: 1000, otherInvoiced: 900, thisAmount: 200 }).view(CTX, 'inv1');
    expect(v.computed.invoiced_amount).toBe('1100.0000');
    expect(v.computed.result).toBe('over_ordered');
  });

  it('refuses to reconcile an invoice with no PO link', async () => {
    await expect(svc({ poId: null }).view(CTX, 'inv1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('forbids the invoice creator from reconciling their own invoice (maker-checker)', async () => {
    const s = svc({ ordered: 1000, received: 1000, thisAmount: 1000, createdBy: 'reviewer' });
    await expect(s.reconcile(CTX, 'inv1', { decision: 'accepted' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('requires a note to dispute', async () => {
    const s = svc({ ordered: 1000, received: 400, thisAmount: 600, createdBy: 'maker' });
    await expect(s.reconcile(CTX, 'inv1', { decision: 'disputed' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
