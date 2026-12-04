import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { SyncService } from '../sync.service';
import { DbService } from '../../../db/db.service';

/**
 * The sync service is query assembly plus one piece of real logic: mapping a
 * batch of client op-ids to their server outcome, extracting the server-assigned
 * resource id out of each module's own detail shape ({ taskId }, { incidentId },
 * { issueId }…). A capturing client returns controlled sync_operations rows. The
 * booted-app e2e exercises it against a real database.
 */
const TASK_ID = 'aaaa0003-0000-0000-0000-000000000001';
const ISSUE_ID = 'bbbb0003-0000-0000-0000-000000000002';

type Row = { client_op_id: string; resource_type: string; status: string; detail: Record<string, unknown> | null };

function svc(rows: Row[] | number): { service: SyncService; seen: { sql: string; params: unknown[] } } {
  const seen = { sql: '', params: [] as unknown[] };
  const client = {
    async query(sql: string, params?: unknown[]) {
      seen.sql = sql.replace(/\s+/g, ' ').trim();
      seen.params = params ?? [];
      if (typeof rows === 'number') {
        // list path: return `rows` synthetic operations
        return {
          rows: Array.from({ length: rows }, (_, i) => ({
            client_op_id: `op${i}`, resource_type: 'task', status: 'applied', detail: { taskId: TASK_ID }, created_at: 't',
          })),
        };
      }
      // reconcile path: filter the fixture by the client_op_id = any($1) param
      const ids = (params?.[0] as string[]) ?? [];
      return { rows: rows.filter((r) => ids.includes(r.client_op_id)) };
    },
  };
  const db = { withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client) } as unknown as DbService;
  return { service: new SyncService(db), seen };
}

const CTX = { orgId: 'org1', userId: 'u1' };

describe('SyncService.reconcile', () => {
  it('maps known ops to their status and extracts the resource id from detail', async () => {
    const { service } = svc([
      { client_op_id: 'op-task', resource_type: 'task', status: 'applied', detail: { taskId: TASK_ID } },
      { client_op_id: 'op-issue', resource_type: 'issue', status: 'applied', detail: { issueId: ISSUE_ID } },
    ]);
    const res = await service.reconcile(CTX, ['op-task', 'op-issue']);
    expect(res.applied).toBe(2);
    expect(res.unknown).toBe(0);
    const task = res.results.find((r) => r.clientOpId === 'op-task')!;
    expect(task.known).toBe(true);
    expect(task.status).toBe('applied');
    expect(task.resourceType).toBe('task');
    expect(task.resourceId).toBe(TASK_ID);
    const issue = res.results.find((r) => r.clientOpId === 'op-issue')!;
    expect(issue.resourceId).toBe(ISSUE_ID); // different detail key, same extraction
  });

  it('marks an op the server never saw as unknown (client must replay)', async () => {
    const { service } = svc([{ client_op_id: 'op-known', resource_type: 'task', status: 'applied', detail: { taskId: TASK_ID } }]);
    const res = await service.reconcile(CTX, ['op-known', 'op-missing']);
    expect(res.unknown).toBe(1);
    const missing = res.results.find((r) => r.clientOpId === 'op-missing')!;
    expect(missing.known).toBe(false);
    expect(missing.status).toBeNull();
    expect(missing.resourceId).toBeNull();
  });

  it('preserves caller order 1:1 and de-dupes repeated ids before querying', async () => {
    const { service, seen } = svc([
      { client_op_id: 'a', resource_type: 'task', status: 'applied', detail: { taskId: TASK_ID } },
      { client_op_id: 'b', resource_type: 'issue', status: 'conflict', detail: null },
    ]);
    const res = await service.reconcile(CTX, ['a', 'b', 'a']);
    expect(res.results.map((r) => r.clientOpId)).toEqual(['a', 'b']); // de-duped, order kept
    expect((seen.params[0] as string[]).sort()).toEqual(['a', 'b']);
    const b = res.results[1];
    expect(b.status).toBe('conflict');
    expect(b.resourceId).toBeNull(); // null detail yields no resource id, no throw
  });

  it('refuses when there is no active organization', async () => {
    const { service } = svc([]);
    await expect(service.reconcile({ orgId: null, userId: 'u1' }, ['x'])).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('SyncService.listOperations', () => {
  it('clamps an oversized limit to 200 and reports hasMore when an extra row exists', async () => {
    const { service, seen } = svc(201);
    const res = await service.listOperations(CTX, { limit: 500 });
    expect(res.limit).toBe(200);
    expect(res.items).toHaveLength(200);
    expect(res.hasMore).toBe(true);
    expect(seen.params).toContain(201); // limit+1 requested
  });

  it('applies the status and resourceType filters and scopes to the caller', async () => {
    const { service, seen } = svc(1);
    await service.listOperations(CTX, { status: 'conflict', resourceType: 'task' });
    expect(seen.sql).toContain('user_id = current_user_id()');
    expect(seen.sql).toContain('status =');
    expect(seen.sql).toContain('resource_type =');
    expect(seen.params).toContain('conflict');
    expect(seen.params).toContain('task');
  });
});
