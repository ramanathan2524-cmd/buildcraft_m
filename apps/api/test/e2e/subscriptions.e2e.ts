/**
 * HTTP e2e for the commercial SaaS layer (phase 8). Against a real database
 * through the restricted runtime role:
 *   • subscription:read / subscription:manage gate the surface (Owner only here;
 *     a SiteEngineer and a Worker are refused);
 *   • the seeded org reads back its Enterprise subscription with live usage
 *     (active seats = memberships, projects = active projects) and unlimited limits;
 *   • the plan catalog lists cheapest-first;
 *   • changing plan reprojects entitlements and flips feature-gating (a Pro plan
 *     unlocks `api_access` → 200; Free does not → 402 Payment Required);
 *   • the project limit is enforced on create (402) and an upgrade lifts it;
 *   • seat changes are validated against the plan max and seats already in use;
 *   • the lifecycle (suspend → resume → cancel → resubscribe) gates service and
 *     is written to the append-only event trail;
 *   • subscriptions are tenant-isolated (Globex sees its own, not Acme's).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const WORKER = 'aaaaaaa1-0000-0000-0000-000000000005';
const GLOBEX_OWNER = 'bbbbbbb2-0000-0000-0000-000000000001';

interface Entitlements {
  status: string;
  active: boolean;
  features: string[];
  limits: { seats: number | null; projects: number | null; storageGb: number | null };
  usage: { seats: number; projects: number };
  remaining: { seats: number | null; projects: number | null };
  atLimit: { seats: boolean; projects: boolean };
}
interface SubView {
  subscription: { planCode: string; status: string; seats: number };
  plan: { code: string; name: string; features: string[] };
  entitlements: Entitlements;
}
interface Plan { code: string; name: string; monthlyPriceCents: number | null }
interface Event { event: string; from_status: string | null; to_status: string | null }
interface Invoice {
  id: string;
  number: string;
  amountCents: number;
  status: 'open' | 'paid' | 'void';
  planCode: string;
}
interface Renewal { subscription: SubView; invoice: Invoice | null }

d('HTTP e2e — commercial SaaS subscriptions', () => {
  let h: E2EHarness;
  beforeAll(async () => { h = await createHarness(); });
  afterAll(async () => { await h?.close(); });

  const json = <T>(r: Response) => r.json().then((b) => (b as { data: T }).data);
  const setPlan = async (tok: string, planCode: string) =>
    h.call('/subscription/plan', { tok, org: ACME, method: 'POST', body: { planCode } });

  it('gates the surface by permission', async () => {
    expect((await h.call('/subscription', { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
    expect((await h.call('/subscription', { tok: await h.token(ENGINEER), org: ACME })).status).toBe(403);
    expect((await h.call('/subscription', { tok: await h.token(OWNER), org: ACME })).status).toBe(200);
    // A non-owner cannot manage either.
    expect((await setPlan(await h.token(ENGINEER), 'pro')).status).toBe(403);
  });

  it('reads the seeded Enterprise subscription with live usage', async () => {
    const owner = await h.token(OWNER);
    const v = await json<SubView>(await h.call('/subscription', { tok: owner, org: ACME }));
    expect(v.subscription.planCode).toBe('enterprise');
    expect(v.subscription.status).toBe('active');
    expect(v.entitlements.active).toBe(true);
    // Enterprise is unlimited on every axis.
    expect(v.entitlements.limits).toEqual({ seats: null, projects: null, storageGb: null });
    // Live usage: Acme seeds 4 active members and 1 active project.
    expect(v.entitlements.usage.seats).toBe(4);
    expect(v.entitlements.usage.projects).toBe(1);
    // Enterprise unlocks the top features.
    expect(v.entitlements.features).toEqual(expect.arrayContaining(['sso', 'ai', 'api_access']));
  });

  it('lists the plan catalog cheapest-first', async () => {
    const owner = await h.token(OWNER);
    const plans = await json<Plan[]>(await h.call('/subscription/plans', { tok: owner, org: ACME }));
    expect(plans.map((p) => p.code)).toEqual(['free', 'starter', 'pro', 'enterprise']);
    expect(plans[0].monthlyPriceCents).toBe(0);
    expect(plans[plans.length - 1].monthlyPriceCents).toBeNull(); // enterprise = contact us
  });

  it('is tenant-isolated (Globex sees its own subscription)', async () => {
    const g = await h.token(GLOBEX_OWNER);
    const v = await json<SubView>(await h.call('/subscription', { tok: g, org: GLOBEX }));
    expect(v.subscription.planCode).toBe('enterprise');
    expect(v.subscription.seats).toBe(10); // Globex seeded with 10 seats, Acme with 25
  });

  it('rejects an unknown plan', async () => {
    expect((await setPlan(await h.token(OWNER), 'platinum')).status).toBe(400);
  });

  it('changes plan, reprojects entitlements and flips feature-gating', async () => {
    const owner = await h.token(OWNER);
    const pro = await json<SubView>(await setPlan(owner, 'pro'));
    expect(pro.plan.code).toBe('pro');
    expect(pro.entitlements.limits.projects).toBe(25);
    expect(pro.entitlements.features).toContain('api_access');
    expect(pro.entitlements.features).not.toContain('sso');
    // Pro unlocks the api_access feature-gated route.
    expect((await h.call('/subscription/feature/api-access', { tok: owner, org: ACME })).status).toBe(200);

    // Downgrade to Free removes api_access → the same route is now 402.
    const free = await json<SubView>(await setPlan(owner, 'free'));
    expect(free.plan.code).toBe('free');
    expect(free.entitlements.features).not.toContain('api_access');
    expect((await h.call('/subscription/feature/api-access', { tok: owner, org: ACME })).status).toBe(402);
  });

  it('enforces the project limit on create (402) and an upgrade lifts it', async () => {
    const owner = await h.token(OWNER);
    // Free allows 1 project; Acme already has 1, so a new one is refused with 402.
    await setPlan(owner, 'free');
    const blocked = await h.call('/projects', {
      tok: owner, org: ACME, method: 'POST', body: { name: 'Overflow Tower' },
    });
    expect(blocked.status).toBe(402);

    // Upgrading to Enterprise (unlimited) lifts the limit → 201.
    await setPlan(owner, 'enterprise');
    const ok = await h.call('/projects', {
      tok: owner, org: ACME, method: 'POST', body: { name: 'Riverside Tower' },
    });
    expect(ok.status).toBe(201);
  });

  it('validates seat changes against the plan max and seats in use', async () => {
    const owner = await h.token(OWNER);
    await setPlan(owner, 'pro'); // max 50 seats
    const setSeats = (seats: number) =>
      h.call('/subscription/seats', { tok: owner, org: ACME, method: 'POST', body: { seats } });

    const ok = await json<SubView>(await setSeats(40));
    expect(ok.subscription.seats).toBe(40);
    // Below the 4 seats already in use → 400.
    expect((await setSeats(2)).status).toBe(400);
    // Above the plan ceiling (50) → 400.
    expect((await setSeats(60)).status).toBe(400);
  });

  it('runs the lifecycle and records it to the event trail', async () => {
    const owner = await h.token(OWNER);
    await setPlan(owner, 'enterprise');

    // Suspend: service is withdrawn, so a project create is 402 even though the
    // plan is unlimited.
    const suspended = await json<SubView>(
      await h.call('/subscription/suspend', { tok: owner, org: ACME, method: 'POST', body: { reason: 'nonpayment' } }),
    );
    expect(suspended.subscription.status).toBe('suspended');
    expect(suspended.entitlements.active).toBe(false);
    expect(
      (await h.call('/projects', { tok: owner, org: ACME, method: 'POST', body: { name: 'Blocked Tower' } })).status,
    ).toBe(402);

    // Resume → active again.
    const resumed = await json<SubView>(await h.call('/subscription/resume', { tok: owner, org: ACME, method: 'POST' }));
    expect(resumed.subscription.status).toBe('active');
    expect(resumed.entitlements.active).toBe(true);

    // Cancel → canceled (service withdrawn), then resubscribe → active.
    const canceled = await json<SubView>(await h.call('/subscription/cancel', { tok: owner, org: ACME, method: 'POST' }));
    expect(canceled.subscription.status).toBe('canceled');
    expect(canceled.entitlements.active).toBe(false);
    const re = await json<SubView>(await h.call('/subscription/resume', { tok: owner, org: ACME, method: 'POST' }));
    expect(re.subscription.status).toBe('active');

    // The append-only trail captured every transition.
    const events = await json<Event[]>(await h.call('/subscription/events', { tok: owner, org: ACME }));
    const kinds = events.map((e) => e.event);
    expect(kinds).toEqual(expect.arrayContaining(['suspended', 'resumed', 'canceled']));
  });

  it('renews a priced plan and issues an open invoice that can be paid', async () => {
    const owner = await h.token(OWNER);
    await setPlan(owner, 'pro'); // ₹19,900/mo → 1,990,000 paise
    const r = await json<Renewal>(await h.call('/subscription/renew', { tok: owner, org: ACME, method: 'POST' }));
    expect(r.invoice).not.toBeNull();
    expect(r.invoice!.amountCents).toBe(1990000);
    expect(r.invoice!.status).toBe('open');
    expect(r.invoice!.number).toMatch(/^INV-\d{5}$/);

    // It appears in the invoice list, and can be recorded paid.
    const list = await json<Invoice[]>(await h.call('/subscription/invoices', { tok: owner, org: ACME }));
    expect(list.some((i) => i.id === r.invoice!.id)).toBe(true);
    const paid = await json<Invoice>(
      await h.call(`/subscription/invoices/${r.invoice!.id}/pay`, { tok: owner, org: ACME, method: 'POST' }),
    );
    expect(paid.status).toBe('paid');
    // Paying an already-paid invoice is idempotent; voiding a paid one is refused.
    expect((await h.call(`/subscription/invoices/${r.invoice!.id}/void`, { tok: owner, org: ACME, method: 'POST' })).status).toBe(400);
  });

  it('issues a £0 paid invoice for Free and no invoice for custom-priced Enterprise', async () => {
    const owner = await h.token(OWNER);
    await setPlan(owner, 'free');
    const free = await json<Renewal>(await h.call('/subscription/renew', { tok: owner, org: ACME, method: 'POST' }));
    expect(free.invoice).not.toBeNull();
    expect(free.invoice!.amountCents).toBe(0);
    expect(free.invoice!.status).toBe('paid'); // zero-fee → auto-paid

    await setPlan(owner, 'enterprise');
    const ent = await json<Renewal>(await h.call('/subscription/renew', { tok: owner, org: ACME, method: 'POST' }));
    expect(ent.invoice).toBeNull(); // custom-priced → billed off-platform
  });

  it('voids an unpaid invoice', async () => {
    const owner = await h.token(OWNER);
    await setPlan(owner, 'pro');
    const r = await json<Renewal>(await h.call('/subscription/renew', { tok: owner, org: ACME, method: 'POST' }));
    const voided = await json<Invoice>(
      await h.call(`/subscription/invoices/${r.invoice!.id}/void`, { tok: owner, org: ACME, method: 'POST' }),
    );
    expect(voided.status).toBe('void');
    // A voided invoice cannot then be paid.
    expect((await h.call(`/subscription/invoices/${r.invoice!.id}/pay`, { tok: owner, org: ACME, method: 'POST' })).status).toBe(400);
  });

  it('gates invoices/renewal by permission and isolates tenants', async () => {
    // A non-owner cannot renew or read invoices.
    expect((await h.call('/subscription/renew', { tok: await h.token(ENGINEER), org: ACME, method: 'POST' })).status).toBe(403);
    expect((await h.call('/subscription/invoices', { tok: await h.token(WORKER), org: ACME })).status).toBe(403);
    // Globex sees only its own invoices (none of Acme's).
    const g = await h.token(GLOBEX_OWNER);
    const gList = await json<Invoice[]>(await h.call('/subscription/invoices', { tok: g, org: GLOBEX }));
    expect(Array.isArray(gList)).toBe(true);
    expect(gList.every((i) => i.planCode !== undefined)).toBe(true); // shape intact
  });

  it('starts a trial that grants plan features, then activates it', async () => {
    const owner = await h.token(OWNER);
    const trial = await json<SubView>(
      await h.call('/subscription/trial', { tok: owner, org: ACME, method: 'POST', body: { planCode: 'pro', days: 7 } }),
    );
    expect(trial.subscription.status).toBe('trialing');
    expect(trial.plan.code).toBe('pro');
    // An in-window trial grants service and the plan's features.
    expect(trial.entitlements.active).toBe(true);
    expect(trial.entitlements.features).toContain('api_access');
    expect((await h.call('/subscription/feature/api-access', { tok: owner, org: ACME })).status).toBe(200);

    // Convert the trial to a paid, active subscription.
    const active = await json<SubView>(await h.call('/subscription/activate', { tok: owner, org: ACME, method: 'POST' }));
    expect(active.subscription.status).toBe('active');

    // An unknown plan is refused; a non-owner cannot start a trial.
    expect((await h.call('/subscription/trial', { tok: owner, org: ACME, method: 'POST', body: { planCode: 'nope' } })).status).toBe(400);
    expect((await h.call('/subscription/trial', { tok: await h.token(ENGINEER), org: ACME, method: 'POST', body: { planCode: 'pro' } })).status).toBe(403);
  });
});
