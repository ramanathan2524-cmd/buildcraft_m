import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { ReceiptsService } from '../receipts.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * Receipt approval is maker-checker: the creator (even holding receipt:approve)
 * must not approve or reject their own receipt. The booted-app e2e covers
 * permissions, the certified-bill guard, the net-amount cap, and the lifecycle;
 * these unit tests pin the self-approval guard with no database.
 */
const receiptOwnedBy = (userId: string) =>
  fakeDb([{ id: 'r1', created_by: userId, status: 'submitted', version: 1, amount: '50.0000', ra_bill_id: 'b1' }]) as unknown as DbService;

describe('ReceiptsService — maker-checker', () => {
  it('the receipt creator cannot approve their own receipt', async () => {
    await expect(new ReceiptsService(receiptOwnedBy('u1')).approveReceipt(CTX, 'r1', 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the receipt creator cannot reject their own receipt', async () => {
    await expect(new ReceiptsService(receiptOwnedBy('u1')).rejectReceipt(CTX, 'r1', {}, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
