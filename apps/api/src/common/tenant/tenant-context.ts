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
}

export interface AuthInfo {
  userId: string;
  token: string;
  email?: string;
}

export interface AuthedRequest extends Request {
  auth?: AuthInfo;
  ctx?: RequestContext;
}

export function getRequestContext(req: AuthedRequest): RequestContext | undefined {
  return req.ctx;
}
