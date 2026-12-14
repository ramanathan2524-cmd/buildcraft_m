import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthedRequest } from '../../common/tenant/tenant-context';
import { REQUIRE_FEATURE } from './require-feature.decorator';
import { SubscriptionsService } from './subscriptions.service';

/**
 * Enforces @RequireFeature('flag'): the active org's plan must unlock the feature
 * (and its subscription must be active). A locked feature => 402 Payment Required,
 * distinct from a 403 missing-permission so clients can route the user to an
 * upgrade rather than an access-denied screen. Runs after the global guard chain,
 * so req.ctx is populated.
 */
@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const feature = this.reflector.getAllAndOverride<string>(REQUIRE_FEATURE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!feature) return true; // route not feature-gated

    const ctx = context.switchToHttp().getRequest<AuthedRequest>().ctx;
    if (!ctx || !ctx.orgId) throw new ForbiddenException('No active organization');

    const enabled = await this.subscriptions.isFeatureEnabled(ctx, feature);
    if (!enabled) {
      throw new HttpException(
        `The “${feature}” feature is not included in this organization’s plan. Upgrade to enable it.`,
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    return true;
  }
}
