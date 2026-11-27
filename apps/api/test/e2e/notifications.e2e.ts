/**
 * HTTP e2e for notifications: emitted in the same transaction as approval events,
 * delivered to the right users (approver on request, requester on decision),
 * own-only visibility (RLS), unread counts + mark read/all, and device tokens.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

interface Notif { id: string; type: string; payload: { requestId?: string }; read_at: string | null }

d('HTTP e2e — notifications', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
    await h.call('/approvals/workflows', {
      tok: await h.token(OWNER), org: ACME, method: 'POST',
      body: { key: 'notif-wf', steps: [{ approverType: 'role', approverRef: 'OrganizationOwner' }] },
    });
  });
  afterAll(async () => {
    await h?.close();
  });

  async function createReq(): Promise<string> {
    const res = await h.call('/approvals/requests', {
      tok: await h.token(WORKER), org: ACME, method: 'POST',
      body: { workflowKey: 'notif-wf', resourceType: 'expense', resourceId: randomUUID(), amount: 500 },
    });
    return ((await res.json()) as { data: { request: { id: string } } }).data.request.id;
  }
  async function unread(tok: string): Promise<number> {
    const res = await h.call('/notifications/unread-count', { tok, org: ACME });
    return ((await res.json()) as { data: { count: number } }).data.count;
  }
  async function feed(tok: string): Promise<Notif[]> {
    const res = await h.call('/notifications', { tok, org: ACME });
    return ((await res.json()) as { data: Notif[] }).data;
  }

  it('notifies the approver on a new request; requester is not notified of their own', async () => {
    const owner = await h.token(OWNER);
    const worker = await h.token(WORKER);
    const before = await unread(owner);
    const reqId = await createReq();

    expect(await unread(owner)).toBeGreaterThan(before);
    const ownerFeed = await feed(owner);
    expect(ownerFeed.some((n) => n.type === 'approval.requested' && n.payload.requestId === reqId)).toBe(true);

    // The requester (worker) is excluded and only sees their own rows.
    const workerFeed = await feed(worker);
    expect(workerFeed.some((n) => n.type === 'approval.requested' && n.payload.requestId === reqId)).toBe(false);
  });

  it('a non-recipient does not receive the notification (RLS own-only)', async () => {
    const reqId = await createReq();
    const engFeed = await feed(await h.token(ENGINEER)); // engineer is not OrganizationOwner
    expect(engFeed.some((n) => n.payload.requestId === reqId)).toBe(false);
  });

  it('mark one read decreases the unread count', async () => {
    const owner = await h.token(OWNER);
    const reqId = await createReq();
    const n = (await feed(owner)).find((x) => x.payload.requestId === reqId && x.read_at === null)!;
    const before = await unread(owner);
    const res = await h.call(`/notifications/${n.id}/read`, { tok: owner, org: ACME, method: 'POST' });
    expect(res.status).toBe(201);
    expect(await unread(owner)).toBe(before - 1);
  });

  it('notifies the requester when the approval is decided', async () => {
    const owner = await h.token(OWNER);
    const worker = await h.token(WORKER);
    const reqId = await createReq();
    const act = await h.call(`/approvals/requests/${reqId}/act`, {
      tok: owner, org: ACME, method: 'POST', body: { action: 'approve' },
    });
    expect(act.status).toBe(201);
    const workerFeed = await feed(worker);
    expect(workerFeed.some((n) => n.type === 'approval.approved' && n.payload.requestId === reqId)).toBe(true);
  });

  it('read-all clears the unread count', async () => {
    const owner = await h.token(OWNER);
    await createReq();
    const res = await h.call('/notifications/read-all', { tok: owner, org: ACME, method: 'POST' });
    expect(res.status).toBe(201);
    expect(await unread(owner)).toBe(0);
  });

  it('device token register and revoke', async () => {
    const eng = await h.token(ENGINEER);
    const reg = await h.call('/notifications/device-tokens', {
      tok: eng, org: ACME, method: 'POST', body: { platform: 'android', token: 'test-device-token-abcdef123456' },
    });
    expect([200, 201]).toContain(reg.status);
    const rev = await h.call('/notifications/device-tokens', {
      tok: eng, org: ACME, method: 'DELETE', body: { token: 'test-device-token-abcdef123456' },
    });
    expect(rev.status).toBe(200);
  });

  it('another tenant sees none of this org’s notifications [§15.17]', async () => {
    const reqId = await createReq();
    // GLOBEX owner reads their own GLOBEX feed — it never contains the ACME request.
    const res = await h.call('/notifications', { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Notif[] }).data.some((n) => n.payload.requestId === reqId)).toBe(false);
  });
});
