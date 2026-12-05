/**
 * HTTP e2e for outbound webhooks (phase 7). Against a real database through the
 * restricted runtime role, with a throwaway local HTTP server standing in for
 * the subscriber:
 *   • webhook:manage gates management, webhook:deliver gates the dispatch cycle
 *     (engineer & client refused);
 *   • the signing secret is returned once on create and never again (list shows
 *     only a hint);
 *   • a dispatch fans a matching audit event out and POSTs it once, with a valid
 *     HMAC-SHA256 signature over the exact body and the resource in the payload;
 *   • delivery is idempotent — a second dispatch re-delivers nothing;
 *   • If-Match guards updates and a non-http URL is rejected.
 *
 * WEBHOOKS_ALLOW_PRIVATE lets the SSRF guard target 127.0.0.1 in tests only.
 */
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type E2EHarness } from './harness';

process.env.WEBHOOKS_ALLOW_PRIVATE = 'true';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const ACME = '11111111-1111-1111-1111-111111111111';
const OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';
const CLIENT = 'aaaaaaa1-0000-0000-0000-000000000003';
const PROJECT = 'aaaa0003-0000-0000-0000-000000000001';

interface Received {
  headers: http.IncomingHttpHeaders;
  body: string;
}

d('HTTP e2e — outbound webhooks', () => {
  let h: E2EHarness;
  let receiver: http.Server;
  let port = 0;
  const received: Received[] = [];

  beforeAll(async () => {
    receiver = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c as Buffer));
      req.on('end', () => {
        received.push({ headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
        res.writeHead(200);
        res.end('ok');
      });
    });
    await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve));
    port = (receiver.address() as import('node:net').AddressInfo).port;
    h = await createHarness();
  });

  afterAll(async () => {
    await h?.close();
    await new Promise<void>((resolve) => receiver?.close(() => resolve()));
  });

  const target = () => `http://127.0.0.1:${port}/hook`;
  const assetEvents = () => received.filter((r) => JSON.parse(r.body).event === 'asset.create');

  it('gates management and dispatch by permission', async () => {
    expect((await h.call('/webhooks', { tok: await h.token(ENGINEER), org: ACME })).status).toBe(403);
    expect((await h.call('/webhooks/dispatch', { tok: await h.token(CLIENT), org: ACME, method: 'POST' })).status).toBe(403);
  });

  it('delivers a matching, signed event once and never leaks the secret', async () => {
    const owner = await h.token(OWNER);

    const created = (
      (await h
        .call('/webhooks', { tok: owner, org: ACME, method: 'POST', body: { url: target(), eventTypes: ['asset.create'] } })
        .then((r) => r.json())) as { data: { id: string; secret: string } }
    ).data;
    expect(created.secret).toMatch(/^whsec_[0-9a-f]{64}$/);
    const secret = created.secret;

    // The list projection exposes a hint, never the secret itself.
    const list = (
      (await h.call('/webhooks', { tok: owner, org: ACME }).then((r) => r.json())) as {
        data: { secret?: string; secret_hint: string }[];
      }
    ).data;
    expect(list.every((e) => e.secret === undefined)).toBe(true);
    expect(list.some((e) => e.secret_hint.startsWith('whsec_'))).toBe(true);

    // Produce an audited event strictly after the endpoint's cursor.
    const asset = (
      (await h
        .call('/assets', { tok: owner, org: ACME, method: 'POST', body: { projectId: PROJECT, name: 'Webhook asset', category: 'hvac' } })
        .then((r) => r.json())) as { data: { id: string } }
    ).data;

    received.length = 0;
    const disp = (
      (await h.call('/webhooks/dispatch', { tok: owner, org: ACME, method: 'POST' }).then((r) => r.json())) as {
        data: { fannedOut: number; succeeded: number };
      }
    ).data;
    expect(disp.fannedOut).toBeGreaterThanOrEqual(1);
    expect(disp.succeeded).toBeGreaterThanOrEqual(1);

    // Allow the receiver's microtask to settle (dispatch already awaited the POST).
    const hits = assetEvents();
    expect(hits).toHaveLength(1);
    const expectedSig = 'sha256=' + createHmac('sha256', secret).update(hits[0].body, 'utf8').digest('hex');
    expect(hits[0].headers['x-buildcraft-signature']).toBe(expectedSig);
    expect(hits[0].headers['x-buildcraft-event']).toBe('asset.create');
    const payload = JSON.parse(hits[0].body);
    expect(payload.resource).toEqual({ type: 'asset', id: asset.id });

    // Idempotent: nothing new is delivered for that event on a second cycle.
    received.length = 0;
    await h.call('/webhooks/dispatch', { tok: owner, org: ACME, method: 'POST' });
    expect(assetEvents()).toHaveLength(0);
  });

  it('pings an endpoint with a signed synthetic event', async () => {
    const owner = await h.token(OWNER);
    const created = (
      (await h
        .call('/webhooks', { tok: owner, org: ACME, method: 'POST', body: { url: target(), eventTypes: ['asset.create'] } })
        .then((r) => r.json())) as { data: { id: string; secret: string } }
    ).data;

    received.length = 0;
    const out = (
      (await h.call(`/webhooks/${created.id}/ping`, { tok: owner, org: ACME, method: 'POST' }).then((r) => r.json())) as {
        data: { ok: boolean; statusCode: number; event: string };
      }
    ).data;
    expect(out).toMatchObject({ ok: true, statusCode: 200, event: 'webhook.ping' });

    const pings = received.filter((r) => JSON.parse(r.body).event === 'webhook.ping');
    expect(pings).toHaveLength(1);
    const expectedSig = 'sha256=' + createHmac('sha256', created.secret).update(pings[0].body, 'utf8').digest('hex');
    expect(pings[0].headers['x-buildcraft-signature']).toBe(expectedSig);

    // A ping does not create a delivery row.
    const detail = (
      (await h.call(`/webhooks/${created.id}`, { tok: owner, org: ACME }).then((r) => r.json())) as {
        data: { deliveries: unknown[] };
      }
    ).data;
    expect(detail.deliveries).toHaveLength(0);
  });

  it('requeues a settled delivery for redelivery', async () => {
    const owner = await h.token(OWNER);

    const ep = (
      (await h
        .call('/webhooks', { tok: owner, org: ACME, method: 'POST', body: { url: target(), eventTypes: ['asset.create'] } })
        .then((r) => r.json())) as { data: { id: string } }
    ).data;

    // Produce an event after this endpoint's cursor and deliver it.
    await h.call('/assets', { tok: owner, org: ACME, method: 'POST', body: { projectId: PROJECT, name: 'Redeliver asset', category: 'hvac' } });
    await h.call('/webhooks/dispatch', { tok: owner, org: ACME, method: 'POST' });

    const detail = (
      (await h.call(`/webhooks/${ep.id}`, { tok: owner, org: ACME }).then((r) => r.json())) as {
        data: { deliveries: { id: string; status: string }[] };
      }
    ).data;
    const del = detail.deliveries[0];
    expect(del.status).toBe('success');

    // Requeue it: back to pending, attempts reset, due now.
    const requeued = (
      (await h.call(`/webhooks/${ep.id}/deliveries/${del.id}/redeliver`, { tok: owner, org: ACME, method: 'POST' }).then((r) => r.json())) as {
        data: { status: string; attempts: number };
      }
    ).data;
    expect(requeued.status).toBe('pending');
    expect(requeued.attempts).toBe(0);

    // The next dispatch re-sends it to the receiver.
    received.length = 0;
    await h.call('/webhooks/dispatch', { tok: owner, org: ACME, method: 'POST' });
    expect(assetEvents().length).toBeGreaterThanOrEqual(1);

    // An unknown delivery id is a 404.
    expect((await h.call(`/webhooks/${ep.id}/deliveries/00000000-0000-0000-0000-000000000000/redeliver`, {
      tok: owner, org: ACME, method: 'POST',
    })).status).toBe(404);
  });

  it('filters the delivery log by status', async () => {
    const owner = await h.token(OWNER);

    const ep = (
      (await h
        .call('/webhooks', { tok: owner, org: ACME, method: 'POST', body: { url: target(), eventTypes: ['asset.create'] } })
        .then((r) => r.json())) as { data: { id: string } }
    ).data;

    await h.call('/assets', { tok: owner, org: ACME, method: 'POST', body: { projectId: PROJECT, name: 'Filter asset', category: 'hvac' } });
    await h.call('/webhooks/dispatch', { tok: owner, org: ACME, method: 'POST' });

    const byStatus = async (status?: string) =>
      (
        (await h.call(`/webhooks/${ep.id}${status ? `?status=${status}` : ''}`, { tok: owner, org: ACME }).then((r) => r.json())) as {
          data: { deliveries: { status: string }[] };
        }
      ).data.deliveries;

    // The delivery settled success; the success filter shows it, pending shows none.
    const success = await byStatus('success');
    expect(success.length).toBeGreaterThanOrEqual(1);
    expect(success.every((d) => d.status === 'success')).toBe(true);
    expect(await byStatus('pending')).toHaveLength(0);

    // An unknown status is a 400.
    expect((await h.call(`/webhooks/${ep.id}?status=bogus`, { tok: owner, org: ACME })).status).toBe(400);
  });

  it('enforces If-Match on update and rejects a non-http URL', async () => {
    const owner = await h.token(OWNER);
    const ep = (
      (await h.call('/webhooks', { tok: owner, org: ACME, method: 'POST', body: { url: target() } }).then((r) => r.json())) as {
        data: { id: string; version: number };
      }
    ).data;

    const stale = await h.call(`/webhooks/${ep.id}`, {
      tok: owner, org: ACME, method: 'PATCH', headers: { 'if-match': '999' }, body: { description: 'x' },
    });
    expect(stale.status).toBe(409);

    const bad = await h.call('/webhooks', { tok: owner, org: ACME, method: 'POST', body: { url: 'ftp://nope/x' } });
    expect(bad.status).toBe(400);
  });
});
