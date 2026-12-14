import { ForbiddenException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { buildActionRollup, type ActionRollup } from './portfolio.util';
import type { RfiWorklistRow } from '../rfis/rfis.util';
import type { SubmittalWorklistRow } from '../submittals/submittals.util';
import type { NcrWorklistRow } from '../ncrs/ncrs.util';

/** How many days ahead counts as "expiring soon" for warranty / DLP. */
const HORIZON_DAYS = 90;

export interface ProjectRollup {
  projectId: string;
  projectName: string;
  assets: number;
  assetsActive: number;
  warrantyExpiring: number;
  dlpExpiring: number;
  openDefects: number;
  schedulesActive: number;
  overdueSchedules: number;
  openWorkOrders: number;
  overdueWorkOrders: number;
  handover: { draft: number; issued: number; accepted: number; rejected: number };
  openNcrs: number;
  openIssues: number;
}

export interface PortfolioOverview {
  generatedAt: string;
  horizonDays: number;
  totals: {
    projects: number;
    assets: number;
    assetsActive: number;
    warrantyExpiring: number;
    dlpExpiring: number;
    openDefects: number;
    defectsBySeverity: { critical: number; high: number; medium: number; low: number };
    schedulesActive: number;
    overdueSchedules: number;
    openWorkOrders: number;
    overdueWorkOrders: number;
    handover: { draft: number; issued: number; accepted: number; rejected: number };
    openNcrs: number;
    openIssues: number;
  };
  byProject: ProjectRollup[];
}

interface Ctx {
  orgId: string | null;
  userId: string;
}

const n = (v: unknown): number => Number(v ?? 0);

@Injectable()
export class PortfolioService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  async overview(ctx: Ctx): Promise<PortfolioOverview> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      // Active, non-deleted projects seed the rollup; metrics for any other
      // project are ignored so the portfolio reflects the live book of work.
      const projects = (
        await client.query(`select id, name from projects where status = 'active' and deleted_at is null order by name`)
      ).rows as { id: string; name: string }[];

      const map = new Map<string, ProjectRollup>();
      for (const p of projects) {
        map.set(p.id, {
          projectId: p.id, projectName: p.name,
          assets: 0, assetsActive: 0, warrantyExpiring: 0, dlpExpiring: 0,
          openDefects: 0, schedulesActive: 0, overdueSchedules: 0, openWorkOrders: 0, overdueWorkOrders: 0,
          handover: { draft: 0, issued: 0, accepted: 0, rejected: 0 },
          openNcrs: 0, openIssues: 0,
        });
      }

      const severity = { critical: 0, high: 0, medium: 0, low: 0 };

      await this.foldAssets(client, map);
      await this.foldDefects(client, map, severity);
      await this.foldSchedules(client, map);
      await this.foldWorkOrders(client, map);
      await this.foldHandover(client, map);
      await this.foldStatusCount(client, map, 'ncrs', 'openNcrs');
      await this.foldStatusCount(client, map, 'issues', 'openIssues');

      const byProject = [...map.values()];
      const totals = byProject.reduce(
        (t, r) => {
          t.assets += r.assets; t.assetsActive += r.assetsActive;
          t.warrantyExpiring += r.warrantyExpiring; t.dlpExpiring += r.dlpExpiring;
          t.openDefects += r.openDefects;
          t.schedulesActive += r.schedulesActive; t.overdueSchedules += r.overdueSchedules;
          t.openWorkOrders += r.openWorkOrders; t.overdueWorkOrders += r.overdueWorkOrders;
          t.handover.draft += r.handover.draft; t.handover.issued += r.handover.issued;
          t.handover.accepted += r.handover.accepted; t.handover.rejected += r.handover.rejected;
          t.openNcrs += r.openNcrs; t.openIssues += r.openIssues;
          return t;
        },
        {
          projects: byProject.length,
          assets: 0, assetsActive: 0, warrantyExpiring: 0, dlpExpiring: 0,
          openDefects: 0, defectsBySeverity: severity,
          schedulesActive: 0, overdueSchedules: 0, openWorkOrders: 0, overdueWorkOrders: 0,
          handover: { draft: 0, issued: 0, accepted: 0, rejected: 0 },
          openNcrs: 0, openIssues: 0,
        },
      );

      return {
        generatedAt: new Date().toISOString(),
        horizonDays: HORIZON_DAYS,
        totals,
        byProject,
      };
    });
  }

  /**
   * The unified action rollup: overdue / due-soon counts across the three
   * date-driven work cycles (RFI responses, submittal reviews, NCR close-outs)
   * per active project and in total. The maths is the pure buildActionRollup,
   * which reuses the same worklist builders the per-module endpoints use.
   */
  async actionItems(ctx: Ctx): Promise<ActionRollup & { generatedAt: string }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const projects = (
        await client.query(`select id, name from projects where status = 'active' and deleted_at is null order by name`)
      ).rows as { id: string; name: string }[];

      const rfis = (
        await client.query(
          `select id, number, subject, project_id, priority, assignee_id, status, due_date, answered_at
             from rfis where status = 'open' and due_date is not null`,
        )
      ).rows as RfiWorklistRow[];

      const submittals = (
        await client.query(
          `select id, number, title, project_id, submittal_type, ball_in_court, status, required_by
             from submittals where status = 'open' and required_by is not null`,
        )
      ).rows as SubmittalWorklistRow[];

      const ncrs = (
        await client.query(
          `select id, number, title, project_id, severity, assignee_id, status, due_date
             from ncrs where status in ('open','in_progress') and due_date is not null`,
        )
      ).rows as NcrWorklistRow[];

      return {
        generatedAt: new Date().toISOString(),
        ...buildActionRollup({ projects, rfis, submittals, ncrs }, new Date().toISOString()),
      };
    });
  }

  private hit(map: Map<string, ProjectRollup>, projectId: string): ProjectRollup | undefined {
    return map.get(projectId);
  }

  private async foldAssets(client: PoolClient, map: Map<string, ProjectRollup>): Promise<void> {
    const rows = (
      await client.query(
        `select project_id,
           count(*) as total,
           count(*) filter (where status = 'active') as active,
           count(*) filter (where warranty_end is not null and warranty_end between current_date and current_date + $1::int) as warranty_exp,
           count(*) filter (where defect_liability_until is not null and defect_liability_until between current_date and current_date + $1::int) as dlp_exp
         from assets group by project_id`,
        [HORIZON_DAYS],
      )
    ).rows as { project_id: string; total: string; active: string; warranty_exp: string; dlp_exp: string }[];
    for (const r of rows) {
      const p = this.hit(map, r.project_id);
      if (!p) continue;
      p.assets = n(r.total); p.assetsActive = n(r.active);
      p.warrantyExpiring = n(r.warranty_exp); p.dlpExpiring = n(r.dlp_exp);
    }
  }

  private async foldDefects(
    client: PoolClient,
    map: Map<string, ProjectRollup>,
    severity: { critical: number; high: number; medium: number; low: number },
  ): Promise<void> {
    const rows = (
      await client.query(
        `select a.project_id,
           count(*) filter (where d.status <> 'closed') as open,
           count(*) filter (where d.status <> 'closed' and d.severity = 'critical') as critical,
           count(*) filter (where d.status <> 'closed' and d.severity = 'high') as high,
           count(*) filter (where d.status <> 'closed' and d.severity = 'medium') as medium,
           count(*) filter (where d.status <> 'closed' and d.severity = 'low') as low
         from asset_defects d join assets a on a.id = d.asset_id
         group by a.project_id`,
      )
    ).rows as { project_id: string; open: string; critical: string; high: string; medium: string; low: string }[];
    for (const r of rows) {
      const p = this.hit(map, r.project_id);
      if (!p) continue;
      p.openDefects = n(r.open);
      severity.critical += n(r.critical); severity.high += n(r.high);
      severity.medium += n(r.medium); severity.low += n(r.low);
    }
  }

  private async foldSchedules(client: PoolClient, map: Map<string, ProjectRollup>): Promise<void> {
    const rows = (
      await client.query(
        `select a.project_id,
           count(*) filter (where s.status = 'active') as active,
           count(*) filter (where s.status = 'active' and s.next_due < current_date) as overdue
         from maintenance_schedules s join assets a on a.id = s.asset_id
         group by a.project_id`,
      )
    ).rows as { project_id: string; active: string; overdue: string }[];
    for (const r of rows) {
      const p = this.hit(map, r.project_id);
      if (!p) continue;
      p.schedulesActive = n(r.active); p.overdueSchedules = n(r.overdue);
    }
  }

  private async foldWorkOrders(client: PoolClient, map: Map<string, ProjectRollup>): Promise<void> {
    const rows = (
      await client.query(
        `select a.project_id,
           count(*) filter (where w.status = 'open') as open,
           count(*) filter (where w.status = 'open' and w.due_date < current_date) as overdue
         from maintenance_work_orders w join assets a on a.id = w.asset_id
         group by a.project_id`,
      )
    ).rows as { project_id: string; open: string; overdue: string }[];
    for (const r of rows) {
      const p = this.hit(map, r.project_id);
      if (!p) continue;
      p.openWorkOrders = n(r.open); p.overdueWorkOrders = n(r.overdue);
    }
  }

  private async foldHandover(client: PoolClient, map: Map<string, ProjectRollup>): Promise<void> {
    const rows = (
      await client.query(
        `select project_id,
           count(*) filter (where status = 'draft') as draft,
           count(*) filter (where status = 'issued') as issued,
           count(*) filter (where status = 'accepted') as accepted,
           count(*) filter (where status = 'rejected') as rejected
         from handover_packages group by project_id`,
      )
    ).rows as { project_id: string; draft: string; issued: string; accepted: string; rejected: string }[];
    for (const r of rows) {
      const p = this.hit(map, r.project_id);
      if (!p) continue;
      p.handover = { draft: n(r.draft), issued: n(r.issued), accepted: n(r.accepted), rejected: n(r.rejected) };
    }
  }

  /** Open count (status in open/in_progress) per project, for ncrs / issues. */
  private async foldStatusCount(
    client: PoolClient,
    map: Map<string, ProjectRollup>,
    table: 'ncrs' | 'issues',
    key: 'openNcrs' | 'openIssues',
  ): Promise<void> {
    const rows = (
      await client.query(
        `select project_id, count(*) filter (where status in ('open','in_progress')) as open
         from ${table} group by project_id`,
      )
    ).rows as { project_id: string; open: string }[];
    for (const r of rows) {
      const p = this.hit(map, r.project_id);
      if (!p) continue;
      p[key] = n(r.open);
    }
  }
}
