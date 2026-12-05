import { describe, it, expect } from 'vitest';
import {
  computeSla,
  DEFAULT_SLA_POLICY,
  requiresResolution,
  shouldStampFirstResponse,
  slaPolicyFromRow,
  slaTargets,
  transitionError,
  visibleComments,
} from '../support-tickets.util';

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
    });
  });
});
