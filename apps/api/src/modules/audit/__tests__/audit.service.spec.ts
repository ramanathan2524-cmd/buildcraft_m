import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { AuditService } from '../audit.service';
import { DbService } from '../../../db/db.service';

/**
 * The audit service is mostly query assembly; the behaviour worth pinning is the
 * limit clamp, the hasMore-via-extra-row derivation, and the filter clauses it
 * builds. A capturing client records the SQL + params and returns a controlled
 * row set. The booted-app e2e exercises it against a real database.
 */
function svc(rowCount: number): { service: AuditService; seen: { sql: string; params: unknown[] } } {
  const seen = { sql: '', params: [] as unknown[] };
  const client = {
    async query(sql: string, params?: unknown[]) {
      if (sql.includes('from audit_log al')) {
        seen.sql = sql.replace(/\s+/g, ' ').trim();
        seen.params = params ?? [];
        return { rows: Array.from({ length: rowCount }, (_, i) => ({ id: `a${i}`, action: 'x.y', resource_type: 't', resource_id: null, actor_id: null, actor_name: null, actor_email: null, before: null, after: null, created_at: 't' })) };
      }
      return { rows: [] };
    },
  };
  const db = { withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client) } as unknown as DbService;
  return { service: new AuditService(db), seen };
}

const CTX = { orgId: 'org1', userId: 'u1' };

describe('AuditService', () => {
  it('clamps an oversized limit to 200 and reports hasMore when an extra row exists', async () => {
    const { service, seen } = svc(201); // limit+1 rows returned
    const res = await service.list(CTX, { limit: 500 });
    expect(res.limit).toBe(200);
    expect(res.items).toHaveLength(200);
    expect(res.hasMore).toBe(true);
    // the LIMIT parameter sent is limit+1 = 201
    expect(seen.params).toContain(201);
  });

  it('defaults the limit to 50 and reports hasMore false for a short page', async () => {
    const { service } = svc(10);
    const res = await service.list(CTX, {});
    expect(res.limit).toBe(50);
    expect(res.items).toHaveLength(10);
    expect(res.hasMore).toBe(false);
    expect(res.offset).toBe(0);
  });

  it('builds a prefix LIKE for the action family and passes the resource-type filter', async () => {
    const { service, seen } = svc(1);
    await service.list(CTX, { action: 'invoice.', resourceType: 'vendor_invoice' });
    expect(seen.sql).toContain('al.action like');
    expect(seen.params).toContain('invoice.%');
    expect(seen.params).toContain('vendor_invoice');
  });

  it('refuses when there is no active organization', async () => {
    const { service } = svc(0);
    await expect(service.list({ orgId: null, userId: 'u1' }, {})).rejects.toBeInstanceOf(ForbiddenException);
  });
});
