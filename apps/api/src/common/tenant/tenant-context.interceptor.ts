import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import type { Request } from 'express';
import { DbService } from '../../db/db.service';
import { TenantContext } from './tenant-context';

/**
 * Resolves the active organization from the explicit `X-Org-Id` header and
 * INDEPENDENTLY verifies an ACTIVE membership in the database before running the
 * handler inside TenantContext. A claim alone never grants access.
 *
 * - No X-Org-Id + authenticated: context runs with orgId=null (non-tenant routes
 *   like /me may proceed; tenant-scoped repositories call withTenant and deny).
 * - X-Org-Id present but no active membership: 403 (deny-by-default).
 */
@Injectable()
export class TenantContextInterceptor implements NestInterceptor {
  constructor(private readonly db: DbService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = context.switchToHttp().getRequest<Request & { auth?: { userId: string; token: string } }>();
    const auth = req.auth;
    if (!auth) {
      // Public route (no auth attached) — run without context.
      return next.handle();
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
        // Membership not found/active => deny. Never fall back to unscoped access.
        throw new ForbiddenException('No active membership for the requested organization');
      }
      orgId = requestedOrg;
    }

    return new Observable((subscriber) => {
      TenantContext.run({ userId: auth.userId, orgId, token: auth.token }, () => {
        next.handle().subscribe({
          next: (v) => subscriber.next(v),
          error: (e) => subscriber.error(e),
          complete: () => subscriber.complete(),
        });
      });
    });
  }
}
