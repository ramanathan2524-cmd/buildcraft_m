import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient, types } from 'pg';

// This codebase was written assuming Postgres date/time columns arrive as
// strings — it slices `YYYY-MM-DD`, regex-matches ISO prefixes and calls
// Date.parse on them, and never calls Date methods on a raw column value. But
// node-postgres parses date/timestamp columns into JS Date objects by default,
// which breaks all of that (and, for `date`, shifts the calendar day off UTC).
// Return the raw text for every date/time OID so the driver matches the code's
// single, consistent assumption:
//   1082 date, 1114 timestamp (no tz), 1184 timestamptz.
// (A verified audit found no code that calls Date methods directly on a column
// value, so returning strings is safe.)
types.setTypeParser(1082, (v) => v);
types.setTypeParser(1114, (v) => v);
types.setTypeParser(1184, (v) => v);

/**
 * Database access via the RESTRICTED runtime role (DATABASE_URL). RLS applies.
 *
 * SECURITY: tenant context is set with `SET LOCAL` INSIDE the same transaction
 * as the protected queries, so it cannot leak across pooled connections. Never
 * set tenant context at the session level. A query that needs a tenant but has
 * no orgId must not run — callers pass the resolved orgId explicitly.
 */
@Injectable()
export class DbService implements OnModuleDestroy {
  private readonly pool: Pool;

  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL is not set — refusing to start.');
    }
    this.pool = new Pool({
      connectionString,
      max: 10,
      // Supavisor transaction pooling: disable prepared statements.
      // (Verify driver compatibility — see ADR-0001.)
      statement_timeout: 15_000,
    });
  }

  /**
   * Run `fn` inside a transaction with tenant context applied via SET LOCAL.
   * All queries inside see `current_org_id()` / `current_user_id()` and are
   * filtered by RLS. Rolls back on error.
   */
  async withTenant<T>(
    ctx: { orgId: string; userId: string },
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    if (!ctx.orgId) {
      // Deny-by-default: never run a tenant-scoped query without an org.
      throw new Error('withTenant called without an orgId');
    }
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      // set_config(..., true) => LOCAL to this transaction only.
      await client.query("select set_config('app.current_org', $1, true)", [ctx.orgId]);
      await client.query("select set_config('app.current_user', $1, true)", [ctx.userId]);
      const result = await fn(client);
      await client.query('commit');
      return result;
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Run `fn` inside a transaction with arbitrary `app.*` settings applied via
   * SET LOCAL (pooling-safe). Used by onboarding/invitation flows that set
   * app.invite_token / app.invite_email / app.current_user, and may set
   * app.current_org mid-transaction once an org is known. Values are set with
   * parameterized set_config — never string-concatenated into SQL.
   */
  async withSettings<T>(
    settings: Record<string, string>,
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      for (const [key, value] of Object.entries(settings)) {
        await client.query('select set_config($1, $2, true)', [key, value]);
      }
      const result = await fn(client);
      await client.query('commit');
      return result;
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Non-tenant query with NO tenant context set. Use ONLY for context-free
   * operations (health `select 1`). RLS still applies to the runtime role, so
   * this cannot read tenant rows — a safe default.
   */
  async query<R extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params: unknown[] = [],
  ): Promise<R[]> {
    const res = await this.pool.query(text, params as never[]);
    return res.rows as R[];
  }

  /**
   * Run `fn` with ONLY the user context set (no org), inside a transaction.
   * Used at auth time to resolve which orgs a user is an active member of —
   * the `memberships_self_sel` RLS policy lets a user read their own rows.
   */
  async withUser<T>(userId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      await client.query("select set_config('app.current_user', $1, true)", [userId]);
      const result = await fn(client);
      await client.query('commit');
      return result;
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
