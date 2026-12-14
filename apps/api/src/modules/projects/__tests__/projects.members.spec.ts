import { describe, it, expect } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ProjectsService } from '../projects.service';
import { DbService } from '../../../db/db.service';
import type { SubscriptionsService } from '../../subscriptions/subscriptions.service';

const CTX = { orgId: 'org1', userId: 'u1' };

// Member-management paths never touch the entitlement gate (that is create()),
// so a stub that is never called satisfies the constructor.
const SUBS = { assertCanCreateProject: async () => undefined } as unknown as SubscriptionsService;

/** Fake DbService answering queries by substring; returns {rows,rowCount}. */
function fakeDb(answer: (sql: string) => { rows?: Record<string, unknown>[]; rowCount?: number }) {
  const client = {
    query: async (sql: string) => {
      const a = answer(sql);
      return { rows: a.rows ?? [], rowCount: a.rowCount ?? (a.rows ? a.rows.length : 0) };
    },
  };
  return { withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client) } as unknown as DbService;
}

describe('ProjectsService — member management', () => {
  it('addMember: 404 when the project is not visible', async () => {
    const db = fakeDb((sql) => (sql.includes('from projects') ? { rows: [] } : { rows: [{}] }));
    await expect(new ProjectsService(db, SUBS).addMember(CTX, 'p1', { userId: 'u9' }))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('addMember: 400 when the user is not an active org member', async () => {
    const db = fakeDb((sql) => {
      if (sql.includes('from projects')) return { rows: [{ x: 1 }] };
      if (sql.includes('from memberships')) return { rows: [] };
      return { rows: [] };
    });
    await expect(new ProjectsService(db, SUBS).addMember(CTX, 'p1', { userId: 'u9' }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('removeMember: 404 when there was no enrolment to remove', async () => {
    const db = fakeDb((sql) => (sql.startsWith('delete') ? { rowCount: 0 } : { rows: [] }));
    await expect(new ProjectsService(db, SUBS).removeMember(CTX, 'p1', 'u9'))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('listMembers: 404 when the project is not visible to the caller', async () => {
    const db = fakeDb(() => ({ rows: [] }));
    await expect(new ProjectsService(db, SUBS).listMembers(CTX, 'p1'))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses when there is no active organization', async () => {
    const db = fakeDb(() => ({ rows: [] }));
    await expect(new ProjectsService(db, SUBS).listMembers({ orgId: null, userId: 'u1' }, 'p1'))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});
