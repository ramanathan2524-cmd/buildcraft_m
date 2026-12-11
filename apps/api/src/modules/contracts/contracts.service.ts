import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import {
  CreateChangeOrderDto,
  CreateContractDto,
  DecideDto,
  UpdateChangeOrderDto,
  UpdateContractDto,
} from './dto/contracts.dto';
import { contractAnalytics, type ContractAnalytics, type ContractRow } from './contracts.util';

export interface Contract {
  id: string;
  project_id: string;
  number: string;
  title: string;
  counterparty: string;
  kind: string;
  original_value: string;
  status: string;
  created_by: string | null;
  activated_by: string | null;
  version: number;
  created_at: string;
}

export interface ChangeOrder {
  id: string;
  project_id: string;
  contract_id: string;
  number: string;
  description: string;
  amount: string;
  status: string;
  created_by: string | null;
  approved_by: string | null;
  version: number;
  created_at: string;
}

const CON_COLS = `id, project_id, number, title, counterparty, kind, original_value,
  status, created_by, activated_by, version, created_at`;
const CO_COLS = `id, project_id, contract_id, number, description, amount, status,
  created_by, approved_by, version, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class ContractsService {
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

  private async nextNumber(
    client: PoolClient,
    table: 'contracts' | 'change_orders',
    prefix: string,
    scopeCol: 'project_id' | 'contract_id',
    scopeId: string,
  ): Promise<string> {
    const max = Number(
      (
        (await client.query(
          `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m from ${table} where ${scopeCol} = $1`,
          [scopeId],
        )).rows[0] as { m: number }
      ).m,
    );
    return `${prefix}-${String(max + 1).padStart(4, '0')}`;
  }

  // --- Contracts -----------------------------------------------------------
  async createContract(ctx: Ctx, dto: CreateContractDto): Promise<Contract> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          const number = await this.nextNumber(client, 'contracts', 'CON', 'project_id', dto.projectId);
          return (
            await client.query(
              `insert into contracts
                 (org_id, project_id, number, title, counterparty, kind, original_value, start_date, end_date, created_by)
               values (current_org_id(), $1, $2, $3, $4, $5, $6, $7, $8, current_user_id())
               returning ${CON_COLS}`,
              [
                dto.projectId, number, dto.title, dto.counterparty, dto.kind ?? 'client',
                dto.originalValue ?? 0, dto.startDate ?? null, dto.endDate ?? null,
              ],
            )
          ).rows[0] as Contract;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a contract number — please retry');
  }

  async listContracts(ctx: Ctx, projectId: string): Promise<Contract[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${CON_COLS} from contracts where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as Contract[]),
    );
  }

  /**
   * Contract-portfolio rollup for one project: status mix and the client vs
   * subcontract committed value (original + approved change orders) with the net
   * position. Approved change-order totals are summed per contract in SQL.
   */
  async analytics(ctx: Ctx, projectId: string): Promise<ContractAnalytics> {
    const orgId = this.requireOrg(ctx);
    const rows = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select c.kind, c.status, c.original_value,
                  coalesce((select sum(co.amount) from change_orders co
                              where co.contract_id = c.id and co.status = 'approved'), 0) as change_orders_approved
             from contracts c
            where c.project_id = $1`,
          [projectId],
        )
        .then((r) => r.rows as ContractRow[]),
    );
    return contractAnalytics(rows);
  }

  /** Contract with its change orders and valuation (approved COs only). */
  async getContract(ctx: Ctx, id: string): Promise<{
    contract: Contract;
    changeOrders: ChangeOrder[];
    originalValue: string;
    approvedAdjustments: string;
    revisedValue: string;
  }> {
    const orgId = this.requireOrg(ctx);
    const res = await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const contract = (await client.query(`select ${CON_COLS} from contracts where id = $1`, [id])).rows[0] as Contract | undefined;
      if (!contract) return undefined;
      const changeOrders = (await client.query(`select ${CO_COLS} from change_orders where contract_id = $1 order by created_at desc`, [id])).rows as ChangeOrder[];
      const adj = Number(
        (
          (await client.query(`select coalesce(sum(amount), 0) as s from change_orders where contract_id = $1 and status = 'approved'`, [id])).rows[0] as { s: string }
        ).s,
      );
      const original = Number(contract.original_value);
      return {
        contract,
        changeOrders,
        originalValue: original.toFixed(4),
        approvedAdjustments: adj.toFixed(4),
        revisedValue: (original + adj).toFixed(4),
      };
    });
    if (!res) throw new NotFoundException('Contract not found');
    return res;
  }

  async updateContract(ctx: Ctx, id: string, dto: UpdateContractDto, expectedVersion: number): Promise<Contract> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from contracts where id = $1`, [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Contract not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Contract changed — refetch and retry');
      if (cur.status !== 'draft') throw new ConflictException('Only draft contracts can be edited');
      const updated = (
        await client.query(
          `update contracts set
             title = coalesce($2, title),
             counterparty = coalesce($3, counterparty),
             original_value = coalesce($4, original_value),
             start_date = coalesce($5, start_date),
             end_date = coalesce($6, end_date),
             version = version + 1
           where id = $1 and version = $7 returning ${CON_COLS}`,
          [id, dto.title ?? null, dto.counterparty ?? null, dto.originalValue ?? null, dto.startDate ?? null, dto.endDate ?? null, expectedVersion],
        )
      ).rows[0] as Contract | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  async activateContract(ctx: Ctx, id: string, v: number): Promise<Contract> {
    return this.contractTransition(ctx, id, v, ['draft'], 'active');
  }
  async closeContract(ctx: Ctx, id: string, v: number): Promise<Contract> {
    return this.contractTransition(ctx, id, v, ['active'], 'closed');
  }
  async cancelContract(ctx: Ctx, id: string, v: number): Promise<Contract> {
    return this.contractTransition(ctx, id, v, ['draft', 'active'], 'cancelled');
  }

  private async contractTransition(ctx: Ctx, id: string, expectedVersion: number, from: string[], to: string): Promise<Contract> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from contracts where id = $1`, [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Contract not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Contract changed — refetch and retry');
      if (!from.includes(cur.status)) throw new BadRequestException(`Cannot move from ${cur.status} to ${to}`);
      const updated = (
        await client.query(
          `update contracts set status = $2,
             activated_by = case when $2 = 'active' then current_user_id() else activated_by end,
             activated_at = case when $2 = 'active' then now() else activated_at end,
             version = version + 1 where id = $1 and version = $3 returning ${CON_COLS}`,
          [id, to, expectedVersion],
        )
      ).rows[0] as Contract | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'contract', $1)`,
        [id, `contract.${to}`],
      );
      return updated;
    });
  }

  // --- Change orders -------------------------------------------------------
  async createChangeOrder(ctx: Ctx, contractId: string, dto: CreateChangeOrderDto): Promise<ChangeOrder> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          const contract = (await client.query('select project_id, status from contracts where id = $1', [contractId])).rows[0] as
            | { project_id: string; status: string }
            | undefined;
          if (!contract) throw new NotFoundException('Contract not found');
          if (!(await this.isProjectMember(client, contract.project_id, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          if (contract.status !== 'active') throw new BadRequestException('Change orders can only be raised against an active contract');
          const number = await this.nextNumber(client, 'change_orders', 'CO', 'contract_id', contractId);
          return (
            await client.query(
              `insert into change_orders (org_id, project_id, contract_id, number, description, amount, created_by)
                 values (current_org_id(), $1, $2, $3, $4, $5, current_user_id()) returning ${CO_COLS}`,
              [contract.project_id, contractId, number, dto.description, dto.amount],
            )
          ).rows[0] as ChangeOrder;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate a change-order number — please retry');
  }

  async getChangeOrder(ctx: Ctx, id: string): Promise<ChangeOrder> {
    const orgId = this.requireOrg(ctx);
    const r = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${CO_COLS} from change_orders where id = $1`, [id]).then((x) => x.rows[0] as ChangeOrder | undefined),
    );
    if (!r) throw new NotFoundException('Change order not found');
    return r;
  }

  async updateChangeOrder(ctx: Ctx, id: string, dto: UpdateChangeOrderDto, expectedVersion: number): Promise<ChangeOrder> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from change_orders where id = $1`, [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Change order not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Change order changed — refetch and retry');
      if (cur.status !== 'draft') throw new ConflictException('Only draft change orders can be edited');
      const updated = (
        await client.query(
          `update change_orders set description = coalesce($2, description), amount = coalesce($3, amount),
             version = version + 1 where id = $1 and version = $4 returning ${CO_COLS}`,
          [id, dto.description ?? null, dto.amount ?? null, expectedVersion],
        )
      ).rows[0] as ChangeOrder | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  async submitChangeOrder(ctx: Ctx, id: string, v: number): Promise<ChangeOrder> {
    return this.coTransition(ctx, id, v, 'draft', 'submitted');
  }
  async approveChangeOrder(ctx: Ctx, id: string, v: number): Promise<ChangeOrder> {
    const cur = await this.getChangeOrder(ctx, id);
    if (cur.created_by === ctx.userId) throw new ForbiddenException('The change-order creator cannot approve it (maker-checker)');
    return this.coTransition(ctx, id, v, 'submitted', 'approved');
  }
  async rejectChangeOrder(ctx: Ctx, id: string, dto: DecideDto, v: number): Promise<ChangeOrder> {
    const cur = await this.getChangeOrder(ctx, id);
    if (cur.created_by === ctx.userId) throw new ForbiddenException('The change-order creator cannot reject it (maker-checker)');
    return this.coTransition(ctx, id, v, 'submitted', 'rejected', dto.rejectReason);
  }

  private async coTransition(ctx: Ctx, id: string, expectedVersion: number, from: string, to: string, rejectReason?: string): Promise<ChangeOrder> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from change_orders where id = $1`, [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Change order not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Change order changed — refetch and retry');
      if (cur.status !== from) throw new BadRequestException(`Cannot move from ${cur.status} to ${to}`);
      const updated = (
        await client.query(
          `update change_orders set status = $2,
             approved_by = case when $2 = 'approved' then current_user_id() else approved_by end,
             approved_at = case when $2 = 'approved' then now() else approved_at end,
             reject_reason = case when $2 = 'rejected' then $3 else reject_reason end,
             version = version + 1 where id = $1 and version = $4 returning ${CO_COLS}`,
          [id, to, rejectReason ?? null, expectedVersion],
        )
      ).rows[0] as ChangeOrder | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'change_order', $1)`,
        [id, `change_order.${to}`],
      );
      return updated;
    });
  }
}
