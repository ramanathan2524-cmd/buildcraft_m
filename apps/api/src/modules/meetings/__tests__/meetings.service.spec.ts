import { describe, it, expect } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MeetingsService } from '../meetings.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * The booted-app e2e drives the full minutes lifecycle against a real database.
 * These unit tests pin the draft-only guards, the state machine and the
 * action-status rule with no database — fakeDb returns the `for update` row.
 */
const svc = (row: Record<string, unknown>) => new MeetingsService(fakeDb([row]) as unknown as DbService);

describe('MeetingsService — state machine & guards', () => {
  it('only draft minutes can be edited', async () => {
    await expect(svc({ status: 'issued', version: 1 }).update(CTX, 'm1', { title: 'x' }, 1))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('a stale version is a conflict on edit', async () => {
    await expect(svc({ status: 'draft', version: 9 }).update(CTX, 'm1', { title: 'x' }, 1))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('cannot issue minutes that are not a draft', async () => {
    await expect(svc({ status: 'issued', version: 1 }).issue(CTX, 'm1', 1))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('only issued minutes can be reopened', async () => {
    await expect(svc({ status: 'draft', version: 1 }).reopen(CTX, 'm1', 1))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('action items can only be added while minutes are a draft', async () => {
    await expect(svc({ status: 'issued', version: 1 }).addActionItem(CTX, 'm1', { description: 'Chase vendor' }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('action items can only be removed while minutes are a draft', async () => {
    await expect(svc({ status: 'issued', version: 1 }).removeActionItem(CTX, 'm1', 'a1'))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('issue requires an If-Match version', async () => {
    await expect(svc({ status: 'draft', version: 1 }).issue(CTX, 'm1', Number.NaN))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses when there is no active organization', async () => {
    await expect(svc({ status: 'draft', version: 1 }).list({ orgId: null, userId: 'u1' }, {}))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('MeetingsService — action status transitions', () => {
  /** A fake that routes the meeting lock and the action update to distinct rows. */
  function routed(meeting: Record<string, unknown>, updatedAction: Record<string, unknown> | null) {
    const client = {
      query: async (sql: string) => {
        if (sql.includes('from meetings where id')) return { rows: [meeting] };
        if (sql.includes('update meeting_action_items')) return { rows: updatedAction ? [updatedAction] : [] };
        return { rows: [] };
      },
    };
    return {
      withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client),
    } as unknown as DbService;
  }

  it('status can move even when the minutes are already issued (post-meeting tracking)', async () => {
    const s = new MeetingsService(routed({ id: 'm1', status: 'issued', version: 2 }, { id: 'a1', status: 'done', closed_at: 'now' }));
    const out = await s.setActionStatus(CTX, 'm1', 'a1', { status: 'done' });
    expect(out.status).toBe('done');
    expect(out.closed_at).not.toBeNull();
  });

  it('an unknown action item is a 404', async () => {
    const s = new MeetingsService(routed({ id: 'm1', status: 'issued', version: 2 }, null));
    await expect(s.setActionStatus(CTX, 'm1', 'ghost', { status: 'done' })).rejects.toBeInstanceOf(NotFoundException);
  });
});
