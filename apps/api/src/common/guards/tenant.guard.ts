import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { DbService } from '../../db/db.service';
import type { AuthedRequest } from '../tenant/tenant-context';

/**
 * Resolves the active organization from the explicit `X-Org-Id` header and
 * INDEPENDENTLY verifies an ACTIVE membership in the database before attaching
 * ctx = { userId, orgId, token } to the request. A claim alone never grants
 * access. Runs after SupabaseAuthGuard.
 *
 * - No X-Org-Id: ctx.orgId = null (non-tenant routes like /me proceed; tenant
 *   repositories call withTenant and deny on a null org).
 * - X-Org-Id present without an active membership: 403 (deny-by-default).
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly db: DbService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const auth = req.auth;
    if (!auth) return true; // public route — no auth attached

    // API-key path: the key is already bound to its org and carries its own
    // scopes. No X-Org-Id and no membership check — the key is the binding.
    if (auth.apiKey) {
      req.ctx = {
        userId: auth.userId,
        orgId: auth.apiKey.orgId,
        token: auth.token,
        apiKeyScopes: new Set(auth.apiKey.scopes),
        apiKeyId: auth.apiKey.id,
        apiKeyRateLimitPerMin: auth.apiKey.rateLimitPerMin,
      };
      return true;
    }

    const requestedOrg = (req.headers['x-org-id'] as string | undefined)?.trim() || null;
    let orgId: string | null = null;

    if (requestedOrg) {
      const rows = await this.db.withUser(auth.userId, (client) =>
        client
          .query(
            `select 1 from memberships
               where org_id = $1 and user_id = $2 and status = 'active' limit 1`,
            [requestedOrg, auth.userId],
          )
          .then((r) => r.rows),
      );
      if (rows.length === 0) {
        throw new ForbiddenException('No active membership for the requested organization');
      }
      orgId = requestedOrg;
    }

    req.ctx = { userId: auth.userId, orgId, token: auth.token, email: auth.email };
    return true;
  }
}
