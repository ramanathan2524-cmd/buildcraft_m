import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { requireRealDay, requireUpdated, tenantOf, writeAudit, type Ctx } from '../../common/db/tenant-helpers';
import { DbService } from '../../db/db.service';
import type { CreateEntryDto, CreateInvestmentDto, SaveInvestmentDto, SaveInvestorDto } from './investors.dto';

/** Who has put money into which project. Every change returns the full, fresh list. */
@Injectable()
export class InvestorsService {
  constructor(private readonly db: DbService) {}

  private async all(client: PoolClient) {
    return (await client.query(`
      select v.id, v.name, v.phone, v.email, v.note, v.version, coalesce((
        select json_agg(json_build_object(
          'id', i.id, 'project_id', i.project_id, 'project_name', p.name, 'committed', i.committed::float8, 'share_pct', i.share_pct::float8, 'version', i.version,
          'paid_in', coalesce(e.paid_in, 0), 'paid_out', coalesce(e.paid_out, 0), 'entries', coalesce(e.entries, '[]'::json)) order by p.name)
          from investments i join projects p on p.id = i.project_id
          left join lateral (
            select sum(amount) filter (where kind = 'paid_in')::float8 as paid_in, sum(amount) filter (where kind = 'paid_out')::float8 as paid_out,
                   json_agg(json_build_object('id', id, 'kind', kind, 'amount', amount::float8, 'on_date', on_date, 'note', note) order by on_date desc, created_at desc) as entries
              from investment_entries where investment_id = i.id) e on true
         where i.investor_id = v.id), '[]'::json) as investments
        from investors v order by lower(v.name), v.created_at limit 500`)).rows;
  }

  private change(ctx: Ctx, work: (client: PoolClient) => Promise<unknown>) {
    return this.db.withTenant(tenantOf(ctx), async (client) => { await work(client); return this.all(client); });
  }

  list(ctx: Ctx) { return this.change(ctx, async () => undefined); }

  create(ctx: Ctx, dto: SaveInvestorDto) {
    return this.change(ctx, async (client) => {
      const { id } = (await client.query(
        `insert into investors (org_id, name, phone, email, note, created_by) values (current_org_id(), $1, $2, $3, $4, current_user_id()) returning id`,
        [dto.name, dto.phone || null, dto.email || null, dto.note || null])).rows[0] as { id: string };
      await writeAudit(client, 'investor.created', 'investor', id);
    });
  }

  save(ctx: Ctx, id: string, dto: SaveInvestorDto, version: number) {
    return this.change(ctx, async (client) => {
      const res = await client.query(`update investors set name = $3, phone = $4, email = $5, note = $6, version = version + 1 where id = $1 and version = $2`,
        [id, version, dto.name, dto.phone || null, dto.email || null, dto.note || null]);
      requireUpdated(res.rowCount);
      await writeAudit(client, 'investor.updated', 'investor', id);
    });
  }

  remove(ctx: Ctx, id: string) {
    return this.change(ctx, async (client) => {
      const used = await client.query('select 1 from investment_entries e join investments i on i.id = e.investment_id where i.investor_id = $1 limit 1', [id]);
      if (used.rows.length) throw new BadRequestException('This investor has payments recorded. Remove those first.');
      if (!(await client.query('delete from investors where id = $1', [id])).rowCount) throw new NotFoundException('Investor not found');
      await writeAudit(client, 'investor.deleted', 'investor', id);
    });
  }

  /** Shares of one project can never add up to more than 100%. The lock stops two people adding at once. */
  private async checkShare(client: PoolClient, projectId: string, sharePct: number | null | undefined, except: string | null) {
    if (sharePct == null) return;
    await client.query(`select pg_advisory_xact_lock(hashtext('investor-share:' || $1))`, [projectId]);
    const { used } = (await client.query(
      `select coalesce(sum(share_pct), 0)::float8 as used from investments where project_id = $1 and ($2::uuid is null or id <> $2)`, [projectId, except])).rows[0] as { used: number };
    if (used + sharePct > 100.0001) throw new BadRequestException(`Only ${Math.round((100 - used) * 100) / 100}% of this project is still free.`);
  }

  addInvestment(ctx: Ctx, investorId: string, dto: CreateInvestmentDto) {
    return this.change(ctx, async (client) => {
      const found = await client.query('select 1 from investors v, projects p where v.id = $1 and p.id = $2 and p.deleted_at is null', [investorId, dto.projectId]);
      if (!found.rows.length) throw new NotFoundException('Investor or project not found');
      await this.checkShare(client, dto.projectId, dto.sharePct, null);
      const row = (await client.query(
        `insert into investments (org_id, investor_id, project_id, committed, share_pct, created_by) values (current_org_id(), $1, $2, $3, $4, current_user_id())
         on conflict (investor_id, project_id) do nothing returning id`, [investorId, dto.projectId, dto.committed, dto.sharePct ?? null])).rows[0] as { id: string } | undefined;
      if (!row) throw new ConflictException('This investor is already on that project.');
      await writeAudit(client, 'investment.created', 'investment', row.id, { committed: dto.committed, sharePct: dto.sharePct ?? null });
    });
  }

  private async investment(client: PoolClient, id: string) {
    const row = (await client.query('select project_id from investments where id = $1', [id])).rows[0] as { project_id: string } | undefined;
    if (!row) throw new NotFoundException('Investment not found');
    return row;
  }

  saveInvestment(ctx: Ctx, id: string, dto: SaveInvestmentDto, version: number) {
    return this.change(ctx, async (client) => {
      const { project_id } = await this.investment(client, id);
      await this.checkShare(client, project_id, dto.sharePct, id);
      const res = await client.query('update investments set committed = $3, share_pct = $4, version = version + 1 where id = $1 and version = $2', [id, version, dto.committed, dto.sharePct ?? null]);
      requireUpdated(res.rowCount);
      await writeAudit(client, 'investment.updated', 'investment', id, { committed: dto.committed, sharePct: dto.sharePct ?? null });
    });
  }

  removeInvestment(ctx: Ctx, id: string) {
    return this.change(ctx, async (client) => {
      await this.investment(client, id);
      if ((await client.query('select 1 from investment_entries where investment_id = $1 limit 1', [id])).rows.length) throw new BadRequestException('This investment has payments recorded. Remove those first.');
      await client.query('delete from investments where id = $1', [id]);
      await writeAudit(client, 'investment.deleted', 'investment', id);
    });
  }

  addEntry(ctx: Ctx, investmentId: string, dto: CreateEntryDto) {
    requireRealDay(dto.onDate);
    return this.change(ctx, async (client) => {
      await this.investment(client, investmentId);
      const { id } = (await client.query(
        `insert into investment_entries (org_id, investment_id, kind, amount, on_date, note, created_by) values (current_org_id(), $1, $2, $3, $4, $5, current_user_id()) returning id`,
        [investmentId, dto.kind, dto.amount, dto.onDate, dto.note || null])).rows[0] as { id: string };
      await writeAudit(client, `investment.${dto.kind}`, 'investment_entry', id, { investmentId, amount: dto.amount, onDate: dto.onDate });
    });
  }

  removeEntry(ctx: Ctx, id: string) {
    return this.change(ctx, async (client) => {
      const row = (await client.query('delete from investment_entries where id = $1 returning investment_id, kind, amount::float8 as amount', [id])).rows[0];
      if (!row) throw new NotFoundException('Payment not found');
      await writeAudit(client, 'investment.entry_deleted', 'investment_entry', id, row);
    });
  }
}
