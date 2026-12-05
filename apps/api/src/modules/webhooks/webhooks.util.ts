import { createHmac, randomBytes } from 'node:crypto';

/**
 * Pure helpers for the webhooks module — URL validation, HMAC signing, event
 * matching and retry backoff. Kept free of db/network so they unit-test
 * directly.
 */

/** Generate a signing secret shown to the operator once (whsec_<64 hex>). */
export function generateSecret(): string {
  return `whsec_${randomBytes(32).toString('hex')}`;
}

/** A short, non-reversible hint for list views — never the full secret. */
export function secretHint(secret: string): string {
  return `${secret.slice(0, 11)}…${secret.slice(-4)}`;
}

/**
 * HMAC-SHA256 of the exact request body under the endpoint secret, returned as
 * the header value `sha256=<hex>`. The receiver recomputes this over the raw
 * body it received and compares in constant time.
 */
export function signBody(secret: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(body, 'utf8').digest('hex')}`;
}

const PRIVATE_HOST = /^(localhost|.*\.local)$/i;
const PRIVATE_V4 = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./, // link-local, incl. cloud metadata 169.254.169.254
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^0\./,
];

function isPrivateV4(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) && PRIVATE_V4.some((re) => re.test(host));
}

/** Reject hostnames that resolve to this host or a private network (SSRF). */
export function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase();
  if (PRIVATE_HOST.test(h)) return true;
  if (h === '::1' || h === '[::1]' || h.startsWith('fe80') || h.startsWith('fc') || h.startsWith('fd')) return true;
  return isPrivateV4(h);
}

export interface UrlCheck {
  ok: boolean;
  reason?: string;
}

/**
 * Validate a webhook target URL. Must be http(s); the host must not be a
 * private/loopback address unless `allowPrivate` is set (dev/test only — the
 * guard is a static best-effort first line, not full resolve-time SSRF
 * defence; see the honest gap in the module doc).
 */
export function validateWebhookUrl(raw: string, allowPrivate: boolean): UrlCheck {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, reason: 'URL is not parseable' };
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    return { ok: false, reason: 'URL must use http or https' };
  }
  if (!allowPrivate && isPrivateHost(u.hostname)) {
    return { ok: false, reason: 'URL host is a private or loopback address' };
  }
  return { ok: true };
}

/** An endpoint subscribes to an action when its filter is empty (all) or lists it. */
export function eventMatches(eventTypes: string[], action: string): boolean {
  return eventTypes.length === 0 || eventTypes.includes(action);
}

/**
 * Seconds to wait before the next attempt after `attempts` have been made:
 * exponential (1m, 2m, 4m, …) capped at one hour.
 */
export function backoffSeconds(attempts: number): number {
  return Math.min(60 * 2 ** Math.max(0, attempts - 1), 3600);
}

/**
 * A delivery may be manually requeued only from a settled state — delivered
 * ('success'), given up on ('exhausted'), or between automatic retries
 * ('failed'). A 'pending' delivery is already queued, so redelivery is a no-op.
 */
export function canRedeliver(status: string): boolean {
  return status === 'success' || status === 'exhausted' || status === 'failed';
}

/** The states a delivery can be in. */
export const DELIVERY_STATUSES = ['pending', 'success', 'failed', 'exhausted'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/**
 * Validate a delivery-status filter. An empty/absent value means "no filter"
 * (returns null, not an error); a known status is returned as-is; anything else
 * returns an error message for a 400. Case- and whitespace-insensitive.
 */
export function deliveryStatusFilter(raw: string | undefined | null): { status: DeliveryStatus | null; error?: string } {
  const v = (raw ?? '').trim().toLowerCase();
  if (!v) return { status: null };
  if ((DELIVERY_STATUSES as readonly string[]).includes(v)) return { status: v as DeliveryStatus };
  return { status: null, error: `status must be one of ${DELIVERY_STATUSES.join(', ')}` };
}

export interface AuditEvent {
  id: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  actor_id: string | null;
  created_at: string;
}

/** The JSON body delivered for one audit event. */
export function buildPayload(orgId: string, e: AuditEvent): Record<string, unknown> {
  return {
    id: e.id,
    event: e.action,
    occurredAt: e.created_at,
    org: orgId,
    actor: e.actor_id,
    resource: { type: e.resource_type, id: e.resource_id },
  };
}
