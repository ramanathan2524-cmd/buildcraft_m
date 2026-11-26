import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { TenantGuard } from '../tenant.guard';
import { DbService } from '../../../db/db.service';
import { mockExec, fakeDb } from './helpers';

const ORG = '11111111-1111-1111-1111-111111111111';

describe('TenantGuard', () => {
  it('passes through public routes (no auth attached)', async () => {
    const guard = new TenantGuard(fakeDb([]) as unknown as DbService);
    const req: Record<string, unknown> = { headers: {} };
    expect(await guard.canActivate(mockExec(req))).toBe(true);
    expect(req.ctx).toBeUndefined();
  });

  it('attaches ctx with orgId=null when no X-Org-Id header', async () => {
    const guard = new TenantGuard(fakeDb([]) as unknown as DbService);
    const req: Record<string, unknown> = { headers: {}, auth: { userId: 'u1', token: 't' } };
    await guard.canActivate(mockExec(req));
    expect((req.ctx as { orgId: string | null }).orgId).toBeNull();
  });

  it('DENIES when X-Org-Id is set but there is no active membership (§15.2)', async () => {
    const guard = new TenantGuard(fakeDb([]) as unknown as DbService); // no rows => no membership
    const req = { headers: { 'x-org-id': ORG }, auth: { userId: 'u1', token: 't' } };
    await expect(guard.canActivate(mockExec(req))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('ALLOWS and sets orgId when an active membership exists', async () => {
    const guard = new TenantGuard(fakeDb([{ '?column?': 1 }]) as unknown as DbService);
    const req: Record<string, unknown> = {
      headers: { 'x-org-id': ORG },
      auth: { userId: 'u1', token: 't' },
    };
    expect(await guard.canActivate(mockExec(req))).toBe(true);
    expect((req.ctx as { orgId: string }).orgId).toBe(ORG);
  });
});
