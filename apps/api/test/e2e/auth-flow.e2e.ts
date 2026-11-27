/**
 * HTTP end-to-end test for the full guard chain + RLS.
 *
 * Proves, against a REAL booted Nest app, a REAL JWT verified via JWKS, and a
 * REAL Postgres with RLS (connected as the restricted runtime role):
 *   - unauthenticated requests are rejected (401)
 *   - a valid token lists only the caller's organizations
 *   - requesting an org the caller is NOT a member of is denied (403) [§15.2/§15.17]
 *   - tenant-scoped reads return only the active org's rows (RLS)
 *   - @RequirePermission is enforced: a site engineer may read but not create
 *     projects, an owner may create [§15.5/§15.6]
 *
 * Requires DATABASE_URL pointing at the runtime role on a migrated+seeded DB.
 * Orchestrated by scripts/validate-e2e.sh. Skips itself if DATABASE_URL is unset.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { exportJWK, generateKeyPair, SignJWT, type KeyLike } from 'jose';

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

// Seed identities (supabase/seed.sql)
const ACME = '11111111-1111-1111-1111-111111111111';
const GLOBEX = '22222222-2222-2222-2222-222222222222';
const ACME_OWNER = 'aaaaaaa1-0000-0000-0000-000000000001';
const ACME_ENGINEER = 'aaaaaaa1-0000-0000-0000-000000000002';

d('HTTP e2e — auth, tenancy, permissions', () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>>;
  let jwks: http.Server;
  let baseUrl: string;
  let privateKey: KeyLike;
  const kid = 'test-key-1';
  const alg = 'ES256';

  beforeAll(async () => {
    // 1) Key pair + JWKS server mimicking Supabase's JWKS endpoint.
    const kp = await generateKeyPair(alg, { extractable: true });
    privateKey = kp.privateKey;
    const pub = await exportJWK(kp.publicKey);
    const jwksBody = JSON.stringify({ keys: [{ ...pub, kid, alg, use: 'sig' }] });

    jwks = http.createServer((req, res) => {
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

    // 2) Point the auth guard at our JWKS server BEFORE the app is created.
    process.env.SUPABASE_URL = `http://127.0.0.1:${jwksPort}`;
    process.env.AUTH_JWT_ISSUER = `http://127.0.0.1:${jwksPort}/auth/v1`;
    process.env.AUTH_JWT_AUDIENCE = 'authenticated';

    // 3) Boot the real app (same wiring as main.ts).
    const { AppModule } = await import('../../src/app.module');
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.listen(0, '127.0.0.1');
    baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  });

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((r) => jwks?.close(() => r()));
  });

  async function token(sub: string): Promise<string> {
    return new SignJWT({})
      .setProtectedHeader({ alg, kid })
      .setIssuer(process.env.AUTH_JWT_ISSUER as string)
      .setAudience('authenticated')
      .setSubject(sub)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);
  }

  function call(path: string, opts: { tok?: string; org?: string; method?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = {};
    if (opts.tok) headers['authorization'] = `Bearer ${opts.tok}`;
    if (opts.org) headers['x-org-id'] = opts.org;
    if (opts.body) headers['content-type'] = 'application/json';
    return fetch(`${baseUrl}/api/v1${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  }

  it('health is public (200)', async () => {
    expect((await call('/health')).status).toBe(200);
  });

  it('rejects unauthenticated requests (401)', async () => {
    expect((await call('/organizations')).status).toBe(401);
  });

  it('rejects a forged/garbage token (401)', async () => {
    expect((await call('/organizations', { tok: 'not.a.jwt' })).status).toBe(401);
  });

  it('lists only the caller’s organizations', async () => {
    const res = await call('/organizations', { tok: await token(ACME_OWNER) });
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: { id: string }[] };
    expect(data.map((o) => o.id)).toEqual([ACME]);
  });

  it('denies selecting an org the caller is not a member of (403) [§15.2/§15.17]', async () => {
    const res = await call('/projects', { tok: await token(ACME_OWNER), org: GLOBEX });
    expect(res.status).toBe(403);
  });

  it('returns only the active org’s projects (RLS)', async () => {
    const res = await call('/projects', { tok: await token(ACME_OWNER), org: ACME });
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: { name: string }[] };
    expect(data).toHaveLength(1);
    expect(data[0].name).toBe('Acme Tower A');
  });

  it('site engineer may READ projects but NOT create (403) [§15.5/§15.6]', async () => {
    const tok = await token(ACME_ENGINEER);
    expect((await call('/projects', { tok, org: ACME })).status).toBe(200);
    const create = await call('/projects', {
      tok,
      org: ACME,
      method: 'POST',
      body: { name: 'Engineer should not create' },
    });
    expect(create.status).toBe(403);
  });

  it('owner may create a project (and it is tenant-scoped)', async () => {
    const tok = await token(ACME_OWNER);
    const res = await call('/projects', {
      tok,
      org: ACME,
      method: 'POST',
      body: { name: 'New Acme Project', type: 'residential' },
    });
    expect([200, 201]).toContain(res.status);
    const { data } = (await res.json()) as { data: { name: string } };
    expect(data.name).toBe('New Acme Project');

    // It is now visible in Acme's list (2 projects) ...
    const list = await call('/projects', { tok, org: ACME });
    const body = (await list.json()) as { data: unknown[] };
    expect(body.data).toHaveLength(2);

    // ... and NOT visible to Globex's owner.
    const globexTok = await token('bbbbbbb2-0000-0000-0000-000000000001');
    const globexList = await call('/projects', { tok: globexTok, org: GLOBEX });
    const globexBody = (await globexList.json()) as { data: { name: string }[] };
    expect(globexBody.data.map((p) => p.name)).not.toContain('New Acme Project');
  });
});
