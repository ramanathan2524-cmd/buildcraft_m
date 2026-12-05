import { describe, it, expect } from 'vitest';
import { DbService } from '../../../db/db.service';
import { WebhooksService, type SendOutcome } from '../webhooks.service';

const CTX = { orgId: 'org1', userId: 'u1' };

interface DeliveryUpdate {
  id: string;
  status: string;
  attempts: number;
  code: number | null;
  error?: string | null;
  backoff?: number;
}
interface EndpointUpdate {
  id: string;
  reset?: boolean;
  incFail?: boolean;
}
interface Insert {
  endpointId: string;
  auditId: string;
  eventType: string;
}

interface FakeOpts {
  endpoints?: Record<string, unknown>[];
  byId?: Record<string, unknown>[];
  events?: Record<string, unknown>[];
  claim?: Record<string, unknown>[];
  inserts?: Insert[];
  deliveryUpdates?: DeliveryUpdate[];
  endpointUpdates?: EndpointUpdate[];
}

/** A fake pg client that answers the service's queries by SQL substring. */
function fakeDb(opts: FakeOpts): DbService {
  const seen = new Set<string>();
  const client = {
    query: async (sql: string, params: unknown[] = []) => {
      if (sql.includes('from webhook_endpoints where enabled')) return { rows: opts.endpoints ?? [] };
      if (sql.includes('from webhook_endpoints where id =')) return { rows: opts.byId ?? [] };
      if (sql.includes('from audit_log')) return { rows: opts.events ?? [] };
      if (sql.includes('insert into webhook_deliveries')) {
        const key = `${params[0]}:${params[1]}`;
        if (seen.has(key)) return { rowCount: 0, rows: [] };
        seen.add(key);
        opts.inserts?.push({ endpointId: params[0] as string, auditId: params[1] as string, eventType: params[2] as string });
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('set cursor_ts')) return { rows: [] };
      if (sql.includes('with due as')) return { rows: opts.claim ?? [] };
      if (sql.includes("status='success'")) {
        opts.deliveryUpdates?.push({ id: params[0] as string, status: 'success', attempts: params[1] as number, code: params[2] as number });
        return { rows: [] };
      }
      if (sql.includes("status='exhausted'")) {
        opts.deliveryUpdates?.push({ id: params[0] as string, status: 'exhausted', attempts: params[1] as number, code: params[2] as number | null, error: params[3] as string });
        return { rows: [] };
      }
      if (sql.includes("status='failed'")) {
        opts.deliveryUpdates?.push({ id: params[0] as string, status: 'failed', attempts: params[1] as number, code: params[2] as number | null, error: params[3] as string, backoff: params[4] as number });
        return { rows: [] };
      }
      if (sql.includes('consecutive_failures=0')) {
        opts.endpointUpdates?.push({ id: params[0] as string, reset: true });
        return { rows: [] };
      }
      if (sql.includes('consecutive_failures = consecutive_failures + 1')) {
        opts.endpointUpdates?.push({ id: params[0] as string, incFail: true });
        return { rows: [] };
      }
      return { rows: [] };
    },
  };
  return { withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client) } as unknown as DbService;
}

const okSender = (): SendOutcome => ({ ok: true, statusCode: 200, error: null });
const failSender = (code: number | null): SendOutcome => ({ ok: false, statusCode: code, error: `HTTP ${code}` });

describe('WebhooksService.dispatch — fan-out', () => {
  it('creates one delivery per matching (endpoint, event), honouring the filter', async () => {
    const inserts: Insert[] = [];
    const db = fakeDb({
      endpoints: [
        { id: 'e1', event_types: [], cursor_ts: 't0', cursor_id: null }, // all events
        { id: 'e2', event_types: ['asset.created'], cursor_ts: 't0', cursor_id: null }, // filtered
      ],
      events: [
        { id: 'a1', action: 'asset.created', resource_type: 'asset', resource_id: 'r1', actor_id: 'u1', created_at: 't1' },
        { id: 'a2', action: 'task.updated', resource_type: 'task', resource_id: 'r2', actor_id: 'u1', created_at: 't2' },
      ],
      claim: [],
      inserts,
    });
    const svc = new WebhooksService(db);
    const out = await svc.dispatch(CTX);

    expect(out.fannedOut).toBe(3); // e1: a1+a2, e2: a1
    expect(inserts.filter((i) => i.endpointId === 'e1')).toHaveLength(2);
    const e2 = inserts.filter((i) => i.endpointId === 'e2');
    expect(e2).toHaveLength(1);
    expect(e2[0].eventType).toBe('asset.created');
  });
});

describe('WebhooksService.ping', () => {
  it('signs and sends a synthetic webhook.ping without persisting a delivery', async () => {
    const inserts: Insert[] = [];
    const deliveryUpdates: DeliveryUpdate[] = [];
    const db = fakeDb({ byId: [{ id: 'e1', url: 'https://hooks.example.com/in', secret: 'whsec_test' }], inserts, deliveryUpdates });
    const svc = new WebhooksService(db);
    let sent: { url: string; body: string; headers: Record<string, string> } | null = null;
    svc.sender = async (url, body, headers) => { sent = { url, body, headers }; return okSender(); };

    const out = await svc.ping(CTX, 'e1');

    expect(out).toMatchObject({ ok: true, statusCode: 200, event: 'webhook.ping' });
    expect(sent!.url).toBe('https://hooks.example.com/in');
    expect(sent!.headers['x-buildcraft-event']).toBe('webhook.ping');
    expect(sent!.headers['x-buildcraft-signature']).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(JSON.parse(sent!.body).event).toBe('webhook.ping');
    // A ping neither creates a delivery nor records a delivery outcome.
    expect(inserts).toHaveLength(0);
    expect(deliveryUpdates).toHaveLength(0);
  });

  it('is a 404 when the endpoint does not exist', async () => {
    const svc = new WebhooksService(fakeDb({ byId: [] }));
    await expect(svc.ping(CTX, 'nope')).rejects.toThrow();
  });
});

describe('WebhooksService.dispatch — delivery state machine', () => {
  const claimOne = (attempts: number) => [
    { id: 'd1', endpoint_id: 'e1', event_type: 'asset.created', payload: { id: 'a1' }, attempts, max_attempts: 6, url: 'https://hooks.example.com/in', secret: 'whsec_test' },
  ];

  it('records success, signs the body, and resets endpoint failures', async () => {
    const deliveryUpdates: DeliveryUpdate[] = [];
    const endpointUpdates: EndpointUpdate[] = [];
    const db = fakeDb({ endpoints: [], claim: claimOne(0), deliveryUpdates, endpointUpdates });
    const svc = new WebhooksService(db);
    let sentHeaders: Record<string, string> | null = null;
    svc.sender = async (_url, _body, headers) => {
      sentHeaders = headers;
      return okSender();
    };

    const out = await svc.dispatch(CTX);

    expect(out).toMatchObject({ attempted: 1, succeeded: 1, failed: 0, exhausted: 0 });
    expect(deliveryUpdates).toEqual([{ id: 'd1', status: 'success', attempts: 1, code: 200 }]);
    expect(endpointUpdates).toEqual([{ id: 'e1', reset: true }]);
    expect(sentHeaders!['x-buildcraft-signature']).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(sentHeaders!['x-buildcraft-event']).toBe('asset.created');
  });

  it('schedules a backoff retry on a transient failure', async () => {
    const deliveryUpdates: DeliveryUpdate[] = [];
    const db = fakeDb({ endpoints: [], claim: claimOne(1), deliveryUpdates });
    const svc = new WebhooksService(db);
    svc.sender = async () => failSender(503);

    const out = await svc.dispatch(CTX);

    expect(out).toMatchObject({ attempted: 1, succeeded: 0, failed: 1, exhausted: 0 });
    expect(deliveryUpdates[0]).toMatchObject({ id: 'd1', status: 'failed', attempts: 2, code: 503, backoff: 120 });
  });

  it('exhausts the delivery and increments endpoint failures on the final attempt', async () => {
    const deliveryUpdates: DeliveryUpdate[] = [];
    const endpointUpdates: EndpointUpdate[] = [];
    const db = fakeDb({ endpoints: [], claim: claimOne(5), deliveryUpdates, endpointUpdates });
    const svc = new WebhooksService(db);
    svc.sender = async () => failSender(500);

    const out = await svc.dispatch(CTX);

    expect(out).toMatchObject({ attempted: 1, succeeded: 0, failed: 0, exhausted: 1 });
    expect(deliveryUpdates[0]).toMatchObject({ id: 'd1', status: 'exhausted', attempts: 6, code: 500 });
    expect(endpointUpdates).toEqual([{ id: 'e1', incFail: true }]);
  });
});
