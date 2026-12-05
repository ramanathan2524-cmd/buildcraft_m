import type { Request } from 'express';

/**
 * The authenticated, tenant-resolved context for a single request, attached to
 * the Express request object by the guard chain (auth → tenant → permissions).
 * We attach to the request rather than use AsyncLocalStorage because NestJS
 * guards run before interceptors, and authorization lives in guards.
 */
export interface RequestContext {
  userId: string;
  orgId: string | null; // null => no active org resolved (tenant ops must deny)
  token: string;
  email?: string; // from the verified token's email claim, when present
  // Present when the caller authenticated with an API key: the key's fixed
  // scope set. PermissionsGuard checks required permissions against this set
  // directly rather than the user's full role-derived permissions.
  apiKeyScopes?: Set<string>;
  apiKeyId?: string; // the key's id, for rate-limit metering
  apiKeyRateLimitPerMin?: number | null; // the key's budget (null => default)
}

export interface ApiKeyAuth {
  id: string; // the key's id
  orgId: string; // the org the key is bound to (no X-Org-Id needed)
  scopes: string[];
  rateLimitPerMin: number | null;
}

export interface AuthInfo {
  userId: string;
  token: string;
  email?: string;
  apiKey?: ApiKeyAuth; // set when the bearer token was an API key, not a JWT
}

export interface AuthedRequest extends Request {
  auth?: AuthInfo;
  ctx?: RequestContext;
}

export function getRequestContext(req: AuthedRequest): RequestContext | undefined {
  return req.ctx;
}
