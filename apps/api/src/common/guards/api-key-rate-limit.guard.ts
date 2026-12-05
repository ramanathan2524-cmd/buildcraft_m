import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { ApiKeysService } from '../../modules/api-keys/api-keys.service';
import { decide, effectiveLimit, windowStart } from '../../modules/api-keys/rate-limit.util';
import type { AuthedRequest } from '../tenant/tenant-context';

/**
 * Enforces a per-key, per-minute request budget for API-key callers only.
 * Interactive (JWT) sessions carry no apiKeyId and pass straight through.
 * Runs after TenantGuard and before PermissionsGuard, so even a request that
 * will be refused for scope still counts against the budget (flood protection).
 *
 * The counter lives in Postgres (api_key_usage), so the limit holds across
 * every API instance. Standard X-RateLimit-* headers are always set for a key;
 * exceeding the budget is a 429 with Retry-After.
 */
@Injectable()
export class ApiKeyRateLimitGuard implements CanActivate {
  constructor(private readonly apiKeys: ApiKeysService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const ctx = req.ctx;
    if (!ctx?.apiKeyId || !ctx.orgId) return true; // not an API-key request

    const limit = effectiveLimit(ctx.apiKeyRateLimitPerMin);
    const window = windowStart();
    const count = await this.apiKeys.meter({ orgId: ctx.orgId, userId: ctx.userId }, ctx.apiKeyId, window);
    const d = decide(count, limit, window);

    const res = context.switchToHttp().getResponse<Response>();
    res.setHeader('X-RateLimit-Limit', String(d.limit));
    res.setHeader('X-RateLimit-Remaining', String(d.remaining));
    res.setHeader('X-RateLimit-Reset', String(d.resetSeconds));

    if (!d.allowed) {
      res.setHeader('Retry-After', String(d.resetSeconds));
      throw new HttpException(
        { statusCode: HttpStatus.TOO_MANY_REQUESTS, message: 'API key rate limit exceeded', error: 'Too Many Requests' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }
}
