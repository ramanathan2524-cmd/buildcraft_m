import { describe, it, expect } from 'vitest';
import { DEFAULT_RATE_LIMIT_PER_MIN, decide, effectiveLimit, windowStart } from '../rate-limit.util';

describe('rate-limit.util', () => {
  describe('effectiveLimit', () => {
    it('uses the key budget when set and positive', () => {
      expect(effectiveLimit(500)).toBe(500);
    });
    it('falls back to the default when unset or non-positive', () => {
      expect(effectiveLimit(null)).toBe(DEFAULT_RATE_LIMIT_PER_MIN);
      expect(effectiveLimit(undefined)).toBe(DEFAULT_RATE_LIMIT_PER_MIN);
      expect(effectiveLimit(0)).toBe(DEFAULT_RATE_LIMIT_PER_MIN);
    });
  });

  describe('windowStart', () => {
    it('truncates to the start of the containing minute', () => {
      expect(windowStart(new Date('2026-06-01T12:34:56.789Z'))).toBe('2026-06-01T12:34:00.000Z');
    });
    it('is stable for any instant within the same minute', () => {
      const a = windowStart(new Date('2026-06-01T12:34:00.001Z'));
      const b = windowStart(new Date('2026-06-01T12:34:59.999Z'));
      expect(a).toBe(b);
    });
  });

  describe('decide', () => {
    const w = '2026-06-01T12:34:00.000Z';

    it('allows while the post-increment count is within the limit', () => {
      const d = decide(1, 10, w, new Date('2026-06-01T12:34:10.000Z'));
      expect(d.allowed).toBe(true);
      expect(d.remaining).toBe(9);
      expect(d.limit).toBe(10);
    });

    it('allows the request that exactly reaches the limit, with zero remaining', () => {
      const d = decide(10, 10, w, new Date('2026-06-01T12:34:10.000Z'));
      expect(d.allowed).toBe(true);
      expect(d.remaining).toBe(0);
    });

    it('refuses once the count exceeds the limit and never reports negative remaining', () => {
      const d = decide(11, 10, w, new Date('2026-06-01T12:34:10.000Z'));
      expect(d.allowed).toBe(false);
      expect(d.remaining).toBe(0);
    });

    it('reports seconds until the window resets', () => {
      expect(decide(1, 10, w, new Date('2026-06-01T12:34:10.000Z')).resetSeconds).toBe(50);
      // never below 1, even at the very end of the window
      expect(decide(1, 10, w, new Date('2026-06-01T12:34:59.900Z')).resetSeconds).toBe(1);
    });
  });
});
