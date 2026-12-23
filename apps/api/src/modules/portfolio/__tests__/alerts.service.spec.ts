import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { AlertsService } from '../alerts.service';
import { DbService } from '../../../db/db.service';
import { NotificationsService } from '../../notifications/notifications.service';

const CTX = { orgId: 'org1', userId: 'u1' };

interface EmitCall { userId: string; type: string; payload: Record<string, unknown>; key: string }

/** Fake DbService whose client answers each query by the table it reads. */
function fakeDb(rowsFor: (sql: string, params: unknown[]) => Record<string, unknown>[]) {
  const client = { query: async (sql: string, params: unknown[] = []) => ({ rows: rowsFor(sql, params) }) };
  return { withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client) } as unknown as DbService;
}

/** Fake NotificationsService recording emitDeduped calls; `alreadySeen` keys return false. */
function fakeNotifs(alreadySeen: Set<string> = new Set()) {
  const calls: EmitCall[] = [];
  const svc = {
    emitDeduped: async (_client: unknown, userId: string, type: string, payload: Record<string, unknown>, key: string) => {
      calls.push({ userId, type, payload, key });
      return !alreadySeen.has(`${userId}|${key}`);
    },
  } as unknown as NotificationsService;
  return { svc, calls };
}

function rowsFor(spec: {
  asset?: string[];
  ppm?: string[];
  apikey?: string[];
  ticketmgr?: string[];
  ticketesc?: string[];
  leadmgr?: string[];
  financemgr?: string[];
  rfianswer?: string[];
  submittalreview?: string[];
  ncrupdate?: string[];
  sla?: Record<string, unknown>[];
  warranty?: Record<string, unknown>[];
  dlp?: Record<string, unknown>[];
  wo?: Record<string, unknown>[];
  sched?: Record<string, unknown>[];
  keys?: Record<string, unknown>[];
  tickets?: Record<string, unknown>[];
  leads?: Record<string, unknown>[];
  budget?: Record<string, unknown>[];
  rfis?: Record<string, unknown>[];
  submittals?: Record<string, unknown>[];
  ncrs?: Record<string, unknown>[];
}) {
  return (sql: string, params: unknown[]): Record<string, unknown>[] => {
    if (sql.includes('from memberships')) {
      const key = params[0];
      const ids = key === 'asset:manage' ? spec.asset ?? []
        : key === 'maintenance:plan' ? spec.ppm ?? []
        : key === 'apikey:manage' ? spec.apikey ?? []
        : key === 'ticket:manage' ? spec.ticketmgr ?? []
        : key === 'ticket:escalation' ? spec.ticketesc ?? []
        : key === 'lead:manage' ? spec.leadmgr ?? []
        : key === 'finance:manage' ? spec.financemgr ?? []
        : key === 'rfi:answer' ? spec.rfianswer ?? []
        : key === 'submittal:review' ? spec.submittalreview ?? []
        : key === 'ncr:update' ? spec.ncrupdate ?? []
        : [];
      return ids.map((user_id) => ({ user_id }));
    }
    if (sql.includes('from sla_settings')) return spec.sla ?? [];
    if (sql.includes('warranty_end between')) return spec.warranty ?? [];
    if (sql.includes('defect_liability_until between')) return spec.dlp ?? [];
    if (sql.includes('from maintenance_work_orders')) return spec.wo ?? [];
    if (sql.includes('from maintenance_schedules')) return spec.sched ?? [];
    if (sql.includes('from api_keys')) return spec.keys ?? [];
    if (sql.includes('from support_tickets')) return spec.tickets ?? [];
    if (sql.includes('from leads')) return spec.leads ?? [];
    if (sql.includes('budget_lines')) return spec.budget ?? [];
    if (sql.includes('from rfis')) return spec.rfis ?? [];
    if (sql.includes('from submittals')) return spec.submittals ?? [];
    if (sql.includes('from ncrs')) return spec.ncrs ?? [];
    return [];
  };
}

describe('AlertsService.run', () => {
  it('fans warranty alerts to asset managers and overdue-PPM alerts to planners', async () => {
    const { svc, calls } = fakeNotifs();
    const db = fakeDb(rowsFor({
      asset: ['A1', 'A2'],
      ppm: ['P1'],
      warranty: [{ id: 'W1', tag: 'ASSET-001', project_id: 'PR1', warranty_end: '2027-01-01', days_left: 20 }],
      wo: [{ id: 'O1', code: 'WO-001', due_date: '2026-11-01', project_id: 'PR1' }],
    }));
    const out = await new AlertsService(db, svc).run(CTX);

    expect(out.recipients).toEqual({ assetManagers: 2, ppmPlanners: 1, apiKeyManagers: 0, ticketManagers: 0, ticketEscalators: 0, leadManagers: 0, financeManagers: 0, rfiAnswerers: 0, submittalReviewers: 0, ncrManagers: 0, permitManagers: 0 });
    expect(out.subjects).toEqual({ warrantyExpiring: 1, dlpExpiring: 0, workOrdersOverdue: 1, schedulesOverdue: 0, apiKeysExpiring: 0, ticketsBreaching: 0, ticketsEscalating: 0, leadFollowUpsDue: 0, budgetOverruns: 0, rfisOverdue: 0, submittalsOverdue: 0, ncrsOverdue: 0, permitsNeedingAction: 0 });
    expect(out.notificationsCreated).toBe(3); // W1→A1,A2 + O1→P1

    const warranty = calls.filter((c) => c.type === 'asset.warranty_expiring');
    expect(warranty.map((c) => c.userId).sort()).toEqual(['A1', 'A2']);
    expect(warranty[0].key).toMatch(/^warranty:W1:\d{4}-\d{2}-\d{2}$/);
    expect(warranty[0].payload.daysLeft).toBe(20);

    const wo = calls.filter((c) => c.type === 'maintenance.workorder_overdue');
    expect(wo).toHaveLength(1);
    expect(wo[0].userId).toBe('P1');
    expect(wo[0].key).toMatch(/^wo_overdue:O1:/);
  });

  it('fans API-key-expiry alerts to apikey:manage holders', async () => {
    const { svc, calls } = fakeNotifs();
    const db = fakeDb(rowsFor({
      apikey: ['K1'],
      keys: [{ id: 'KEY1', name: 'ci', prefix: 'bck_live_abc…', expires_at: '2027-02-01T00:00:00Z', days_left: 30 }],
    }));
    const out = await new AlertsService(db, svc).run(CTX);

    expect(out.recipients.apiKeyManagers).toBe(1);
    expect(out.subjects.apiKeysExpiring).toBe(1);
    const key = calls.filter((c) => c.type === 'apikey.expiring');
    expect(key).toHaveLength(1);
    expect(key[0].userId).toBe('K1');
    expect(key[0].key).toMatch(/^apikey_expiring:KEY1:\d{4}-\d{2}-\d{2}$/);
    expect(key[0].payload.daysLeft).toBe(30);
  });

  it('fans SLA-breach alerts to ticket managers for actionable breaches only', async () => {
    const { svc, calls } = fakeNotifs();
    const old = new Date(Date.now() - 1000 * 3_600_000).toISOString(); // 1000h ago → every window breached
    const db = fakeDb(rowsFor({
      ticketmgr: ['T1'],
      tickets: [
        // Open & unanswered urgent ticket → both response and resolution breached.
        { id: 'TK1', number: 'TKT-001', priority: 'urgent', status: 'open', first_response_at: null, resolved_at: null, closed_at: null, created_at: old, assignee_id: null },
        // Answered long ago but still open → response NOT actionable (responded), resolution breached.
        { id: 'TK2', number: 'TKT-002', priority: 'low', status: 'in_progress', first_response_at: old, resolved_at: null, closed_at: null, created_at: old, assignee_id: null },
      ],
    }));
    const out = await new AlertsService(db, svc).run(CTX);

    expect(out.recipients.ticketManagers).toBe(1);
    expect(out.subjects.ticketsBreaching).toBe(2); // TK1 and TK2 both breach something

    const breaches = calls.filter((c) => c.type === 'ticket.sla_breach');
    const kinds = breaches.map((c) => `${(c.payload.ticketId as string)}:${c.payload.kind as string}`).sort();
    expect(kinds).toEqual(['TK1:resolution', 'TK1:response', 'TK2:resolution']); // not TK2:response (already responded)
    expect(breaches.every((c) => c.userId === 'T1')).toBe(true);
    expect(breaches.find((c) => c.payload.ticketId === 'TK1' && c.payload.kind === 'response')!.key)
      .toMatch(/^ticket_sla_response:TK1:\d{4}-\d{2}-\d{2}$/);
  });

  it('escalates a breach overdue past the grace to ticket:escalation holders', async () => {
    const { svc, calls } = fakeNotifs();
    const old = new Date(Date.now() - 1000 * 3_600_000).toISOString(); // 1000h ago → way past any grace
    const db = fakeDb(rowsFor({
      ticketmgr: ['T1'],
      ticketesc: ['OWN1'],
      sla: [{
        urgent_response_hours: 1, urgent_resolution_hours: 8, high_response_hours: 4, high_resolution_hours: 24,
        medium_response_hours: 8, medium_resolution_hours: 72, low_response_hours: 24, low_resolution_hours: 168,
        escalation_hours: 4,
      }],
      tickets: [
        { id: 'TK1', number: 'TKT-001', priority: 'urgent', status: 'open', first_response_at: null, resolved_at: null, closed_at: null, created_at: old, assignee_id: null },
      ],
    }));
    const out = await new AlertsService(db, svc).run(CTX);

    expect(out.recipients.ticketEscalators).toBe(1);
    expect(out.subjects.ticketsEscalating).toBe(1);

    const esc = calls.filter((c) => c.type === 'ticket.sla_escalated');
    const kinds = esc.map((c) => c.payload.kind as string).sort();
    expect(kinds).toEqual(['resolution', 'response']); // both milestones escalate
    expect(esc.every((c) => c.userId === 'OWN1')).toBe(true);
    expect(esc.every((c) => c.payload.graceHours === 4)).toBe(true);
    expect(esc.find((c) => c.payload.kind === 'response')!.key).toMatch(/^ticket_escalation_response:TK1:\d{4}-\d{2}-\d{2}$/);
    // The managers still get the ordinary breach alert alongside the escalation.
    expect(calls.filter((c) => c.type === 'ticket.sla_breach')).toHaveLength(2);
  });

  it('does not escalate when escalation is disabled (no grace configured)', async () => {
    const { svc, calls } = fakeNotifs();
    const old = new Date(Date.now() - 1000 * 3_600_000).toISOString();
    const db = fakeDb(rowsFor({
      ticketmgr: ['T1'],
      ticketesc: ['OWN1'],
      // no `sla` row → escalation_hours null → disabled
      tickets: [
        { id: 'TK1', number: 'TKT-001', priority: 'urgent', status: 'open', first_response_at: null, resolved_at: null, closed_at: null, created_at: old, assignee_id: null },
      ],
    }));
    const out = await new AlertsService(db, svc).run(CTX);

    expect(out.subjects.ticketsEscalating).toBe(0);
    expect(calls.filter((c) => c.type === 'ticket.sla_escalated')).toHaveLength(0);
    expect(calls.filter((c) => c.type === 'ticket.sla_breach')).toHaveLength(2); // breach still fires
  });

  it('nudges the owner of a lead whose follow-up is due, and skips a future one', async () => {
    const { svc, calls } = fakeNotifs();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    const nextWeek = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const db = fakeDb(rowsFor({
      leadmgr: ['M1'],
      leads: [
        { id: 'L1', number: 'LEAD-001', title: 'Hot one', owner_id: 'OWN1', next_follow_up_at: yesterday }, // overdue → owner
        { id: 'L2', number: 'LEAD-002', title: 'Unowned', owner_id: null, next_follow_up_at: yesterday }, // overdue, no owner → managers
        { id: 'L3', number: 'LEAD-003', title: 'Later', owner_id: 'OWN1', next_follow_up_at: nextWeek }, // upcoming → skipped
      ],
    }));
    const out = await new AlertsService(db, svc).run(CTX);

    expect(out.recipients.leadManagers).toBe(1);
    expect(out.subjects.leadFollowUpsDue).toBe(2); // L1 and L2, not L3

    const nudges = calls.filter((c) => c.type === 'lead.followup_due');
    expect(nudges.map((c) => `${c.payload.leadId as string}→${c.userId}`).sort()).toEqual(['L1→OWN1', 'L2→M1']);
    expect(nudges.find((c) => c.payload.leadId === 'L1')!.key).toMatch(/^lead_followup:L1:\d{4}-\d{2}-\d{2}$/);
    expect(nudges.some((c) => c.payload.leadId === 'L3')).toBe(false);
  });

  it('alerts finance managers about a cost-code overrun only (not an under/near line)', async () => {
    const { svc, calls } = fakeNotifs();
    const db = fakeDb(rowsFor({
      financemgr: ['F1', 'F2'],
      budget: [
        // Over: approved spend exceeds the budget → fires.
        { project_id: 'PR1', project_name: 'Tower A', cost_code_id: 'CC1', code: '01-100', name: 'Concrete', budget: '100000', actual: '112500' },
        // Near but not over (90% consumed) → no push (near stays a UI concern).
        { project_id: 'PR1', project_name: 'Tower A', cost_code_id: 'CC2', code: '02-200', name: 'Steel', budget: '100000', actual: '90000' },
      ],
    }));
    const out = await new AlertsService(db, svc).run(CTX);

    expect(out.recipients.financeManagers).toBe(2);
    expect(out.subjects.budgetOverruns).toBe(1); // only CC1

    const overruns = calls.filter((c) => c.type === 'finance.budget_overrun');
    expect(overruns.map((c) => c.userId).sort()).toEqual(['F1', 'F2']);
    expect(overruns.every((c) => c.payload.costCodeId === 'CC1')).toBe(true);
    expect(overruns[0].payload.overBy).toBe(12500);
    expect(overruns[0].key).toMatch(/^budget_overrun:PR1:CC1:\d{4}-\d{2}-\d{2}$/);
  });

  it('nudges the assignee of an overdue RFI (and falls back to answerers when unassigned)', async () => {
    const { svc, calls } = fakeNotifs();
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    const db = fakeDb(rowsFor({
      rfianswer: ['ANS1'],
      rfis: [
        // Assigned & overdue → the assignee.
        { id: 'RF1', number: 'RFI-001', subject: 'Clash', project_id: 'PR1', assignee_id: 'ENG1', status: 'open', due_date: twoDaysAgo, answered_at: null },
        // Unassigned & overdue → the rfi:answer holders.
        { id: 'RF2', number: 'RFI-002', subject: 'Spec', project_id: 'PR1', assignee_id: null, status: 'open', due_date: twoDaysAgo, answered_at: null },
      ],
    }));
    const out = await new AlertsService(db, svc).run(CTX);

    expect(out.recipients.rfiAnswerers).toBe(1);
    expect(out.subjects.rfisOverdue).toBe(2);

    const nudges = calls.filter((c) => c.type === 'rfi.response_overdue');
    expect(nudges.map((c) => `${c.payload.rfiId as string}→${c.userId}`).sort()).toEqual(['RF1→ENG1', 'RF2→ANS1']);
    const rf1 = nudges.find((c) => c.payload.rfiId === 'RF1')!;
    expect(rf1.payload.daysOverdue).toBe(2);
    expect(rf1.key).toMatch(/^rfi_overdue:RF1:\d{4}-\d{2}-\d{2}$/);
  });

  it('nudges the ball-in-court holder of an overdue submittal (and falls back to reviewers when unassigned)', async () => {
    const { svc, calls } = fakeNotifs();
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    const db = fakeDb(rowsFor({
      submittalreview: ['REV1'],
      submittals: [
        // Ball assigned & overdue → the ball-in-court holder.
        { id: 'SB1', number: 'SUB-001', title: 'Rebar', project_id: 'PR1', submittal_type: 'shop_drawing', ball_in_court: 'ENG1', status: 'open', required_by: twoDaysAgo },
        // No ball & overdue → the submittal:review holders.
        { id: 'SB2', number: 'SUB-002', title: 'Mix design', project_id: 'PR1', submittal_type: 'product_data', ball_in_court: null, status: 'open', required_by: twoDaysAgo },
      ],
    }));
    const out = await new AlertsService(db, svc).run(CTX);

    expect(out.recipients.submittalReviewers).toBe(1);
    expect(out.subjects.submittalsOverdue).toBe(2);

    const nudges = calls.filter((c) => c.type === 'submittal.review_overdue');
    expect(nudges.map((c) => `${c.payload.submittalId as string}→${c.userId}`).sort()).toEqual(['SB1→ENG1', 'SB2→REV1']);
    const sb1 = nudges.find((c) => c.payload.submittalId === 'SB1')!;
    expect(sb1.payload.daysOverdue).toBe(2);
    expect(sb1.key).toMatch(/^submittal_overdue:SB1:\d{4}-\d{2}-\d{2}$/);
  });

  it('nudges the assignee of an overdue NCR (and falls back to ncr:update holders when unassigned)', async () => {
    const { svc, calls } = fakeNotifs();
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    const db = fakeDb(rowsFor({
      ncrupdate: ['MGR1'],
      ncrs: [
        // Assigned & overdue → the assignee.
        { id: 'NC1', number: 'NCR-001', title: 'Honeycombing', project_id: 'PR1', severity: 'major', assignee_id: 'ENG1', status: 'open', due_date: twoDaysAgo },
        // Unassigned & overdue (and in_progress) → the ncr:update holders.
        { id: 'NC2', number: 'NCR-002', title: 'Cold joint', project_id: 'PR1', severity: 'minor', assignee_id: null, status: 'in_progress', due_date: twoDaysAgo },
      ],
    }));
    const out = await new AlertsService(db, svc).run(CTX);

    expect(out.recipients.ncrManagers).toBe(1);
    expect(out.subjects.ncrsOverdue).toBe(2);

    const nudges = calls.filter((c) => c.type === 'ncr.close_overdue');
    expect(nudges.map((c) => `${c.payload.ncrId as string}→${c.userId}`).sort()).toEqual(['NC1→ENG1', 'NC2→MGR1']);
    const nc1 = nudges.find((c) => c.payload.ncrId === 'NC1')!;
    expect(nc1.payload.daysOverdue).toBe(2);
    expect(nc1.key).toMatch(/^ncr_overdue:NC1:\d{4}-\d{2}-\d{2}$/);
  });

  it('does not count a notification that already existed (idempotent re-run)', async () => {
    const seen = new Set(['A1|warranty:W1:' + new Date().toISOString().slice(0, 10)]);
    const { svc } = fakeNotifs(seen);
    const db = fakeDb(rowsFor({
      asset: ['A1', 'A2'],
      warranty: [{ id: 'W1', tag: 'ASSET-001', project_id: 'PR1', warranty_end: '2027-01-01', days_left: 5 }],
    }));
    const out = await new AlertsService(db, svc).run(CTX);
    expect(out.subjects.warrantyExpiring).toBe(1);
    expect(out.notificationsCreated).toBe(1); // A1 was a duplicate, only A2 created
  });

  it('creates nothing when there are no recipients', async () => {
    const { svc, calls } = fakeNotifs();
    const db = fakeDb(rowsFor({
      asset: [],
      warranty: [{ id: 'W1', tag: 'ASSET-001', project_id: 'PR1', warranty_end: '2027-01-01', days_left: 5 }],
    }));
    const out = await new AlertsService(db, svc).run(CTX);
    expect(calls).toHaveLength(0);
    expect(out.notificationsCreated).toBe(0);
    expect(out.subjects.warrantyExpiring).toBe(1); // subject found, but no one to tell
  });

  it('refuses when there is no active organization', async () => {
    const { svc } = fakeNotifs();
    await expect(new AlertsService(fakeDb(() => []), svc).run({ orgId: null, userId: 'u1' }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});
