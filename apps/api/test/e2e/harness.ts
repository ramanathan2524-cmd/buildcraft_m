/**
 * Shared e2e harness: boots the real Nest app, serves a JWKS endpoint, and signs
 * genuine tokens (with an optional email claim) the SupabaseAuthGuard verifies.
 * Requires DATABASE_URL (runtime role) to be set by scripts/validate-e2e.sh.
 */
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { exportJWK, generateKeyPair, SignJWT, type KeyLike } from 'jose';

export interface CallOpts {
  tok?: string;
  org?: string;
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface E2EHarness {
  baseUrl: string;
  token: (sub: string, email?: string) => Promise<string>;
  call: (path: string, opts?: CallOpts) => Promise<Response>;
  close: () => Promise<void>;
}

export interface ProviderOverride {
  token: unknown;
  value: unknown;
}

export async function createHarness(opts?: { overrides?: ProviderOverride[] }): Promise<E2EHarness> {
  const alg = 'ES256';
  const kid = 'test-key-1';
  const kp = await generateKeyPair(alg, { extractable: true });
  const privateKey: KeyLike = kp.privateKey;
  const pub = await exportJWK(kp.publicKey);
  const jwksBody = JSON.stringify({ keys: [{ ...pub, kid, alg, use: 'sig' }] });

  const jwks = http.createServer((req, res) => {
    if (req.url?.endsWith('/auth/v1/.well-known/jwks.json')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(jwksBody);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((r) => jwks.listen(0, '127.0.0.1', r));
  const jwksPort = (jwks.address() as AddressInfo).port;

  process.env.SUPABASE_URL = `http://127.0.0.1:${jwksPort}`;
  process.env.AUTH_JWT_ISSUER = `http://127.0.0.1:${jwksPort}/auth/v1`;
  process.env.AUTH_JWT_AUDIENCE = 'authenticated';

  const { AppModule } = await import('../../src/app.module');
  let builder = Test.createTestingModule({ imports: [AppModule] });
  for (const o of opts?.overrides ?? []) {
    builder = builder.overrideProvider(o.token as never).useValue(o.value);
  }
  const moduleRef = await builder.compile();
  const app: INestApplication = moduleRef.createNestApplication({
    logger: process.env.E2E_LOG ? ['error', 'warn'] : false,
    // Match main.ts so the payments webhook can read req.rawBody for HMAC checks.
    rawBody: true,
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  await app.listen(0, '127.0.0.1');
  const baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');

  async function token(sub: string, email?: string): Promise<string> {
    const payload: Record<string, unknown> = {};
    if (email) payload.email = email;
    return new SignJWT(payload)
      .setProtectedHeader({ alg, kid })
      .setIssuer(process.env.AUTH_JWT_ISSUER as string)
      .setAudience('authenticated')
      .setSubject(sub)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);
  }

  function call(path: string, opts: CallOpts = {}): Promise<Response> {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.tok) headers['authorization'] = `Bearer ${opts.tok}`;
    if (opts.org) headers['x-org-id'] = opts.org;
    if (opts.body) headers['content-type'] = 'application/json';
    return fetch(`${baseUrl}/api/v1${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  }

  async function close(): Promise<void> {
    await app.close();
    await new Promise<void>((r) => jwks.close(() => r()));
  }

  return { baseUrl, token, call, close };
}
