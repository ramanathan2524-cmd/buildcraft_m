import { describe, it, expect } from 'vitest';
import {
  buildSlaWatchlist,
  computeSla,
  DEFAULT_SLA_POLICY,
  escalationDue,
  escalationHoursFromRow,
  pausedResolutionMs,
  requiresResolution,
  shouldStampFirstResponse,
  slaPolicyFromRow,
  slaTargets,
  summarizeTicketAnalytics,
  transitionError,
  visibleComments,
  type TicketStatRow,
  type WatchlistTicket,
} from '../support-tickets.util';

const HOUR = 3_600_000;

describe('support-tickets.util', () => {
  describe('transitionError', () => {
    it('allows the forward lifecycle and reopen paths', () => {
      expect(transitionError('open', 'in_progress')).toBeNull();
      expect(transitionError('in_progress', 'waiting')).toBeNull();
      expect(transitionError('in_progress', 'resolved')).toBeNull();
      expect(transitionError('waiting', 'resolved')).toBeNull();
      expect(transitionError('resolved', 'closed')).toBeNull();
      expect(transitionError('resolved', 'in_progress')).toBeNull(); // reopen
      expect(transitionError('closed', 'in_progress')).toBeNull(); // reopen
    });
    it('treats a no-op (same status) as allowed', () => {
      expect(transitionError('open', 'open')).toBeNull();
    });
    it('rejects illegal jumps', () => {
      expect(transitionError('open', 'resolved')).toMatch(/Invalid status transition/);
      expect(transitionError('closed', 'resolved')).toMatch(/Invalid status transition/);
      expect(transitionError('waiting', 'closed')).toMatch(/Invalid status transition/);
    });
  });

  it('demands a resolution only when resolving', () => {
    expect(requiresResolution('resolved')).toBe(true);
    expect(requiresResolution('closed')).toBe(false);
    expect(requiresResolution('in_progress')).toBe(false);
  });

  describe('visibleComments', () => {
    const comments = [
      { id: 'c1', internal: false },
      { id: 'c2', internal: true },
      { id: 'c3', internal: false },
    ];
    it('hides internal notes from non-agents', () => {
      expect(visibleComments(comments, false).map((c) => c.id)).toEqual(['c1', 'c3']);
    });
    it('shows everything to agents', () => {
      expect(visibleComments(comments, true)).toHaveLength(3);
    });
  });

  describe('shouldStampFirstResponse', () => {
    it('stamps the first non-requester reply once', () => {
      expect(shouldStampFirstResponse('agent', 'requester', null)).toBe(true);
    });
    it('does not stamp a requester self-reply', () => {
      expect(shouldStampFirstResponse('requester', 'requester', null)).toBe(false);
    });
    it('does not stamp again once set', () => {
      expect(shouldStampFirstResponse('agent', 'requester', '2026-01-01T00:00:00Z')).toBe(false);
    });
  });

  describe('slaTargets', () => {
    it('maps each priority to its window and falls back to medium', () => {
      expect(slaTargets('urgent')).toEqual({ responseHours: 1, resolutionHours: 8 });
      expect(slaTargets('low')).toEqual({ responseHours: 24, resolutionHours: 168 });
      expect(slaTargets('nonsense')).toEqual(slaTargets('medium'));
    });
    it('honours a supplied policy over the defaults', () => {
      const policy = { ...DEFAULT_SLA_POLICY, urgent: { responseHours: 2, resolutionHours: 4 } };
      expect(slaTargets('urgent', policy)).toEqual({ responseHours: 2, resolutionHours: 4 });
      expect(slaTargets('high', policy)).toEqual(DEFAULT_SLA_POLICY.high); // untouched
    });
  });

  describe('slaPolicyFromRow', () => {
    it('returns the defaults when no row is stored', () => {
      expect(slaPolicyFromRow(null)).toEqual(DEFAULT_SLA_POLICY);
    });
    it('reads a stored row and coerces string numbers', () => {
      const p = slaPolicyFromRow({
        urgent_response_hours: '2', urgent_resolution_hours: 6,
        high_response_hours: 3, high_resolution_hours: 12,
        medium_response_hours: 10, medium_resolution_hours: 48,
        low_response_hours: 20, low_resolution_hours: 200,
      });
      expect(p.urgent).toEqual({ responseHours: 2, resolutionHours: 6 });
      expect(p.low).toEqual({ responseHours: 20, resolutionHours: 200 });
    });
    it('falls back per field on an out-of-bounds or unparseable value', () => {
      const p = slaPolicyFromRow({
        urgent_response_hours: 0, // < min → default 1
        urgent_resolution_hours: 99999, // > max → default 8
        high_response_hours: 'x', // unparseable → default 4
        high_resolution_hours: 24,
        medium_response_hours: 8, medium_resolution_hours: 72,
        low_response_hours: 24, low_resolution_hours: 168,
      });
      expect(p.urgent).toEqual({ responseHours: 1, resolutionHours: 8 });
      expect(p.high.responseHours).toBe(4);
    });
  });

  it('computeSla uses a supplied policy window', () => {
    // medium default response is 8h; override to 2h and it breaches at 3h in.
    const policy = { ...DEFAULT_SLA_POLICY, medium: { responseHours: 2, resolutionHours: 72 } };
    const t = { priority: 'medium', created_at: '2026-01-01T00:00:00Z', first_response_at: null, resolved_at: null, closed_at: null, status: 'open' };
    expect(computeSla(t, '2026-01-01T03:00:00Z').responseBreached).toBe(false); // default 8h not breached
    expect(computeSla(t, '2026-01-01T03:00:00Z', policy).responseBreached).toBe(true); // 2h window breached
  });

  describe('computeSla', () => {
    const base = {
      priority: 'high', // response 4h, resolution 24h
      created_at: '2026-01-01T00:00:00Z',
      first_response_at: null,
      resolved_at: null,
      closed_at: null,
      status: 'open',
    };

    it('reports due times from creation and counts down while open', () => {
      const s = computeSla(base, '2026-01-01T01:00:00Z'); // 1h in
      expect(s.responseDueAt).toBe('2026-01-01T04:00:00.000Z');
      expect(s.resolutionDueAt).toBe('2026-01-02T00:00:00.000Z');
      expect(s.responded).toBe(false);
      expect(s.responseBreached).toBe(false);
      expect(s.responseRemainingMs).toBe(3 * 3_600_000); // 3h left
    });

    it('breaches response when an open ticket passes its response window', () => {
      const s = computeSla(base, '2026-01-01T05:00:00Z'); // 5h > 4h
      expect(s.responseBreached).toBe(true);
      expect(s.responseRemainingMs).toBeLessThan(0);
    });

    it('judges a met response against the actual response time, not now', () => {
      const s = computeSla(
        { ...base, first_response_at: '2026-01-01T02:00:00Z' },
        '2026-01-10T00:00:00Z', // long after, but response was in time
      );
      expect(s.responded).toBe(true);
      expect(s.responseBreached).toBe(false);
      expect(s.responseRemainingMs).toBe(2 * 3_600_000); // responded 2h before due
    });

    it('breaches resolution judged at resolved_at', () => {
      const s = computeSla(
        { ...base, status: 'resolved', resolved_at: '2026-01-03T00:00:00Z' }, // 48h > 24h
        '2026-01-03T00:00:00Z',
      );
      expect(s.resolved).toBe(true);
      expect(s.resolutionBreached).toBe(true);
    });

    it('uses closed_at for a ticket closed without a resolve step', () => {
      const s = computeSla(
        { ...base, status: 'closed', closed_at: '2026-01-01T12:00:00Z' }, // 12h < 24h
        '2026-01-05T00:00:00Z',
      );
      expect(s.resolved).toBe(true);
      expect(s.resolutionBreached).toBe(false);
    });

    it('is safe on an unparseable creation time', () => {
      const s = computeSla({ ...base, created_at: 'nope' }, '2026-01-01T00:00:00Z');
      expect(s.responseDueAt).toBeNull();
      expect(s.responseBreached).toBe(false);
      expect(s.pausedMs).toBe(0);
    });
  });

  describe('pausedResolutionMs', () => {
    const now = Date.parse('2026-01-01T10:00:00Z');
    it('is the banked total when not currently waiting', () => {
      expect(pausedResolutionMs({ waiting_ms: 2 * HOUR, waiting_since: null, status: 'in_progress' }, now)).toBe(2 * HOUR);
    });
    it('adds the open segment while waiting', () => {
      // entered waiting 3h ago, 1h already banked → 1h + 3h
      const r = pausedResolutionMs({ waiting_ms: HOUR, waiting_since: '2026-01-01T07:00:00Z', status: 'waiting' }, now);
      expect(r).toBe(4 * HOUR);
    });
    it('coerces a pg string and clamps a negative bank to 0', () => {
      expect(pausedResolutionMs({ waiting_ms: '5400000', waiting_since: null, status: 'open' }, now)).toBe(1.5 * HOUR);
      expect(pausedResolutionMs({ waiting_ms: -999, waiting_since: null, status: 'open' }, now)).toBe(0);
    });
    it('ignores waiting_since unless the status is waiting', () => {
      expect(pausedResolutionMs({ waiting_ms: HOUR, waiting_since: '2026-01-01T07:00:00Z', status: 'in_progress' }, now)).toBe(HOUR);
    });
    it('is safe on an unparseable waiting_since or non-finite now', () => {
      expect(pausedResolutionMs({ waiting_ms: HOUR, waiting_since: 'nope', status: 'waiting' }, now)).toBe(HOUR);
      expect(pausedResolutionMs({ waiting_ms: HOUR, waiting_since: '2026-01-01T07:00:00Z', status: 'waiting' }, NaN)).toBe(HOUR);
    });
  });

  describe('escalationHoursFromRow', () => {
    it('is null when absent, disabled or out of bounds', () => {
      expect(escalationHoursFromRow(null)).toBeNull();
      expect(escalationHoursFromRow(undefined)).toBeNull();
      expect(escalationHoursFromRow(0)).toBeNull();
      expect(escalationHoursFromRow(99999)).toBeNull();
      expect(escalationHoursFromRow('nope')).toBeNull();
    });
    it('reads an in-bounds value and coerces a pg string', () => {
      expect(escalationHoursFromRow(4)).toBe(4);
      expect(escalationHoursFromRow('12')).toBe(12);
    });
  });

  describe('escalationDue', () => {
    it('never escalates when the grace is null (disabled) or the remaining is unknown', () => {
      expect(escalationDue(-100 * HOUR, null)).toBe(false);
      expect(escalationDue(null, 4)).toBe(false);
    });
    it('escalates only once overdue by at least the grace period', () => {
      expect(escalationDue(1 * HOUR, 4)).toBe(false); // not even breached
      expect(escalationDue(-1 * HOUR, 4)).toBe(false); // breached but within grace
      expect(escalationDue(-4 * HOUR, 4)).toBe(true); // exactly at the grace
      expect(escalationDue(-10 * HOUR, 4)).toBe(true); // well past
    });
  });

  describe('computeSla — resolution clock pauses while waiting', () => {
    // high: resolution 24h, created at midnight.
    const base = {
      priority: 'high', created_at: '2026-01-01T00:00:00Z',
      first_response_at: '2026-01-01T00:30:00Z', resolved_at: null, closed_at: null,
    };

    it('pushes the resolution due-time out by the paused span while waiting', () => {
      // entered waiting at 1h, now 5h in → 4h paused. Due = 24h + 4h = 28h.
      const s = computeSla(
        { ...base, status: 'waiting', waiting_ms: 0, waiting_since: '2026-01-01T01:00:00Z' },
        '2026-01-01T05:00:00Z',
      );
      expect(s.pausedMs).toBe(4 * HOUR);
      expect(s.resolutionDueAt).toBe('2026-01-02T04:00:00.000Z'); // 28h after midnight
      expect(s.resolutionBreached).toBe(false);
      // While waiting the remaining time is frozen: 24h window − 5h elapsed + 4h paused.
      expect(s.resolutionRemainingMs).toBe(23 * HOUR);
    });

    it('banks waiting time so a resolve that would otherwise breach stays met', () => {
      // 10h banked waiting; resolved at 30h. Due = 24h + 10h = 34h ⇒ 30h < 34h, met.
      const s = computeSla(
        { ...base, status: 'resolved', resolved_at: '2026-01-02T06:00:00Z', waiting_ms: 10 * HOUR, waiting_since: null },
        '2026-01-05T00:00:00Z',
      );
      expect(s.pausedMs).toBe(10 * HOUR);
      expect(s.resolved).toBe(true);
      expect(s.resolutionBreached).toBe(false);
      // Without the pause the same 30h resolution would have breached the 24h window.
      const noPause = computeSla(
        { ...base, status: 'resolved', resolved_at: '2026-01-02T06:00:00Z', waiting_ms: 0, waiting_since: null },
        '2026-01-05T00:00:00Z',
      );
      expect(noPause.resolutionBreached).toBe(true);
    });

    it('leaves the first-response window unaffected by pausing', () => {
      const s = computeSla(
        { ...base, status: 'waiting', waiting_ms: 100 * HOUR, waiting_since: '2026-01-01T01:00:00Z' },
        '2026-01-01T05:00:00Z',
      );
      // response due stays created + 4h regardless of the (huge) pause.
      expect(s.responseDueAt).toBe('2026-01-01T04:00:00.000Z');
      expect(s.responded).toBe(true); // first_response_at at 0.5h
    });
  });

  describe('summarizeTicketAnalytics', () => {
    const NOW = '2026-01-10T00:00:00.000Z';
    const row = (r: Partial<TicketStatRow> & Pick<TicketStatRow, 'priority' | 'category' | 'status' | 'created_at'>): TicketStatRow => ({
      first_response_at: null, resolved_at: null, closed_at: null, waiting_ms: 0, waiting_since: null, ...r,
    });
    const rows: TicketStatRow[] = [
      // urgent, open, never answered, a day old → response (1h) & resolution (8h) breached
      row({ priority: 'urgent', category: 'incident', status: 'open', created_at: '2026-01-09T00:00:00.000Z' }),
      // high, in_progress, answered in 1h (ok), unresolved 2 days → resolution (24h) breached, response ok
      row({ priority: 'high', category: 'bug', status: 'in_progress', created_at: '2026-01-08T00:00:00.000Z', first_response_at: '2026-01-08T01:00:00.000Z' }),
      // medium, resolved in 24h (within 72h) answered in 2h → no breach
      row({ priority: 'medium', category: 'request', status: 'resolved', created_at: '2026-01-01T00:00:00.000Z', first_response_at: '2026-01-01T02:00:00.000Z', resolved_at: '2026-01-02T00:00:00.000Z' }),
      // low, closed in 72h (within 168h) answered in 5h → no breach; done = closed_at
      row({ priority: 'low', category: 'question', status: 'closed', created_at: '2026-01-01T00:00:00.000Z', first_response_at: '2026-01-01T05:00:00.000Z', closed_at: '2026-01-04T00:00:00.000Z' }),
      // medium, waiting, never answered, a day old → response (8h) breached, resolution (72h) not yet
      row({ priority: 'medium', category: 'request', status: 'waiting', created_at: '2026-01-09T00:00:00.000Z' }),
    ];

    it('counts the funnel, backlog and unanswered', () => {
      const a = summarizeTicketAnalytics(rows, NOW);
      expect(a.total).toBe(5);
      expect(a.open).toBe(3); // open + in_progress + waiting
      expect(a.resolved).toBe(1);
      expect(a.closed).toBe(1);
      expect(a.unanswered).toBe(2); // #1 open + #5 waiting, both without a first response
    });

    it('breaks down by status, priority and category', () => {
      const a = summarizeTicketAnalytics(rows, NOW);
      expect(a.byStatus).toEqual([
        { status: 'open', count: 1 },
        { status: 'in_progress', count: 1 },
        { status: 'waiting', count: 1 },
        { status: 'resolved', count: 1 },
        { status: 'closed', count: 1 },
      ]);
      expect(a.byPriority).toEqual([
        { priority: 'urgent', count: 1 },
        { priority: 'high', count: 1 },
        { priority: 'medium', count: 2 },
        { priority: 'low', count: 1 },
      ]);
      expect(a.byCategory.find((c) => c.category === 'request')).toEqual({ category: 'request', count: 2 });
    });

    it('counts SLA breaches (open overdue tickets included) and rates', () => {
      const a = summarizeTicketAnalytics(rows, NOW);
      expect(a.sla.responseBreached).toBe(2); // #1 urgent, #5 medium
      expect(a.sla.resolutionBreached).toBe(2); // #1 urgent, #2 high
      expect(a.sla.responseBreachRate).toBe(40); // 2 / 5
      expect(a.sla.resolutionBreachRate).toBe(40);
    });

    it('averages first-response and resolution times over the tickets that reached them', () => {
      const a = summarizeTicketAnalytics(rows, NOW);
      expect(a.avgFirstResponseHours).toBe(2.7); // (1 + 2 + 5) / 3
      expect(a.avgResolutionHours).toBe(48); // (24 + 72) / 2
    });

    it('handles an empty set with null rates and averages', () => {
      const a = summarizeTicketAnalytics([], NOW);
      expect(a.total).toBe(0);
      expect(a.byStatus).toEqual([]);
      expect(a.sla.responseBreachRate).toBeNull();
      expect(a.avgFirstResponseHours).toBeNull();
      expect(a.avgResolutionHours).toBeNull();
    });
  });

  describe('buildSlaWatchlist', () => {
    const WNOW = '2026-01-10T12:00:00.000Z';
    const ago = (h: number) => new Date(Date.parse(WNOW) - h * HOUR).toISOString();

    function ticket(over: Partial<WatchlistTicket> & Pick<WatchlistTicket, 'id' | 'number' | 'priority' | 'status' | 'created_at'>): WatchlistTicket {
      return {
        subject: `subject ${over.number}`,
        assignee_id: null,
        first_response_at: null,
        resolved_at: null,
        closed_at: null,
        waiting_ms: 0,
        waiting_since: null,
        ...over,
      };
    }

    // T1 urgent (1h/8h), unanswered, 3h old → response overdue 2h, resolution fine.
    const t1 = ticket({ id: 't1', number: 'TKT-001', priority: 'urgent', status: 'open', created_at: ago(3) });
    // T2 high (4h/24h), answered in time, 30h old → resolution overdue 6h.
    const t2 = ticket({ id: 't2', number: 'TKT-002', priority: 'high', status: 'in_progress', created_at: ago(30), first_response_at: ago(29) });
    // T3 medium (8h/72h), unanswered, 5h old → response due in 3h (within the 4h window).
    const t3 = ticket({ id: 't3', number: 'TKT-003', priority: 'medium', status: 'open', created_at: ago(5) });
    // T4 low, answered, 10h old → nothing due for ~a week: healthy, off the list.
    const t4 = ticket({ id: 't4', number: 'TKT-004', priority: 'low', status: 'in_progress', created_at: ago(10), first_response_at: ago(9) });
    // T5 urgent but resolved → not actionable.
    const t5 = ticket({ id: 't5', number: 'TKT-005', priority: 'urgent', status: 'resolved', created_at: ago(20), first_response_at: ago(19), resolved_at: ago(1) });
    const rows = [t1, t2, t3, t4, t5];

    it('keeps only actionable at-risk tickets, worst milestone and most-overdue first', () => {
      const w = buildSlaWatchlist(rows, WNOW);
      expect(w.items.map((i) => i.id)).toEqual(['t2', 't1', 't3']); // breached (-6h, -2h) then due_soon
      expect(w.counts).toEqual({ escalating: 0, breached: 2, dueSoon: 1 });

      const [first, second, third] = w.items;
      expect(first).toMatchObject({ id: 't2', level: 'breached', milestone: 'resolution', overdueMs: 6 * HOUR });
      expect(second).toMatchObject({ id: 't1', level: 'breached', milestone: 'response', overdueMs: 2 * HOUR });
      expect(third).toMatchObject({ id: 't3', level: 'due_soon', milestone: 'response', overdueMs: 0 });
      expect(third.remainingMs).toBe(3 * HOUR);
    });

    it('promotes overdue-past-grace tickets to escalating when a grace is set', () => {
      const w = buildSlaWatchlist(rows, WNOW, DEFAULT_SLA_POLICY, 1);
      expect(w.counts).toEqual({ escalating: 2, breached: 0, dueSoon: 1 });
      expect(w.items.filter((i) => i.level === 'escalating').map((i) => i.id)).toEqual(['t2', 't1']);
    });

    it('widening the due-soon window pulls in more tickets', () => {
      const wNarrow = buildSlaWatchlist([t3], WNOW, DEFAULT_SLA_POLICY, null, 2);
      expect(wNarrow.items).toEqual([]); // due in 3h, outside a 2h window
      const wWide = buildSlaWatchlist([t3], WNOW, DEFAULT_SLA_POLICY, null, 4);
      expect(wWide.items.map((i) => i.id)).toEqual(['t3']);
    });

    it('returns an empty queue when nothing is at risk', () => {
      const w = buildSlaWatchlist([t4, t5], WNOW);
      expect(w.items).toEqual([]);
      expect(w.counts).toEqual({ escalating: 0, breached: 0, dueSoon: 0 });
    });
  });
});
