/**
 * Pure retention policy: how long each high-volume, append-only table is kept,
 * and the cutoff timestamps derived from "now". No NestJS/DB so the policy and
 * the cutoff maths are unit-testable. Low-cardinality records (API keys,
 * webhook endpoints) and the audit log are deliberately NOT pruned here.
 */

export interface RetentionPolicy {
  /** Per-minute API-key rate-limit counters. */
  apiKeyUsageDays: number;
  /** Terminal webhook deliveries (success / exhausted). */
  webhookDeliveryDays: number;
  /** Scheduled-job run-log rows. */
  jobRunDays: number;
}

export const DEFAULT_RETENTION: RetentionPolicy = {
  apiKeyUsageDays: 7,
  webhookDeliveryDays: 30,
  jobRunDays: 90,
};

/** ISO timestamp `days` before `now` — rows older than this are prunable. */
export function cutoffIso(now: Date, days: number): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

export interface RetentionPlan {
  apiKeyUsage: string;
  webhookDeliveries: string;
  jobRuns: string;
}

export function buildPlan(now: Date, policy: RetentionPolicy = DEFAULT_RETENTION): RetentionPlan {
  return {
    apiKeyUsage: cutoffIso(now, policy.apiKeyUsageDays),
    webhookDeliveries: cutoffIso(now, policy.webhookDeliveryDays),
    jobRuns: cutoffIso(now, policy.jobRunDays),
  };
}

export interface RetentionResult {
  apiKeyUsage: number;
  webhookDeliveries: number;
  jobRuns: number;
}

/** Total rows pruned across all tables. */
export function totalPruned(r: RetentionResult): number {
  return r.apiKeyUsage + r.webhookDeliveries + r.jobRuns;
}
