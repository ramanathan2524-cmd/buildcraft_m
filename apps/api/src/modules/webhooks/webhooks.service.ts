import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DbService } from '../../db/db.service';
import { CreateEndpointDto, UpdateEndpointDto } from './dto/webhooks.dto';
import {
  AuditEvent,
  backoffSeconds,
  buildPayload,
  canRedeliver,
  deliveryStatusFilter,
  eventMatches,
  generateSecret,
  secretHint,
  signBody,
  validateWebhookUrl,
} from './webhooks.util';

interface Ctx {
  orgId: string | null;
  userId: string;
}

export interface WebhookEndpoint {
  id: string;
  url: string;
  description: string | null;
  event_types: string[];
  enabled: boolean;
  disabled_reason: string | null;
  consecutive_failures: number;
  last_delivery_at: string | null;
  created_at: string;
  version: number;
  secret_hint: string;
}

export interface WebhookDelivery {
  id: string;
  event_type: string;
  resource_type: string | null;
  resource_id: string | null;
  status: string;
  attempts: number;
  last_status_code: number | null;
  last_error: string | null;
  next_attempt_at: string;
  created_at: string;
  delivered_at: string | null;
}

export interface DispatchResult {
  fannedOut: number;
  attempted: number;
  succeeded: number;
  failed: number;
  exhausted: number;
}

/** Result of one outbound HTTP attempt. */
export interface SendOutcome {
  ok: boolean;
  statusCode: number | null;
  error: string | null;
}

/** Injectable HTTP sender — swapped for a fake in unit tests. */
export type WebhookSender = (
  url: string,
  body: string,
  headers: Record<string, string>,
) => Promise<SendOutcome>;

const AUTO_DISABLE_AFTER = 20; // consecutive exhausted deliveries → disable endpoint
const FANOUT_SCAN = 500; // audit rows scanned per endpoint per run
const DELIVER_BATCH = 100; // deliveries attempted per run

/** Default sender: POST with a bounded timeout; any throw is a soft failure. */
const defaultSender: WebhookSender = async (url, body, headers) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(url, { method: 'POST', body, headers, signal: ctrl.signal });
    return { ok: res.status >= 200 && res.status < 300, statusCode: res.status, error: res.ok ? null : `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, statusCode: null, error: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timer);
  }
};

@Injectable()
export class WebhooksService {
  /** Overridden in tests; the running app uses the fetch-based default. */
  sender: WebhookSender = defaultSender;

  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private allowPrivate(): boolean {
    return process.env.WEBHOOKS_ALLOW_PRIVATE === 'true';
  }

  private toPublic(row: Record<string, unknown>): WebhookEndpoint {
    const { secret, ...rest } = row as { secret: string } & Record<string, unknown>;
    return { ...(rest as unknown as Omit<WebhookEndpoint, 'secret_hint'>), secret_hint: secretHint(secret) };
  }

  // --- CRUD ------------------------------------------------------------------

  async create(ctx: Ctx, dto: CreateEndpointDto): Promise<WebhookEndpoint & { secret: string }> {
    const orgId = this.requireOrg(ctx);
    const check = validateWebhookUrl(dto.url, this.allowPrivate());
    if (!check.ok) throw new BadRequestException(check.reason);
    const secret = generateSecret();
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (
        await client.query(
          `insert into webhook_endpoints (org_id, url, description, secret, event_types, created_by)
             values (current_org_id(), $1, $2, $3, coalesce($4::text[], '{}'::text[]), current_user_id())
           returning *`,
          [dto.url, dto.description ?? null, secret, dto.eventTypes ?? null],
        )
      ).rows[0];
      await this.audit(client, 'webhook.endpoint.created', row.id as string);
      // The secret is returned ONCE, in full, on creation — never again.
      return { ...this.toPublic(row), secret };
    });
  }

  async list(ctx: Ctx): Promise<WebhookEndpoint[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const rows = (await client.query(`select * from webhook_endpoints order by created_at desc`)).rows;
      return rows.map((r) => this.toPublic(r));
    });
  }

  async get(ctx: Ctx, id: string, status?: string): Promise<{ endpoint: WebhookEndpoint; deliveries: WebhookDelivery[] }> {
    const orgId = this.requireOrg(ctx);
    const filter = deliveryStatusFilter(status);
    if (filter.error) throw new BadRequestException(filter.error);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (await client.query(`select * from webhook_endpoints where id = $1`, [id])).rows[0];
      if (!row) throw new NotFoundException('Webhook endpoint not found');
      const params: unknown[] = [id];
      let clause = '';
      if (filter.status) { params.push(filter.status); clause = ` and status = $2`; }
      const deliveries = (
        await client.query(
          `select id, event_type, resource_type, resource_id, status, attempts,
                  last_status_code, last_error, next_attempt_at, created_at, delivered_at
             from webhook_deliveries where endpoint_id = $1${clause} order by created_at desc limit 50`,
          params,
        )
      ).rows as WebhookDelivery[];
      return { endpoint: this.toPublic(row), deliveries };
    });
  }

  async update(ctx: Ctx, id: string, dto: UpdateEndpointDto, ifMatch?: number): Promise<WebhookEndpoint> {
    const orgId = this.requireOrg(ctx);
    if (dto.url !== undefined) {
      const check = validateWebhookUrl(dto.url, this.allowPrivate());
      if (!check.ok) throw new BadRequestException(check.reason);
    }
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const existing = (await client.query(`select version from webhook_endpoints where id = $1`, [id])).rows[0];
      if (!existing) throw new NotFoundException('Webhook endpoint not found');
      if (ifMatch !== undefined && !Number.isNaN(ifMatch) && Number(existing.version) !== ifMatch) {
        throw new ConflictException('Concurrent modification');
      }
      // Re-enabling clears the auto-disable bookkeeping so a fixed endpoint gets a clean slate.
      const reEnabled = dto.enabled === true;
      const row = (
        await client.query(
          `update webhook_endpoints set
             url = coalesce($2, url),
             description = coalesce($3, description),
             event_types = coalesce($4::text[], event_types),
             enabled = coalesce($5, enabled),
             disabled_reason = case when $6 then null else disabled_reason end,
             consecutive_failures = case when $6 then 0 else consecutive_failures end,
             version = version + 1
           where id = $1 returning *`,
          [id, dto.url ?? null, dto.description ?? null, dto.eventTypes ?? null, dto.enabled ?? null, reEnabled],
        )
      ).rows[0];
      await this.audit(client, 'webhook.endpoint.updated', id);
      return this.toPublic(row);
    });
  }

  async rotateSecret(ctx: Ctx, id: string): Promise<WebhookEndpoint & { secret: string }> {
    const orgId = this.requireOrg(ctx);
    const secret = generateSecret();
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (
        await client.query(
          `update webhook_endpoints set secret = $2, version = version + 1 where id = $1 returning *`,
          [id, secret],
        )
      ).rows[0];
      if (!row) throw new NotFoundException('Webhook endpoint not found');
      await this.audit(client, 'webhook.endpoint.secret_rotated', id);
      return { ...this.toPublic(row), secret };
    });
  }

  async remove(ctx: Ctx, id: string): Promise<{ deleted: true }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (await client.query(`delete from webhook_endpoints where id = $1 returning id`, [id])).rows[0];
      if (!row) throw new NotFoundException('Webhook endpoint not found');
      await this.audit(client, 'webhook.endpoint.deleted', id);
      return { deleted: true as const };
    });
  }

  /**
   * Manually requeue a settled delivery so the next dispatch re-attempts it.
   * Resets attempts and clears the error, scheduling it due now. Only a
   * success/failed/exhausted delivery can be requeued, and only while its
   * endpoint is enabled (a disabled endpoint is skipped by the dispatcher).
   */
  async redeliver(ctx: Ctx, endpointId: string, deliveryId: string): Promise<WebhookDelivery> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const ep = (
        await client.query(`select id, enabled from webhook_endpoints where id = $1`, [endpointId])
      ).rows[0] as { id: string; enabled: boolean } | undefined;
      if (!ep) throw new NotFoundException('Webhook endpoint not found');

      const del = (
        await client.query(
          `select id, status from webhook_deliveries where id = $1 and endpoint_id = $2 for update`,
          [deliveryId, endpointId],
        )
      ).rows[0] as { id: string; status: string } | undefined;
      if (!del) throw new NotFoundException('Delivery not found');
      if (!canRedeliver(del.status)) {
        throw new BadRequestException(`A ${del.status} delivery cannot be requeued`);
      }
      if (!ep.enabled) {
        throw new BadRequestException('Enable the endpoint before requeuing its deliveries');
      }

      const row = (
        await client.query(
          `update webhook_deliveries
              set status = 'pending', attempts = 0, last_error = null, next_attempt_at = now()
            where id = $1
            returning id, event_type, resource_type, resource_id, status, attempts,
                      last_status_code, last_error, next_attempt_at, created_at, delivered_at`,
          [deliveryId],
        )
      ).rows[0] as WebhookDelivery;
      await this.audit(client, 'webhook.delivery.redeliver', deliveryId);
      return row;
    });
  }

  /**
   * Send a synthetic `webhook.ping` event to an endpoint right now to verify
   * connectivity and signature, WITHOUT creating a delivery row or touching the
   * cursor. Returns the HTTP outcome. Works even on a disabled endpoint so it
   * can be tested before enabling.
   */
  async ping(ctx: Ctx, id: string): Promise<SendOutcome & { event: string }> {
    const orgId = this.requireOrg(ctx);
    const ep = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select id, url, secret from webhook_endpoints where id = $1`, [id])
        .then((r) => r.rows[0] as { id: string; url: string; secret: string } | undefined),
    );
    if (!ep) throw new NotFoundException('Webhook endpoint not found');

    const payload = buildPayload(orgId, {
      id: randomUUID(),
      action: 'webhook.ping',
      resource_type: 'webhook_endpoint',
      resource_id: id,
      actor_id: ctx.userId,
      created_at: new Date().toISOString(),
    });
    const body = JSON.stringify(payload);
    const outcome = await this.sender(ep.url, body, {
      'content-type': 'application/json',
      'user-agent': 'BuildCraft-Webhooks/1',
      'x-buildcraft-event': 'webhook.ping',
      'x-buildcraft-signature': signBody(ep.secret, body),
    });

    await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      this.audit(client, 'webhook.endpoint.ping', id),
    );
    return { ...outcome, event: 'webhook.ping' };
  }

  // --- Dispatch --------------------------------------------------------------

  /**
   * One dispatch cycle: fan new audit events out into deliveries, then attempt
   * the due ones. Invoked by the scheduled-jobs runner (kind webhook_dispatch)
   * or on demand via POST /webhooks/dispatch.
   */
  async dispatch(ctx: Ctx): Promise<DispatchResult> {
    const orgId = this.requireOrg(ctx);
    const fannedOut = await this.fanOut(ctx, orgId);
    const delivered = await this.deliverDue(ctx, orgId);
    return { fannedOut, ...delivered };
  }

  /** Create a delivery per (enabled endpoint, matching new audit row); advance each cursor. */
  private async fanOut(ctx: Ctx, orgId: string): Promise<number> {
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const endpoints = (
        await client.query(
          `select id, event_types, cursor_ts, cursor_id from webhook_endpoints where enabled order by created_at`,
        )
      ).rows as { id: string; event_types: string[]; cursor_ts: string; cursor_id: string | null }[];

      let created = 0;
      for (const ep of endpoints) {
        // Scan audit rows strictly after this endpoint's cursor, in total order.
        const events = (
          await client.query(
            `select id, action, resource_type, resource_id, actor_id, created_at
               from audit_log
              where org_id = current_org_id()
                and (created_at > $1 or (created_at = $1 and $2::uuid is not null and id > $2::uuid))
              order by created_at, id
              limit ${FANOUT_SCAN}`,
            [ep.cursor_ts, ep.cursor_id],
          )
        ).rows as AuditEvent[];
        if (events.length === 0) continue;

        for (const e of events) {
          if (!eventMatches(ep.event_types, e.action)) continue;
          const ins = await client.query(
            `insert into webhook_deliveries
               (org_id, endpoint_id, audit_id, event_type, resource_type, resource_id, payload)
             values (current_org_id(), $1, $2, $3, $4, $5, $6)
             on conflict (endpoint_id, audit_id) do nothing`,
            [ep.id, e.id, e.action, e.resource_type, e.resource_id, JSON.stringify(buildPayload(orgId, e))],
          );
          created += ins.rowCount ?? 0;
        }

        // Advance past every scanned row (matched or not) so they are not rescanned.
        const last = events[events.length - 1];
        await client.query(`update webhook_endpoints set cursor_ts = $2, cursor_id = $3 where id = $1`, [
          ep.id,
          last.created_at,
          last.id,
        ]);
      }
      return created;
    });
  }

  /** Claim due deliveries, POST them (outside any transaction), then record results. */
  private async deliverDue(ctx: Ctx, orgId: string): Promise<Omit<DispatchResult, 'fannedOut'>> {
    // 1) Claim a batch with a provisional lease so an overlapping run skips them.
    const claimed = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `with due as (
             select d.id from webhook_deliveries d
               join webhook_endpoints e on e.id = d.endpoint_id
              where d.org_id = current_org_id() and e.enabled
                and d.status in ('pending','failed') and d.next_attempt_at <= now()
              order by d.created_at
              limit ${DELIVER_BATCH}
              for update of d skip locked
           )
           update webhook_deliveries d
              set next_attempt_at = now() + interval '1 hour'
             from due, webhook_endpoints e
            where d.id = due.id and e.id = d.endpoint_id
           returning d.id, d.endpoint_id, d.event_type, d.payload, d.attempts, d.max_attempts, e.url, e.secret`,
        )
        .then(
          (r) =>
            r.rows as {
              id: string;
              endpoint_id: string;
              event_type: string;
              payload: unknown;
              attempts: number;
              max_attempts: number;
              url: string;
              secret: string;
            }[],
        ),
    );

    let succeeded = 0;
    let failed = 0;
    let exhausted = 0;

    // 2) Send over the network with NO db transaction open.
    for (const d of claimed) {
      const body = JSON.stringify(d.payload);
      const outcome = await this.sender(d.url, body, {
        'content-type': 'application/json',
        'user-agent': 'BuildCraft-Webhooks/1',
        'x-buildcraft-event': d.event_type,
        'x-buildcraft-delivery': d.id,
        'x-buildcraft-signature': signBody(d.secret, body),
      });
      const attempts = d.attempts + 1;

      // 3) Record the result in its own short transaction.
      await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
        if (outcome.ok) {
          succeeded += 1;
          await client.query(
            `update webhook_deliveries set status='success', attempts=$2, last_status_code=$3,
                last_error=null, delivered_at=now(), next_attempt_at=now() where id=$1`,
            [d.id, attempts, outcome.statusCode],
          );
          await client.query(
            `update webhook_endpoints set consecutive_failures=0, last_delivery_at=now() where id=$1`,
            [d.endpoint_id],
          );
        } else if (attempts >= d.max_attempts) {
          exhausted += 1;
          await client.query(
            `update webhook_deliveries set status='exhausted', attempts=$2, last_status_code=$3,
                last_error=$4 where id=$1`,
            [d.id, attempts, outcome.statusCode, outcome.error],
          );
          await client.query(
            `update webhook_endpoints set
               consecutive_failures = consecutive_failures + 1,
               enabled = case when consecutive_failures + 1 >= $2 then false else enabled end,
               disabled_reason = case when consecutive_failures + 1 >= $2
                 then 'auto-disabled after repeated delivery failures' else disabled_reason end
             where id=$1`,
            [d.endpoint_id, AUTO_DISABLE_AFTER],
          );
        } else {
          failed += 1;
          await client.query(
            `update webhook_deliveries set status='failed', attempts=$2, last_status_code=$3,
                last_error=$4, next_attempt_at = now() + make_interval(secs => $5) where id=$1`,
            [d.id, attempts, outcome.statusCode, outcome.error, backoffSeconds(attempts)],
          );
        }
      });
    }

    return { attempted: claimed.length, succeeded, failed, exhausted };
  }

  private async audit(
    client: { query: (sql: string, params: unknown[]) => Promise<unknown> },
    action: string,
    resourceId: string,
  ): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, 'webhook_endpoint', $2)`,
      [action, resourceId],
    );
  }
}
