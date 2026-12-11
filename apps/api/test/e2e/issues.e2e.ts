/**
 * HTTP e2e for issues/snags: create (membership + media/assignee validation +
 * idempotency), lifecycle state machine (open→in_progress→resolved→verified→
 * closed) with corrective-action and issue:verify gating, optimistic concurrency,
 * permission scoping, and cross-tenant isolation.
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
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Issue {
  id: string;
  status: string;
  severity: string;
  version: number;
  resolved_by: string | null;
  verified_by: string | null;
}

d('HTTP e2e — issues / snags', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  async function create(tok: string, body: object, idem?: string) {
    return h.call('/issues', {
      tok, org: ACME, method: 'POST', body,
      headers: idem ? { 'idempotency-key': idem } : undefined,
    });
  }
  async function patch(tok: string, id: string, body: object, version: number) {
    return h.call(`/issues/${id}`, {
      tok, org: ACME, method: 'PATCH', body, headers: { 'if-match': String(version) },
    });
  }

  it('engineer raises an issue (member); client without issue:read is blocked', async () => {
    const res = await create(await h.token(ENGINEER), {
      projectId: PROJECT, title: 'Cracked plaster — Block A', severity: 'high',
    });
    expect([200, 201]).toContain(res.status);
    expect(((await res.json()) as { data: Issue }).data.status).toBe('open');

    const client = await h.call(`/issues?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME });
    expect(client.status).toBe(403);
  });

  it('rejects a non-existent mediaAssetId (400) and a non-member assignee (400)', async () => {
    const badMedia = await create(await h.token(ENGINEER), {
      projectId: PROJECT, title: 'With bad media', mediaAssetId: randomUUID(),
    });
    expect(badMedia.status).toBe(400);

    const badAssignee = await create(await h.token(ENGINEER), {
      projectId: PROJECT, title: 'Bad assignee', assigneeId: OWNER, // owner not a project_member
    });
    expect(badAssignee.status).toBe(400);
  });

  it('create is idempotent per Idempotency-Key', async () => {
    const key = randomUUID();
    const tok = await h.token(ENGINEER);
    const a = ((await (await create(tok, { projectId: PROJECT, title: 'Retry snag' }, key)).json()) as { data: Issue }).data;
    const b = ((await (await create(tok, { projectId: PROJECT, title: 'Retry snag' }, key)).json()) as { data: Issue }).data;
    expect(a.id).toBe(b.id);
  });

  it('full lifecycle with corrective-action + verify gating', async () => {
    const eng = await h.token(ENGINEER);
    const owner = await h.token(OWNER);
    let issue = ((await (await create(eng, { projectId: PROJECT, title: 'Lifecycle snag' })).json()) as { data: Issue }).data;

    // open -> in_progress
    const ip = await patch(eng, issue.id, { status: 'in_progress' }, issue.version);
    expect(ip.status).toBe(200);
    issue = ((await ip.json()) as { data: Issue }).data;

    // -> resolved without corrective action is rejected
    const noCorrective = await patch(eng, issue.id, { status: 'resolved' }, issue.version);
    expect(noCorrective.status).toBe(400);

    // -> resolved with corrective action
    const resolved = await patch(eng, issue.id, { status: 'resolved', correctiveAction: 'Re-plastered and cured' }, issue.version);
    expect(resolved.status).toBe(200);
    issue = ((await resolved.json()) as { data: Issue }).data;
    expect(issue.status).toBe('resolved');
    expect(issue.resolved_by).toBe(ENGINEER);

    // engineer cannot verify (no issue:verify)
    const engVerify = await patch(eng, issue.id, { status: 'verified' }, issue.version);
    expect(engVerify.status).toBe(403);

    // owner verifies
    const verified = await patch(owner, issue.id, { status: 'verified' }, issue.version);
    expect(verified.status).toBe(200);
    issue = ((await verified.json()) as { data: Issue }).data;
    expect(issue.status).toBe('verified');
    expect(issue.verified_by).toBe(OWNER);

    // owner closes
    const closed = await patch(owner, issue.id, { status: 'closed' }, issue.version);
    expect(closed.status).toBe(200);
    expect(((await closed.json()) as { data: Issue }).data.status).toBe('closed');
  });

  it('rejects an invalid transition (open → verified) → 400', async () => {
    const eng = await h.token(ENGINEER);
    const issue = ((await (await create(eng, { projectId: PROJECT, title: 'Jump' })).json()) as { data: Issue }).data;
    const res = await patch(await h.token(OWNER), issue.id, { status: 'verified' }, issue.version);
    expect(res.status).toBe(400);
  });

  it('optimistic concurrency: stale If-Match → 409', async () => {
    const eng = await h.token(ENGINEER);
    const issue = ((await (await create(eng, { projectId: PROJECT, title: 'Concurrent' })).json()) as { data: Issue }).data;
    const ok = await patch(eng, issue.id, { status: 'in_progress' }, issue.version);
    expect(ok.status).toBe(200);
    const stale = await patch(eng, issue.id, { severity: 'critical' }, issue.version); // stale version
    expect(stale.status).toBe(409);
  });

  it('analytics reports the status/severity mix, serious queue and aging', async () => {
    const eng = await h.token(ENGINEER);
    // Seed an open high-severity snag so the serious queue is non-empty.
    await create(eng, { projectId: PROJECT, title: 'Open serious snag', severity: 'high' });

    interface Analytics {
      total: number; open: number; pendingClosure: number; closed: number; openSerious: number;
      byStatus: { open: number; in_progress: number; resolved: number; verified: number; closed: number };
      bySeverity: { low: number; medium: number; high: number; critical: number };
      aging: { within7: number; within30: number; over30: number; oldestDays: number | null; avgDays: number | null };
      closureRate: number | null;
    }
    const res = await h.call(`/issues/analytics?projectId=${PROJECT}`, { tok: eng, org: ACME });
    expect(res.status).toBe(200);
    const a = ((await res.json()) as { data: Analytics }).data;
    expect(a.total).toBeGreaterThanOrEqual(1);
    expect(a.open).toBeGreaterThanOrEqual(1);
    expect(a.openSerious).toBeGreaterThanOrEqual(1);
    expect(a.bySeverity.high).toBeGreaterThanOrEqual(1);
    // a freshly-created open issue ages into the within7 bucket
    expect(a.aging.within7).toBeGreaterThanOrEqual(1);
    expect(a.closureRate === null || (a.closureRate >= 0 && a.closureRate <= 100)).toBe(true);

    // issue:read gates it — a client (no issue:read) is refused.
    expect((await h.call(`/issues/analytics?projectId=${PROJECT}`, { tok: await h.token(CLIENT), org: ACME })).status).toBe(403);
  });

  it('another tenant cannot see this org’s issues [§15.17]', async () => {
    const res = await h.call(`/issues?projectId=${PROJECT}`, { tok: await h.token(GLOBEX_OWNER), org: GLOBEX });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: Issue[] }).data).toHaveLength(0);
  });
});
