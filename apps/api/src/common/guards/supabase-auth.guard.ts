import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createRemoteJWKSet, jwtVerify, JWTPayload } from 'jose';
import { PUBLIC_ROUTE } from '../decorators/public.decorator';
import type { AuthedRequest } from '../tenant/tenant-context';
import { ApiKeysService } from '../../modules/api-keys/api-keys.service';
import { clientIpFrom, ipAllowed, looksLikeApiKey } from '../../modules/api-keys/api-keys.util';

/**
 * Verifies the Supabase access token: signature, issuer, audience, expiry.
 * On success attaches { userId, token } to the request. It does NOT resolve the
 * tenant or trust any org claim — membership is verified separately against the
 * database (TenantGuard). Routes marked @Public() are skipped.
 *
 * A bearer token with the API-key prefix is instead resolved as a scoped API
 * key: it binds its own org and a fixed scope set, with no JWT verification.
 */
@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private readonly jwks;
  private readonly issuer: string;
  private readonly audience: string;

  constructor(
    private readonly reflector: Reflector,
    private readonly apiKeys: ApiKeysService,
  ) {
    const supabaseUrl = process.env.SUPABASE_URL;
    if (!supabaseUrl) throw new Error('SUPABASE_URL is not set — refusing to start.');
    this.issuer = process.env.AUTH_JWT_ISSUER ?? `${supabaseUrl}/auth/v1`;
    this.audience = process.env.AUTH_JWT_AUDIENCE ?? 'authenticated';
    this.jwks = createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`));
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers['authorization'];
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing bearer token');
    }
    const token = header.slice('Bearer '.length).trim();

    // API-key path: resolve the key to its org + creator + scopes. No JWT.
    if (looksLikeApiKey(token)) {
      const resolved = await this.apiKeys.resolve(token);
      if (!resolved) throw new UnauthorizedException('Invalid or revoked API key');
      if (resolved.allowedCidrs.length > 0) {
        const ip = clientIpFrom(req.headers['x-forwarded-for'], req.socket?.remoteAddress);
        if (!ipAllowed(ip, resolved.allowedCidrs)) {
          throw new UnauthorizedException('API key not permitted from this network address');
        }
      }
      req.auth = {
        userId: resolved.userId,
        token,
        apiKey: {
          id: resolved.id,
          orgId: resolved.orgId,
          scopes: resolved.scopes,
          rateLimitPerMin: resolved.rateLimitPerMin,
        },
      };
      return true;
    }

    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, this.jwks, {
        issuer: this.issuer,
        audience: this.audience,
      }));
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    if (!payload.sub) throw new UnauthorizedException('Token missing subject');

    // Attach minimal auth info; tenant resolution happens downstream (TenantGuard).
    const email = typeof payload.email === 'string' ? payload.email : undefined;
    req.auth = { userId: payload.sub, token, email };
    return true;
  }
}
