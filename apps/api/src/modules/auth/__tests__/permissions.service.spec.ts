import { describe, it, expect } from 'vitest';
import { PermissionsService } from '../permissions.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

describe('PermissionsService', () => {
  it('builds a set of effective permission keys', async () => {
    const svc = new PermissionsService(
      fakeDb([{ key: 'project:read' }, { key: 'task:read' }]) as unknown as DbService,
    );
    const perms = await svc.effectivePermissions(CTX);
    expect(perms.has('project:read')).toBe(true);
    expect(perms.has('task:read')).toBe(true);
    expect(perms.has('payment:approve')).toBe(false);
  });

  it('has() is true only for granted permissions (deny-by-default)', async () => {
    const svc = new PermissionsService(fakeDb([{ key: 'project:read' }]) as unknown as DbService);
    expect(await svc.has(CTX, 'project:read')).toBe(true);
    expect(await svc.has(CTX, 'project:create')).toBe(false);
  });

  it('returns an empty set (no access) when the user has no roles/grants', async () => {
    const svc = new PermissionsService(fakeDb([]) as unknown as DbService);
    const perms = await svc.effectivePermissions(CTX);
    expect(perms.size).toBe(0);
  });
});
