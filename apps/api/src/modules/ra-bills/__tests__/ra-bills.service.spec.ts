import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { RaBillsService } from '../ra-bills.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * RA-bill certification is maker-checker: the preparer (even holding
 * rabill:certify) must not certify or reject their own bill. The booted-app e2e
 * covers permissions, retention maths, the cumulative contract-value cap, and
 * the lifecycle; these unit tests pin the self-certification guard with no DB.
 */
const billOwnedBy = (userId: string) =>
  fakeDb([
    {
      id: 'b1', created_by: userId, status: 'submitted', version: 1, contract_id: 'c1',
      gross_amount: '1000.0000', original_value: '100000.0000', s: '0',
    },
  ]) as unknown as DbService;

describe('RaBillsService — maker-checker', () => {
  it('the preparer cannot certify their own RA bill', async () => {
    await expect(new RaBillsService(billOwnedBy('u1')).certifyRaBill(CTX, 'b1', 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the preparer cannot reject their own RA bill', async () => {
    await expect(new RaBillsService(billOwnedBy('u1')).rejectRaBill(CTX, 'b1', {}, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
