/**
 * HTTP e2e for the offline-sync reconciliation surface. Against a real database
 * through the restricted runtime role. The mobile app queues mutations offline,
 * each tagged with a client op-id (sent as Idempotency-Key); on reconnect it
 * asks the server which ones landed:
 *   • a task created with an Idempotency-Key is reported applied, with its
 *     resource type and the server-assigned id extracted from the op detail;
 *   • an op-id the server never saw is reported unknown (the client must replay);
 *   • reconciliation is scoped to the caller — one user never sees another's ops,
 *     even within the same org;
 *   • /sync/operations lists the caller's own committed ops;
 *   • the endpoints need org membership (a non-member is refused by the tenant
 *     guard) but no special permission.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const STRANGER = 'ffffffff-0000-0000-0000-00000000f00d'; // valid token, no memberships
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface ReconcileResult { clientOpId: string; known: boolean; status: string | null; resourceType: string | null; resourceId: string | null }
interface Reconciled { results: ReconcileResult[]; applied: number; unknown: number }

d('HTTP e2e — offline sync reconciliation', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const createTask = async (tok: string, key: string): Promise<string> =>
    ((await (
      await h.call('/tasks', { tok, org: ACME, method: 'POST', body: { projectId: PROJECT, title: `Synced ${key}` }, headers: { 'idempotency-key': key } })
    ).json()) as { data: { id: string } }).data.id;

  const reconcile = async (tok: string, clientOpIds: string[]): Promise<Reconciled> =>
    ((await (await h.call('/sync/reconcile', { tok, org: ACME, method: 'POST', body: { clientOpIds } })).json()) as { data: Reconciled }).data;

  it('reports a committed op as applied with its resource type and server id', async () => {
    const owner = await h.token(OWNER);
    const key = randomUUID();
    const taskId = await createTask(owner, key);

    const r = await reconcile(owner, [key]);
    expect(r.applied).toBe(1);
    expect(r.unknown).toBe(0);
    const [entry] = r.results;
    expect(entry.clientOpId).toBe(key);
    expect(entry.known).toBe(true);
    expect(entry.status).toBe('applied');
    expect(entry.resourceType).toBe('task');
    expect(entry.resourceId).toBe(taskId); // extracted from the { taskId } detail
  });

  it('reports an op the server never saw as unknown (client must replay)', async () => {
    const owner = await h.token(OWNER);
    const key = randomUUID();
    await createTask(owner, key);
    const missing = randomUUID();

    const r = await reconcile(owner, [key, missing]);
    expect(r.applied).toBe(1);
    expect(r.unknown).toBe(1);
    expect(r.results.find((e) => e.clientOpId === key)!.known).toBe(true);
    const gone = r.results.find((e) => e.clientOpId === missing)!;
    expect(gone.known).toBe(false);
    expect(gone.status).toBeNull();
    expect(gone.resourceId).toBeNull();
  });

  it('scopes reconciliation to the caller — another user never sees the op', async () => {
    const owner = await h.token(OWNER);
    const key = randomUUID();
    await createTask(owner, key);

    // The engineer is a member of the same org, but it is not their op.
    const r = await reconcile(await h.token(ENGINEER), [key]);
    expect(r.unknown).toBe(1);
    expect(r.results[0].known).toBe(false);
  });

  it('lists the caller’s own committed operations', async () => {
    const owner = await h.token(OWNER);
    await createTask(owner, randomUUID());
    const res = await h.call('/sync/operations?resourceType=task&status=applied', { tok: owner, org: ACME });
    expect(res.status).toBe(200);
    const page = ((await res.json()) as { data: { items: { resource_type: string; status: string }[]; hasMore: boolean } }).data;
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((i) => i.resource_type === 'task' && i.status === 'applied')).toBe(true);
  });

  it('needs org membership — a non-member is refused (403)', async () => {
    const res = await h.call('/sync/reconcile', {
      tok: await h.token(STRANGER), org: ACME, method: 'POST', body: { clientOpIds: [randomUUID()] },
    });
    expect(res.status).toBe(403);
  });
});
