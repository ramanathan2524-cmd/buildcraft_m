/**
 * HTTP e2e for project-scoped client access (phase 7). Against a real database
 * through the restricted runtime role, exercising the RESTRICTIVE RLS policies
 * from 0039:
 *   • a Client (project_scoped) sees only the projects they are enrolled on, and
 *     the assets / handover packages under them — a project they are not a member
 *     of, and everything beneath it, is invisible (not 403 — simply not there);
 *   • project:members gates enrolment (engineer & client refused);
 *   • enrolling the client grants visibility; removing the enrolment revokes it.
 * The owner (not project-scoped) sees everything throughout.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const SEEDED_PROJECT = 'aaaa0003-0000-0000-0000-000000000001'; // client is already enrolled here

interface Project { id: string; name: string }
interface Asset { id: string }

d('HTTP e2e — project-scoped client access', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = async <T>(p: Promise<Response>): Promise<T> => ((await (await p).json()) as { data: T }).data;
  const projects = (tok: string) => json<Project[]>(h.call('/projects', { tok, org: ACME }));
  const assetsOn = (tok: string, pid: string) => json<Asset[]>(h.call(`/assets?projectId=${pid}`, { tok, org: ACME }));
  const handoverOn = (tok: string, pid: string) => json<{ id: string }[]>(h.call(`/handover?projectId=${pid}`, { tok, org: ACME }));

  // A fresh Acme project the client is NOT enrolled on, with data under it.
  let projectB = '';
  let assetB = '';

  it('sets up a second project with data, out of the client’s reach by default', async () => {
    const owner = await h.token(OWNER);
    projectB = (await json<Project>(h.call('/projects', { tok: owner, org: ACME, method: 'POST', body: { name: 'Acme Tower B' } }))).id;
    assetB = (await json<Asset>(h.call('/assets', { tok: owner, org: ACME, method: 'POST', body: { projectId: projectB, name: 'Tower B lift', category: 'elevator' } }))).id;
    await h.call('/handover', { tok: owner, org: ACME, method: 'POST', body: { projectId: projectB, title: 'Tower B handover' } });

    // Owner (not scoped) sees both projects and Tower B's asset.
    const ownerProjects = await projects(owner);
    expect(ownerProjects.some((p) => p.id === projectB)).toBe(true);
    expect(ownerProjects.some((p) => p.id === SEEDED_PROJECT)).toBe(true);
    expect((await assetsOn(owner, projectB)).some((a) => a.id === assetB)).toBe(true);
  });

  it('confines the client to their enrolled project', async () => {
    const client = await h.token(CLIENT);
    const seen = await projects(client);
    expect(seen.some((p) => p.id === SEEDED_PROJECT)).toBe(true); // enrolled
    expect(seen.some((p) => p.id === projectB)).toBe(false);      // not enrolled — invisible

    // Tower B's assets & handover are invisible to the client (restrictive RLS).
    expect(await assetsOn(client, projectB)).toHaveLength(0);
    expect(await handoverOn(client, projectB)).toHaveLength(0);
    // The project's member list isn't even reachable.
    expect((await h.call(`/projects/${projectB}/members`, { tok: client, org: ACME })).status).toBe(404);
  });

  it('project:members gates enrolment (client & engineer refused)', async () => {
    const body = { userId: CLIENT };
    expect((await h.call(`/projects/${projectB}/members`, { tok: await h.token(CLIENT), org: ACME, method: 'POST', body })).status).toBe(403);
    expect((await h.call(`/projects/${projectB}/members`, { tok: await h.token(ENGINEER), org: ACME, method: 'POST', body })).status).toBe(403);
  });

  it('enrolling the client grants visibility; removing it revokes visibility', async () => {
    const owner = await h.token(OWNER);
    const client = await h.token(CLIENT);

    const enrol = await h.call(`/projects/${projectB}/members`, { tok: owner, org: ACME, method: 'POST', body: { userId: CLIENT, projectRole: 'Client' } });
    expect([200, 201]).toContain(enrol.status);

    // Now the client can see Tower B and its data.
    expect((await projects(client)).some((p) => p.id === projectB)).toBe(true);
    expect((await assetsOn(client, projectB)).some((a) => a.id === assetB)).toBe(true);
    expect((await handoverOn(client, projectB)).length).toBeGreaterThanOrEqual(1);

    // Remove the enrolment → visibility is revoked again.
    const removed = await h.call(`/projects/${projectB}/members/${CLIENT}`, { tok: owner, org: ACME, method: 'DELETE' });
    expect(removed.status).toBe(200);
    expect((await projects(client)).some((p) => p.id === projectB)).toBe(false);
    expect(await assetsOn(client, projectB)).toHaveLength(0);
  });
});
