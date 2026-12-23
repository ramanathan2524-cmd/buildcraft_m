import { ForbiddenException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { NotificationsService } from '../notifications/notifications.service';
import { isFollowUpDue } from '../leads/leads.util';
import { budgetStatus, round2 } from '../finance/finance.util';
import { rfiResponseState } from '../rfis/rfis.util';
import { submittalReviewState } from '../submittals/submittals.util';
import { ncrCloseState } from '../ncrs/ncrs.util';
import { permitAlert, type PermitDates } from '../permits/permits.util';
import {
  computeSla,
  escalationDue,
  escalationHoursFromRow,
  slaPolicyFromRow,
  type SlaSettingsRow,
} from '../support-tickets/support-tickets.util';

/** Horizon for "expiring soon" warranty / DLP alerts, in days. */
const HORIZON_DAYS = 90;

export interface AlertsSummary {
  date: string;
  recipients: { assetManagers: number; ppmPlanners: number; apiKeyManagers: number; ticketManagers: number; ticketEscalators: number; leadManagers: number; financeManagers: number; rfiAnswerers: number; submittalReviewers: number; ncrManagers: number; permitManagers: number };
  subjects: {
    warrantyExpiring: number;
    dlpExpiring: number;
    workOrdersOverdue: number;
    schedulesOverdue: number;
    apiKeysExpiring: number;
    ticketsBreaching: number;
    ticketsEscalating: number;
    leadFollowUpsDue: number;
    budgetOverruns: number;
    rfisOverdue: number;
    submittalsOverdue: number;
    ncrsOverdue: number;
    permitsNeedingAction: number;
  };
  notificationsCreated: number;
}

interface Ctx {
  orgId: string | null;
  userId: string;
}

@Injectable()
export class AlertsService {
  constructor(
    private readonly db: DbService,
    private readonly notifications: NotificationsService,
  ) {}

  private requireOrg(ctx: Ctx): string {
    if (!ctx.orgId) throw new ForbiddenException('No active organization');
    return ctx.orgId;
  }

  /**
   * Sweep the org for warranty / DLP expiry (within the horizon) and overdue PPM
   * (work orders and schedules), and notify the members who can act — asset
   * managers for warranties, PPM planners for maintenance. Idempotent per day via
   * a dedupe key, so a daily run alerts at most once per subject per recipient.
   */
  async run(ctx: Ctx): Promise<AlertsSummary> {
    const orgId = this.requireOrg(ctx);
    const today = new Date().toISOString().slice(0, 10);

    return this.db.withTenant({ orgId, userId: ctx.userId }, async (client) => {
      const assetManagers = await this.membersWithPermission(client, 'asset:manage');
      const ppmPlanners = await this.membersWithPermission(client, 'maintenance:plan');
      const apiKeyManagers = await this.membersWithPermission(client, 'apikey:manage');
      const ticketManagers = await this.membersWithPermission(client, 'ticket:manage');
      const ticketEscalators = await this.membersWithPermission(client, 'ticket:escalation');
      const leadManagers = await this.membersWithPermission(client, 'lead:manage');
      const financeManagers = await this.membersWithPermission(client, 'finance:manage');
      const rfiAnswerers = await this.membersWithPermission(client, 'rfi:answer');
      const submittalReviewers = await this.membersWithPermission(client, 'submittal:review');
      const ncrManagers = await this.membersWithPermission(client, 'ncr:update');
      const permitManagers = await this.membersWithPermission(client, 'drawing:create');

      let created = 0;
      const fanOut = async (
        recipients: string[],
        type: string,
        key: string,
        payload: Record<string, unknown>,
      ) => {
        for (const uid of recipients) {
          if (await this.notifications.emitDeduped(client, uid, type, { ...payload, date: today }, `${key}:${today}`)) {
            created += 1;
          }
        }
      };

      // Warranties expiring within the horizon.
      const warranty = (
        await client.query(
          `select id, tag, project_id, warranty_end, (warranty_end - current_date) as days_left
             from assets
            where status = 'active' and warranty_end is not null
              and warranty_end between current_date and current_date + $1::int`,
          [HORIZON_DAYS],
        )
      ).rows as { id: string; tag: string; project_id: string; warranty_end: string; days_left: number }[];
      for (const a of warranty) {
        await fanOut(assetManagers, 'asset.warranty_expiring', `warranty:${a.id}`, {
          assetId: a.id, tag: a.tag, projectId: a.project_id, warrantyEnd: a.warranty_end, daysLeft: Number(a.days_left),
        });
      }

      // Defect-liability periods expiring within the horizon.
      const dlp = (
        await client.query(
          `select id, tag, project_id, defect_liability_until as until, (defect_liability_until - current_date) as days_left
             from assets
            where status = 'active' and defect_liability_until is not null
              and defect_liability_until between current_date and current_date + $1::int`,
          [HORIZON_DAYS],
        )
      ).rows as { id: string; tag: string; project_id: string; until: string; days_left: number }[];
      for (const a of dlp) {
        await fanOut(assetManagers, 'asset.dlp_expiring', `dlp:${a.id}`, {
          assetId: a.id, tag: a.tag, projectId: a.project_id, dlpUntil: a.until, daysLeft: Number(a.days_left),
        });
      }

      // Overdue PPM work orders (still open, past due).
      const woOverdue = (
        await client.query(
          `select w.id, w.code, w.due_date, a.project_id
             from maintenance_work_orders w join assets a on a.id = w.asset_id
            where w.status = 'open' and w.due_date < current_date`,
        )
      ).rows as { id: string; code: string; due_date: string; project_id: string }[];
      for (const w of woOverdue) {
        await fanOut(ppmPlanners, 'maintenance.workorder_overdue', `wo_overdue:${w.id}`, {
          workOrderId: w.id, code: w.code, projectId: w.project_id, dueDate: w.due_date,
        });
      }

      // Overdue PPM schedules (active, next occurrence past due — e.g. never run).
      const schedOverdue = (
        await client.query(
          `select s.id, s.code, s.next_due, a.project_id
             from maintenance_schedules s join assets a on a.id = s.asset_id
            where s.status = 'active' and s.next_due < current_date`,
        )
      ).rows as { id: string; code: string; next_due: string; project_id: string }[];
      for (const s of schedOverdue) {
        await fanOut(ppmPlanners, 'maintenance.schedule_overdue', `sched_overdue:${s.id}`, {
          scheduleId: s.id, code: s.code, projectId: s.project_id, nextDue: s.next_due,
        });
      }

      // API keys expiring within the horizon (not yet revoked).
      const keysExpiring = (
        await client.query(
          `select id, name, prefix, expires_at, (expires_at::date - current_date) as days_left
             from api_keys
            where revoked_at is null and expires_at is not null
              and expires_at between now() and now() + make_interval(days => $1)`,
          [HORIZON_DAYS],
        )
      ).rows as { id: string; name: string; prefix: string; expires_at: string; days_left: number }[];
      for (const k of keysExpiring) {
        await fanOut(apiKeyManagers, 'apikey.expiring', `apikey_expiring:${k.id}`, {
          apiKeyId: k.id, name: k.name, prefix: k.prefix, expiresAt: k.expires_at, daysLeft: Number(k.days_left),
        });
      }

      // Open support tickets breaching their SLA. The breach is computed in app
      // code with the same policy the ticket module serves, so there is one
      // source of truth; only actionable breaches fire — a response breach while
      // still unanswered, a resolution breach while still unresolved.
      const openTickets = (
        await client.query(
          `select id, number, priority, status, first_response_at, resolved_at, closed_at, created_at,
                  waiting_ms, waiting_since, assignee_id
             from support_tickets where status not in ('resolved','closed')`,
        )
      ).rows as {
        id: string; number: string; priority: string; status: string;
        first_response_at: string | null; resolved_at: string | null; closed_at: string | null;
        created_at: string; waiting_ms: number | string; waiting_since: string | null; assignee_id: string | null;
      }[];
      const slaRow = (
        await client.query(
          `select urgent_response_hours, urgent_resolution_hours, high_response_hours, high_resolution_hours,
                  medium_response_hours, medium_resolution_hours, low_response_hours, low_resolution_hours,
                  escalation_hours
             from sla_settings limit 1`,
        )
      ).rows[0] as SlaSettingsRow | undefined;
      const slaPolicy = slaPolicyFromRow(slaRow);
      // Escalation grace (null = disabled): an actionable breach overdue past it
      // also alerts the higher ticket:escalation tier (Owner). Opt-in per org.
      const escalationHours = escalationHoursFromRow(
        (slaRow as (SlaSettingsRow & { escalation_hours?: number | string | null }) | undefined)?.escalation_hours,
      );
      const breaching = new Set<string>();
      const escalating = new Set<string>();
      for (const t of openTickets) {
        const sla = computeSla(t, new Date().toISOString(), slaPolicy);
        const responseActionable = sla.responseBreached && !sla.responded;
        const resolutionActionable = sla.resolutionBreached && !sla.resolved;
        if (responseActionable) {
          breaching.add(t.id);
          await fanOut(ticketManagers, 'ticket.sla_breach', `ticket_sla_response:${t.id}`, {
            ticketId: t.id, number: t.number, priority: t.priority, kind: 'response', dueAt: sla.responseDueAt,
          });
        }
        if (resolutionActionable) {
          breaching.add(t.id);
          await fanOut(ticketManagers, 'ticket.sla_breach', `ticket_sla_resolution:${t.id}`, {
            ticketId: t.id, number: t.number, priority: t.priority, kind: 'resolution', dueAt: sla.resolutionDueAt,
          });
        }
        // Escalate a breach that has stayed overdue beyond the grace period.
        if (responseActionable && escalationDue(sla.responseRemainingMs, escalationHours)) {
          escalating.add(t.id);
          await fanOut(ticketEscalators, 'ticket.sla_escalated', `ticket_escalation_response:${t.id}`, {
            ticketId: t.id, number: t.number, priority: t.priority, kind: 'response',
            dueAt: sla.responseDueAt, overdueMs: -sla.responseRemainingMs!, graceHours: escalationHours,
          });
        }
        if (resolutionActionable && escalationDue(sla.resolutionRemainingMs, escalationHours)) {
          escalating.add(t.id);
          await fanOut(ticketEscalators, 'ticket.sla_escalated', `ticket_escalation_resolution:${t.id}`, {
            ticketId: t.id, number: t.number, priority: t.priority, kind: 'resolution',
            dueAt: sla.resolutionDueAt, overdueMs: -sla.resolutionRemainingMs!, graceHours: escalationHours,
          });
        }
      }

      // Open leads whose follow-up is due or overdue — nudge the responsible
      // owner (or, for an unowned lead, whoever can manage leads) so a pursuit
      // never goes cold. The worklist and this sweep share the same day-granular
      // gate (isFollowUpDue), so what the list shows as due is what fires here.
      const nowIso = new Date().toISOString();
      const dueLeads = (
        await client.query(
          `select id, number, title, owner_id, next_follow_up_at
             from leads
            where stage in ('new','qualified','proposal')
              and next_follow_up_at is not null
              and next_follow_up_at < current_date + 1`,
        )
      ).rows as { id: string; number: string; title: string; owner_id: string | null; next_follow_up_at: string }[];
      const leadFollowUpsDue = new Set<string>();
      for (const l of dueLeads) {
        if (!isFollowUpDue(l.next_follow_up_at, nowIso)) continue; // belt-and-suspenders over the SQL day filter
        leadFollowUpsDue.add(l.id);
        const recipients = l.owner_id ? [l.owner_id] : leadManagers;
        await fanOut(recipients, 'lead.followup_due', `lead_followup:${l.id}`, {
          leadId: l.id, number: l.number, title: l.title, ownerId: l.owner_id, dueAt: l.next_follow_up_at,
        });
      }

      // Budgeted cost-code lines overrun across active projects — push the
      // overrun that the budget-health read model only shows on demand to the
      // members who can act on it. The same pure `budgetStatus` classifies it,
      // so what the finance page flags as `over` is exactly what fires here
      // (one source of truth); only a hard overrun (actual > budget) alerts —
      // the near-threshold stays a UI concern.
      const budgetLines = (
        await client.query(
          `select p.id as project_id, p.name as project_name,
                  cc.id as cost_code_id, cc.code, cc.name,
                  bl.amount::numeric as budget,
                  coalesce((select sum(e.amount) from expenses e
                             where e.project_id = p.id and e.cost_code_id = cc.id and e.status = 'approved'), 0)::numeric as actual
             from projects p
             join budget_lines bl on bl.project_id = p.id
             join cost_codes cc on cc.id = bl.cost_code_id
            where p.status = 'active' and p.deleted_at is null and bl.amount > 0`,
        )
      ).rows as {
        project_id: string; project_name: string; cost_code_id: string; code: string; name: string;
        budget: number | string; actual: number | string;
      }[];
      const budgetOverruns = new Set<string>();
      for (const b of budgetLines) {
        const budget = round2(Number(b.budget) || 0);
        const actual = round2(Number(b.actual) || 0);
        if (budgetStatus(budget, actual) !== 'over') continue;
        const key = `${b.project_id}:${b.cost_code_id}`;
        budgetOverruns.add(key);
        await fanOut(financeManagers, 'finance.budget_overrun', `budget_overrun:${key}`, {
          projectId: b.project_id, projectName: b.project_name,
          costCodeId: b.cost_code_id, code: b.code, name: b.name,
          budget, actual, overBy: round2(actual - budget),
        });
      }

      // Open RFIs past their response due date — nudge the assignee who owes
      // the answer (or, for an unassigned RFI, whoever can answer RFIs so it
      // doesn't fall through). The worklist and this sweep share the same pure
      // rfiResponseState, so what the RFI page flags overdue is what fires here.
      const overdueRfis = (
        await client.query(
          `select id, number, subject, project_id, assignee_id, status, due_date, answered_at
             from rfis
            where status = 'open' and due_date is not null and due_date < current_date`,
        )
      ).rows as {
        id: string; number: string; subject: string; project_id: string;
        assignee_id: string | null; status: string; due_date: string; answered_at: string | null;
      }[];
      const rfisOverdue = new Set<string>();
      for (const r of overdueRfis) {
        const resp = rfiResponseState(r, nowIso);
        if (resp.state !== 'overdue') continue; // belt-and-suspenders over the SQL date filter
        rfisOverdue.add(r.id);
        const recipients = r.assignee_id ? [r.assignee_id] : rfiAnswerers;
        await fanOut(recipients, 'rfi.response_overdue', `rfi_overdue:${r.id}`, {
          rfiId: r.id, number: r.number, subject: r.subject, projectId: r.project_id,
          assigneeId: r.assignee_id, dueDate: resp.dueDate, daysOverdue: -(resp.daysRemaining ?? 0),
        });
      }

      // Open submittals past their review-by date — nudge the ball-in-court
      // holder who owes the review (or, for one with no ball assigned, whoever
      // can review submittals so it doesn't fall through). The worklist and this
      // sweep share the same pure submittalReviewState, so what the submittal
      // page flags overdue is exactly what fires here (one source of truth).
      const overdueSubmittals = (
        await client.query(
          `select id, number, title, project_id, submittal_type, ball_in_court, status, required_by
             from submittals
            where status = 'open' and required_by is not null and required_by < current_date`,
        )
      ).rows as {
        id: string; number: string; title: string; project_id: string;
        submittal_type: string; ball_in_court: string | null; status: string; required_by: string;
      }[];
      const submittalsOverdue = new Set<string>();
      for (const s of overdueSubmittals) {
        const review = submittalReviewState(s, nowIso);
        if (review.state !== 'overdue') continue; // belt-and-suspenders over the SQL date filter
        submittalsOverdue.add(s.id);
        const recipients = s.ball_in_court ? [s.ball_in_court] : submittalReviewers;
        await fanOut(recipients, 'submittal.review_overdue', `submittal_overdue:${s.id}`, {
          submittalId: s.id, number: s.number, title: s.title, projectId: s.project_id,
          submittalType: s.submittal_type, ballInCourt: s.ball_in_court,
          requiredBy: review.requiredBy, daysOverdue: -(review.daysRemaining ?? 0),
        });
      }

      // Active NCRs (open / in_progress) past their close-by date — nudge the
      // assignee who owes the close-out (or, for an unassigned NCR, whoever can
      // act on NCRs so it doesn't fall through). The worklist and this sweep
      // share the same pure ncrCloseState, so what the NCR page flags overdue is
      // exactly what fires here (one source of truth).
      const overdueNcrs = (
        await client.query(
          `select id, number, title, project_id, severity, assignee_id, status, due_date
             from ncrs
            where status in ('open','in_progress') and due_date is not null and due_date < current_date`,
        )
      ).rows as {
        id: string; number: string; title: string; project_id: string;
        severity: string | null; assignee_id: string | null; status: string; due_date: string;
      }[];
      const ncrsOverdue = new Set<string>();
      for (const n of overdueNcrs) {
        const close = ncrCloseState(n, nowIso);
        if (close.state !== 'overdue') continue; // belt-and-suspenders over the SQL date filter
        ncrsOverdue.add(n.id);
        const recipients = n.assignee_id ? [n.assignee_id] : ncrManagers;
        await fanOut(recipients, 'ncr.close_overdue', `ncr_overdue:${n.id}`, {
          ncrId: n.id, number: n.number, title: n.title, projectId: n.project_id,
          severity: n.severity, assigneeId: n.assignee_id,
          dueDate: close.dueDate, daysOverdue: -(close.daysRemaining ?? 0),
        });
      }

      // Permits running out or not applied for in time. The permits page uses the same check.
      const permits = (
        await client.query(
          `select p.id, p.project_id, p.key, p.title, p.status, j.name as project_name,
                  to_char(p.due_on, 'YYYY-MM-DD') as due_on, to_char(p.granted_on, 'YYYY-MM-DD') as granted_on, to_char(p.expires_on, 'YYYY-MM-DD') as expires_on,
                  exists (select 1 from permits c where c.project_id = p.project_id and c.key = 'completion' and c.status = 'granted') as complete,
                  array(select m.user_id from project_members m where m.project_id = p.project_id and m.status = 'active') as members
             from permits p join projects j on j.id = p.project_id
            where (p.status = 'granted' and p.expires_on is not null) or (p.status in ('todo','applied','rejected') and p.due_on is not null)`,
        )
      ).rows as (PermitDates & { id: string; project_id: string; title: string; project_name: string; complete: boolean; members: string[] })[];
      let permitsNeedingAction = 0;
      for (const p of permits) {
        const state = permitAlert(p, today, p.complete);
        if (!state.alert) continue;
        permitsNeedingAction += 1;
        await fanOut(permitManagers.filter((u) => p.members.includes(u)), `permit.${state.alert}`, `permit_${state.alert}:${p.id}`, {
          permitId: p.id, title: p.title, projectId: p.project_id, projectName: p.project_name, days: state.days,
        });
      }

      return {
        date: today,
        recipients: { assetManagers: assetManagers.length, ppmPlanners: ppmPlanners.length, apiKeyManagers: apiKeyManagers.length, ticketManagers: ticketManagers.length, ticketEscalators: ticketEscalators.length, leadManagers: leadManagers.length, financeManagers: financeManagers.length, rfiAnswerers: rfiAnswerers.length, submittalReviewers: submittalReviewers.length, ncrManagers: ncrManagers.length, permitManagers: permitManagers.length },
        subjects: {
          warrantyExpiring: warranty.length,
          dlpExpiring: dlp.length,
          workOrdersOverdue: woOverdue.length,
          schedulesOverdue: schedOverdue.length,
          apiKeysExpiring: keysExpiring.length,
          ticketsBreaching: breaching.size,
          ticketsEscalating: escalating.size,
          leadFollowUpsDue: leadFollowUpsDue.size,
          budgetOverruns: budgetOverruns.size,
          rfisOverdue: rfisOverdue.size,
          submittalsOverdue: submittalsOverdue.size,
          ncrsOverdue: ncrsOverdue.size,
          permitsNeedingAction,
        },
        notificationsCreated: created,
      };
    });
  }

  /** Active members whose roles grant a given permission key. */
  private async membersWithPermission(client: PoolClient, permissionKey: string): Promise<string[]> {
    const rows = (
      await client.query(
        `select distinct m.user_id
           from memberships m
           join membership_roles mr on mr.membership_id = m.id
           join role_permissions rp on rp.role_id = mr.role_id
           join permissions p on p.id = rp.permission_id
          where m.org_id = current_org_id() and m.status = 'active' and p.key = $1`,
        [permissionKey],
      )
    ).rows as { user_id: string }[];
    return rows.map((r) => r.user_id).filter(Boolean);
  }
}
