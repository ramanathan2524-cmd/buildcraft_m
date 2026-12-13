import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import type { BrandingRow } from '../branding/branding.util';
import { CreateAssetDto, RaiseDefectDto, ResolveDefectDto, UpdateAssetDto } from './dto/assets.dto';
import { AssetScanRow, hashToken, PublicAssetView, toPublicAssetView } from './asset-qr.util';
import { assetAnalytics, type AssetAnalytics } from './assets.util';

export interface Asset {
  id: string;
  project_id: string;
  tag: string;
  name: string;
  category: string;
  location: string | null;
  manufacturer: string | null;
  model: string | null;
  serial_no: string | null;
  commissioned_at: string | null;
  warranty_start: string | null;
  warranty_end: string | null;
  defect_liability_until: string | null;
  status: string;
  notes: string | null;
  version: number;
  created_at: string;
}

export interface AssetDefect {
  id: string;
  asset_id: string;
  title: string;
  description: string | null;
  severity: string;
  status: string;
  within_warranty: boolean;
  within_dlp: boolean;
  reported_at: string;
  reported_by: string | null;
  resolution: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  version: number;
}

export interface Coverage {
  within_warranty_now: boolean;
  within_dlp_now: boolean;
  warranty_days_left: number | null;
  dlp_days_left: number | null;
}

const A_COLS = `id, project_id, tag, name, category, location, manufacturer, model, serial_no,
  commissioned_at, warranty_start, warranty_end, defect_liability_until, status, notes, version, created_at`;
const D_COLS = `id, asset_id, title, description, severity, status, within_warranty, within_dlp,
  reported_at, reported_by, resolution, resolved_at, resolved_by, closed_at, closed_by, version`;

// Coverage flags + remaining days, computed live against the DB clock.
const COVERAGE_SELECT = `
  (warranty_end is not null and current_date <= warranty_end) as within_warranty_now,
  (defect_liability_until is not null and current_date <= defect_liability_until) as within_dlp_now,
  (warranty_end - current_date) as warranty_days_left,
  (defect_liability_until - current_date) as dlp_days_left`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class AssetsService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  private async projectInOrg(client: PoolClient, projectId: string): Promise<boolean> {
    return (await client.query('select 1 from projects where id = $1', [projectId])).rows.length > 0;
  }

  async create(ctx: Ctx, dto: CreateAssetDto): Promise<Asset> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (!(await this.projectInOrg(client, dto.projectId))) {
            throw new BadRequestException('Project not found in this organization');
          }
          const maxSeq = Number(
            (
              (await client.query(
                `select coalesce(max(nullif(regexp_replace(tag, '\\D', '', 'g'), '')::int), 0) as m from assets`,
              )).rows[0] as { m: number }
            ).m,
          );
          const tag = `ASSET-${String(maxSeq + 1).padStart(3, '0')}`;
          const asset = (
            await client.query(
              `insert into assets
                 (org_id, project_id, tag, name, category, location, manufacturer, model, serial_no,
                  commissioned_at, warranty_start, warranty_end, defect_liability_until, notes, created_by)
               values (current_org_id(), $1, $2, $3, coalesce($4,'other'), $5, $6, $7, $8,
                 $9::date, $10::date, $11::date, $12::date, $13, current_user_id())
               returning ${A_COLS}`,
              [
                dto.projectId, tag, dto.name, dto.category ?? null, dto.location ?? null,
                dto.manufacturer ?? null, dto.model ?? null, dto.serialNo ?? null,
                dto.commissionedAt ?? null, dto.warrantyStart ?? null, dto.warrantyEnd ?? null,
                dto.defectLiabilityUntil ?? null, dto.notes ?? null,
              ],
            )
          ).rows[0] as Asset;
          await this.audit(client, 'asset.create', asset.id);
          return asset;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        if ((e as { code?: string }).code === '23514') {
          throw new BadRequestException('Invalid dates: warranty_end must be ≥ warranty_start and DLP ≥ commissioned date');
        }
        throw e;
      }
    }
    throw new ConflictException('Could not allocate an asset tag — please retry');
  }

  async list(ctx: Ctx, filter: { status?: string; projectId?: string }): Promise<Asset[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (filter.status) { params.push(filter.status); where.push(`status = $${params.length}`); }
      if (filter.projectId) { params.push(filter.projectId); where.push(`project_id = $${params.length}`); }
      const clause = where.length ? `where ${where.join(' and ')}` : '';
      return client.query(`select ${A_COLS} from assets ${clause} order by tag`, params).then((r) => r.rows as Asset[]);
    });
  }

  /** Project-wide warranty/DLP + defect-liability health rollup. */
  async analytics(ctx: Ctx, projectId: string): Promise<AssetAnalytics> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const assets = (
        await client.query(
          `select status,
                  to_char(warranty_end, 'YYYY-MM-DD') as warranty_end,
                  to_char(defect_liability_until, 'YYYY-MM-DD') as defect_liability_until
             from assets where project_id = $1`,
          [projectId],
        )
      ).rows as { status: string; warranty_end: string | null; defect_liability_until: string | null }[];
      const defects = (
        await client.query(
          `select d.status, d.severity, d.within_warranty, d.within_dlp
             from asset_defects d join assets a on a.id = d.asset_id
            where a.project_id = $1`,
          [projectId],
        )
      ).rows as { status: string; severity: string; within_warranty: boolean; within_dlp: boolean }[];
      return assetAnalytics(assets, defects, new Date().toISOString());
    });
  }

  async get(ctx: Ctx, id: string): Promise<{ asset: Asset; coverage: Coverage; defects: AssetDefect[] }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (await client.query(`select ${A_COLS}, ${COVERAGE_SELECT} from assets where id = $1`, [id])).rows[0] as
        | (Asset & Coverage)
        | undefined;
      if (!row) return undefined;
      const defects = (
        await client.query(`select ${D_COLS} from asset_defects where asset_id = $1 order by reported_at desc`, [id])
      ).rows as AssetDefect[];
      const { within_warranty_now, within_dlp_now, warranty_days_left, dlp_days_left, ...asset } = row;
      return {
        asset: asset as Asset,
        coverage: { within_warranty_now, within_dlp_now, warranty_days_left, dlp_days_left },
        defects,
      };
    });
    if (!res) throw new NotFoundException('Asset not found');
    return res;
  }

  async update(ctx: Ctx, id: string, dto: UpdateAssetDto, expectedVersion: number): Promise<Asset> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    try {
      return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
        const cur = (await client.query('select status, version from assets where id = $1', [id])).rows[0] as
          | { status: string; version: number }
          | undefined;
        if (!cur) throw new NotFoundException('Asset not found');
        if (cur.version !== expectedVersion) throw new ConflictException('Asset changed — refetch and retry');
        if (cur.status === 'decommissioned') throw new BadRequestException('A decommissioned asset cannot be edited');
        const updated = (
          await client.query(
            `update assets set
               name = coalesce($2, name), category = coalesce($3, category), location = coalesce($4, location),
               manufacturer = coalesce($5, manufacturer), model = coalesce($6, model), serial_no = coalesce($7, serial_no),
               commissioned_at = coalesce($8::date, commissioned_at), warranty_start = coalesce($9::date, warranty_start),
               warranty_end = coalesce($10::date, warranty_end), defect_liability_until = coalesce($11::date, defect_liability_until),
               notes = coalesce($12, notes), version = version + 1
             where id = $1 and version = $13 returning ${A_COLS}`,
            [
              id, dto.name ?? null, dto.category ?? null, dto.location ?? null, dto.manufacturer ?? null,
              dto.model ?? null, dto.serialNo ?? null, dto.commissionedAt ?? null, dto.warrantyStart ?? null,
              dto.warrantyEnd ?? null, dto.defectLiabilityUntil ?? null, dto.notes ?? null, expectedVersion,
            ],
          )
        ).rows[0] as Asset | undefined;
        if (!updated) throw new ConflictException('Concurrent modification');
        return updated;
      });
    } catch (e) {
      if ((e as { code?: string }).code === '23514') {
        throw new BadRequestException('Invalid dates: warranty_end must be ≥ warranty_start and DLP ≥ commissioned date');
      }
      throw e;
    }
  }

  async decommission(ctx: Ctx, id: string, expectedVersion: number): Promise<Asset> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select status, version from assets where id = $1', [id])).rows[0] as
        | { status: string; version: number }
        | undefined;
      if (!cur) throw new NotFoundException('Asset not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Asset changed — refetch and retry');
      if (cur.status === 'decommissioned') throw new BadRequestException('Asset is already decommissioned');
      const open = (
        await client.query(`select 1 from asset_defects where asset_id = $1 and status <> 'closed' limit 1`, [id])
      ).rows.length;
      if (open) throw new BadRequestException('Resolve or close open defects before decommissioning');
      const updated = (
        await client.query(
          `update assets set status = 'decommissioned', version = version + 1
             where id = $1 and version = $2 returning ${A_COLS}`,
          [id, expectedVersion],
        )
      ).rows[0] as Asset | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, 'asset.decommission', id);
      return updated;
    });
  }

  // ---- Defects -----------------------------------------------------------

  async raiseDefect(ctx: Ctx, assetId: string, dto: RaiseDefectDto): Promise<AssetDefect> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      // Coverage is captured atomically from the asset's dates as of today.
      const defect = (
        await client.query(
          `insert into asset_defects
             (org_id, asset_id, title, description, severity, within_warranty, within_dlp, reported_by)
           select current_org_id(), a.id, $2, $3, coalesce($4,'medium'),
                  (a.warranty_end is not null and current_date <= a.warranty_end),
                  (a.defect_liability_until is not null and current_date <= a.defect_liability_until),
                  current_user_id()
             from assets a where a.id = $1 and a.status = 'active'
           returning ${D_COLS}`,
          [assetId, dto.title, dto.description ?? null, dto.severity ?? null],
        )
      ).rows[0] as AssetDefect | undefined;
      if (!defect) {
        // Either the asset does not exist or it is decommissioned.
        const exists = (await client.query('select status from assets where id = $1', [assetId])).rows[0] as
          | { status: string }
          | undefined;
        if (!exists) throw new NotFoundException('Asset not found');
        throw new BadRequestException('Cannot raise a defect against a decommissioned asset');
      }
      await this.audit(client, 'asset.defect.raise', defect.id);
      return defect;
    });
  }

  async acknowledgeDefect(ctx: Ctx, defectId: string, v: number): Promise<AssetDefect> {
    return this.defectTransition(ctx, defectId, v, {
      allowedFrom: ['open'],
      to: 'acknowledged',
      action: 'asset.defect.acknowledge',
    });
  }

  async resolveDefect(ctx: Ctx, defectId: string, dto: ResolveDefectDto, v: number): Promise<AssetDefect> {
    return this.defectTransition(ctx, defectId, v, {
      allowedFrom: ['open', 'acknowledged'],
      to: 'resolved',
      action: 'asset.defect.resolve',
      set: { resolution: dto.resolution, resolved: true },
    });
  }

  async closeDefect(ctx: Ctx, defectId: string, v: number): Promise<AssetDefect> {
    return this.defectTransition(ctx, defectId, v, {
      allowedFrom: ['resolved'],
      to: 'closed',
      action: 'asset.defect.close',
      set: { closed: true },
      checker: true, // maker-checker: closer must differ from resolver
    });
  }

  private async defectTransition(
    ctx: Ctx,
    defectId: string,
    expectedVersion: number,
    opts: {
      allowedFrom: string[];
      to: string;
      action: string;
      set?: { resolution?: string; resolved?: boolean; closed?: boolean };
      checker?: boolean;
    },
  ): Promise<AssetDefect> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (
        await client.query('select status, version, resolved_by from asset_defects where id = $1', [defectId])
      ).rows[0] as { status: string; version: number; resolved_by: string | null } | undefined;
      if (!cur) throw new NotFoundException('Defect not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Defect changed — refetch and retry');
      if (!opts.allowedFrom.includes(cur.status)) throw new BadRequestException(`Cannot move ${cur.status} → ${opts.to}`);
      if (opts.checker && cur.resolved_by && cur.resolved_by === ctx.userId) {
        throw new ForbiddenException('The person who resolved a defect cannot also close it (maker-checker)');
      }
      const updated = (
        await client.query(
          `update asset_defects set
             status = $2,
             resolution = case when $3::boolean then $4 else resolution end,
             resolved_at = case when $3::boolean then now() else resolved_at end,
             resolved_by = case when $3::boolean then current_user_id() else resolved_by end,
             closed_at = case when $5::boolean then now() else closed_at end,
             closed_by = case when $5::boolean then current_user_id() else closed_by end,
             version = version + 1
           where id = $1 and version = $6 returning ${D_COLS}`,
          [
            defectId, opts.to,
            opts.set?.resolved ?? false, opts.set?.resolution ?? null,
            opts.set?.closed ?? false, expectedVersion,
          ],
        )
      ).rows[0] as AssetDefect | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await this.audit(client, opts.action, defectId);
      return updated;
    });
  }

  // ---- QR tags (persistent tokenized public status page) -----------------

  /** Mint (or rotate) a QR token for an asset. Returns the raw token ONCE. */
  async mintQr(ctx: Ctx, id: string): Promise<{ token: string }> {
    const orgId = this.requireOrg(ctx);
    const token = randomBytes(32).toString('base64url');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (
        await client.query(
          `update assets set qr_token_hash = $2, qr_token_at = now() where id = $1 returning id`,
          [id, hashToken(token)],
        )
      ).rows[0] as { id: string } | undefined;
      if (!row) throw new NotFoundException('Asset not found');
      await this.audit(client, 'asset.qr.mint', id);
      return { token };
    });
  }

  /** Revoke an asset's QR token (its sticker stops resolving). */
  async revokeQr(ctx: Ctx, id: string): Promise<{ revoked: true }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = (
        await client.query(`update assets set qr_token_hash = null, qr_token_at = null where id = $1 returning id`, [id])
      ).rows[0] as { id: string } | undefined;
      if (!row) throw new NotFoundException('Asset not found');
      await this.audit(client, 'asset.qr.revoke', id);
      return { revoked: true as const };
    });
  }

  /** Unauthenticated: resolve a QR token to a safe, read-only asset status view. */
  async publicScan(token: string): Promise<PublicAssetView> {
    const resolved = await this.db.query<{ org_id: string; asset_id: string }>(
      'select org_id, asset_id from resolve_asset_qr($1)',
      [hashToken(token)],
    );
    if (resolved.length === 0) throw new NotFoundException('This asset tag is invalid or has been revoked');
    const { org_id: orgId, asset_id: assetId } = resolved[0];
    return this.db.withSettings({ 'app.current_org': orgId }, async (client) => {
      const row = (
        await client.query(
          `select a.tag, a.name, a.category, a.location, a.manufacturer, a.model, a.serial_no, a.status,
                  a.commissioned_at, a.warranty_end, a.defect_liability_until,
                  ${COVERAGE_SELECT},
                  p.name as project_name,
                  (select count(*)::int from asset_defects d where d.asset_id = a.id and d.status <> 'closed') as open_defect_count
             from assets a left join projects p on p.id = a.project_id
            where a.id = $1`,
          [assetId],
        )
      ).rows[0] as AssetScanRow | undefined;
      if (!row) throw new NotFoundException('This asset tag is invalid or has been revoked');
      const branding = (
        await client.query('select display_name, brand_color, support_email, support_url from org_branding limit 1')
      ).rows[0] as BrandingRow | undefined;
      return toPublicAssetView(row, branding);
    });
  }

  private async audit(client: PoolClient, action: string, resourceId: string): Promise<void> {
    const resourceType = action.startsWith('asset.defect') ? 'asset_defect' : 'asset';
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, $2, $3)`,
      [action, resourceType, resourceId],
    );
  }
}
