import { ForbiddenException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { UpdateRetentionSettingsDto } from './dto/retention.dto';
import {
  buildPlan,
  DEFAULT_RETENTION,
  policyFromRow,
  type RetentionPolicy,
  type RetentionResult,
  type RetentionSettingsRow,
} from './retention.util';

interface Ctx {
  orgId: string | null;
  userId: string;
}

const SETTINGS_COLS = `api_key_usage_days, webhook_delivery_days, job_run_days`;

/**
 * Prunes the org's high-volume, append-only operational tables past their
 * retention horizon. Runs tenant-scoped (RLS confines every DELETE to the org)
 * and is driven either on demand (POST /retention/run) or by the scheduled-jobs
 * runner (kind retention_sweep). Audit log and low-cardinality records are kept.
 */
@Injectable()
export class RetentionService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async loadPolicy(client: PoolClient): Promise<RetentionPolicy> {
    const row = (await client.query(`select ${SETTINGS_COLS} from retention_settings limit 1`)).rows[0] as
      | RetentionSettingsRow
      | undefined;
    return policyFromRow(row);
  }

  /** The org's effective policy — its stored row, falling back to the code defaults. */
  async getSettings(ctx: Ctx): Promise<RetentionPolicy & { defaults: RetentionPolicy }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const policy = await this.loadPolicy(client);
      return { ...policy, defaults: { ...DEFAULT_RETENTION } };
    });
  }

  async updateSettings(ctx: Ctx, dto: UpdateRetentionSettingsDto): Promise<RetentionPolicy> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = await this.loadPolicy(client);
      const next: RetentionPolicy = {
        apiKeyUsageDays: dto.apiKeyUsageDays ?? current.apiKeyUsageDays,
        webhookDeliveryDays: dto.webhookDeliveryDays ?? current.webhookDeliveryDays,
        jobRunDays: dto.jobRunDays ?? current.jobRunDays,
      };
      await client.query(
        `insert into retention_settings (org_id, api_key_usage_days, webhook_delivery_days, job_run_days, updated_by)
           values (current_org_id(), $1, $2, $3, current_user_id())
         on conflict (org_id) do update set
           api_key_usage_days = excluded.api_key_usage_days,
           webhook_delivery_days = excluded.webhook_delivery_days,
           job_run_days = excluded.job_run_days,
           updated_by = current_user_id(),
           version = retention_settings.version + 1`,
        [next.apiKeyUsageDays, next.webhookDeliveryDays, next.jobRunDays],
      );
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), current_user_id(), 'retention.configure', 'retention', null, $1::jsonb)`,
        [JSON.stringify(next)],
      );
      return next;
    });
  }

  async run(ctx: Ctx): Promise<RetentionResult> {
    const orgId = this.requireOrg(ctx);

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const plan = buildPlan(new Date(), await this.loadPolicy(client));
      const usage = await client.query(`delete from api_key_usage where window_start < $1`, [plan.apiKeyUsage]);
      const deliveries = await client.query(
        `delete from webhook_deliveries where status in ('success','exhausted') and created_at < $1`,
        [plan.webhookDeliveries],
      );
      const runs = await client.query(`delete from scheduled_job_runs where created_at < $1`, [plan.jobRuns]);

      const result: RetentionResult = {
        apiKeyUsage: usage.rowCount ?? 0,
        webhookDeliveries: deliveries.rowCount ?? 0,
        jobRuns: runs.rowCount ?? 0,
      };
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
           values (current_org_id(), current_user_id(), 'retention.sweep', 'retention', null, $1::jsonb)`,
        [JSON.stringify(result)],
      );
      return result;
    });
  }
}
