import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { ContractsService } from '../contracts.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * Change-order approval is maker-checker: the creator (even holding
 * contract:approve) must not approve or reject their own change order. The
 * booted-app e2e covers the permission, lifecycle, and revised-value paths;
 * these unit tests pin the self-approval guard with no database.
 */
const coOwnedBy = (userId: string) =>
  fakeDb([{ id: 'co1', created_by: userId, status: 'submitted', version: 1, amount: '1000.0000' }]) as unknown as DbService;

describe('ContractsService — maker-checker', () => {
  it('the change-order creator cannot approve their own change order', async () => {
    await expect(new ContractsService(coOwnedBy('u1')).approveChangeOrder(CTX, 'co1', 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the change-order creator cannot reject their own change order', async () => {
    await expect(new ContractsService(coOwnedBy('u1')).rejectChangeOrder(CTX, 'co1', {}, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
