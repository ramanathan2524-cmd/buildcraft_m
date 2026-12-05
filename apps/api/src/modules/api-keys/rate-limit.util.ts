/**
 * Pure fixed-window rate-limit maths for API keys. No DB/NestJS so the window
 * arithmetic and the allow/deny decision are unit-testable in isolation.
 */

/** Budget applied when a key sets no explicit rate_limit_per_min. */
export const DEFAULT_RATE_LIMIT_PER_MIN = 120;

export const WINDOW_SECONDS = 60;

/** The budget for a key: its own value, or the default when unset. */
export function effectiveLimit(rateLimitPerMin: number | null | undefined): number {
  return rateLimitPerMin && rateLimitPerMin > 0 ? rateLimitPerMin : DEFAULT_RATE_LIMIT_PER_MIN;
}

/**
 * Start of the fixed minute window containing `now`, as an ISO string — the
 * stable key for the per-minute usage row.
 */
export function windowStart(now: Date = new Date()): string {
  const ms = now.getTime();
  return new Date(ms - (ms % (WINDOW_SECONDS * 1000))).toISOString();
}

export interface RateDecision {
  allowed: boolean;
  limit: number;
  /** Requests left in this window (never negative). */
  remaining: number;
  /** Seconds until the window resets (and the budget refills). */
  resetSeconds: number;
}

/**
 * Decide from the POST-increment count for the current window. `count` is the
 * value after this request was counted, so the first request has count = 1 and
 * a request is allowed while count <= limit.
 */
export function decide(count: number, limit: number, windowStartIso: string, now: Date = new Date()): RateDecision {
  const started = new Date(windowStartIso).getTime();
  const elapsed = Math.floor((now.getTime() - started) / 1000);
  const resetSeconds = Math.max(1, WINDOW_SECONDS - elapsed);
  const allowed = count <= limit;
  return {
    allowed,
    limit,
    remaining: Math.max(0, limit - count),
    resetSeconds,
  };
}
