import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DbService } from '../../db/db.service';
import { LeadsService } from '../leads/leads.service';
import { PortfolioService } from '../portfolio/portfolio.service';
import { buildReportSnapshot, type ReportSnapshotPayload } from './reports.util';

export interface ReportSnapshot {
  id: string;
  source: string;
  generated_at: string;
  payload: ReportSnapshotPayload;
  created_at: string;
}

interface Ctx {
  orgId: string | null;
  userId: string;
}

const COLS = `id, source, generated_at, payload, created_at`;

@Injectable()
export class ReportsService {
  constructor(
    private readonly db: DbService,
    private readonly portfolio: PortfolioService,
    private readonly leads: LeadsService,
  ) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  /**
   * Compute a point-in-time report — the portfolio overview folded together
   * with the lead pipeline — and persist it. `source` records whether a person
   * asked for it or the scheduled-jobs runner did.
   */
  async capture(ctx: Ctx, source: 'manual' | 'scheduled' = 'manual'): Promise<ReportSnapshot> {
    const orgId = this.requireOrg(ctx);
    const overview = await this.portfolio.overview(ctx);
    const pipeline = await this.leads.pipeline(ctx);
    const payload = buildReportSnapshot(overview, pipeline);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      return (
        await client.query(
          `insert into report_snapshots (org_id, source, generated_at, payload, created_by)
             values (current_org_id(), $1, $2, $3, current_user_id())
           returning ${COLS}`,
          [source, payload.generatedAt, JSON.stringify(payload)],
        )
      ).rows[0] as ReportSnapshot;
    });
  }

  async list(ctx: Ctx): Promise<ReportSnapshot[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${COLS} from report_snapshots order by generated_at desc limit 50`)
        .then((r) => r.rows as ReportSnapshot[]),
    );
  }

  async get(ctx: Ctx, id: string): Promise<ReportSnapshot> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (await client.query(`select ${COLS} from report_snapshots where id = $1`, [id])).rows[0] as
        | ReportSnapshot
        | undefined;
      if (!row) throw new NotFoundException('Report snapshot not found');
      return row;
    });
  }
}
