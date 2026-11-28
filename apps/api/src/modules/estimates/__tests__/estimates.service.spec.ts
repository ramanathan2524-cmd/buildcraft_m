import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { EstimatesService } from '../estimates.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * Estimate approval is maker-checker: the preparer (even holding
 * estimate:approve) must not approve or reject their own estimate. The
 * booted-app e2e covers permissions, item/total maths, draft-only edits and the
 * lifecycle; these unit tests pin the self-approval guard with no database.
 */
const estimateOwnedBy = (userId: string) =>
  fakeDb([{ id: 'e1', created_by: userId, status: 'submitted', version: 1 }]) as unknown as DbService;

describe('EstimatesService — maker-checker', () => {
  it('the preparer cannot approve their own estimate', async () => {
    await expect(new EstimatesService(estimateOwnedBy('u1')).approveEstimate(CTX, 'e1', 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the preparer cannot reject their own estimate', async () => {
    await expect(new EstimatesService(estimateOwnedBy('u1')).rejectEstimate(CTX, 'e1', {}, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
