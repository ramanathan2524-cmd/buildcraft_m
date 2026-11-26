import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from '../permissions.guard';
import { PermissionsService } from '../../../modules/auth/permissions.service';
import { mockExec } from './helpers';

function reflectorReturning(value: string | undefined): Reflector {
  return { getAllAndOverride: () => value } as unknown as Reflector;
}
function permsReturning(allowed: boolean): PermissionsService {
  return { has: async () => allowed } as unknown as PermissionsService;
}

const CTX = { userId: 'u1', orgId: 'org1', token: 't' };

describe('PermissionsGuard', () => {
  it('allows routes with no @RequirePermission', async () => {
    const guard = new PermissionsGuard(reflectorReturning(undefined), permsReturning(false));
    const req = { ctx: CTX };
    expect(await guard.canActivate(mockExec(req))).toBe(true);
  });

  it('denies when there is no active org', async () => {
    const guard = new PermissionsGuard(reflectorReturning('project:read'), permsReturning(true));
    const req = { ctx: { ...CTX, orgId: null } };
    await expect(guard.canActivate(mockExec(req))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('denies when the caller lacks the permission', async () => {
    const guard = new PermissionsGuard(reflectorReturning('project:create'), permsReturning(false));
    const req = { ctx: CTX };
    await expect(guard.canActivate(mockExec(req))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows when the caller has the permission', async () => {
    const guard = new PermissionsGuard(reflectorReturning('project:read'), permsReturning(true));
    const req = { ctx: CTX };
    expect(await guard.canActivate(mockExec(req))).toBe(true);
  });
});
