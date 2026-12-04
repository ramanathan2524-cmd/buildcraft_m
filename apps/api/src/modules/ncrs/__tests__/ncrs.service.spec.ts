import { describe, it, expect } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { NcrsService } from '../ncrs.service';
import { DbService } from '../../../db/db.service';
import { PermissionsService } from '../../auth/permissions.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * NCR verification is maker-checker: whoever raised an NCR must not verify it,
 * and verifying needs ncr:verify; resolving needs a disposition + corrective
 * action. The booted-app e2e covers the full lifecycle; these unit tests pin the
 * verify/resolve guards with no database. `get()` reads one row via fakeDb; the
 * PermissionsService stub says whether the actor holds ncr:verify.
 */
const svc = (ncr: Record<string, unknown>, canVerify: boolean) =>
  new NcrsService(
    fakeDb([{ id: 'n1', project_id: 'p1', raised_by: 'u1', status: 'resolved', disposition: 'rework', corrective_action: 'Rework slab', version: 1, ...ncr }]) as unknown as DbService,
    { has: async () => canVerify } as unknown as PermissionsService,
  );

describe('NcrsService — verify/resolve guards', () => {
  it('ncr:verify is required to verify', async () => {
    await expect(svc({}, false).update(CTX, 'n1', { status: 'verified' }, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the raiser cannot verify their own NCR (maker-checker)', async () => {
    // Holds the permission, but raised_by === actor.
    await expect(svc({ raised_by: 'u1' }, true).update(CTX, 'n1', { status: 'verified' }, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('resolving without a disposition is rejected', async () => {
    const db = svc({ status: 'in_progress', disposition: null, corrective_action: null }, true);
    await expect(db.update(CTX, 'n1', { status: 'resolved', correctiveAction: 'Fix it' }, 1)).rejects.toBeInstanceOf(BadRequestException);
  });
});
