import { Injectable, NotFoundException } from '@nestjs/common';
import { requireMember, tenantOf, writeAudit } from '../../common/db/tenant-helpers';
import type { RequestContext } from '../../common/tenant/tenant-context';
import { DbService } from '../../db/db.service';
import { PermissionsService } from '../auth/permissions.service';
import type { UpdateProgressDto } from './dto/update-progress.dto';

@Injectable()
export class ProjectSummaryService {
  constructor(private readonly db: DbService, private readonly permissions: PermissionsService) {}

  /** One project at a glance. Parts the person may not see come back as null or are left out. */
  async get(ctx: RequestContext, id: string) {
    const tenant = tenantOf(ctx);
    const granted = ctx.apiKeyScopes ?? (await this.permissions.effectivePermissions(tenant));
    const may = (...keys: string[]) => keys.every((k) => granted.has(k));
    return this.db.withTenant(tenant, async (client) => {
      const one = async (sql: string) => (await client.query(sql, [id])).rows[0];
      const project = await one(
        `select id, name, type, status, address, to_char(start_date, 'YYYY-MM-DD') as start_date from projects where id = $1 and deleted_at is null and can_access_project(id)`);
      if (!project) throw new NotFoundException('Project not found');
      const progress = (await one(
        `select g.percent, g.phase, g.status, g.note, g.created_at, u.display_name as by_name
           from project_progress g left join app_users u on u.id = g.created_by where g.project_id = $1 order by g.created_at desc limit 1`)) ?? null;
      const plan = may('schedule:read')
        ? await one(`select (sum(duration_days * percent_complete) / nullif(sum(duration_days), 0))::float8 as percent from schedule_activities a
                      where project_id = $1 and not exists (select 1 from schedule_activities c where c.parent_id = a.id)`)
        : null;
      const money = may('contract:read', 'receipt:read')
        ? await one(`select (select coalesce(sum(original_value), 0) from contracts where project_id = $1 and kind = 'client' and status in ('active','closed'))::float8
                          + (select coalesce(sum(o.amount), 0) from change_orders o join contracts c on c.id = o.contract_id
                              where c.project_id = $1 and c.kind = 'client' and c.status in ('active','closed') and o.status = 'approved')::float8 as value,
                            (select coalesce(sum(amount), 0) from receipts where project_id = $1 and status = 'approved')::float8 as received`)
        : null;
      const parts = [`select 'progress' as kind, g.created_at as at, g.percent::text as detail, u.display_name as by_name from project_progress g left join app_users u on u.id = g.created_by where g.project_id = $1`];
      if (may('report:read')) parts.push(`select 'report', r.submitted_at, to_char(r.report_date, 'YYYY-MM-DD'), u.display_name from daily_reports r left join app_users u on u.id = r.submitted_by where r.project_id = $1 and r.submitted_at is not null`);
      if (may('drawing:read')) {
        parts.push(`select 'drawing', v.created_at, w.title || ', ' || v.revision, u.display_name from drawing_revisions v join drawings w on w.id = v.drawing_id left join app_users u on u.id = v.created_by where w.project_id = $1`);
        parts.push(`select 'permit', p.granted_on::timestamptz, p.title, null from permits p where p.project_id = $1 and p.status = 'granted' and p.granted_on is not null`);
      }
      if (may('issue:read')) parts.push(`select 'issue', i.created_at, i.title, u.display_name from issues i left join app_users u on u.id = i.raised_by where i.project_id = $1 and i.deleted_at is null`);
      const activity = (await client.query(`select * from (${parts.join(' union all ')}) a order by at desc limit 8`, [id])).rows;
      return { project, progress, planPercent: plan?.percent ?? null, money, activity };
    });
  }

  async update(ctx: RequestContext, id: string, dto: UpdateProgressDto) {
    await this.db.withTenant(tenantOf(ctx), async (client) => {
      await requireMember(client, id);
      const row = (await client.query(
        `insert into project_progress (org_id, project_id, percent, phase, status, note, created_by) values (current_org_id(), $1, $2, $3, $4, $5, current_user_id()) returning id`,
        [id, dto.percent, dto.phase, dto.status, dto.note || null])).rows[0] as { id: string };
      await writeAudit(client, 'project.progress', 'project_progress', row.id, { projectId: id, percent: dto.percent, status: dto.status });
    });
    return this.get(ctx, id);
  }
}
