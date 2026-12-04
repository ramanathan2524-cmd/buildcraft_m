import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { RfqsService } from '../rfqs.service';
import { DbService } from '../../../db/db.service';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * recordQuotation and award run several queries in one transaction, so instead
 * of the shared fakeDb (which returns the same rows for every query) these tests
 * use a tiny SQL-dispatching client: it answers each query by matching the SQL
 * text, and records the quotation INSERT so we can assert the money math. The
 * booted-app e2e drives the full lifecycle against a real database.
 */
interface Capture {
  quotationInsert?: unknown[];
  itemInserts: unknown[][];
  rfqVendorUpdated: boolean;
}

function svc(opts: {
  rfqStatus?: string;
  invited?: boolean;
  items?: { id: string; quantity: string }[];
  quotationStatus?: string;
}): { service: RfqsService; cap: Capture } {
  const cap: Capture = { itemInserts: [], rfqVendorUpdated: false };
  const client = {
    async query(sql: string, params?: unknown[]) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('select status from rfqs')) return { rows: [{ status: opts.rfqStatus ?? 'sent' }] };
      if (q.startsWith('select status, version from rfqs')) return { rows: [{ status: opts.rfqStatus ?? 'sent', version: 1 }] };
      if (q.includes('from rfq_vendors where rfq_id')) return { rows: opts.invited === false ? [] : [{ id: 'rv1' }] };
      if (q.includes('select id, quantity from rfq_items')) return { rows: opts.items ?? [{ id: 'it1', quantity: '10' }] };
      if (q.startsWith('insert into quotations')) {
        cap.quotationInsert = params;
        return { rows: [{ id: 'q1', vendor_id: params![1], status: 'submitted', total: params![2], lead_time_days: null, notes: null, submitted_at: 't', version: 1 }] };
      }
      if (q.startsWith('select name from vendors')) return { rows: [{ name: 'Acme Supply' }] };
      if (q.startsWith('insert into quotation_items')) { cap.itemInserts.push(params!); return { rows: [] }; }
      if (q.startsWith('update rfq_vendors')) { cap.rfqVendorUpdated = true; return { rows: [] }; }
      if (q.includes('from quotations where id')) return { rows: [{ status: opts.quotationStatus ?? 'submitted' }] };
      return { rows: [] };
    },
  };
  const db = {
    withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client),
  } as unknown as DbService;
  return { service: new RfqsService(db), cap };
}

describe('RfqsService — quotation math & guards', () => {
  it('computes per-line amount (qty × unit price) and the total, and marks the vendor quoted', async () => {
    const { service, cap } = svc({ items: [{ id: 'it1', quantity: '10' }, { id: 'it2', quantity: '3' }] });
    const q = await service.recordQuotation(CTX, 'rfq1', {
      vendorId: 'aaaaaaa1-0000-0000-0000-000000000009',
      lines: [
        { rfqItemId: 'it1', unitPrice: 2.5 }, // 25
        { rfqItemId: 'it2', unitPrice: 4 }, //    12
      ],
    });
    // total is the 3rd insert param ($3)
    expect(Number(cap.quotationInsert![2])).toBe(37);
    expect(Number(q.total)).toBe(37);
    expect(cap.itemInserts).toHaveLength(2);
    expect(Number(cap.itemInserts[0][3])).toBe(25); // amount for line 1
    expect(cap.rfqVendorUpdated).toBe(true);
  });

  it('rejects a line that is not an item of the RFQ', async () => {
    const { service } = svc({ items: [{ id: 'it1', quantity: '10' }] });
    await expect(
      service.recordQuotation(CTX, 'rfq1', { vendorId: 'v1', lines: [{ rfqItemId: 'ghost', unitPrice: 1 }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects recording a quotation when the RFQ is not sent', async () => {
    const { service } = svc({ rfqStatus: 'draft' });
    await expect(
      service.recordQuotation(CTX, 'rfq1', { vendorId: 'v1', lines: [{ rfqItemId: 'it1', unitPrice: 1 }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a quotation from a vendor that was not invited', async () => {
    const { service } = svc({ invited: false });
    await expect(
      service.recordQuotation(CTX, 'rfq1', { vendorId: 'v1', lines: [{ rfqItemId: 'it1', unitPrice: 1 }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('cannot award a withdrawn quotation', async () => {
    const { service } = svc({ rfqStatus: 'sent', quotationStatus: 'withdrawn' });
    await expect(
      service.award(CTX, 'rfq1', { quotationId: 'q1' }, 1),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
