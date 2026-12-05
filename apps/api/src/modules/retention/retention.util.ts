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

/** Inclusive bounds a configured horizon must stay within (also a DB check). */
export const RETENTION_DAYS_MIN = 1;
export const RETENTION_DAYS_MAX = 3650;

/** A stored settings row (numbers may arrive as strings from pg). */
export interface RetentionSettingsRow {
  api_key_usage_days: number | string;
  webhook_delivery_days: number | string;
  job_run_days: number | string;
}

/** One field: the stored value when it is a valid in-bounds integer, else the default. */
function resolveDays(value: number | string | null | undefined, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < RETENTION_DAYS_MIN || n > RETENTION_DAYS_MAX) return fallback;
  return Math.round(n);
}

/** The effective policy for an org: its stored row, falling back to the defaults per field. */
export function policyFromRow(row: RetentionSettingsRow | null | undefined): RetentionPolicy {
  if (!row) return { ...DEFAULT_RETENTION };
  return {
    apiKeyUsageDays: resolveDays(row.api_key_usage_days, DEFAULT_RETENTION.apiKeyUsageDays),
    webhookDeliveryDays: resolveDays(row.webhook_delivery_days, DEFAULT_RETENTION.webhookDeliveryDays),
    jobRunDays: resolveDays(row.job_run_days, DEFAULT_RETENTION.jobRunDays),
  };
}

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
