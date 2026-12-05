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

export interface ApiKeyRow {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  rate_limit_per_min: number | null;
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
