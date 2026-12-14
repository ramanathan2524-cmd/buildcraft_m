import { ForbiddenException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';

export interface Notification {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  // --- In-transaction emitters (called by other modules) -------------------

  /** Insert a notification for one user, using the caller's open transaction. */
  async emit(
    client: PoolClient,
    userId: string,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await client.query(
      `insert into notifications (org_id, user_id, type, payload)
         values (current_org_id(), $1, $2, $3)`,
      [userId, type, JSON.stringify(payload)],
    );
  }

  /**
   * Idempotent emit for recurring sweeps: a notification carrying a dedupe_key is
   * inserted at most once per (org, user, key). Returns true if a row was created,
   * false if an identical one already existed. Uses the caller's open transaction.
   *
   * We deliberately do NOT use `insert ... on conflict do nothing`. A sweep runs
   * as one user but fans out notifications to *other* users (e.g. the overdue-RFI
   * nudge goes to the assignee). The notifications INSERT policy is org-scoped so
   * such service inserts are allowed (see migration 0012), but ON CONFLICT
   * arbitration additionally evaluates the per-user SELECT/UPDATE policies
   * (`user_id = current_user_id()`) against the proposed row — which rejects a row
   * for anyone but the sweep-runner, failing with "new row violates row-level
   * security policy". Idempotency instead rides on the storage-level partial
   * unique index `uq_notifications_dedupe (org_id, user_id, dedupe_key)`, which is
   * enforced independently of RLS: a plain insert of a duplicate raises 23505,
   * which we swallow inside a savepoint and report as "already emitted".
   */
  async emitDeduped(
    client: PoolClient,
    userId: string,
    type: string,
    payload: Record<string, unknown>,
    dedupeKey: string,
  ): Promise<boolean> {
    await client.query('savepoint notif_dedupe');
    try {
      await client.query(
        `insert into notifications (org_id, user_id, type, payload, dedupe_key)
           values (current_org_id(), $1, $2, $3, $4)`,
        [userId, type, JSON.stringify(payload), dedupeKey],
      );
      await client.query('release savepoint notif_dedupe');
      return true;
    } catch (err) {
      await client.query('rollback to savepoint notif_dedupe');
      await client.query('release savepoint notif_dedupe');
      if ((err as { code?: string }).code === '23505') return false; // duplicate → idempotent no-op
      throw err;
    }
  }

  /**
   * Notify whoever can act on an approval step (a specific user, or every active
   * member holding a role), excluding one user (e.g. the actor/requester).
   */
  async emitToApprover(
    client: PoolClient,
    step: { approver_type: 'role' | 'user'; approver_ref: string },
    type: string,
    payload: Record<string, unknown>,
    excludeUserId?: string,
  ): Promise<void> {
    let recipients: string[];
    if (step.approver_type === 'user') {
      recipients = [step.approver_ref];
    } else {
      recipients = (
        await client.query(
          `select distinct m.user_id from memberships m
             join membership_roles mr on mr.membership_id = m.id
             join roles r on r.id = mr.role_id
            where r.key = $1 and m.org_id = current_org_id() and m.status = 'active'`,
          [step.approver_ref],
        )
      ).rows.map((x) => (x as { user_id: string }).user_id);
    }
    for (const uid of recipients) {
      if (uid && uid !== excludeUserId) await this.emit(client, uid, type, payload);
    }
  }

  // --- User-facing feed ----------------------------------------------------

  async listMine(ctx: Ctx, onlyUnread = false): Promise<Notification[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select id, type, payload, read_at, created_at from notifications
             where user_id = current_user_id() and org_id = current_org_id()
             ${onlyUnread ? 'and read_at is null' : ''}
             order by created_at desc limit 100`,
        )
        .then((r) => r.rows as Notification[]),
    );
  }

  async unreadCount(ctx: Ctx): Promise<number> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select count(*)::int as n from notifications
             where user_id = current_user_id() and org_id = current_org_id() and read_at is null`,
        )
        .then((r) => r.rows),
    );
    return (rows[0] as { n: number }).n;
  }

  async markRead(ctx: Ctx, id: string): Promise<void> {
    const orgId = this.requireOrg(ctx);
    await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(
        `update notifications set read_at = now()
           where id = $1 and user_id = current_user_id() and read_at is null`,
        [id],
      ),
    );
  }

  async markAllRead(ctx: Ctx): Promise<number> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(
        `update notifications set read_at = now()
           where user_id = current_user_id() and org_id = current_org_id() and read_at is null`,
      ),
    );
    return res.rowCount ?? 0;
  }

  // --- Device tokens (§15.9) ----------------------------------------------

  async registerDeviceToken(ctx: Ctx, platform: string, token: string): Promise<void> {
    await this.db.withUser(ctx.userId, (client) =>
      client.query(
        `insert into device_tokens (user_id, platform, token)
           values (current_user_id(), $1, $2)
         on conflict (user_id, token) do update set revoked_at = null`,
        [platform, token],
      ),
    );
  }

  async revokeDeviceToken(ctx: Ctx, token: string): Promise<void> {
    await this.db.withUser(ctx.userId, (client) =>
      client.query(
        `update device_tokens set revoked_at = now()
           where user_id = current_user_id() and token = $1`,
        [token],
      ),
    );
  }
}
