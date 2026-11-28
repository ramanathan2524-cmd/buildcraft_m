import { describe, it, expect } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { FinanceService } from '../finance.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * Maker-checker is enforced in the service layer (the creator may hold
 * expense:approve yet still must not approve/reject their own expense). The
 * booted-app e2e covers the permission + lifecycle paths; these unit tests pin
 * the self-approval guard and the reversal preconditions without a database.
 */
describe('FinanceService — maker-checker & reversal guards', () => {
  const ownBy = (userId: string, over: Record<string, unknown> = {}) =>
    fakeDb([{ id: 'e1', created_by: userId, status: 'submitted', version: 1, amount: '100.0000', ...over }]) as unknown as DbService;

  it('the creator cannot approve their own expense (no self-approval)', async () => {
    const svc = new FinanceService(ownBy('u1'));
    await expect(svc.approveExpense(CTX, 'e1', 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the creator cannot reject their own expense', async () => {
    const svc = new FinanceService(ownBy('u1'));
    await expect(svc.rejectExpense(CTX, 'e1', {}, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('a non-approved expense cannot be reversed', async () => {
    const svc = new FinanceService(ownBy('u2', { status: 'submitted' }));
    await expect(svc.reverseExpense(CTX, 'e1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a reversal entry cannot itself be reversed', async () => {
    const svc = new FinanceService(ownBy('u2', { status: 'approved', reverses_id: 'orig' }));
    await expect(svc.reverseExpense(CTX, 'e1')).rejects.toBeInstanceOf(BadRequestException);
  });
});
