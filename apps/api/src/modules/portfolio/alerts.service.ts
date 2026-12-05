import { ForbiddenException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { NotificationsService } from '../notifications/notifications.service';

/** Horizon for "expiring soon" warranty / DLP alerts, in days. */
const HORIZON_DAYS = 90;

export interface AlertsSummary {
  date: string;
  recipients: { assetManagers: number; ppmPlanners: number; apiKeyManagers: number };
  subjects: {
    warrantyExpiring: number;
    dlpExpiring: number;
    workOrdersOverdue: number;
    schedulesOverdue: number;
    apiKeysExpiring: number;
  };
  notificationsCreated: number;
}

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class AlertsService {
  constructor(
    private readonly db: DbService,
    private readonly notifications: NotificationsService,
  ) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  /**
   * Sweep the org for warranty / DLP expiry (within the horizon) and overdue PPM
   * (work orders and schedules), and notify the members who can act — asset
   * managers for warranties, PPM planners for maintenance. Idempotent per day via
   * a dedupe key, so a daily run alerts at most once per subject per recipient.
   */
  async run(ctx: Ctx): Promise<AlertsSummary> {
    const orgId = this.requireOrg(ctx);
    const today = new Date().toISOString().slice(0, 10);

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const assetManagers = await this.membersWithPermission(client, 'asset:manage');
      const ppmPlanners = await this.membersWithPermission(client, 'maintenance:plan');
      const apiKeyManagers = await this.membersWithPermission(client, 'apikey:manage');

      let created = 0;
      const fanOut = async (
        recipients: string[],
        type: string,
        key: string,
        payload: Record<string, unknown>,
      ) => {
        for (const uid of recipients) {
          if (await this.notifications.emitDeduped(client, uid, type, { ...payload, date: today }, `${key}:${today}`)) {
            created += 1;
          }
        }
      };

      // Warranties expiring within the horizon.
      const warranty = (
        await client.query(
          `select id, tag, project_id, warranty_end, (warranty_end - current_date) as days_left
             from assets
            where status = 'active' and warranty_end is not null
              and warranty_end between current_date and current_date + $1`,
          [HORIZON_DAYS],
        )
      ).rows as { id: string; tag: string; project_id: string; warranty_end: string; days_left: number }[];
      for (const a of warranty) {
        await fanOut(assetManagers, 'asset.warranty_expiring', `warranty:${a.id}`, {
          assetId: a.id, tag: a.tag, projectId: a.project_id, warrantyEnd: a.warranty_end, daysLeft: Number(a.days_left),
        });
      }

      // Defect-liability periods expiring within the horizon.
      const dlp = (
        await client.query(
          `select id, tag, project_id, defect_liability_until as until, (defect_liability_until - current_date) as days_left
             from assets
            where status = 'active' and defect_liability_until is not null
              and defect_liability_until between current_date and current_date + $1`,
          [HORIZON_DAYS],
        )
      ).rows as { id: string; tag: string; project_id: string; until: string; days_left: number }[];
      for (const a of dlp) {
        await fanOut(assetManagers, 'asset.dlp_expiring', `dlp:${a.id}`, {
          assetId: a.id, tag: a.tag, projectId: a.project_id, dlpUntil: a.until, daysLeft: Number(a.days_left),
        });
      }

      // Overdue PPM work orders (still open, past due).
      const woOverdue = (
        await client.query(
          `select w.id, w.code, w.due_date, a.project_id
             from maintenance_work_orders w join assets a on a.id = w.asset_id
            where w.status = 'open' and w.due_date < current_date`,
        )
      ).rows as { id: string; code: string; due_date: string; project_id: string }[];
      for (const w of woOverdue) {
        await fanOut(ppmPlanners, 'maintenance.workorder_overdue', `wo_overdue:${w.id}`, {
          workOrderId: w.id, code: w.code, projectId: w.project_id, dueDate: w.due_date,
        });
      }

      // Overdue PPM schedules (active, next occurrence past due — e.g. never run).
      const schedOverdue = (
        await client.query(
          `select s.id, s.code, s.next_due, a.project_id
             from maintenance_schedules s join assets a on a.id = s.asset_id
            where s.status = 'active' and s.next_due < current_date`,
        )
      ).rows as { id: string; code: string; next_due: string; project_id: string }[];
      for (const s of schedOverdue) {
        await fanOut(ppmPlanners, 'maintenance.schedule_overdue', `sched_overdue:${s.id}`, {
          scheduleId: s.id, code: s.code, projectId: s.project_id, nextDue: s.next_due,
        });
      }

      // API keys expiring within the horizon (not yet revoked).
      const keysExpiring = (
        await client.query(
          `select id, name, prefix, expires_at, (expires_at::date - current_date) as days_left
             from api_keys
            where revoked_at is null and expires_at is not null
              and expires_at between now() and now() + make_interval(days => $1)`,
          [HORIZON_DAYS],
        )
      ).rows as { id: string; name: string; prefix: string; expires_at: string; days_left: number }[];
      for (const k of keysExpiring) {
        await fanOut(apiKeyManagers, 'apikey.expiring', `apikey_expiring:${k.id}`, {
          apiKeyId: k.id, name: k.name, prefix: k.prefix, expiresAt: k.expires_at, daysLeft: Number(k.days_left),
        });
      }

      return {
        date: today,
        recipients: { assetManagers: assetManagers.length, ppmPlanners: ppmPlanners.length, apiKeyManagers: apiKeyManagers.length },
        subjects: {
          warrantyExpiring: warranty.length,
          dlpExpiring: dlp.length,
          workOrdersOverdue: woOverdue.length,
          schedulesOverdue: schedOverdue.length,
          apiKeysExpiring: keysExpiring.length,
        },
        notificationsCreated: created,
      };
    });
  }

  /** Active members whose roles grant a given permission key. */
  private async membersWithPermission(client: PoolClient, permissionKey: string): Promise<string[]> {
    const rows = (
      await client.query(
        `select distinct m.user_id
           from memberships m
           join membership_roles mr on mr.membership_id = m.id
           join role_permissions rp on rp.role_id = mr.role_id
           join permissions p on p.id = rp.permission_id
          where m.org_id = current_org_id() and m.status = 'active' and p.key = $1`,
        [permissionKey],
      )
    ).rows as { user_id: string }[];
    return rows.map((r) => r.user_id).filter(Boolean);
  }
}
