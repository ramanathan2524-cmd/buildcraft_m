import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { EstimatesService } from '../estimates/estimates.service';
import { findCity, type City } from './cities';
import { RATE_DEFS, costPlan, defaultRates, type PlanCost, type Rates } from './cost.util';
import type { CreatePlanDto, SavePlanDto, SaveRatesDto } from './dto/building.dto';
import { planTimeline, type PlanTimeline } from './timeline.util';
import { checkPlan, type PlanInput, type PlanRules } from './plan-rules.util';

interface Ctx { orgId: string | null; userId: string }
export interface BuildingPlan {
  id: string;
  project_id: string;
  name: string;
  input: PlanInput;
  drawing_id: string | null;
  drawing_number: string | null;
  /** The approved revision the plan was worked out from. */
  drawing_revision: string | null;
  /** none: no drawing linked. waiting: not approved yet. current / changed: against the approved revision. */
  design: 'none' | 'waiting' | 'current' | 'changed';
  estimate_id: string | null;
  estimate_number: string | null;
  version: number;
  updated_at: string;
}

const PLAN_SQL = `
  select p.id, p.project_id, p.name, p.input, p.drawing_id, d.number as drawing_number, r.revision as drawing_revision,
         case when d.id is null then 'none'
              when d.current_revision_id is null then 'waiting'
              when d.current_revision_id = p.drawing_revision_id then 'current'
              else 'changed' end as design,
         p.estimate_id, e.number as estimate_number, p.version, p.updated_at
    from building_plans p
    left join drawings d on d.id = p.drawing_id
    left join drawing_revisions r on r.id = p.drawing_revision_id
    left join estimates e on e.id = p.estimate_id`;

@Injectable()
export class BuildingService {
  constructor(
    private readonly db: DbService,
    private readonly estimates: EstimatesService,
  ) {}

  private tenant(ctx: Ctx): { orgId: string; userId: string } {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return { orgId: ctx.orgId, userId: ctx.userId };
  }

  private city(key: string): City {
    const city = findCity(key);
    if (!city) throw new BadRequestException('Unknown city');
    return city;
  }

  private async custom(client: PoolClient, city: string): Promise<Partial<Rates>> {
    const row = (await client.query(`select rates from building_rates where city = $1`, [city])).rows[0] as { rates: Partial<Rates> } | undefined;
    return row?.rates ?? {};
  }

  async getRates(ctx: Ctx, key: string) {
    const city = this.city(key);
    const custom = await this.db.withTenant(this.tenant(ctx), (client) => this.custom(client, key));
    const defaults = defaultRates(city);
    return RATE_DEFS.map(({ key: k, label, unit, group }) => ({ key: k, label, unit, group, starting: defaults[k], value: custom[k] ?? defaults[k], custom: custom[k] != null }));
  }

  async saveRates(ctx: Ctx, dto: SaveRatesDto) {
    const known = new Map(RATE_DEFS.map((d) => [d.key as string, d]));
    for (const [key, value] of Object.entries(dto.rates)) {
      const def = known.get(key);
      if (!def) throw new BadRequestException(`Unknown rate: ${key}`);
      const max = def.unit === '%' ? 100 : 1e8;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max) {
        throw new BadRequestException(`${def.label} must be a number from 0 to ${max.toLocaleString('en-IN')}`);
      }
    }
    await this.db.withTenant(this.tenant(ctx), async (client) => {
      await client.query(
        `insert into building_rates (org_id, city, rates, updated_by) values (current_org_id(), $1, $2, current_user_id())
         on conflict (org_id, city) do update set rates = excluded.rates, updated_by = excluded.updated_by`,
        [dto.city, JSON.stringify(dto.rates)],
      );
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id) values (current_org_id(), current_user_id(), 'building.rates_saved', 'building_rates', null)`,
      );
    });
    return this.getRates(ctx, dto.city);
  }

  private async work(client: PoolClient, input: PlanInput): Promise<{ rules: PlanRules; cost: PlanCost; timeline: PlanTimeline; finishes: Record<PlanInput['quality'], number> }> {
    const city = this.city(input.city);
    const rules = checkPlan(input, city);
    if (rules.areas.homesSqm > 0 !== input.homes > 0) {
      throw new BadRequestException(input.homes > 0 ? 'Add a floor used for homes, or set the number of homes to 0.' : 'Enter the number of homes, or change the use of the floors.');
    }
    if (rules.areas.countedSqm === 0) throw new BadRequestException('Add at least one floor of homes or shops.');
    const rates = { ...defaultRates(city), ...(await this.custom(client, input.city)) };
    const cost = costPlan(input, rules, rates);
    const finish = (quality: PlanInput['quality']): number => (quality === input.quality ? cost : costPlan({ ...input, quality }, rules, rates)).total;
    return {
      rules, cost, timeline: planTimeline(input, cost),
      finishes: { basic: finish('basic'), standard: finish('standard'), premium: finish('premium') },
    };
  }

  async calculate(ctx: Ctx, input: PlanInput) {
    return this.db.withTenant(this.tenant(ctx), (client) => this.work(client, input));
  }

  private async one(client: PoolClient, id: string): Promise<BuildingPlan> {
    const row = (await client.query(`${PLAN_SQL} where p.id = $1`, [id])).rows[0] as BuildingPlan | undefined;
    if (!row) throw new NotFoundException('Plan not found');
    return row;
  }

  async listPlans(ctx: Ctx, projectId: string) {
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      const plans = (await client.query(`${PLAN_SQL} where p.project_id = $1 order by p.updated_at desc limit 100`, [projectId])).rows as BuildingPlan[];
      const out = [];
      for (const plan of plans) {
        const { rules, cost, timeline } = await this.work(client, plan.input);
        out.push({
          ...plan, total: cost.total, verdict: rules.verdict,
          summary: {
            perSqft: cost.perSqft, builtUpSqft: cost.builtUpSqft, buildingTotal: cost.buildingTotal, extrasTotal: cost.extrasTotal, chargesTotal: cost.chargesTotal,
            fsiUsed: rules.fsi.used, fsiNormal: rules.fsi.normal, months: timeline.months, rulesBroken: rules.checks.filter((c) => c.status === 'fix').map((c) => c.title),
          },
        });
      }
      return out;
    });
  }

  private async requireMember(client: PoolClient, projectId: string): Promise<void> {
    const member = await client.query(
      `select 1 from project_members where project_id = $1 and user_id = current_user_id() and status = 'active' limit 1`, [projectId]);
    if (!member.rows.length) throw new ForbiddenException('Not a member of this project');
  }

  /** The approved revision of a drawing in this project, or null while it waits for approval. */
  private async revision(client: PoolClient, projectId: string, drawingId?: string | null): Promise<string | null> {
    if (!drawingId) return null;
    const row = (await client.query(`select current_revision_id from drawings where id = $1 and project_id = $2`, [drawingId, projectId]))
      .rows[0] as { current_revision_id: string | null } | undefined;
    if (!row) throw new NotFoundException('Drawing not found in this project');
    return row.current_revision_id;
  }

  async createPlan(ctx: Ctx, dto: CreatePlanDto) {
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      await this.requireMember(client, dto.projectId);
      await this.work(client, dto.input);
      const revision = await this.revision(client, dto.projectId, dto.drawingId);
      const { id } = (await client.query(
        `insert into building_plans (org_id, project_id, name, input, drawing_id, drawing_revision_id, created_by)
           values (current_org_id(), $1, $2, $3, $4, $5, current_user_id()) returning id`,
        [dto.projectId, dto.name, JSON.stringify(dto.input), dto.drawingId ?? null, revision],
      )).rows[0] as { id: string };
      return this.one(client, id);
    });
  }

  async updatePlan(ctx: Ctx, id: string, dto: SavePlanDto, expectedVersion: number) {
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      const plan = await this.one(client, id);
      await this.requireMember(client, plan.project_id);
      await this.work(client, dto.input);
      const revision = await this.revision(client, plan.project_id, dto.drawingId);
      const updated = await client.query(
        `update building_plans set name = $2, input = $3, drawing_id = $4, drawing_revision_id = $5, version = version + 1
          where id = $1 and version = $6`,
        [id, dto.name, JSON.stringify(dto.input), dto.drawingId ?? null, revision, expectedVersion],
      );
      if (!updated.rowCount) throw new ConflictException('Someone else changed this plan. Open it again and retry.');
      return this.one(client, id);
    });
  }

  async deletePlan(ctx: Ctx, id: string): Promise<{ deleted: true }> {
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      const plan = await this.one(client, id);
      await this.requireMember(client, plan.project_id);
      await client.query(`delete from building_plans where id = $1`, [id]);
      return { deleted: true as const };
    });
  }

  async createEstimate(ctx: Ctx, id: string) {
    const { plan, cost } = await this.db.withTenant(this.tenant(ctx), async (client) => {
      const found = await this.one(client, id);
      return { plan: found, cost: (await this.work(client, found.input)).cost };
    });
    const created = await this.estimates.createEstimate(ctx, {
      projectId: plan.project_id,
      title: plan.name,
      items: cost.lines.map((l) => ({ description: l.label, unit: l.unit, quantity: l.quantity, rate: l.rate })),
    });
    await this.db.withTenant(this.tenant(ctx), (client) => client.query(`update building_plans set estimate_id = $2 where id = $1`, [id, created.estimate.id]));
    return created;
  }
}
