import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { computeCpm, wouldCycle, type CpmDependency, type DependencyType } from '../../common/planning/cpm';
import {
  BaselineDto,
  CreateActivityDto,
  CreateDependencyDto,
  CreateResourceDto,
  UpdateActivityDto,
  UpdateResourceDto,
} from './dto/planning.dto';

export interface Activity {
  id: string;
  project_id: string;
  parent_id: string | null;
  wbs_code: string | null;
  name: string;
  duration_days: number;
  is_milestone: boolean;
  percent_complete: string;
  status: string;
  actual_start: string | null;
  actual_finish: string | null;
  baseline_start: string | null;
  baseline_finish: string | null;
  sort_order: number;
  created_by: string | null;
  version: number;
  created_at: string;
}

export interface Dependency {
  id: string;
  project_id: string;
  predecessor_id: string;
  successor_id: string;
  dep_type: string;
  lag_days: number;
}

export interface Resource {
  id: string;
  project_id: string;
  activity_id: string;
  resource_type: string;
  name: string;
  user_id: string | null;
  vendor_id: string | null;
  units: string;
  rate: string;
  planned_cost: string;
  version: number;
}

const ACT_COLS = `id, project_id, parent_id, wbs_code, name, duration_days, is_milestone,
  percent_complete, status, actual_start, actual_finish, baseline_start, baseline_finish,
  sort_order, created_by, version, created_at`;
const DEP_COLS = `id, project_id, predecessor_id, successor_id, dep_type, lag_days`;
const RES_COLS = `id, project_id, activity_id, resource_type, name, user_id, vendor_id, units, rate, planned_cost, version`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

/** Round to 4 decimals without binary-float drift (money is numeric(18,4)). */
function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e4) / 1e4;
}

/** ISO date (YYYY-MM-DD) + whole days → ISO date, UTC, no timezone drift. */
function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

function isoOrThrow(s: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) {
    throw new BadRequestException('Date must be a valid YYYY-MM-DD');
  }
  return s;
}

@Injectable()
export class PlanningService {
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

  private async requireMember(client: PoolClient, projectId: string, userId: string): Promise<void> {
    if (!(await this.isProjectMember(client, projectId, userId))) {
      throw new ForbiddenException('Not a member of this project');
    }
  }

  private async loadActivity(client: PoolClient, id: string): Promise<Activity> {
    const a = (await client.query(`select ${ACT_COLS} from schedule_activities where id = $1`, [id])).rows[0] as Activity | undefined;
    if (!a) throw new NotFoundException('Activity not found');
    return a;
  }

  // --- Activities --------------------------------------------------------
  async listActivities(ctx: Ctx, projectId: string): Promise<Activity[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${ACT_COLS} from schedule_activities where project_id = $1 order by sort_order, created_at`, [projectId])
        .then((r) => r.rows as Activity[]),
    );
  }

  async createActivity(ctx: Ctx, projectId: string, dto: CreateActivityDto): Promise<Activity> {
    const orgId = this.requireOrg(ctx);
    const isMilestone = dto.isMilestone ?? false;
    const duration = isMilestone ? 0 : dto.durationDays ?? 1;
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      await this.requireMember(client, projectId, ctx.userId);
      if (dto.parentId) {
        const parent = await this.loadActivity(client, dto.parentId);
        if (parent.project_id !== projectId) throw new BadRequestException('Parent activity belongs to another project');
      }
      return (
        await client.query(
          `insert into schedule_activities
             (org_id, project_id, parent_id, wbs_code, name, duration_days, is_milestone, sort_order, created_by)
           values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, current_user_id())
           returning ${ACT_COLS}`,
          [projectId, dto.parentId ?? null, dto.wbsCode ?? null, dto.name, duration, isMilestone, dto.sortOrder ?? 0],
        )
      ).rows[0] as Activity;
    });
  }

  async updateActivity(ctx: Ctx, id: string, dto: UpdateActivityDto, expectedVersion: number): Promise<Activity> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.loadActivity(client, id);
      if (cur.version !== expectedVersion) throw new ConflictException('Activity changed — refetch and retry');
      const isMilestone = dto.isMilestone ?? cur.is_milestone;
      const duration = isMilestone ? 0 : dto.durationDays ?? cur.duration_days;
      const actualStart = dto.actualStart ? isoOrThrow(dto.actualStart) : cur.actual_start;
      const actualFinish = dto.actualFinish ? isoOrThrow(dto.actualFinish) : cur.actual_finish;
      const updated = (
        await client.query(
          `update schedule_activities set
             name = coalesce($2, name),
             wbs_code = coalesce($3, wbs_code),
             duration_days = $4,
             is_milestone = $5,
             percent_complete = coalesce($6, percent_complete),
             status = coalesce($7, status),
             actual_start = $8,
             actual_finish = $9,
             sort_order = coalesce($10, sort_order),
             version = version + 1
           where id = $1 and version = $11 returning ${ACT_COLS}`,
          [
            id, dto.name ?? null, dto.wbsCode ?? null, duration, isMilestone,
            dto.percentComplete ?? null, dto.status ?? null, actualStart, actualFinish,
            dto.sortOrder ?? null, expectedVersion,
          ],
        )
      ).rows[0] as Activity | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      // Duration may have changed — re-derive each resource's planned cost.
      await this.recostActivity(client, id);
      return (await client.query(`select ${ACT_COLS} from schedule_activities where id = $1`, [id])).rows[0] as Activity;
    });
  }

  async deleteActivity(ctx: Ctx, id: string): Promise<{ deleted: true }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const res = await client.query('delete from schedule_activities where id = $1', [id]);
      if (res.rowCount === 0) throw new NotFoundException('Activity not found');
      return { deleted: true };
    });
  }

  // --- Dependencies ------------------------------------------------------
  async addDependency(ctx: Ctx, projectId: string, dto: CreateDependencyDto): Promise<Dependency> {
    const orgId = this.requireOrg(ctx);
    if (dto.predecessorId === dto.successorId) throw new BadRequestException('An activity cannot depend on itself');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      await this.requireMember(client, projectId, ctx.userId);
      const acts = (
        await client.query('select id, project_id from schedule_activities where id = any($1)', [[dto.predecessorId, dto.successorId]])
      ).rows as { id: string; project_id: string }[];
      if (acts.length !== 2 || acts.some((a) => a.project_id !== projectId)) {
        throw new BadRequestException('Both activities must exist in this project');
      }
      const ids = (await client.query('select id from schedule_activities where project_id = $1', [projectId])).rows.map((r) => (r as { id: string }).id);
      const edges = (
        await client.query('select predecessor_id, successor_id from activity_dependencies where project_id = $1', [projectId])
      ).rows.map((r) => {
        const e = r as { predecessor_id: string; successor_id: string };
        return { predecessor: e.predecessor_id, successor: e.successor_id };
      });
      if (wouldCycle(ids, edges, { predecessor: dto.predecessorId, successor: dto.successorId })) {
        throw new BadRequestException('That dependency would create a cycle in the schedule');
      }
      try {
        return (
          await client.query(
            `insert into activity_dependencies (org_id, project_id, predecessor_id, successor_id, dep_type, lag_days)
             values (current_org_id(), $1, $2, $3, $4, $5) returning ${DEP_COLS}`,
            [projectId, dto.predecessorId, dto.successorId, dto.type ?? 'FS', dto.lagDays ?? 0],
          )
        ).rows[0] as Dependency;
      } catch (e) {
        if ((e as { code?: string }).code === '23505') throw new ConflictException('That dependency already exists');
        throw e;
      }
    });
  }

  async removeDependency(ctx: Ctx, id: string): Promise<{ deleted: true }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const res = await client.query('delete from activity_dependencies where id = $1', [id]);
      if (res.rowCount === 0) throw new NotFoundException('Dependency not found');
      return { deleted: true };
    });
  }

  // --- Resources ---------------------------------------------------------
  /** planned_cost = units × rate × the activity's duration (whole days). */
  private async recostActivity(client: PoolClient, activityId: string): Promise<void> {
    await client.query(
      `update activity_resources r
         set planned_cost = round(r.units * r.rate * a.duration_days, 4)
       from schedule_activities a
       where r.activity_id = a.id and r.activity_id = $1`,
      [activityId],
    );
  }

  async listResources(ctx: Ctx, activityId: string): Promise<Resource[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select ${RES_COLS} from activity_resources where activity_id = $1 order by created_at`, [activityId])
        .then((r) => r.rows as Resource[]),
    );
  }

  async addResource(ctx: Ctx, activityId: string, dto: CreateResourceDto): Promise<Resource> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const act = await this.loadActivity(client, activityId);
      await this.requireMember(client, act.project_id, ctx.userId);
      const units = dto.units ?? 1;
      const rate = dto.rate ?? 0;
      const plannedCost = round4(units * rate * act.duration_days);
      return (
        await client.query(
          `insert into activity_resources
             (org_id, project_id, activity_id, resource_type, name, user_id, vendor_id, units, rate, planned_cost)
           values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9) returning ${RES_COLS}`,
          [act.project_id, activityId, dto.resourceType, dto.name, dto.userId ?? null, dto.vendorId ?? null, units, rate, plannedCost],
        )
      ).rows[0] as Resource;
    });
  }

  async updateResource(ctx: Ctx, id: string, dto: UpdateResourceDto, expectedVersion: number): Promise<Resource> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (
        await client.query(
          `select r.version, r.units, r.rate, a.duration_days
             from activity_resources r join schedule_activities a on a.id = r.activity_id
            where r.id = $1`,
          [id],
        )
      ).rows[0] as { version: number; units: string; rate: string; duration_days: number } | undefined;
      if (!cur) throw new NotFoundException('Resource not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Resource changed — refetch and retry');
      const units = dto.units ?? Number(cur.units);
      const rate = dto.rate ?? Number(cur.rate);
      const plannedCost = round4(units * rate * cur.duration_days);
      const updated = (
        await client.query(
          `update activity_resources set
             resource_type = coalesce($2, resource_type),
             name = coalesce($3, name),
             units = $4, rate = $5, planned_cost = $6,
             version = version + 1
           where id = $1 and version = $7 returning ${RES_COLS}`,
          [id, dto.resourceType ?? null, dto.name ?? null, units, rate, plannedCost, expectedVersion],
        )
      ).rows[0] as Resource | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  async removeResource(ctx: Ctx, id: string): Promise<{ deleted: true }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const res = await client.query('delete from activity_resources where id = $1', [id]);
      if (res.rowCount === 0) throw new NotFoundException('Resource not found');
      return { deleted: true };
    });
  }

  // --- The computed schedule (CPM) ---------------------------------------
  private async loadNetwork(client: PoolClient, projectId: string): Promise<{ activities: Activity[]; deps: Dependency[] }> {
    const activities = (
      await client.query(`select ${ACT_COLS} from schedule_activities where project_id = $1 order by sort_order, created_at`, [projectId])
    ).rows as Activity[];
    const deps = (await client.query(`select ${DEP_COLS} from activity_dependencies where project_id = $1`, [projectId])).rows as Dependency[];
    return { activities, deps };
  }

  private cpmFor(activities: Activity[], deps: Dependency[]) {
    const cpmDeps: CpmDependency[] = deps.map((d) => ({
      predecessor: d.predecessor_id,
      successor: d.successor_id,
      type: d.dep_type as DependencyType,
      lag: d.lag_days,
    }));
    return computeCpm(
      activities.map((a) => ({ id: a.id, duration: a.duration_days })),
      cpmDeps,
    );
  }

  /**
   * The full computed schedule: every activity with its CPM dates (as day
   * offsets and, against `start`, calendar dates), total float and critical
   * flag; the dependency list; the critical path; a duration-weighted percent
   * complete; and the total planned resource cost.
   *
   * NOTE (honest limitation): dates are mapped on a continuous CALENDAR-day
   * basis — no working-day calendar, weekends or holidays yet.
   */
  async schedule(ctx: Ctx, projectId: string, startDate?: string): Promise<{
    projectDurationDays: number;
    startDate: string | null;
    finishDate: string | null;
    hasCycle: boolean;
    percentComplete: string;
    plannedCost: string;
    criticalPath: string[];
    activities: (Activity & {
      earlyStart: number;
      earlyFinish: number;
      lateStart: number;
      lateFinish: number;
      totalFloat: number;
      critical: boolean;
      startDate: string | null;
      finishDate: string | null;
    })[];
    dependencies: Dependency[];
  }> {
    const orgId = this.requireOrg(ctx);
    const anchor = startDate ? isoOrThrow(startDate) : null;
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const { activities, deps } = await this.loadNetwork(client, projectId);
      const cpm = this.cpmFor(activities, deps);
      const planned = Number(
        (
          (await client.query('select coalesce(sum(planned_cost), 0) as s from activity_resources where project_id = $1', [projectId])).rows[0] as { s: string }
        ).s,
      );
      // Duration-weighted project progress (milestones carry no weight).
      let weight = 0;
      let done = 0;
      for (const a of activities) {
        weight += a.duration_days;
        done += a.duration_days * (Number(a.percent_complete) / 100);
      }
      const percentComplete = weight > 0 ? round4((done / weight) * 100) : 0;

      const enriched = activities.map((a) => {
        const n = cpm.nodes[a.id];
        const es = n?.earlyStart ?? 0;
        const ef = n?.earlyFinish ?? 0;
        return {
          ...a,
          earlyStart: es,
          earlyFinish: ef,
          lateStart: n?.lateStart ?? 0,
          lateFinish: n?.lateFinish ?? 0,
          totalFloat: n?.totalFloat ?? 0,
          critical: n?.critical ?? false,
          startDate: anchor ? addDays(anchor, es) : null,
          finishDate: anchor ? addDays(anchor, ef) : null,
        };
      });
      const criticalPath = enriched.filter((a) => !cpm.hasCycle && a.critical).map((a) => a.id);

      return {
        projectDurationDays: cpm.projectDuration,
        startDate: anchor,
        finishDate: anchor ? addDays(anchor, cpm.projectDuration) : null,
        hasCycle: cpm.hasCycle,
        percentComplete: percentComplete.toFixed(2),
        plannedCost: planned.toFixed(4),
        criticalPath,
        activities: enriched,
        dependencies: deps,
      };
    });
  }

  /**
   * Capture a baseline: freeze each activity's computed early start/finish (as
   * calendar dates against `startDate`) into baseline_start / baseline_finish,
   * so later slippage can be measured. Gated by `schedule:baseline` (owner-side)
   * — the planner builds the schedule, a different role baselines it. Refuses a
   * schedule with a dependency cycle (its dates would be undefined).
   */
  async setBaseline(ctx: Ctx, projectId: string, dto: BaselineDto): Promise<{ baselined: number; startDate: string }> {
    const orgId = this.requireOrg(ctx);
    const anchor = isoOrThrow(dto.startDate);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      await this.requireMember(client, projectId, ctx.userId);
      const { activities, deps } = await this.loadNetwork(client, projectId);
      if (activities.length === 0) throw new BadRequestException('There are no activities to baseline');
      const cpm = this.cpmFor(activities, deps);
      if (cpm.hasCycle) throw new BadRequestException('Resolve the dependency cycle before baselining');
      for (const a of activities) {
        const n = cpm.nodes[a.id];
        await client.query('update schedule_activities set baseline_start = $2, baseline_finish = $3 where id = $1', [
          a.id,
          addDays(anchor, n.earlyStart),
          addDays(anchor, n.earlyFinish),
        ]);
      }
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), 'schedule.baselined', 'project', $1)`,
        [projectId],
      );
      return { baselined: activities.length, startDate: anchor };
    });
  }
}
