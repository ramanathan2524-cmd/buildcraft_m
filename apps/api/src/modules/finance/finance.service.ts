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
  CreateCostCodeDto,
  CreateExpenseDto,
  DecideExpenseDto,
  SetBudgetLineDto,
  UpdateExpenseDto,
} from './dto/finance.dto';
import {
  type BudgetRow,
  normalizeNearThreshold,
  summarizeBudgetHealth,
  toBudgetHealthLine,
} from './finance.util';

export interface Expense {
  id: string;
  project_id: string;
  cost_code_id: string | null;
  number: string;
  description: string;
  amount: string;
  status: string;
  reverses_id: string | null;
  created_by: string | null;
  approved_by: string | null;
  version: number;
  created_at: string;
}

const E_COLS = `id, project_id, cost_code_id, number, description, amount, status,
  reverses_id, created_by, approved_by, version, created_at`;

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class FinanceService {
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

  // --- Cost codes & budgets ------------------------------------------------
  async createCostCode(ctx: Ctx, dto: CreateCostCodeDto) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      try {
        return (
          await client.query(
            `insert into cost_codes (org_id, code, name, created_by)
               values (current_org_id(), $1, $2, current_user_id()) returning id, code, name`,
            [dto.code, dto.name],
          )
        ).rows[0];
      } catch (e) {
        if ((e as { code?: string }).code === '23505') throw new ConflictException('Cost code already exists');
        throw e;
      }
    });
  }

  async listCostCodes(ctx: Ctx) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select id, code, name from cost_codes order by code`).then((r) => r.rows),
    );
  }

  async setBudgetLine(ctx: Ctx, dto: SetBudgetLineDto) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `insert into budget_lines (org_id, project_id, cost_code_id, amount)
             values (current_org_id(), $1, $2, $3)
           on conflict (project_id, cost_code_id) do update set amount = excluded.amount, updated_at = now()
           returning id, project_id, cost_code_id, amount`,
          [dto.projectId, dto.costCodeId, dto.amount],
        )
        .then((r) => r.rows[0]),
    );
  }

  /**
   * Project-level financial rollup across every finance module: budget vs actual,
   * committed costs (issued POs), accounts payable (approved invoices vs payments),
   * contract value (original + approved change orders), accounts receivable
   * (certified RA bills vs approved receipts), profitability and cash position.
   * Read-only aggregation; all queries are org-scoped by RLS and project-filtered.
   */
  async projectFinancialSummary(ctx: Ctx, projectId: string) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const scalar = async (sql: string): Promise<number> =>
        Number(((await client.query(sql, [projectId])).rows[0] as { s: string }).s);

      const budgeted = await scalar(`select coalesce(sum(amount),0) s from budget_lines where project_id = $1`);
      const actualCost = await scalar(`select coalesce(sum(amount),0) s from expenses where project_id = $1 and status = 'approved'`);
      const committedPo = await scalar(`select coalesce(sum(total),0) s from purchase_orders where project_id = $1 and status in ('issued','received')`);
      const invoicedApproved = await scalar(`select coalesce(sum(amount + tax_amount),0) s from vendor_invoices where project_id = $1 and status = 'approved'`);
      const paid = await scalar(`select coalesce(sum(amount),0) s from payments where project_id = $1 and status = 'approved'`);
      const contractOriginal = await scalar(`select coalesce(sum(original_value),0) s from contracts where project_id = $1 and status in ('active','closed')`);
      const approvedChangeOrders = await scalar(
        `select coalesce(sum(co.amount),0) s from change_orders co
           join contracts c on c.id = co.contract_id
          where co.project_id = $1 and co.status = 'approved' and c.status in ('active','closed')`,
      );
      const certifiedGross = await scalar(`select coalesce(sum(gross_amount),0) s from ra_bills where project_id = $1 and status = 'certified'`);
      const certifiedNet = await scalar(`select coalesce(sum(net_amount),0) s from ra_bills where project_id = $1 and status = 'certified'`);
      const received = await scalar(`select coalesce(sum(amount),0) s from receipts where project_id = $1 and status = 'approved'`);

      const f = (n: number) => n.toFixed(4);
      const revisedValue = contractOriginal + approvedChangeOrders;
      const grossProfit = certifiedGross - actualCost;
      return {
        budget: { budgeted: f(budgeted), actualCost: f(actualCost), variance: f(budgeted - actualCost) },
        commitments: { issuedPoTotal: f(committedPo) },
        payable: { invoicedApproved: f(invoicedApproved), paid: f(paid), outstanding: f(invoicedApproved - paid) },
        contracts: { originalValue: f(contractOriginal), approvedChangeOrders: f(approvedChangeOrders), revisedValue: f(revisedValue) },
        receivable: { certifiedGross: f(certifiedGross), certifiedNet: f(certifiedNet), received: f(received), outstanding: f(certifiedNet - received) },
        profitability: {
          revenueCertified: f(certifiedGross),
          costToDate: f(actualCost),
          grossProfit: f(grossProfit),
          marginPct: certifiedGross > 0 ? ((grossProfit / certifiedGross) * 100).toFixed(2) : '0.00',
        },
        cash: { cashIn: f(received), cashOut: f(paid), net: f(received - paid) },
      };
    });
  }

  /**
   * Project GST/TDS position: output liability (GST charged to the client on
   * certified RA bills) netted against input credit (GST paid to vendors on
   * approved invoices), and the two TDS flows — what we withheld from vendors
   * and must remit, and what clients withheld from us that we can claim.
   * Input GST counts only the CGST/SGST/IGST split (legacy flat tax carries no
   * claimable credit and is excluded).
   */
  async gstPosition(ctx: Ctx, projectId: string) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const row = async (sql: string) => (await client.query(sql, [projectId])).rows[0] as Record<string, string>;

      const out = await row(
        `select coalesce(sum(cgst),0) cgst, coalesce(sum(sgst),0) sgst, coalesce(sum(igst),0) igst,
                coalesce(sum(gst_amount),0) total, coalesce(sum(tds_amount),0) tds
           from ra_bills where project_id = $1 and status = 'certified'`,
      );
      const inp = await row(
        `select coalesce(sum(cgst),0) cgst, coalesce(sum(sgst),0) sgst, coalesce(sum(igst),0) igst,
                coalesce(sum(cgst + sgst + igst),0) total, coalesce(sum(tds_amount),0) tds
           from vendor_invoices where project_id = $1 and status = 'approved'`,
      );

      const f = (n: number) => n.toFixed(4);
      const outputGst = Number(out.total);
      const inputGst = Number(inp.total);
      const tdsPayable = Number(inp.tds); // withheld from vendors → remit to govt
      const tdsCredit = Number(out.tds); // withheld by clients from us → claim
      return {
        outputGst: { cgst: f(Number(out.cgst)), sgst: f(Number(out.sgst)), igst: f(Number(out.igst)), total: f(outputGst) },
        inputGst: { cgst: f(Number(inp.cgst)), sgst: f(Number(inp.sgst)), igst: f(Number(inp.igst)), total: f(inputGst) },
        netGstPayable: f(outputGst - inputGst),
        tds: { payableToGovt: f(tdsPayable), creditReceivable: f(tdsCredit) },
      };
    });
  }

  /** Budget vs actual (actual = sum of APPROVED expenses, incl. reversals). */
  async budgetVsActual(ctx: Ctx, projectId: string) {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client
        .query(
          `select cc.id as cost_code_id, cc.code, cc.name,
                  coalesce(bl.amount, 0)::numeric as budget,
                  coalesce((select sum(e.amount) from expenses e
                             where e.project_id = $1 and e.cost_code_id = cc.id and e.status = 'approved'), 0)::numeric as actual
             from cost_codes cc
             left join budget_lines bl on bl.cost_code_id = cc.id and bl.project_id = $1
            where cc.org_id = current_org_id()
            order by cc.code`,
          [projectId],
        )
        .then((r) => r.rows),
    );
  }

  /**
   * Budget health: the same budget-vs-actual rows enriched with utilisation %
   * and an under/near/over status per cost code, plus a project rollup. The
   * near threshold (percent consumed to flag "near") defaults to 90 and may be
   * tuned per request. Read-only — it never blocks spend, only surfaces it.
   */
  async budgetHealth(ctx: Ctx, projectId: string, near?: number | string) {
    const orgId = this.requireOrg(ctx);
    const nearPct = normalizeNearThreshold(near);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const rows = (
        await client.query(
          `select cc.id as cost_code_id, cc.code, cc.name,
                  coalesce(bl.amount, 0)::numeric as budget,
                  coalesce((select sum(e.amount) from expenses e
                             where e.project_id = $1 and e.cost_code_id = cc.id and e.status = 'approved'), 0)::numeric as actual
             from cost_codes cc
             left join budget_lines bl on bl.cost_code_id = cc.id and bl.project_id = $1
            where cc.org_id = current_org_id()
            order by cc.code`,
          [projectId],
        )
      ).rows as BudgetRow[];
      const lines = rows.map((r) => toBudgetHealthLine(r, nearPct));
      return { nearThresholdPct: nearPct, lines, summary: summarizeBudgetHealth(lines, nearPct) };
    });
  }

  // --- Expenses ------------------------------------------------------------
  async createExpense(ctx: Ctx, dto: CreateExpenseDto): Promise<Expense> {
    const orgId = this.requireOrg(ctx);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
          if (!(await this.isProjectMember(client, dto.projectId, ctx.userId))) {
            throw new ForbiddenException('Not a member of this project');
          }
          const ccOk = (await client.query('select 1 from cost_codes where id = $1', [dto.costCodeId])).rows.length;
          if (!ccOk) throw new BadRequestException('Cost code not found');
          const number = await this.nextNumber(client, dto.projectId);
          return (
            await client.query(
              `insert into expenses (org_id, project_id, cost_code_id, number, description, amount, incurred_on, created_by)
                 values (current_org_id(), $1, $2, $3, $4, $5, $6, current_user_id()) returning ${E_COLS}`,
              [dto.projectId, dto.costCodeId, number, dto.description, dto.amount, dto.incurredOn ?? null],
            )
          ).rows[0] as Expense;
        });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') continue;
        throw e;
      }
    }
    throw new ConflictException('Could not allocate an expense number — please retry');
  }

  private async nextNumber(client: PoolClient, projectId: string): Promise<string> {
    const max = Number(
      (
        (await client.query(
          `select coalesce(max(nullif(regexp_replace(number, '\\D', '', 'g'), '')::int), 0) as m from expenses where project_id = $1`,
          [projectId],
        )).rows[0] as { m: number }
      ).m,
    );
    return `EXP-${String(max + 1).padStart(4, '0')}`;
  }

  async listExpenses(ctx: Ctx, projectId: string): Promise<Expense[]> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${E_COLS} from expenses where project_id = $1 order by created_at desc`, [projectId]).then((r) => r.rows as Expense[]),
    );
  }

  async getExpense(ctx: Ctx, id: string): Promise<Expense> {
    const orgId = this.requireOrg(ctx);
    const r = await this.db.withTenant({ orgId, userId: ctx.userId }, (client) =>
      client.query(`select ${E_COLS} from expenses where id = $1`, [id]).then((x) => x.rows[0] as Expense | undefined),
    );
    if (!r) throw new NotFoundException('Expense not found');
    return r;
  }

  /** Edit a DRAFT expense only (approved records are immutable). */
  async updateExpense(ctx: Ctx, id: string, dto: UpdateExpenseDto, expectedVersion: number): Promise<Expense> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from expenses where id = $1`, [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Expense not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Expense changed — refetch and retry');
      if (cur.status !== 'draft') throw new ConflictException('Only draft expenses can be edited; use a reversal for approved ones');
      const updated = (
        await client.query(
          `update expenses set description = coalesce($2, description), amount = coalesce($3, amount),
             version = version + 1 where id = $1 and version = $4 returning ${E_COLS}`,
          [id, dto.description ?? null, dto.amount ?? null, expectedVersion],
        )
      ).rows[0] as Expense | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      return updated;
    });
  }

  async submitExpense(ctx: Ctx, id: string, expectedVersion: number): Promise<Expense> {
    return this.transition(ctx, id, expectedVersion, 'draft', 'submitted');
  }

  async approveExpense(ctx: Ctx, id: string, expectedVersion: number): Promise<Expense> {
    const current = await this.getExpense(ctx, id);
    // Maker-checker / no self-approval (spec §5, §17).
    if (current.created_by === ctx.userId) {
      throw new ForbiddenException('The expense creator cannot approve it (maker-checker)');
    }
    return this.transition(ctx, id, expectedVersion, 'submitted', 'approved');
  }

  async rejectExpense(ctx: Ctx, id: string, dto: DecideExpenseDto, expectedVersion: number): Promise<Expense> {
    const current = await this.getExpense(ctx, id);
    if (current.created_by === ctx.userId) {
      throw new ForbiddenException('The expense creator cannot reject it (maker-checker)');
    }
    return this.transition(ctx, id, expectedVersion, 'submitted', 'rejected', dto.rejectReason);
  }

  private async transition(ctx: Ctx, id: string, expectedVersion: number, from: string, to: string, rejectReason?: string): Promise<Expense> {
    const orgId = this.requireOrg(ctx);
    if (Number.isNaN(expectedVersion)) throw new BadRequestException('If-Match version is required');
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const cur = (await client.query(`select status, version from expenses where id = $1`, [id])).rows[0] as { status: string; version: number } | undefined;
      if (!cur) throw new NotFoundException('Expense not found');
      if (cur.version !== expectedVersion) throw new ConflictException('Expense changed — refetch and retry');
      if (cur.status !== from) throw new BadRequestException(`Cannot move from ${cur.status} to ${to}`);
      const updated = (
        await client.query(
          `update expenses set status = $2,
             approved_by = case when $2 = 'approved' then current_user_id() else approved_by end,
             approved_at = case when $2 = 'approved' then now() else approved_at end,
             reject_reason = case when $2 = 'rejected' then $3 else reject_reason end,
             version = version + 1 where id = $1 and version = $4 returning ${E_COLS}`,
          [id, to, rejectReason ?? null, expectedVersion],
        )
      ).rows[0] as Expense | undefined;
      if (!updated) throw new ConflictException('Concurrent modification');
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), $2, 'expense', $1)`,
        [id, `expense.${to}`],
      );
      return updated;
    });
  }

  /** Reverse an APPROVED expense: creates a linked negative, approved entry. */
  async reverseExpense(ctx: Ctx, id: string): Promise<Expense> {
    const orgId = this.requireOrg(ctx);
    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const orig = (await client.query(`select ${E_COLS} from expenses where id = $1`, [id])).rows[0] as Expense | undefined;
      if (!orig) throw new NotFoundException('Expense not found');
      if (orig.status !== 'approved') throw new BadRequestException('Only approved expenses can be reversed');
      if (orig.reverses_id) throw new BadRequestException('Cannot reverse a reversal');
      const alreadyReversed = (await client.query('select 1 from expenses where reverses_id = $1', [id])).rows.length;
      if (alreadyReversed) throw new ConflictException('Expense already reversed');

      const number = await this.nextNumber(client, orig.project_id);
      const rev = (
        await client.query(
          `insert into expenses (org_id, project_id, cost_code_id, number, description, amount, status, reverses_id, created_by, approved_by, approved_at)
             values (current_org_id(), $1, $2, $3, $4, $5, 'approved', $6, current_user_id(), current_user_id(), now()) returning ${E_COLS}`,
          [orig.project_id, orig.cost_code_id, number, `Reversal of ${orig.number}`, (-Number(orig.amount)).toString(), id],
        )
      ).rows[0] as Expense;
      await client.query(
        `insert into audit_log (org_id, actor_id, action, resource_type, resource_id)
           values (current_org_id(), current_user_id(), 'expense.reverse', 'expense', $1)`,
        [rev.id],
      );
      return rev;
    });
  }
}
