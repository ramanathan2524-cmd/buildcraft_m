import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { GenerateReportDto, UpdateReportDto } from './dto/daily-report.dto';
import { reportCoverage, type ReportCoverage, type ReportCoverageRow } from './daily-reports.util';

export interface DailyReport {
  id: string;
  project_id: string;
  report_date: string;
  status: string;
  summary: string | null;
  weather: string | null;
  metrics: Record<string, number>;
  prepared_by: string | null;
  submitted_by: string | null;
  version: number;
}

const COLS = `id, project_id, report_date, status, summary, weather, metrics,
  prepared_by, submitted_by, version`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class DailyReportsService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async isProjectMember(client: PoolClient, projectId: string, userId: string): Promise<boolean> {
    return (
      (
        await client.query(
          `select 1 from project_members where project_id = $1 and user_id = $2 and status = 'active' limit 1`,
          [projectId, userId],
        )
      ).rows.length > 0
    );
  }

  /** Consolidate the day's authorized site data into a metrics snapshot. */
  private async computeMetrics(
    client: PoolClient,
    projectId: string,
    date: string,
  ): Promise<Record<string, number>> {
    const q = async (sql: string): Promise<number> =>
      Number(((await client.query(sql, [projectId, date])).rows[0] as { n: string }).n);

    return {
      attendance_count: await q(
        `select count(*)::text n from attendance where project_id = $1 and check_in_at::date = $2::date`,
      ),
      tasks_completed: await q(
        `select count(*)::text n from tasks where project_id = $1 and status in ('done','verified') and updated_at::date = $2::date`,
      ),
      issues_raised: await q(
        `select count(*)::text n from issues where project_id = $1 and created_at::date = $2::date`,
      ),
      safety_incidents: await q(
        `select count(*)::text n from safety_incidents where project_id = $1 and created_at::date = $2::date`,
      ),
      inspections: await q(
        `select count(*)::text n from inspections where project_id = $1 and created_at::date = $2::date`,
      ),
      media_uploaded: await q(
        `select count(*)::text n from media_assets where project_id = $1 and created_at::date = $2::date`,
      ),
    };
  }

  /**
   * Create-or-refresh the draft report for a project+date. A submitted report is
   * returned as-is (never silently overwritten).
   */
  async generate(ctx: Ctx, dto: GenerateReportDto): Promise<DailyReport> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
        throw new ForbiddenException('Not a member of this project');
      }
      const existing = (
        await client.query(`select ${COLS} from daily_reports where project_id = $1 and report_date = $2::date`, [
          dto.projectId,
          dto.reportDate,
        ])
      ).rows[0] as DailyReport | undefined;

      if (existing && existing.status === 'submitted') return existing;

      const metrics = await this.computeMetrics(client, dto.projectId, dto.reportDate);

      if (existing) {
        return (
          await client.query(
            `update daily_reports set metrics = $2, version = version + 1 where id = $1 returning ${COLS}`,
            [existing.id, JSON.stringify(metrics)],
          )
        ).rows[0] as DailyReport;
      }
      return (
        await client.query(
          `insert into daily_reports (org_id, project_id, report_date, prepared_by, metrics)
             values (current_org_id(), $1, $2::date, current_user_id(), $3) returning ${COLS}`,
          [dto.projectId, dto.reportDate, JSON.stringify(metrics)],
        )
      ).rows[0] as DailyReport;
    });
  }

  async list(ctx: Ctx, projectId: string): Promise<DailyReport[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${COLS} from daily_reports where project_id = $1 order by report_date desc`, [projectId])
        .then((r) => r.rows as DailyReport[]),
    );
  }

  /**
   * Daily-report coverage for one project over the last `days` calendar days
   * (ending today, UTC): how many days were filed, left in draft, or missed.
   * `days` is clamped to 1..180.
   */
  async coverage(ctx: Ctx, projectId: string, days: number): Promise<ReportCoverage> {
    const orgId = this.requireOrg(ctx);
    const span = Math.min(180, Math.max(1, Number.isFinite(days) ? Math.trunc(days) : 30));
    const endE = Date.UTC(
      new Date().getUTCFullYear(),
      new Date().getUTCMonth(),
      new Date().getUTCDate(),
    );
    const start = new Date(endE - (span - 1) * 86_400_000).toISOString().slice(0, 10);
    const end = new Date(endE).toISOString().slice(0, 10);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select to_char(report_date, 'YYYY-MM-DD') as report_date, status from daily_reports
             where project_id = $1 and report_date between $2::date and $3::date`,
          [projectId, start, end],
        )
        .then((r) => r.rows as ReportCoverageRow[]),
    );
    return reportCoverage(rows, { start, end });
  }

  async get(ctx: Ctx, id: string): Promise<DailyReport> {
    const orgId = this.requireOrg(ctx);
    const r = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${COLS} from daily_reports where id = $1`, [id]).then((x) => x.rows[0] as DailyReport | undefined),
    );
    if (!r) throw new NotFoundException('Daily report not found');
    return r;
  }

  async update(ctx: Ctx, id: string, dto: UpdateReportDto, expectedVersion: number): Promise<DailyReport> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from daily_reports where id = $1`, [id]))
        .rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Daily report not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Report changed — refetch and retry');
      if (cur.status !== 'draft') throw new ConflictException('Only draft reports can be edited');

      const updated = (
        await client.query(
          `update daily_reports set summary = coalesce($2, summary), weather = coalesce($3, weather),
             version = version + 1 where id = $1 and version = $4 returning ${COLS}`,
          [id, dto.summary ?? null, dto.weather ?? null, expectedVersion],
        )
      ).rows[0] as DailyReport | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  /** Supervisor review + submit (requires report:submit, enforced by guard). */
  async submit(ctx: Ctx, id: string, expectedVersion: number): Promise<DailyReport> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from daily_reports where id = $1`, [id]))
        .rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Daily report not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Report changed — refetch and retry');
      if (cur.status !== 'draft') throw new BadRequestException('Report is not a draft');

      const updated = (
        await client.query(
          `update daily_reports set status = 'submitted', submitted_by = current_user_id(),
             submitted_at = now(), version = version + 1 where id = $1 and version = $2 returning ${COLS}`,
          [id, expectedVersion],
        )
      ).rows[0] as DailyReport | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), 'daily_report.submit', 'daily_report', $1)`,
        [id],
      );
      return updated;
    });
  }
}
