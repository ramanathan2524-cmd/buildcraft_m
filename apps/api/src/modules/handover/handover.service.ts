import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { publicBranding, type BrandingRow, type PublicBranding } from '../branding/branding.util';
import { AddItemDto, CreatePackageDto, PublicSignoffDto, RejectPackageDto, UpdatePackageDto } from './dto/handover.dto';
import { handoverAnalytics, type HandoverAnalytics } from './handover.util';

/** Days a freshly minted share link stays valid. */
const SHARE_TTL_DAYS = 14;
const hashToken = (raw: string): string => createHash('sha256').update(raw).digest('hex');

/** The reduced, safe view of a package shown to an unauthenticated client. */
export interface PublicHandoverView {
  code: string;
  title: string;
  description: string | null;
  status: string;
  issuedAt: string | null;
  acceptedAt: string | null;
  rejectionReason: string | null;
  signedByName: string | null;
  items: { itemType: string; title: string; notes: string | null }[];
  version: number;
  /** The org's client-facing branding (name/colour/foreground/support contacts). */
  branding: PublicBranding;
}

export interface HandoverPackage {
  id: string;
  project_id: string;
  code: string;
  title: string;
  description: string | null;
  status: string;
  issued_at: string | null;
  issued_by: string | null;
  accepted_at: string | null;
  accepted_by: string | null;
  rejection_reason: string | null;
  signed_by_name: string | null;
  created_by: string | null;
  version: number;
  created_at: string;
}

export interface HandoverItem {
  id: string;
  package_id: string;
  item_type: string;
  ref_id: string | null;
  title: string;
  notes: string | null;
  created_at: string;
}

const P_COLS = `id, project_id, code, title, description, status, issued_at, issued_by,
  accepted_at, accepted_by, rejection_reason, signed_by_name, created_by, version, created_at`;
const I_COLS = `id, package_id, item_type, ref_id, title, notes, created_at`;

/** Which table a typed, referenced item lives in, for existence validation. */
const ITEM_TABLE: Record<string, string> = {
  asset: 'assets',
  drawing: 'drawings',
  submittal: 'submittals',
};

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class HandoverService {
  constructor(private readonly db: DbService) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  async create(ctx: Ctx, dto: CreatePackageDto): Promise<HandoverPackage> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if ((await client.query('select 1 from projects where id = $1', [dto.projectId])).rows.length === 0) {
            throw new BadRequestException('Project not found in this organization');
          }
          const seq = Number(
            (
              (await client.query(
                `select coalesce(max(nullif(regexp_replace(code, '\\D', '', 'g'), '')::int), 0) as m from handover_packages`,
              )).rows[0] as { m: number }
            ).m,
          );
          const code = `HO-${String(seq + 1).padStart(3, '0')}`;
          const pkg = (
            await client.query(
              `insert into handover_packages (org_id, project_id, code, title, description, created_by)
               values (current_org_id(), $1, $2, $3, $4, current_user_id()) returning ${P_COLS}`,
              [dto.projectId, code, dto.title, dto.description ?? null],
            )
          ).rows[0] as HandoverPackage;
          await this.audit(client, 'handover.create', pkg.id);
          return pkg;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a handover code — please retry');
  }

  async list(ctx: Ctx, filter: { projectId?: string; status?: string }): Promise<HandoverPackage[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (filter.projectId) { params.push(filter.projectId); where.push(`project_id = $${params.length}`); }
      if (filter.status) { params.push(filter.status); where.push(`status = $${params.length}`); }
      const clause = where.length ? `where ${where.join(' and ')}` : '';
      return client
        .query(`select ${P_COLS} from handover_packages ${clause} order by code desc`, params)
        .then((r) => r.rows as HandoverPackage[]);
    });
  }

  /** Project-wide closeout readiness: status mix, awaiting-acceptance queue and acceptance rate. */
  async analytics(ctx: Ctx, projectId: string): Promise<HandoverAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select status from handover_packages where project_id = $1`, [projectId])
        .then((r) => r.rows as { status: string }[]),
    );
    return handoverAnalytics(rows);
  }

  async get(ctx: Ctx, id: string): Promise<{ package: HandoverPackage; items: HandoverItem[] }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const pkg = (await client.query(`select ${P_COLS} from handover_packages where id = $1`, [id])).rows[0] as
        | HandoverPackage
        | undefined;
      if (!pkg) return undefined;
      const items = (
        await client.query(`select ${I_COLS} from handover_items where package_id = $1 order by created_at`, [id])
      ).rows as HandoverItem[];
      return { package: pkg, items };
    });
    if (!res) throw new NotFoundException('Handover package not found');
    return res;
  }

  async update(ctx: Ctx, id: string, dto: UpdatePackageDto, expectedVersion: number): Promise<HandoverPackage> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.lock(client, id);
      if (cur.version !== expectedVersion) throw new ConflictException('Package changed — refetch and retry');
      if (cur.status !== 'draft') throw new BadRequestException('Only a draft package can be edited');
      const updated = (
        await client.query(
          `update handover_packages set title = coalesce($2, title), description = coalesce($3, description),
             version = version + 1 where id = $1 and version = $4 returning ${P_COLS}`,
          [id, dto.title ?? null, dto.description ?? null, expectedVersion],
        )
      ).rows[0] as HandoverPackage | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  // ---- Items (draft only) ------------------------------------------------

  async addItem(ctx: Ctx, packageId: string, dto: AddItemDto): Promise<HandoverItem> {
    const orgId = this.requireOrg(ctx);
    try {
      return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
        const cur = await this.lock(client, packageId);
        if (cur.status !== 'draft') throw new BadRequestException('Items can only be added to a draft package');
        const table = ITEM_TABLE[dto.itemType];
        if (table) {
          if (!dto.refId) throw new BadRequestException(`A ${dto.itemType} item needs a ref id`);
          if ((await client.query(`select 1 from ${table} where id = $1`, [dto.refId])).rows.length === 0) {
            throw new BadRequestException(`Referenced ${dto.itemType} not found in this organization`);
          }
        }
        const item = (
          await client.query(
            `insert into handover_items (org_id, package_id, item_type, ref_id, title, notes)
             values (current_org_id(), $1, $2, $3, $4, $5) returning ${I_COLS}`,
            [packageId, dto.itemType, dto.refId ?? null, dto.title, dto.notes ?? null],
          )
        ).rows[0] as HandoverItem;
        await this.audit(client, 'handover.item.add', packageId);
        return item;
      });
    } catch (e) {
      if ((e as { code?: string }).code === '23505') {
        throw new ConflictException('That item is already in the package');
      }
      throw e;
    }
  }

  async removeItem(ctx: Ctx, packageId: string, itemId: string): Promise<void> {
    const orgId = this.requireOrg(ctx);
    await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.lock(client, packageId);
      if (cur.status !== 'draft') throw new BadRequestException('Items can only be removed from a draft package');
      const del = await client.query('delete from handover_items where id = $1 and package_id = $2', [itemId, packageId]);
      if (del.rowCount === 0) throw new NotFoundException('Item not found in this package');
      await this.audit(client, 'handover.item.remove', packageId);
    });
  }

  // ---- State machine -----------------------------------------------------

  async issue(ctx: Ctx, id: string, v: number): Promise<HandoverPackage> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(v)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.lock(client, id);
      if (cur.version !== v) throw new ConflictException('Package changed — refetch and retry');
      if (cur.status !== 'draft') throw new BadRequestException(`Cannot issue a ${cur.status} package`);
      const count = (await client.query('select count(*)::int as n from handover_items where package_id = $1', [id]))
        .rows[0] as { n: number };
      if (count.n === 0) throw new BadRequestException('Add at least one item before issuing');
      const updated = (
        await client.query(
          `update handover_packages set status = 'issued', issued_at = now(), issued_by = current_user_id(),
             version = version + 1 where id = $1 and version = $2 returning ${P_COLS}`,
          [id, v],
        )
      ).rows[0] as HandoverPackage;
      await this.audit(client, 'handover.issue', id);
      return updated;
    });
  }

  async accept(ctx: Ctx, id: string, v: number): Promise<HandoverPackage> {
    return this.signoff(ctx, id, v, { to: 'accepted', action: 'handover.accept' });
  }

  async reject(ctx: Ctx, id: string, dto: RejectPackageDto, v: number): Promise<HandoverPackage> {
    return this.signoff(ctx, id, v, { to: 'rejected', action: 'handover.reject', reason: dto.reason });
  }

  private async signoff(
    ctx: Ctx,
    id: string,
    v: number,
    opts: { to: 'accepted' | 'rejected'; action: string; reason?: string },
  ): Promise<HandoverPackage> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(v)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.lock(client, id);
      if (cur.version !== v) throw new ConflictException('Package changed — refetch and retry');
      if (cur.status !== 'issued') throw new BadRequestException(`Cannot ${opts.to === 'accepted' ? 'accept' : 'reject'} a ${cur.status} package`);
      if (cur.issued_by && cur.issued_by === ctx.userId) {
        throw new ForbiddenException('The person who issued a package cannot also sign it off (maker-checker)');
      }
      const updated = (
        await client.query(
          `update handover_packages set
             status = $2,
             accepted_at = case when $2 = 'accepted' then now() else accepted_at end,
             accepted_by = case when $2 = 'accepted' then current_user_id() else accepted_by end,
             rejection_reason = case when $2 = 'rejected' then $3 else rejection_reason end,
             version = version + 1
           where id = $1 and version = $4 returning ${P_COLS}`,
          [id, opts.to, opts.reason ?? null, v],
        )
      ).rows[0] as HandoverPackage;
      await this.audit(client, opts.action, id);
      return updated;
    });
  }

  async reopen(ctx: Ctx, id: string, v: number): Promise<HandoverPackage> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(v)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.lock(client, id);
      if (cur.version !== v) throw new ConflictException('Package changed — refetch and retry');
      if (cur.status !== 'rejected') throw new BadRequestException('Only a rejected package can be reopened to draft');
      const updated = (
        await client.query(
          `update handover_packages set status = 'draft', issued_at = null, issued_by = null,
             rejection_reason = null, version = version + 1 where id = $1 and version = $2 returning ${P_COLS}`,
          [id, v],
        )
      ).rows[0] as HandoverPackage;
      await this.audit(client, 'handover.reopen', id);
      return updated;
    });
  }

  // ---- Share links (tokenized external sign-off) -------------------------

  /** Mint a one-off share link for an issued package. Returns the raw token ONCE. */
  async createShareLink(ctx: Ctx, id: string): Promise<{ token: string; expiresAt: string }> {
    const orgId = this.requireOrg(ctx);
    const token = randomBytes(32).toString('base64url');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.lock(client, id);
      if (cur.status !== 'issued') throw new BadRequestException('Only an issued package can be shared');
      const row = (
        await client.query(
          `update handover_packages
              set share_token_hash = $2,
                  share_token_expires_at = now() + make_interval(days => $3)
            where id = $1
            returning share_token_expires_at`,
          [id, hashToken(token), SHARE_TTL_DAYS],
        )
      ).rows[0] as { share_token_expires_at: string };
      await this.audit(client, 'handover.share.create', id);
      return { token, expiresAt: row.share_token_expires_at };
    });
  }

  /** Revoke any active share link for a package. */
  async revokeShareLink(ctx: Ctx, id: string): Promise<void> {
    const orgId = this.requireOrg(ctx);
    await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = await this.lock(client, id);
      await client.query(
        `update handover_packages set share_token_hash = null, share_token_expires_at = null where id = $1`,
        [cur.id],
      );
      await this.audit(client, 'handover.share.revoke', id);
    });
  }

  /** Resolve a raw token to its (org, package) via the SECURITY DEFINER function. */
  private async resolveToken(token: string): Promise<{ orgId: string; packageId: string }> {
    const rows = await this.db.query<{ org_id: string; package_id: string }>(
      'select org_id, package_id from resolve_handover_token($1)',
      [hashToken(token)],
    );
    if (rows.length === 0) throw new NotFoundException('This handover link is invalid or has expired');
    return { orgId: rows[0].org_id, packageId: rows[0].package_id };
  }

  /** Unauthenticated: view a shared package (org context set, no user). */
  async publicView(token: string): Promise<PublicHandoverView> {
    const { orgId, packageId } = await this.resolveToken(token);
    return this.db.withSettings({ 'app.current_org': orgId }, async (client) => {
      const pkg = (await client.query(`select ${P_COLS} from handover_packages where id = $1`, [packageId])).rows[0] as
        | HandoverPackage
        | undefined;
      if (!pkg) throw new NotFoundException('This handover link is invalid or has expired');
      const items = (
        await client.query(`select item_type, title, notes from handover_items where package_id = $1 order by created_at`, [packageId])
      ).rows as { item_type: string; title: string; notes: string | null }[];
      return this.toPublicView(pkg, items, await this.loadBranding(client));
    });
  }

  /** Unauthenticated: accept or reject a shared package as an external signatory. */
  async publicSignoff(token: string, action: 'accept' | 'reject', dto: PublicSignoffDto): Promise<PublicHandoverView> {
    if (action === 'reject' && !dto.reason?.trim()) throw new BadRequestException('A reason is required to reject');
    const { orgId, packageId } = await this.resolveToken(token);
    return this.db.withSettings({ 'app.current_org': orgId }, async (client) => {
      const cur = (await client.query(`select status from handover_packages where id = $1 for update`, [packageId])).rows[0] as
        | { status: string }
        | undefined;
      if (!cur) throw new NotFoundException('This handover link is invalid or has expired');
      if (cur.status !== 'issued') throw new BadRequestException(`This package can no longer be signed off (it is ${cur.status})`);

      const to = action === 'accept' ? 'accepted' : 'rejected';
      await client.query(
        `update handover_packages set
           status = $2,
           accepted_at = case when $2 = 'accepted' then now() else accepted_at end,
           rejection_reason = case when $2 = 'rejected' then $3 else rejection_reason end,
           signed_by_name = $4,
           signed_by_email = $5,
           share_token_hash = null,
           share_token_expires_at = null,
           version = version + 1
         where id = $1`,
        [packageId, to, dto.reason ?? null, dto.name, dto.email ?? null],
      );
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), null, $1, 'handover_package', $2)`,
        [`handover.${action}.public`, packageId],
      );
      const pkg = (await client.query(`select ${P_COLS} from handover_packages where id = $1`, [packageId])).rows[0] as HandoverPackage;
      const items = (
        await client.query(`select item_type, title, notes from handover_items where package_id = $1 order by created_at`, [packageId])
      ).rows as { item_type: string; title: string; notes: string | null }[];
      return this.toPublicView(pkg, items, await this.loadBranding(client));
    });
  }

  /** The org's branding row (under the current org context), for the public view. */
  private async loadBranding(client: PoolClient): Promise<BrandingRow | undefined> {
    return (
      await client.query('select display_name, brand_color, support_email, support_url from org_branding limit 1')
    ).rows[0] as BrandingRow | undefined;
  }

  private toPublicView(
    pkg: HandoverPackage,
    items: { item_type: string; title: string; notes: string | null }[],
    branding: BrandingRow | undefined,
  ): PublicHandoverView {
    return {
      code: pkg.code,
      title: pkg.title,
      description: pkg.description,
      status: pkg.status,
      issuedAt: pkg.issued_at,
      acceptedAt: pkg.accepted_at,
      rejectionReason: pkg.rejection_reason,
      signedByName: pkg.signed_by_name,
      items: items.map((i) => ({ itemType: i.item_type, title: i.title, notes: i.notes })),
      version: pkg.version,
      branding: publicBranding(branding),
    };
  }

  private async lock(client: PoolClient, id: string): Promise<HandoverPackage> {
    const row = (await client.query(`select ${P_COLS} from handover_packages where id = $1 for update`, [id]))
      .rows[0] as HandoverPackage | undefined;
    if (!row) throw new NotFoundException('Handover package not found');
    return row;
  }

  private async audit(client: PoolClient, action: string, resourceId: string): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, 'handover_package', $2)`,
      [action, resourceId],
    );
  }
}
