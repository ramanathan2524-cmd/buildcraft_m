import { describe, it, expect } from 'vitest';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MembershipsService } from '../memberships.service';
import { DbService } from '../../../db/db.service';

const CTX = { orgId: 'org1', userId: 'admin' };

/**
 * Member admin has two safety invariants beyond the permission gate: an admin
 * cannot act on their own membership, and the last active owner cannot be
 * removed or demoted. These use a small SQL-dispatching client to stand in for
 * the DB; the booted-app e2e drives the happy paths against a real database.
 */
function svc(opts: {
  memberStatus?: string;
  memberMissing?: boolean;
  targetHoldsOwner?: boolean;
  activeOwners?: number;
  roleExists?: boolean;
}): MembershipsService {
  const client = {
    async query(sql: string, _params?: unknown[]) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('select id, user_id, primary_role, status from memberships')) {
        return { rows: opts.memberMissing ? [] : [{ id: 'm1', user_id: 'target', primary_role: 'OrganizationOwner', status: opts.memberStatus ?? 'active' }] };
      }
      if (q.startsWith('select id from roles where key')) return { rows: opts.roleExists === false ? [] : [{ id: 'role1' }] };
      if (q.includes('from membership_roles mr join roles r') && q.includes('limit 1')) return { rows: opts.targetHoldsOwner ? [{ '?column?': 1 }] : [] };
      if (q.includes('count(distinct m.id)')) return { rows: [{ c: String(opts.activeOwners ?? 1) }] };
      return { rows: [{ user_id: 'target', display_name: 'T', email: 't@x', primary_role: 'Worker', status: 'active', created_at: 't', roles: ['Worker'] }] };
    },
  };
  const db = { withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client) } as unknown as DbService;
  return new MembershipsService(db);
}

describe('MembershipsService — safety invariants', () => {
  it('forbids changing your own role', async () => {
    await expect(svc({}).setRole(CTX, 'admin', { roleKey: 'Worker' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('forbids suspending yourself', async () => {
    await expect(svc({}).suspend(CTX, 'admin')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('404s for a user who is not a member', async () => {
    await expect(svc({ memberMissing: true }).suspend(CTX, 'ghost')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects an unknown role key', async () => {
    await expect(svc({ roleExists: false }).setRole(CTX, 'target', { roleKey: 'Nope' })).rejects.toBeInstanceOf(Error);
  });

  it('refuses to demote the last active owner', async () => {
    await expect(
      svc({ targetHoldsOwner: true, activeOwners: 1 }).setRole(CTX, 'target', { roleKey: 'Worker' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses to suspend the last active owner', async () => {
    await expect(
      svc({ targetHoldsOwner: true, activeOwners: 1 }).suspend(CTX, 'target'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('allows demoting an owner when another active owner remains', async () => {
    await expect(
      svc({ targetHoldsOwner: true, activeOwners: 2 }).setRole(CTX, 'target', { roleKey: 'Worker' }),
    ).resolves.toMatchObject({ user_id: 'target' });
  });

  it('cannot reactivate an already-active member (invalid transition)', async () => {
    await expect(svc({ memberStatus: 'active' }).reactivate(CTX, 'target')).rejects.toBeInstanceOf(Error);
  });
});
