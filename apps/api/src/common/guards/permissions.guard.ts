import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRE_PERMISSION } from '../decorators/require-permission.decorator';
import { PermissionsService } from '../../modules/auth/permissions.service';
import type { AuthedRequest } from '../tenant/tenant-context';

/**
 * Enforces @RequirePermission('resource:action'). Deny-by-default: no active org,
 * or missing permission => 403. Runs after TenantGuard, so req.ctx is populated.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permissions: PermissionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string>(REQUIRE_PERMISSION, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) return true; // route not gated by a permission

    const ctx = context.switchToHttp().getRequest<AuthedRequest>().ctx;
    if (!ctx || !ctx.orgId) {
      throw new ForbiddenException('No active organization');
    }
    // API key: authorize against the key's fixed scopes, not role permissions.
    if (ctx.apiKeyScopes) {
      if (!ctx.apiKeyScopes.has(required)) {
        throw new ForbiddenException(`API key is not scoped for: ${required}`);
      }
      return true;
    }
    const ok = await this.permissions.has({ orgId: ctx.orgId, userId: ctx.userId }, required);
    if (!ok) throw new ForbiddenException(`Missing permission: ${required}`);
    return true;
  }
}
