import { ForbiddenException, Injectable } from '@nestjs/common';
import { DbService } from '../../db/db.service';
import { ListSyncOperationsDto } from './dto/sync.dto';

interface Ctx {
  orgId: string | null;
  userId: string;
}

export interface SyncOperation {
  client_op_id: string;
  resource_type: string;
  status: string; // pending | applied | rejected | conflict
  detail: Record<string, unknown> | null;
  created_at: string;
}

/** What the client needs to drain one queued op from its local store. */
export interface ReconcileResult {
  clientOpId: string;
  known: boolean; // the server has a record of this op at all
  status: string | null; // its sync status, or null when unknown
  resourceType: string | null;
  resourceId: string | null; // the server-assigned id, extracted from detail
}

/**
 * Pull the first UUID-shaped value off a sync_operations.detail payload. Each
 * module records its own key (`{ taskId }`, `{ incidentId }`, `{ issueId }`…),
 * so we look for any string value under a key ending in "id" rather than hard-
 * coding the per-resource shape. Returns the first match in insertion order.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function resourceIdFromDetail(detail: Record<string, unknown> | null): string | null {
  if (!detail) return null;
  for (const [key, value] of Object.entries(detail)) {
    if (typeof value === 'string' && /id$/i.test(key) && UUID_RE.test(value)) return value;
  }
  // Fall back to any UUID-shaped string value at all.
  for (const value of Object.values(detail)) {
    if (typeof value === 'string' && UUID_RE.test(value)) return value;
  }
  return null;
}

@Injectable()
export class SyncService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  /**
   * Reconcile a batch of client op-ids against the server's record. For each id
   * the client learns whether the op landed (and the resource id it produced) or
   * is unknown — meaning the server never saw it and the client should replay the
   * mutation (with the same Idempotency-Key, so the replay stays safe). Read-only
   * and idempotent; scoped to the caller's own ops by current_user_id() + RLS.
   */
  async reconcile(ctx: Ctx, clientOpIds: string[]): Promise<{ results: ReconcileResult[]; applied: number; unknown: number }> {
    const orgId = this.requireOrg(ctx);
    // De-dupe while preserving the caller's order, so the response maps 1:1.
    const unique = Array.from(new Set(clientOpIds));

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const rows = (
        await client.query(
          `select client_op_id, resource_type, status, detail
             from sync_operations
            where user_id = current_user_id() and client_op_id = any($1::text[])`,
          [unique],
        )
      ).rows as { client_op_id: string; resource_type: string; status: string; detail: Record<string, unknown> | null }[];

      const byId = new Map(rows.map((r) => [r.client_op_id, r]));
      let applied = 0;
      let unknown = 0;
      const results: ReconcileResult[] = unique.map((clientOpId) => {
        const r = byId.get(clientOpId);
        if (!r) {
          unknown += 1;
          return { clientOpId, known: false, status: null, resourceType: null, resourceId: null };
        }
        if (r.status === 'applied') applied += 1;
        return {
          clientOpId,
          known: true,
          status: r.status,
          resourceType: r.resource_type,
          resourceId: resourceIdFromDetail(r.detail),
        };
      });
      return { results, applied, unknown };
    });
  }

  /**
   * The caller's own recent sync operations, newest first. A surface for the app
   * (and support) to inspect what the offline queue has committed. Offset paged
   * with a derived hasMore flag.
   */
  async listOperations(
    ctx: Ctx,
    f: ListSyncOperationsDto,
  ): Promise<{ items: SyncOperation[]; limit: number; offset: number; hasMore: boolean }> {
    const orgId = this.requireOrg(ctx);
    const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
    const offset = Math.max(f.offset ?? 0, 0);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const where: string[] = ['user_id = current_user_id()'];
      const params: unknown[] = [];
      if (f.resourceType) { params.push(f.resourceType); where.push(`resource_type = $${params.length}`); }
      if (f.status) { params.push(f.status); where.push(`status = $${params.length}`); }
      params.push(limit + 1);
      const limitIdx = params.length;
      params.push(offset);
      const rows = (
        await client.query(
          `select client_op_id, resource_type, status, detail, created_at
             from sync_operations
            where ${where.join(' and ')}
            order by created_at desc, client_op_id desc
            limit $${limitIdx} offset $${params.length}`,
          params,
        )
      ).rows as SyncOperation[];
      const hasMore = rows.length > limit;
      return { items: hasMore ? rows.slice(0, limit) : rows, limit, offset, hasMore };
    });
  }
}
