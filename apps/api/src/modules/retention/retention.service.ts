import { ForbiddenException, Injectable } from '@nestjs/common';
import { DbService } from '../../db/db.service';
import { buildPlan, type RetentionResult } from './retention.util';

interface Ctx {
  orgId: string | null;
  userId: string;
}

/**
 * Prunes the org's high-volume, append-only operational tables past their
 * retention horizon. Runs tenant-scoped (RLS confines every DELETE to the org)
 * and is driven either on demand (POST /retention/run) or by the scheduled-jobs
 * runner (kind retention_sweep). Audit log and low-cardinality records are kept.
 */
@Injectable()
export class RetentionService {
  constructor(private readonly db: DbService) {}

  async run(ctx: Ctx): Promise<RetentionResult> {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    const plan = buildPlan(new Date());

    return this.db.withTenant({ orgId: ctx.orgId, userId: ctx.userId }, async (client) => {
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
