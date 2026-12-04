import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { ContractorBillsService } from '../contractor-bills.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * Contractor-bill certification is maker-checker: the preparer (even holding
 * contractorbill:certify) must not certify or reject their own bill. The
 * booted-app e2e covers permissions, retention/GST/TDS maths, the cap and the
 * lifecycle; these unit tests pin the self-certification guard with no database.
 */
const billOwnedBy = (userId: string) =>
  fakeDb([{ id: 'b1', created_by: userId, contract_id: null, status: 'submitted', gross_amount: '1000', gst_amount: '0', version: 1 }]) as unknown as DbService;

describe('ContractorBillsService — maker-checker', () => {
  it('the preparer cannot certify their own bill', async () => {
    await expect(new ContractorBillsService(billOwnedBy('u1')).certifyBill(CTX, 'b1', 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the preparer cannot reject their own bill', async () => {
    await expect(new ContractorBillsService(billOwnedBy('u1')).rejectBill(CTX, 'b1', {}, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
