/**
 * HTTP e2e for project-scoped client access to the field modules (phase 7, 0041).
 * Against a real database through the restricted runtime role:
 *   • a Client now holds read on daily reports / RFIs (seed) — so these are 200,
 *     not 403 — but the RESTRICTIVE policies confine the rows to their enrolled
 *     projects: records under a project they are NOT a member of are invisible;
 *   • enrolling the client onto that project reveals its reports & RFIs.
 * The owner (not project-scoped) sees everything throughout.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const SEEDED_PROJECT = 'aaaa0003-0000-0000-0000-000000000001'; // client already enrolled

interface Row { id: string }

d('HTTP e2e — client access to field modules', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await createHarness();
    // Enrol the Owner on the seeded project (the seed leaves them off it as a
    // non-member control); the owner authors the field data this test reads.
    await h.call(`/projects/${SEEDED_PROJECT}/members`, {
      tok: await h.token(OWNER), org: ACME, method: 'POST',
      body: { userId: OWNER, projectRole: 'OrganizationOwner' },
    });
  });
  afterAll(async () => { await h?.close(); });

  // Returns [httpStatus, rows] for a project's daily reports / RFIs.
  const reports = async (tok: string, pid: string): Promise<[number, Row[]]> => {
    const res = await h.call(`/daily-reports?projectId=${pid}`, { tok, org: ACME });
    return [res.status, res.ok ? ((await res.json()) as { data: Row[] }).data : []];
  };
  const rfis = async (tok: string, pid: string): Promise<[number, Row[]]> => {
    const res = await h.call(`/rfis?projectId=${pid}`, { tok, org: ACME });
    return [res.status, res.ok ? ((await res.json()) as { data: Row[] }).data : []];
  };

  let projectB = '';

  it('sets up a second project with field data, out of the client’s reach', async () => {
    const owner = await h.token(OWNER);
    projectB = (((await h.call('/projects', { tok: owner, org: ACME, method: 'POST', body: { name: 'Field Scope Tower' } }).then((r) => r.json())) as { data: Row }).data).id;
    await h.call('/daily-reports/generate', { tok: owner, org: ACME, method: 'POST', body: { projectId: projectB, reportDate: '2026-03-01' } });
    await h.call('/rfis', { tok: owner, org: ACME, method: 'POST', body: { projectId: projectB, subject: 'Tower RFI', question: 'Clarify slab level?' } });
    await h.call('/daily-reports/generate', { tok: owner, org: ACME, method: 'POST', body: { projectId: SEEDED_PROJECT, reportDate: '2026-03-02' } });
    await h.call('/rfis', { tok: owner, org: ACME, method: 'POST', body: { projectId: SEEDED_PROJECT, subject: 'Seeded RFI', question: 'Paint spec?' } });
  });

  it('lets the client read field data for their project but confines them from others', async () => {
    const client = await h.token(CLIENT);

    // Permission granted → 200 (not 403), and the enrolled project's data is visible.
    const [sr, seededReports] = await reports(client, SEEDED_PROJECT);
    expect(sr).toBe(200);
    expect(seededReports.length).toBeGreaterThanOrEqual(1);
    const [sq, seededRfis] = await rfis(client, SEEDED_PROJECT);
    expect(sq).toBe(200);
    expect(seededRfis.length).toBeGreaterThanOrEqual(1);

    // The other project's data is invisible — 200 but empty (restrictive RLS), not 403.
    const [tr, towerReports] = await reports(client, projectB);
    expect(tr).toBe(200);
    expect(towerReports).toHaveLength(0);
    const [tq, towerRfis] = await rfis(client, projectB);
    expect(tq).toBe(200);
    expect(towerRfis).toHaveLength(0);
  });

  it('enrolling the client onto the project reveals its field data', async () => {
    const owner = await h.token(OWNER);
    const client = await h.token(CLIENT);
    await h.call(`/projects/${projectB}/members`, { tok: owner, org: ACME, method: 'POST', body: { userId: CLIENT, projectRole: 'Client' } });

    expect((await reports(client, projectB))[1].length).toBeGreaterThanOrEqual(1);
    expect((await rfis(client, projectB))[1].length).toBeGreaterThanOrEqual(1);
    // Owner (not scoped) saw Tower's data all along.
    expect((await reports(owner, projectB))[1].length).toBeGreaterThanOrEqual(1);
  });
});
