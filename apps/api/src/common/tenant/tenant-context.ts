import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * The authenticated, tenant-resolved context for a single request.
 * Resolved by TenantContextInterceptor AFTER SupabaseAuthGuard has verified
 * the token AND an active membership has been confirmed in the database.
 */
export interface RequestContext {
  userId: string;
  orgId: string | null; // null => no active org resolved (tenant ops must deny)
  token: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const TenantContext = {
  run<T>(ctx: RequestContext, fn: () => T): T {
    return storage.run(ctx, fn);
  },
  get(): RequestContext | undefined {
    return storage.getStore();
  },
  /** Returns the context or throws — use where a tenant is mandatory. */
  require(): RequestContext {
    const ctx = storage.getStore();
    if (!ctx) throw new Error('No request context');
    return ctx;
  },
};
