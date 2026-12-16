import { ForbiddenException, Injectable } from '@nestjs/common';
import { DbService } from '../../db/db.service';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { AlertsService } from '../portfolio/alerts.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import { RetentionService } from '../retention/retention.service';
import { ReportsService } from '../reports/reports.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { JobKind, UpsertJobDto } from './dto/scheduled-jobs.dto';

export interface ScheduledJob {
  id: string;
  kind: string;
  enabled: boolean;
  frequency_hours: number;
  next_run_at: string;
  last_run_at: string | null;
  last_status: string | null;
  version: number;
  created_at: string;
}

export interface JobRun {
  id: string;
  job_id: string | null;
  kind: string;
  status: string;
  detail: Record<string, unknown> | null;
  error: string | null;
  started_at: string;
  finished_at: string;
}

export interface TickResult {
  jobId: string;
  kind: string;
  status: 'success' | 'error';
  detail: Record<string, unknown> | null;
  error: string | null;
}

const J_COLS = `id, kind, enabled, frequency_hours, next_run_at, last_run_at, last_status, version, created_at`;
const RUN_COLS = `id, job_id, kind, status, detail, error, started_at, finished_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class ScheduledJobsService {
  constructor(
    private readonly db: DbService,
    private readonly maintenance: MaintenanceService,
    private readonly alerts: AlertsService,
    private readonly webhooks: WebhooksService,
    private readonly retention: RetentionService,
    private readonly reports: ReportsService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  async list(ctx: Ctx): Promise<{ jobs: ScheduledJob[]; recentRuns: JobRun[] }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const jobs = (await client.query(`select ${J_COLS} from scheduled_jobs order by kind`)).rows as ScheduledJob[];
      const recentRuns = (
        await client.query(`select ${RUN_COLS} from scheduled_job_runs order by created_at desc limit 20`)
      ).rows as JobRun[];
      return { jobs, recentRuns };
    });
  }

  /** Create or update the schedule for a job kind (one per org). */
  async upsert(ctx: Ctx, dto: UpsertJobDto): Promise<ScheduledJob> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (
        await client.query(
          `insert into scheduled_jobs (org_id, kind, enabled, frequency_hours, created_by)
             values (current_org_id(), $1, coalesce($2, true), coalesce($3, 24), current_user_id())
           on conflict (org_id, kind) do update set
             enabled = coalesce($2, scheduled_jobs.enabled),
             frequency_hours = coalesce($3, scheduled_jobs.frequency_hours),
             version = scheduled_jobs.version + 1
           returning ${J_COLS}`,
          [dto.kind, dto.enabled ?? null, dto.frequencyHours ?? null],
        )
      ).rows[0] as ScheduledJob;
      return row;
    });
  }

  /**
   * Run every due, enabled job for the active org. The claiming UPDATE advances
   * next_run_at in the same statement, so an overlapping tick cannot pick the same
   * job up again. Each claimed job is dispatched to its handler (its own
   * transaction), then its outcome is appended to the run log.
   */
  async tick(ctx: Ctx): Promise<{ ran: number; results: TickResult[] }> {
    const orgId = this.requireOrg(ctx);

    // Phase 1 — atomically claim due jobs and push their next run forward.
    const claimed = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `update scheduled_jobs
              set last_run_at = now(),
                  next_run_at = now() + make_interval(hours => frequency_hours),
                  version = version + 1
            where org_id = current_org_id() and enabled and next_run_at <= now()
            returning id, kind`,
        )
        .then((r) => r.rows as { id: string; kind: JobKind }[]),
    );

    const results: TickResult[] = [];
    for (const job of claimed) {
      const startedAt = new Date().toISOString();
      let status: 'success' | 'error' = 'success';
      let detail: Record<string, unknown> | null = null;
      let error: string | null = null;
      try {
        detail = await this.dispatch(ctx, job.kind);
      } catch (e) {
        status = 'error';
        error = e instanceof Error ? e.message : String(e);
      }

      // Phase 3 — append the run-log row and record the job's last status.
      await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
        await client.query(
          `insert into scheduled_job_runs (org_id, job_id, kind, status, detail, error, started_at)
             values (current_org_id(), $1, $2, $3, $4, $5, $6)`,
          [job.id, job.kind, status, detail ? JSON.stringify(detail) : null, error, startedAt],
        );
        await client.query(
          `update scheduled_jobs set last_status = $2, last_detail = $3 where id = $1`,
          [job.id, status, detail ? JSON.stringify(detail) : null],
        );
      });

      results.push({ jobId: job.id, kind: job.kind, status, detail, error });
    }

    return { ran: results.length, results };
  }

  /** Phase 2 — run one job kind's handler and return a compact summary for the log. */
  private async dispatch(ctx: Ctx, kind: JobKind): Promise<Record<string, unknown>> {
    if (kind === 'ppm_run') {
      const out = await this.maintenance.run(ctx);
      return { created: out.created.length };
    }
    if (kind === 'webhook_dispatch') {
      return { ...(await this.webhooks.dispatch(ctx)) };
    }
    if (kind === 'retention_sweep') {
      return { ...(await this.retention.run(ctx)) };
    }
    if (kind === 'report_snapshot') {
      const snap = await this.reports.capture(ctx, 'scheduled');
      return { snapshotId: snap.id, attentionItems: snap.payload.headline.attentionItems };
    }
    if (kind === 'subscription_billing') {
      return { ...(await this.subscriptions.autoRenew(ctx)) };
    }
    // portfolio_alerts
    const out = await this.alerts.run(ctx);
    return { ...out };
  }
}
