import { createHash, randomBytes } from 'node:crypto';

/**
 * Pure helpers for scoped API keys. Kept free of NestJS/DB so the secret
 * handling and scope rules are unit-testable in isolation.
 */

/** All issued secrets carry this prefix so the auth guard can route them. */
export const API_KEY_PREFIX = 'bck_live_';

/** Scopes a key may never hold — keys cannot manage or enumerate keys. */
export const FORBIDDEN_KEY_SCOPES = ['apikey:manage', 'apikey:read'] as const;

/** A presented bearer token is an API key (not a JWT) iff it has our prefix. */
export function looksLikeApiKey(token: string): boolean {
  return token.startsWith(API_KEY_PREFIX);
}

/** SHA-256 hex of a raw token. Only the hash is ever persisted. */
export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export interface GeneratedApiKey {
  /** The full secret, shown to the caller exactly once. */
  raw: string;
  /** SHA-256 hex of `raw`, stored in token_hash. */
  hash: string;
  /** Non-secret display hint (prefix + first chars), stored in prefix. */
  prefix: string;
}

/**
 * Mint a new secret: `bck_live_<64 hex>`. Returns the raw value (returned to
 * the caller once), its hash (persisted) and a non-secret prefix hint for
 * later display in listings.
 */
export function generateApiKey(rand: () => Buffer = () => randomBytes(32)): GeneratedApiKey {
  const body = rand().toString('hex');
  const raw = `${API_KEY_PREFIX}${body}`;
  return { raw, hash: hashToken(raw), prefix: `${API_KEY_PREFIX}${body.slice(0, 6)}…` };
}

/**
 * Validate that every requested scope is (a) not a forbidden key-management
 * scope and (b) within the creator's own effective permissions — a key can
 * never grant more than its minter holds. Returns an error message, or null
 * when the scopes are acceptable.
 */
export function scopeError(requested: string[], available: Set<string>): string | null {
  if (requested.length === 0) return 'At least one scope is required';
  const seen = new Set<string>();
  for (const s of requested) {
    if (seen.has(s)) return `Duplicate scope: ${s}`;
    seen.add(s);
    if ((FORBIDDEN_KEY_SCOPES as readonly string[]).includes(s)) {
      return `Scope not allowed on an API key: ${s}`;
    }
    if (!available.has(s)) return `You do not hold the permission you are granting: ${s}`;
  }
  return null;
}

// ── IP allowlist (CIDR) ───────────────────────────────────────────────────────

/** Strip an IPv6-mapped-IPv4 prefix and whitespace: `::ffff:10.0.0.1` → `10.0.0.1`. */
export function normalizeIp(ip: string): string {
  const s = ip.trim();
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(s);
  return m ? m[1] : s;
}

/** Parse a dotted-quad IPv4 to an unsigned 32-bit int, or null if malformed. */
export function ipv4ToInt(ip: string): number | null {
  const parts = normalizeIp(ip).split('.');
  if (parts.length !== 4) return null;
  let acc = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    acc = (acc << 8) | n;
  }
  return acc >>> 0;
}

/** Does an IPv4 address fall inside a single "a.b.c.d" (/32) or "a.b.c.d/n" block? */
export function ipInCidr(ip: string, cidr: string): boolean {
  const [net, bitsRaw] = cidr.trim().split('/');
  const bits = bitsRaw === undefined ? 32 : Number(bitsRaw);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const ipInt = ipv4ToInt(ip);
  const netInt = ipv4ToInt(net);
  if (ipInt === null || netInt === null) return false;
  if (bits === 0) return true;
  const mask = (0xffffffff << (32 - bits)) >>> 0;
  return (ipInt & mask) === (netInt & mask);
}

/**
 * Is a client IP allowed by a key's CIDR list? An empty list means "any source".
 * A non-empty list with an unparseable or non-matching IP is denied.
 */
export function ipAllowed(ip: string | undefined | null, cidrs: string[] | null | undefined): boolean {
  if (!cidrs || cidrs.length === 0) return true;
  if (!ip) return false;
  return cidrs.some((c) => ipInCidr(ip, c));
}

/** The client IP to check: the first X-Forwarded-For hop, else the socket address. */
export function clientIpFrom(xForwardedFor: string | string[] | undefined, remoteAddr: string | undefined): string | undefined {
  const xff = Array.isArray(xForwardedFor) ? xForwardedFor[0] : xForwardedFor;
  const first = xff?.split(',')[0]?.trim();
  const chosen = first || remoteAddr;
  return chosen ? normalizeIp(chosen) : undefined;
}

/** Validate a user-supplied CIDR list for storage. Returns an error message or null. */
export function cidrListError(cidrs: string[]): string | null {
  for (const c of cidrs) {
    const [net, bitsRaw] = c.trim().split('/');
    if (ipv4ToInt(net) === null) return `Not a valid IPv4 address or CIDR: ${c}`;
    if (bitsRaw !== undefined) {
      const bits = Number(bitsRaw);
      if (!Number.isInteger(bits) || bits < 0 || bits > 32) return `Invalid CIDR prefix length: ${c}`;
    }
  }
  return null;
}

export interface ApiKeyRow {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  rate_limit_per_min: number | null;
  allowed_cidrs: string[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
  used_this_min?: number; // only populated by list()
}

/** A key is usable only while it is neither revoked nor past its expiry. */
export function isActive(row: Pick<ApiKeyRow, 'revoked_at' | 'expires_at'>, now: Date = new Date()): boolean {
  if (row.revoked_at) return false;
  if (row.expires_at && new Date(row.expires_at).getTime() <= now.getTime()) return false;
  return true;
}
