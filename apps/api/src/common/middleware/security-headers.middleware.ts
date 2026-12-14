import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/**
 * Baseline security response headers for every API response (phase 9 hardening).
 * The API only ever returns JSON, so the policy is deliberately strict: no
 * framing, no referrer leakage, no MIME sniffing, and a locked-down CSP. HSTS is
 * emitted only when the request arrived over HTTPS (directly or via a proxy that
 * set x-forwarded-proto), so local HTTP development is unaffected. These are
 * dependency-free equivalents of the headers helmet would set, kept in a Nest
 * middleware so the booted app and the e2e harness apply them identically.
 */
@Injectable()
export class SecurityHeadersMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    res.removeHeader('X-Powered-By');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    const proto = (req.headers['x-forwarded-proto'] as string | undefined) ?? req.protocol;
    if (proto === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
    }
    next();
  }
}
