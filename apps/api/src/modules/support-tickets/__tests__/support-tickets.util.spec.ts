import { describe, it, expect } from 'vitest';
import {
  requiresResolution,
  shouldStampFirstResponse,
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
});
