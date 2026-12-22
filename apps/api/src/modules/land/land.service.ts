import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { PoolClient } from 'pg';
import { UUID_REGEX } from '../../common/validation/is-uuid';
import { DbService } from '../../db/db.service';
import { PermissionsService } from '../auth/permissions.service';
import { checkFeasibility } from './building-rules.util';
import {
  CreateParcelDto, FeasibilityQueryDto, RateDto, SiteLocationDto, UpdateParcelDto, VerifyParcelDto,
} from './dto/land.dto';
import { geometryError, inTamilNadu, toSqm } from './land.util';

interface Ctx {
  orgId: string | null;
  userId: string;
}
const LIST_LIMIT = 2000;

/**
 * One plot with its guideline value. The rate used is the most specific one in
 * force today: survey number, then street, then whole village. A rate only
 * applies when every detail it names matches the plot.
 */
const PARCEL_SQL = `
  select p.id, p.project_id, pr.name as project_name, p.label, p.district, p.taluk, p.village, p.street,
         p.survey_no, p.subdivision_no, p.patta_no, p.owner_name, p.owner_type, p.land_use,
         p.extent_sqm::float8 as extent_sqm,
         case when p.geom is null then null else st_area(p.geom::geography) end as drawn_area_sqm,
         st_asgeojson(p.geom, 7)::json as geometry, st_y(p.location) as lat, st_x(p.location) as lng,
         p.record_status, p.verified_at, vu.display_name as verified_by_name, p.verification_ref,
         p.notes, p.source, p.created_at, p.updated_at, p.version,
         g.rate::text as guideline_rate, g.unit as guideline_unit, g.effective_from as guideline_from,
         g.source_ref as guideline_source, g.rate_per_sqm::float8 as guideline_per_sqm,
         case when g.id is null then null when g.survey_no is not null then 'survey'
              when g.street is not null then 'street' else 'village' end as guideline_match,
         round(p.extent_sqm * g.rate_per_sqm, 2)::text as guideline_value
    from land_parcels p
    left join projects pr on pr.id = p.project_id
    left join app_users vu on vu.id = p.verified_by
    left join lateral (
      select r.* from guideline_rates r
       where r.org_id = p.org_id and lower(r.district) = lower(p.district) and lower(r.village) = lower(p.village)
         and (r.survey_no is null or lower(r.survey_no) = lower(p.survey_no))
         and (r.subdivision_no is null or lower(r.subdivision_no) = lower(p.subdivision_no))
         and (r.street is null or lower(r.street) = lower(p.street))
         and (r.land_use is null or r.land_use = p.land_use)
         and r.effective_from <= (now() at time zone 'Asia/Kolkata')::date
       order by (r.survey_no is not null) desc, (r.subdivision_no is not null) desc, (r.street is not null) desc,
                (r.land_use is not null) desc, r.effective_from desc, r.created_at desc
       limit 1
    ) g on true`;

interface ParcelRow {
  id: string;
  extent_sqm: number;
  drawn_area_sqm: number | null;
  owner_name: string | null;
  guideline_per_sqm: number | null;
  version: number;
  [key: string]: unknown;
}

@Injectable()
export class LandService {
  constructor(
    private readonly db: DbService,
    private readonly permissions: PermissionsService,
  ) {}

  private tenant(ctx: Ctx): { orgId: string; userId: string } {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return { orgId: ctx.orgId, userId: ctx.userId };
  }

  private canSeeOwners(ctx: Ctx): Promise<boolean> {
    return this.permissions.has(this.tenant(ctx), 'land:owner');
  }

  /** Never leak an owner name to someone without land:owner. */
  private present(row: ParcelRow, owners: boolean) {
    return { ...row, owner_name: owners ? row.owner_name : null, owner_hidden: !owners && row.owner_name != null };
  }

  private async one(client: PoolClient, id: string): Promise<ParcelRow> {
    if (!UUID_REGEX.test(id)) throw new NotFoundException('Plot not found');
    const row = (await client.query(`${PARCEL_SQL} where p.id = $1`, [id])).rows[0] as ParcelRow | undefined;
    if (!row) throw new NotFoundException('Plot not found');
    return row;
  }

  private async audit(client: PoolClient, action: string, id: string | null, after: unknown): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id, after)
         values (current_org_id(), current_user_id(), $1, 'land', $2, $3::jsonb)`,
      [action, id, JSON.stringify(after)],
    );
  }

  async list(ctx: Ctx, filter: { q?: string; bbox?: string }) {
    const owners = await this.canSeeOwners(ctx);
    const where: string[] = [];
    const params: unknown[] = [];
    const q = typeof filter.q === 'string' ? filter.q.trim().slice(0, 100) : '';
    if (q) {
      params.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`);
      const cols = ['p.label', 'p.village', 'p.taluk', 'p.district', 'p.street', 'p.survey_no', 'p.patta_no',
        "(p.survey_no || '/' || p.subdivision_no)"];
      if (owners) cols.push('p.owner_name'); // searching it would otherwise reveal it
      where.push(`(${cols.map((c) => `${c} ilike $${params.length}`).join(' or ')})`);
    }
    if (filter.bbox) {
      const b = String(filter.bbox).split(',').map(Number);
      if (b.length !== 4 || b.some((n) => !Number.isFinite(n))) {
        throw new BadRequestException('bbox must be west,south,east,north');
      }
      const n = params.length;
      params.push(...b);
      where.push(`p.location && st_makeenvelope($${n + 1}, $${n + 2}, $${n + 3}, $${n + 4}, 4326)`);
    }
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      const rows = (
        await client.query(
          `${PARCEL_SQL} ${where.length ? `where ${where.join(' and ')}` : ''}
            order by p.created_at desc limit ${LIST_LIMIT + 1}`,
          params,
        )
      ).rows as ParcelRow[];
      return {
        parcels: rows.slice(0, LIST_LIMIT).map((r) => this.present(r, owners)),
        truncated: rows.length > LIST_LIMIT,
      };
    });
  }

  async get(ctx: Ctx, id: string) {
    const owners = await this.canSeeOwners(ctx);
    return this.db.withTenant(this.tenant(ctx), async (client) => this.present(await this.one(client, id), owners));
  }

  // --- Writes ---------------------------------------------------------------

  private checkPlace(dto: UpdateParcelDto | CreateParcelDto): void {
    if (dto.geometry) {
      const err = geometryError(dto.geometry);
      if (err) throw new BadRequestException(err);
    }
    if ((dto.lat == null) !== (dto.lng == null)) throw new BadRequestException('Give both latitude and longitude');
    if (dto.lat != null && dto.lng != null && !inTamilNadu(dto.lng, dto.lat)) {
      throw new BadRequestException('The location is outside Tamil Nadu');
    }
    if (dto.extent != null && !dto.extentUnit) throw new BadRequestException('Choose the unit of the extent');
  }

  private async checkShape(client: PoolClient, geometry: string | null): Promise<void> {
    if (!geometry) return;
    const r = (
      await client.query(`select st_isvalid(st_setsrid(st_geomfromgeojson($1), 4326)) as ok`, [geometry])
    ).rows[0] as { ok: boolean };
    if (!r.ok) throw new BadRequestException('The plot outline crosses itself. Draw the corners in order.');
  }

  private async checkProject(client: PoolClient, projectId: string | null | undefined): Promise<void> {
    if (!projectId) return;
    // RLS hides other organizations' projects, so this also stops cross-tenant links.
    const found = await client.query(`select 1 from projects where id = $1`, [projectId]);
    if (!found.rowCount) throw new BadRequestException('Project not found');
  }

  private rethrow(err: unknown): never {
    if ((err as { code?: string }).code === '23505') {
      throw new ConflictException('This survey number is already in the register');
    }
    throw err;
  }

  private async insert(client: PoolClient, dto: CreateParcelDto, source: 'manual' | 'import'): Promise<string> {
    this.checkPlace(dto);
    if (dto.extent == null && !dto.geometry) throw new BadRequestException('Enter the extent or draw the plot');
    const geometry = dto.geometry ? JSON.stringify(dto.geometry) : null;
    await this.checkShape(client, geometry);
    await this.checkProject(client, dto.projectId);
    const row = (
      await client.query(
        `with g as (select st_multi(st_force2d(st_setsrid(st_geomfromgeojson($1), 4326))) as geom)
         insert into land_parcels (org_id, project_id, label, district, taluk, village, street, survey_no,
             subdivision_no, patta_no, owner_name, owner_type, land_use, extent_sqm, geom, location, notes, source, created_by)
         select current_org_id(), $2, nullif($3,''), $4, coalesce($5,''), $6, nullif($7,''), $8, coalesce($9,''),
                nullif($10,''), nullif($11,''), coalesce($12,'unknown'), coalesce($13,'residential'),
                coalesce($14::numeric, st_area(g.geom::geography)::numeric), g.geom,
                case when $15::float8 is not null then st_setsrid(st_makepoint($16::float8, $15::float8), 4326)
                     else st_pointonsurface(g.geom) end,
                nullif($17,''), $18, current_user_id()
           from g returning id`,
        [
          geometry, dto.projectId ?? null, dto.label ?? null, dto.district, dto.taluk ?? null, dto.village,
          dto.street ?? null, dto.surveyNo, dto.subdivisionNo ?? null, dto.pattaNo ?? null, dto.ownerName ?? null,
          dto.ownerType ?? null, dto.landUse ?? null,
          dto.extent != null ? toSqm(dto.extent, dto.extentUnit!) : null,
          dto.lat ?? null, dto.lng ?? null, dto.notes ?? null, source,
        ],
      )
    ).rows[0] as { id: string };
    return row.id;
  }

  async create(ctx: Ctx, dto: CreateParcelDto) {
    const owners = await this.canSeeOwners(ctx);
    return this.db
      .withTenant(this.tenant(ctx), async (client) => {
        const id = await this.insert(client, dto, 'manual');
        await this.audit(client, 'land.create', id, { village: dto.village, surveyNo: dto.surveyNo });
        return this.present(await this.one(client, id), owners);
      })
      .catch((err: unknown) => this.rethrow(err));
  }

  /** Add many plots; each bad or duplicate row is reported and skipped. */
  async importParcels(ctx: Ctx, rows: Record<string, unknown>[]) {
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      const errors: { row: number; message: string }[] = [];
      let created = 0;
      for (const [i, raw] of rows.entries()) {
        const dto = plainToInstance(CreateParcelDto, raw);
        const invalid = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
        if (invalid.length) {
          errors.push({ row: i + 1, message: Object.values(invalid[0].constraints ?? {})[0] ?? 'Invalid row' });
          continue;
        }
        await client.query('savepoint plot');
        try {
          await this.insert(client, dto, 'import');
          await client.query('release savepoint plot');
          created++;
        } catch (err) {
          await client.query('rollback to savepoint plot');
          const code = (err as { code?: string }).code;
          if (code === '23505') errors.push({ row: i + 1, message: 'Already in the register' });
          else if (err instanceof BadRequestException) errors.push({ row: i + 1, message: err.message });
          else if (code?.startsWith('22') || code?.startsWith('XX')) errors.push({ row: i + 1, message: 'The plot outline could not be read' });
          else throw err;
        }
      }
      await this.audit(client, 'land.import', null, { created, skipped: errors.length });
      return { created, errors };
    });
  }

  async update(ctx: Ctx, id: string, dto: UpdateParcelDto) {
    this.checkPlace(dto);
    const owners = await this.canSeeOwners(ctx);
    if (dto.ownerName !== undefined && !owners) {
      throw new ForbiddenException('You need permission to see owner names before you can change them');
    }
    const text: [keyof UpdateParcelDto, string, boolean][] = [
      ['label', 'label', true], ['district', 'district', false], ['taluk', 'taluk', false],
      ['village', 'village', false], ['street', 'street', true], ['surveyNo', 'survey_no', false],
      ['subdivisionNo', 'subdivision_no', false], ['pattaNo', 'patta_no', true], ['ownerName', 'owner_name', true],
      ['ownerType', 'owner_type', false], ['landUse', 'land_use', false], ['notes', 'notes', true],
    ];
    const sets: string[] = ['version = version + 1'];
    const params: unknown[] = [id];
    const bind = (v: unknown) => `$${params.push(v)}`;
    for (const [key, col, nullable] of text) {
      if (dto[key] !== undefined && dto[key] !== null) {
        sets.push(`${col} = ${nullable ? `nullif(${bind(dto[key])}, '')` : bind(dto[key])}`);
      }
    }
    if (dto.projectId !== undefined) sets.push(`project_id = ${bind(dto.projectId)}::uuid`);
    if (dto.extent != null) sets.push(`extent_sqm = ${bind(toSqm(dto.extent, dto.extentUnit!))}::numeric`);
    const geometry = dto.geometry ? JSON.stringify(dto.geometry) : null;
    if (geometry) {
      const g = `st_multi(st_force2d(st_setsrid(st_geomfromgeojson(${bind(geometry)}), 4326)))`;
      sets.push(`geom = ${g}`);
      if (dto.lat == null) sets.push(`location = st_pointonsurface(${g})`);
    }
    if (dto.lat != null) sets.push(`location = st_setsrid(st_makepoint(${bind(dto.lng)}::float8, ${bind(dto.lat)}::float8), 4326)`);
    // The check on the official portal covered the old details, so it no longer holds.
    const checked: (keyof UpdateParcelDto)[] = ['district', 'taluk', 'village', 'surveyNo', 'subdivisionNo', 'pattaNo',
      'ownerName', 'ownerType', 'extent', 'geometry'];
    if (checked.some((k) => dto[k] !== undefined)) {
      sets.push(`record_status = 'unverified'`, `verified_by = null`, `verified_at = null`, `verification_ref = null`);
    }
    return this.db
      .withTenant(this.tenant(ctx), async (client) => {
        const current = await this.one(client, id);
        if (dto.version != null && dto.version !== current.version) {
          throw new ConflictException('Someone else changed this plot. Reload it and try again.');
        }
        await this.checkShape(client, geometry);
        await this.checkProject(client, dto.projectId);
        const done = await client.query(
          `update land_parcels set ${sets.join(', ')} where id = $1 and version = ${bind(current.version)}`,
          params,
        );
        if (!done.rowCount) throw new ConflictException('Someone else changed this plot. Reload it and try again.');
        await this.audit(client, 'land.update', id, { fields: Object.keys(dto).filter((k) => k !== 'version') });
        return this.present(await this.one(client, id), owners);
      })
      .catch((err: unknown) => this.rethrow(err));
  }

  async verify(ctx: Ctx, id: string, dto: VerifyParcelDto) {
    if (dto.status === 'verified' && !dto.reference) {
      throw new BadRequestException('Say what you checked, for example the patta copy number and date');
    }
    const owners = await this.canSeeOwners(ctx);
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      await this.one(client, id);
      const reset = dto.status === 'unverified';
      await client.query(
        `update land_parcels set record_status = $2, verification_ref = nullif($3, ''), version = version + 1,
                verified_by = case when $4 then null else current_user_id() end,
                verified_at = case when $4 then null else now() end
          where id = $1`,
        [id, dto.status, reset ? '' : (dto.reference ?? ''), reset],
      );
      await this.audit(client, 'land.verify', id, { status: dto.status, reference: dto.reference ?? null });
      return this.present(await this.one(client, id), owners);
    });
  }

  async remove(ctx: Ctx, id: string): Promise<void> {
    await this.db.withTenant(this.tenant(ctx), async (client) => {
      const row = await this.one(client, id);
      await client.query(`delete from land_parcels where id = $1`, [id]);
      await this.audit(client, 'land.delete', id, { village: row.village, surveyNo: row.survey_no });
    });
  }

  async feasibility(ctx: Ctx, id: string, q: FeasibilityQueryDto) {
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      const p = await this.one(client, id);
      // Rule 35, explanation 1(iv): where records disagree on the extent, the least one counts.
      const plotAreaSqm = Math.min(p.extent_sqm, p.drawn_area_sqm ?? p.extent_sqm);
      return {
        plotAreaSqm,
        ...checkFeasibility({
          plotAreaSqm,
          roadWidthM: q.roadWidthM,
          buildingHeightM: q.buildingHeightM,
          dwellings: q.dwellings,
          commercialSqm: q.commercialSqm ?? 0,
          area: q.area ?? 'other',
          plotWidthM: q.plotWidthM,
          plotDepthM: q.plotDepthM,
          guidelinePerSqm: p.guideline_per_sqm ?? undefined,
        }),
      };
    });
  }

  // --- Guideline rates ------------------------------------------------------

  async listRates(ctx: Ctx) {
    return this.db.withTenant(this.tenant(ctx), async (client) =>
      (
        await client.query(
          `select id, district, village, street, survey_no, subdivision_no, land_use, rate::text as rate, unit,
                  effective_from, source_ref, created_at
             from guideline_rates order by lower(district), lower(village), effective_from desc, created_at desc limit 2000`,
        )
      ).rows,
    );
  }

  async addRates(ctx: Ctx, rates: RateDto[]): Promise<{ created: number }> {
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      for (const [i, r] of rates.entries()) {
        if (r.subdivisionNo && !r.surveyNo) {
          throw new BadRequestException(`Row ${i + 1}: a sub-division needs a survey number`);
        }
        await client.query(
          `insert into guideline_rates (org_id, district, village, street, survey_no, subdivision_no, land_use,
                                        rate, unit, effective_from, source_ref, created_by)
             values (current_org_id(), $1, $2, nullif($3,''), nullif($4,''), nullif($5,''), $6, $7, $8, $9, $10, current_user_id())`,
          [
            r.district, r.village, r.street ?? '', r.surveyNo ?? '', r.subdivisionNo ?? '', r.landUse ?? null,
            r.rate, r.unit, r.effectiveFrom, r.sourceRef,
          ],
        );
      }
      await this.audit(client, 'land.rates_add', null, { created: rates.length });
      return { created: rates.length };
    });
  }

  async removeRate(ctx: Ctx, id: string): Promise<void> {
    if (!UUID_REGEX.test(id)) throw new NotFoundException('Guideline value not found');
    await this.db.withTenant(this.tenant(ctx), async (client) => {
      const r = await client.query(`delete from guideline_rates where id = $1`, [id]);
      if (!r.rowCount) throw new NotFoundException('Guideline value not found');
      await this.audit(client, 'land.rate_delete', id, {});
    });
  }

  // --- Project sites --------------------------------------------------------

  async listSites(ctx: Ctx) {
    return this.db.withTenant(this.tenant(ctx), async (client) =>
      (
        await client.query(
          `select s.id, s.project_id, p.name as project_name, p.status, s.name,
                  st_y(s.geo::geometry) as lat, st_x(s.geo::geometry) as lng
             from sites s join projects p on p.id = s.project_id
            where s.geo is not null order by p.name, s.created_at limit 1000`,
        )
      ).rows,
    );
  }

  /** Put a project on the map: moves its first site, or creates one. */
  async setSite(ctx: Ctx, dto: SiteLocationDto): Promise<{ id: string }> {
    return this.db.withTenant(this.tenant(ctx), async (client) => {
      await this.checkProject(client, dto.projectId);
      const point = `st_setsrid(st_makepoint($2::float8, $3::float8), 4326)::geography`;
      const args = [dto.projectId, dto.lng, dto.lat];
      const updated = (
        await client.query(
          `update sites set geo = ${point}
            where id = (select id from sites where project_id = $1 order by created_at, id limit 1) returning id`,
          args,
        )
      ).rows[0] as { id: string } | undefined;
      const site =
        updated ??
        ((
          await client.query(
            `insert into sites (org_id, project_id, name, geo)
               select current_org_id(), p.id, p.name, ${point} from projects p where p.id = $1 returning id`,
            args,
          )
        ).rows[0] as { id: string });
      await this.audit(client, 'project.location', dto.projectId, { lat: dto.lat, lng: dto.lng });
      return { id: site.id };
    });
  }
}
