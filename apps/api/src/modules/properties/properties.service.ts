import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { requireRealDay, requireUpdated, tenantOf, writeAudit, type Ctx } from '../../common/db/tenant-helpers';
import { DbService } from '../../db/db.service';
import type { SavePropertyDto } from './properties.dto';
import { PROPERTY_PAPERS, comparePrices, type Priced } from './properties.util';

const FIELDS = 'title, kind, stage, district, village, survey_no, asking_price, extent_sqm, lat, lng, contact_name, contact_phone, link, next_step, next_on, papers, note';

/** Properties the team is thinking of buying. Every change returns the full, fresh list. */
@Injectable()
export class PropertiesService {
  constructor(private readonly db: DbService) {}

  private async all(client: PoolClient) {
    const rows = (await client.query(`
      select l.id, l.title, l.kind, l.stage, l.district, l.village, l.survey_no, l.asking_price::float8 as asking_price, l.extent_sqm::float8 as extent_sqm,
             l.lat, l.lng, l.contact_name, l.contact_phone, l.link, l.next_step, to_char(l.next_on, 'YYYY-MM-DD') as next_on, l.papers, l.note, l.version, l.created_at,
             g.rate_per_sqm::float8 as guideline_per_sqm, to_char(g.effective_from, 'YYYY-MM-DD') as guideline_from
        from property_leads l
        left join lateral (
          select r.rate_per_sqm, r.effective_from from guideline_rates r
           where lower(btrim(r.district)) = lower(btrim(l.district)) and lower(btrim(r.village)) = lower(btrim(l.village)) and r.effective_from <= current_date
             and r.street is null and r.subdivision_no is null and (r.survey_no is null or lower(r.survey_no) = lower(l.survey_no))
             and (r.land_use is null or r.land_use = case l.kind when 'farm_land' then 'agricultural' when 'shop' then 'commercial' else 'residential' end)
           order by (r.survey_no is not null) desc, (r.land_use is not null) desc, r.effective_from desc, r.created_at desc limit 1) g on true
       order by array_position(array['negotiating','papers','visited','new','bought','dropped'], l.stage), l.created_at desc limit 1000`)).rows as (Priced & Record<string, unknown>)[];
    const prices = comparePrices(rows.filter((r) => r.stage !== 'dropped'));
    return rows.map((r) => {
      const p = prices.get(r.id);
      return { ...r, others_per_sqm: p?.othersPerSqm ?? null, others: p?.others ?? 0 };
    });
  }

  private values(dto: SavePropertyDto, papers: object[]) {
    if ((dto.lat == null) !== (dto.lng == null)) throw new BadRequestException('Give both parts of the map location, or neither.');
    if (dto.nextOn) requireRealDay(dto.nextOn);
    return [dto.title, dto.kind, dto.stage, dto.district, dto.village, dto.surveyNo || null, dto.askingPrice ?? null, dto.extentSqm ?? null, dto.lat ?? null, dto.lng ?? null,
      dto.contactName || null, dto.contactPhone || null, dto.link || null, dto.nextStep || null, dto.nextOn ?? null, JSON.stringify(papers), dto.note || null];
  }

  list(ctx: Ctx) { return this.db.withTenant(tenantOf(ctx), (client) => this.all(client)); }

  create(ctx: Ctx, dto: SavePropertyDto) {
    const values = this.values(dto, dto.papers ?? PROPERTY_PAPERS.map((name) => ({ name, done: false })));
    return this.db.withTenant(tenantOf(ctx), async (client) => {
      const { id } = (await client.query(
        `insert into property_leads (org_id, created_by, ${FIELDS}) values (current_org_id(), current_user_id(), ${values.map((_, k) => `$${k + 1}`).join(', ')}) returning id`, values)).rows[0] as { id: string };
      await writeAudit(client, 'property.created', 'property_lead', id, { title: dto.title });
      return { id, properties: await this.all(client) };
    });
  }

  save(ctx: Ctx, id: string, dto: SavePropertyDto, version: number) {
    return this.db.withTenant(tenantOf(ctx), async (client) => {
      const cur = (await client.query('select stage, papers from property_leads where id = $1', [id])).rows[0] as { stage: string; papers: object[] } | undefined;
      if (!cur) throw new NotFoundException('Property not found');
      const values = this.values(dto, dto.papers ?? cur.papers);
      const res = await client.query(
        `update property_leads set (${FIELDS}) = (${values.map((_, k) => `$${k + 3}`).join(', ')}), version = version + 1 where id = $1 and version = $2`, [id, version, ...values]);
      requireUpdated(res.rowCount);
      if (cur.stage !== dto.stage) await writeAudit(client, 'property.stage_changed', 'property_lead', id, { from: cur.stage, to: dto.stage });
      return { id, properties: await this.all(client) };
    });
  }

  remove(ctx: Ctx, id: string) {
    return this.db.withTenant(tenantOf(ctx), async (client) => {
      const row = (await client.query('delete from property_leads where id = $1 returning title', [id])).rows[0];
      if (!row) throw new NotFoundException('Property not found');
      await writeAudit(client, 'property.deleted', 'property_lead', id, row);
      return this.all(client);
    });
  }
}
