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
import { PermissionsService } from '../auth/permissions.service';
import {
  ConvertProposalDto,
  CreateProposalDto,
  DecideProposalDto,
  ProposalItemInput,
  PublicDecideProposalDto,
  ReplaceItemsDto,
  UpdateProposalDto,
} from './dto/proposals.dto';
import {
  canRevise,
  canShareProposal,
  computeTotals,
  convertError,
  decisionTarget,
  hashToken,
  isDraft,
  isExpired,
  PROPOSAL_SHARE_TTL_DAYS,
  type ProposalShareItemRow,
  type ProposalShareRow,
  publicDecisionError,
  type PublicProposalView,
  round4,
  toPublicProposalView,
} from './proposals.util';
import { proposalPipelineAnalytics, type ProposalPipelineAnalytics } from './proposals.analytics.util';

export interface Proposal {
  id: string;
  number: string;
  lead_id: string | null;
  title: string;
  client_name: string | null;
  currency: string;
  status: string;
  tax_percent: string;
  subtotal: string;
  tax_amount: string;
  total: string;
  valid_until: string | null;
  notes: string | null;
  terms: string | null;
  sent_at: string | null;
  decided_at: string | null;
  decided_by: string | null;
  decision_note: string | null;
  client_decided_name: string | null;
  converted_estimate_id: string | null;
  version: number;
  created_at: string;
}

export interface ProposalItem {
  id: string;
  proposal_id: string;
  description: string;
  unit: string;
  quantity: string;
  rate: string;
  amount: string;
  sort_order: number;
}

const P_COLS = `id, number, lead_id, title, client_name, currency, status, tax_percent, subtotal,
  tax_amount, total, valid_until, notes, terms, sent_at, decided_at, decided_by, decision_note,
  client_decided_name, converted_estimate_id, version, created_at`;
const I_COLS = `id, proposal_id, description, unit, quantity, rate, amount, sort_order`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class ProposalsService {
  constructor(
    private readonly db: DbService,
    private readonly permissions: PermissionsService,
  ) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  /** Recompute subtotal/tax/total from the current items and persist on the proposal. */
  private async recomputeTotals(client: PoolClient, proposalId: string): Promise<void> {
    const items = (
      await client.query(`select quantity, rate from proposal_items where proposal_id = $1`, [proposalId])
    ).rows as { quantity: string; rate: string }[];
    const pct = Number(
      ((await client.query(`select tax_percent from proposals where id = $1`, [proposalId])).rows[0] as { tax_percent: string })
        .tax_percent,
    );
    const t = computeTotals(items.map((i) => ({ quantity: Number(i.quantity), rate: Number(i.rate) })), pct);
    await client.query(`update proposals set subtotal = $2, tax_amount = $3, total = $4 where id = $1`, [
      proposalId,
      t.subtotal,
      t.taxAmount,
      t.total,
    ]);
  }

  private async insertItems(client: PoolClient, proposalId: string, items: ProposalItemInput[]): Promise<void> {
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      await client.query(
        `insert into proposal_items (org_id, proposal_id, description, unit, quantity, rate, amount, sort_order)
           values (current_org_id(), $1, $2, coalesce($3,'nos'), $4, $5, $6, $7)`,
        [proposalId, it.description, it.unit ?? null, it.quantity, it.rate, round4(it.quantity * it.rate), it.sortOrder ?? idx],
      );
    }
  }

  async create(ctx: Ctx, dto: CreateProposalDto): Promise<Proposal> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (dto.leadId) {
            if ((await client.query(`select 1 from leads where id = $1`, [dto.leadId])).rows.length === 0) {
              throw new BadRequestException('leadId not found in this organization');
            }
          }
          const maxSeq = Number(
            (
              (
                await client.query(
                  `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m
                     from proposals where org_id = current_org_id()`,
                )
              ).rows[0] as { m: number }
            ).m,
          );
          const number = `PROP-${String(maxSeq + 1).padStart(3, '0')}`;
          const proposal = (
            await client.query(
              `insert into proposals (org_id, number, lead_id, title, client_name, currency, tax_percent, valid_until, notes, terms, created_by)
                 values (current_org_id(), $1, $2, $3, $4, coalesce($5,'INR'), coalesce($6,0), $7, $8, $9, current_user_id())
               returning ${P_COLS}`,
              [number, dto.leadId ?? null, dto.title, dto.clientName ?? null, dto.currency ?? null, dto.taxPercent ?? null, dto.validUntil ?? null, dto.notes ?? null, dto.terms ?? null],
            )
          ).rows[0] as Proposal;
          if (dto.items?.length) {
            await this.insertItems(client, proposal.id, dto.items);
            await this.recomputeTotals(client, proposal.id);
          }
          await this.audit(client, 'proposal.create', proposal.id);
          return (await client.query(`select ${P_COLS} from proposals where id = $1`, [proposal.id])).rows[0] as Proposal;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a proposal number — please retry');
  }

  async list(ctx: Ctx, filter: { status?: string; leadId?: string }): Promise<Proposal[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) => {
      const where: string[] = [];
      const params: unknown[] = [];
      if (filter.status) {
        params.push(filter.status);
        where.push(`status = $${params.length}`);
      }
      if (filter.leadId) {
        params.push(filter.leadId);
        where.push(`lead_id = $${params.length}`);
      }
      const clause = where.length ? `where ${where.join(' and ')}` : '';
      return client.query(`select ${P_COLS} from proposals ${clause} order by created_at desc`, params).then((r) => r.rows as Proposal[]);
    });
  }

  /** Org-wide sales-pipeline rollup: status mix, open/won value, win rate and expired-open count. */
  async analytics(ctx: Ctx): Promise<ProposalPipelineAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(`select status, total, to_char(valid_until, 'YYYY-MM-DD') as valid_until from proposals`)
        .then((r) => r.rows as { status: string; total: string; valid_until: string | null }[]),
    );
    return proposalPipelineAnalytics(rows, new Date().toISOString());
  }

  async get(ctx: Ctx, id: string): Promise<{ proposal: Proposal; items: ProposalItem[]; isExpired: boolean }> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const proposal = (await client.query(`select ${P_COLS} from proposals where id = $1`, [id])).rows[0] as
        | Proposal
        | undefined;
      if (!proposal) throw new NotFoundException('Proposal not found');
      const items = (
        await client.query(`select ${I_COLS} from proposal_items where proposal_id = $1 order by sort_order, created_at`, [id])
      ).rows as ProposalItem[];
      const today = new Date().toISOString().slice(0, 10);
      return { proposal, items, isExpired: isExpired(proposal.status, proposal.valid_until, today) };
    });
  }

  /** Load a proposal for a write, checking If-Match. */
  private async loadForWrite(client: PoolClient, id: string, expectedVersion: number): Promise<Proposal> {
    const p = (await client.query(`select ${P_COLS} from proposals where id = $1 for update`, [id])).rows[0] as
      | Proposal
      | undefined;
    if (!p) throw new NotFoundException('Proposal not found');
    if (p.version !== expectedVersion) throw new ConflictException('Proposal changed — refetch and retry');
    return p;
  }

  async update(ctx: Ctx, id: string, dto: UpdateProposalDto, expectedVersion: number): Promise<Proposal> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = await this.loadForWrite(client, id, expectedVersion);
      if (!isDraft(current.status)) throw new BadRequestException('Only a draft proposal can be edited');
      await client.query(
        `update proposals set
           title = coalesce($2, title),
           client_name = coalesce($3, client_name),
           currency = coalesce($4, currency),
           tax_percent = coalesce($5, tax_percent),
           valid_until = coalesce($6, valid_until),
           notes = coalesce($7, notes),
           terms = coalesce($8, terms),
           version = version + 1
         where id = $1`,
        [id, dto.title ?? null, dto.clientName ?? null, dto.currency ?? null, dto.taxPercent ?? null, dto.validUntil ?? null, dto.notes ?? null, dto.terms ?? null],
      );
      if (dto.taxPercent !== undefined) await this.recomputeTotals(client, id);
      await this.audit(client, 'proposal.update', id);
      return (await client.query(`select ${P_COLS} from proposals where id = $1`, [id])).rows[0] as Proposal;
    });
  }

  async replaceItems(ctx: Ctx, id: string, dto: ReplaceItemsDto, expectedVersion: number): Promise<{ proposal: Proposal; items: ProposalItem[] }> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = await this.loadForWrite(client, id, expectedVersion);
      if (!isDraft(current.status)) throw new BadRequestException('Items can be changed only while the proposal is a draft');
      await client.query(`delete from proposal_items where proposal_id = $1`, [id]);
      await this.insertItems(client, id, dto.items);
      await this.recomputeTotals(client, id);
      await client.query(`update proposals set version = version + 1 where id = $1`, [id]);
      await this.audit(client, 'proposal.items', id);
      const proposal = (await client.query(`select ${P_COLS} from proposals where id = $1`, [id])).rows[0] as Proposal;
      const items = (
        await client.query(`select ${I_COLS} from proposal_items where proposal_id = $1 order by sort_order, created_at`, [id])
      ).rows as ProposalItem[];
      return { proposal, items };
    });
  }

  async send(ctx: Ctx, id: string, expectedVersion: number): Promise<Proposal> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = await this.loadForWrite(client, id, expectedVersion);
      if (!isDraft(current.status)) throw new BadRequestException('Only a draft proposal can be sent');
      const count = Number(
        ((await client.query(`select count(*)::int as c from proposal_items where proposal_id = $1`, [id])).rows[0] as { c: number }).c,
      );
      if (count === 0) throw new BadRequestException('A proposal needs at least one line item to be sent');
      await this.recomputeTotals(client, id); // freeze current totals
      await client.query(`update proposals set status = 'sent', sent_at = now(), version = version + 1 where id = $1`, [id]);
      await this.audit(client, 'proposal.sent', id);
      return (await client.query(`select ${P_COLS} from proposals where id = $1`, [id])).rows[0] as Proposal;
    });
  }

  async revise(ctx: Ctx, id: string, expectedVersion: number): Promise<Proposal> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = await this.loadForWrite(client, id, expectedVersion);
      if (!canRevise(current.status)) throw new BadRequestException(`A ${current.status} proposal cannot be revised`);
      await client.query(
        `update proposals set status = 'draft', sent_at = null, decided_at = null, decided_by = null,
           decision_note = null, version = version + 1 where id = $1`,
        [id],
      );
      await this.audit(client, 'proposal.revise', id);
      return (await client.query(`select ${P_COLS} from proposals where id = $1`, [id])).rows[0] as Proposal;
    });
  }

  async decide(ctx: Ctx, id: string, dto: DecideProposalDto, expectedVersion: number): Promise<Proposal> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    const target = decisionTarget(dto.decision);
    if (!target) throw new BadRequestException('Unknown decision');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const current = await this.loadForWrite(client, id, expectedVersion);
      if (current.status !== 'sent') throw new BadRequestException('Only a sent proposal can be decided');
      await client.query(
        `update proposals set status = $2, decided_at = now(), decided_by = current_user_id(),
           decision_note = $3, version = version + 1 where id = $1`,
        [id, target, dto.note ?? null],
      );
      await this.audit(client, `proposal.${target}`, id);
      return (await client.query(`select ${P_COLS} from proposals where id = $1`, [id])).rows[0] as Proposal;
    });
  }

  /**
   * Convert an accepted proposal into a project estimate (draft, maker-checker),
   * seeded from the proposal's line items — the sales→delivery handoff. Atomic:
   * creates the estimate + copies items + stamps the proposal's pointer in one
   * transaction. Requires estimate:create on top of proposal:manage (segregated)
   * and membership of the target project (as estimate creation does). One-time.
   */
  async convert(ctx: Ctx, id: string, dto: ConvertProposalDto, expectedVersion: number): Promise<{ proposal: Proposal; estimateId: string; number: string }> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    // Segregated: converting needs delivery-side rights (estimate:create) on top
    // of proposal:manage, so a sales-only role cannot open a project estimate.
    if (!(await this.permissions.has({ orgId, userId: ctx.userId }, 'estimate:create'))) {
      throw new ForbiddenException('estimate:create is required to convert a proposal');
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const current = await this.loadForWrite(client, id, expectedVersion);
          const err = convertError(current.status, current.converted_estimate_id);
          if (err) throw new BadRequestException(err);

          // The target project must exist (RLS scopes to the org) and the actor
          // must be a member of it, mirroring direct estimate creation.
          const project = (await client.query('select 1 from projects where id = $1', [dto.projectId])).rows.length;
          if (!project) throw new BadRequestException('projectId not found in this organization');
          const member = (
            await client.query(
              `select 1 from project_members where project_id = $1 and user_id = current_user_id() and status = 'active' limit 1`,
              [dto.projectId],
            )
          ).rows.length;
          if (!member) throw new ForbiddenException('Not a member of the target project');

          const max = Number(
            ((await client.query(
              `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m from estimates where project_id = $1`,
              [dto.projectId],
            )).rows[0] as { m: number }).m,
          );
          const number = `EST-${String(max + 1).padStart(4, '0')}`;
          const estimate = (
            await client.query(
              `insert into estimates (org_id, project_id, number, title, created_by)
                 values (current_org_id(), $1, $2, $3, current_user_id()) returning id`,
              [dto.projectId, number, dto.title?.trim() || current.title],
            )
          ).rows[0] as { id: string };

          // Copy the line items verbatim (identical shape; amount already derived).
          await client.query(
            `insert into estimate_items (org_id, estimate_id, description, unit, quantity, rate, amount, sort_order)
               select current_org_id(), $1, description, unit, quantity, rate, amount, sort_order
                 from proposal_items where proposal_id = $2`,
            [estimate.id, id],
          );

          await client.query('update proposals set converted_estimate_id = $2 where id = $1', [id, estimate.id]);
          // The estimate audit carries its own resource_type (not 'proposal').
          await client.query(
            `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
               values (current_org_id(), current_user_id(), 'estimate.create', 'estimate', $1)`,
            [estimate.id],
          );
          await this.audit(client, 'proposal.convert', id);

          const proposal = (await client.query(`select ${P_COLS} from proposals where id = $1`, [id])).rows[0] as Proposal;
          return { proposal, estimateId: estimate.id, number };
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue; // EST number race
        throw e;
      }
    }
    throw new ConflictException('Could not allocate an estimate number — please retry');
  }

  private async audit(client: PoolClient, action: string, resourceId: string): Promise<void> {
    await client.query(
      `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
         values (current_org_id(), current_user_id(), $1, 'proposal', $2)`,
      [action, resourceId],
    );
  }

  // --- Client-facing proposal portal (0070) -------------------------------

  /** Mint a client share link for a SENT proposal (30-day). Returns the raw token ONCE. */
  async createShareLink(ctx: Ctx, id: string): Promise<{ token: string; expiresAt: string }> {
    const orgId = this.requireOrg(ctx);
    const token = randomBytes(32).toString('base64url');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select status from proposals where id = $1 for update', [id]))
        .rows[0] as { status: string } | undefined;
      if (!cur) throw new NotFoundException('Proposal not found');
      if (!canShareProposal(cur.status)) throw new BadRequestException('Only a sent proposal can be shared with a client');
      const row = (
        await client.query(
          `update proposals
              set share_token_hash = $2,
                  share_token_expires_at = now() + make_interval(days => $3)
            where id = $1
            returning share_token_expires_at`,
          [id, hashToken(token), PROPOSAL_SHARE_TTL_DAYS],
        )
      ).rows[0] as { share_token_expires_at: string };
      await this.audit(client, 'proposal.share.create', id);
      return { token, expiresAt: row.share_token_expires_at };
    });
  }

  /** Revoke a proposal's share link (the raw token stops resolving immediately). */
  async revokeShareLink(ctx: Ctx, id: string): Promise<void> {
    const orgId = this.requireOrg(ctx);
    await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query('select id from proposals where id = $1 for update', [id]))
        .rows[0] as { id: string } | undefined;
      if (!cur) throw new NotFoundException('Proposal not found');
      await client.query('update proposals set share_token_hash = null, share_token_expires_at = null where id = $1', [id]);
      await this.audit(client, 'proposal.share.revoke', id);
    });
  }

  /** Resolve a raw share token to its (org, proposal) via the SECURITY DEFINER function. */
  private async resolveToken(token: string): Promise<{ orgId: string; proposalId: string }> {
    const rows = await this.db.query<{ org_id: string; proposal_id: string }>(
      'select org_id, proposal_id from resolve_proposal_token($1)',
      [hashToken(token)],
    );
    if (rows.length === 0) throw new NotFoundException('This proposal link is invalid or has expired');
    return { orgId: rows[0].org_id, proposalId: rows[0].proposal_id };
  }

  private async loadBranding(client: PoolClient): Promise<BrandingRow | undefined> {
    return (
      await client.query('select display_name, brand_color, support_email, support_url from org_branding limit 1')
    ).rows[0] as BrandingRow | undefined;
  }

  private async readPublicProposal(client: PoolClient, proposalId: string): Promise<PublicProposalView> {
    const p = (await client.query(`select ${P_COLS} from proposals where id = $1`, [proposalId])).rows[0] as
      | (ProposalShareRow & { status: string; valid_until: string | null })
      | undefined;
    if (!p) throw new NotFoundException('This proposal link is invalid or has expired');
    const items = (
      await client.query(
        'select description, unit, quantity, rate, amount from proposal_items where proposal_id = $1 order by sort_order, created_at',
        [proposalId],
      )
    ).rows as ProposalShareItemRow[];
    const today = new Date().toISOString().slice(0, 10);
    return toPublicProposalView(p, items, isExpired(p.status, p.valid_until, today), await this.loadBranding(client));
  }

  /** Unauthenticated: view a shared proposal (org context set, no user). */
  async publicView(token: string): Promise<PublicProposalView> {
    const { orgId, proposalId } = await this.resolveToken(token);
    return this.db.withSettings({ 'app.current_org': orgId }, (client) => this.readPublicProposal(client, proposalId));
  }

  /** Unauthenticated: a client accepts or rejects the proposal online (name captured). */
  async publicDecide(token: string, dto: PublicDecideProposalDto): Promise<PublicProposalView> {
    const { orgId, proposalId } = await this.resolveToken(token);
    return this.db.withSettings({ 'app.current_org': orgId }, async (client) => {
      const cur = (
        await client.query('select status, valid_until from proposals where id = $1 for update', [proposalId])
      ).rows[0] as { status: string; valid_until: string | null } | undefined;
      if (!cur) throw new NotFoundException('This proposal link is invalid or has expired');
      const today = new Date().toISOString().slice(0, 10);
      const err = publicDecisionError(cur.status, dto.decision, isExpired(cur.status, cur.valid_until, today));
      if (err) throw new BadRequestException(err);
      const target = dto.decision === 'accept' ? 'accepted' : 'rejected';
      // A client decision carries no app_user: decided_by stays null, the
      // external name is recorded instead (the relaxed decider check in 0070).
      await client.query(
        `update proposals set status = $2, decided_at = now(), decided_by = null,
           client_decided_name = $3, decision_note = $4, version = version + 1 where id = $1`,
        [proposalId, target, dto.name, dto.note ?? null],
      );
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), null, $1, 'proposal', $2)`,
        [`proposal.${target}.public`, proposalId],
      );
      return this.readPublicProposal(client, proposalId);
    });
  }
}
