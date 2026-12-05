import { describe, it, expect } from 'vitest';
import { DEFAULT_RETENTION, buildPlan, cutoffIso, policyFromRow, totalPruned } from '../retention.util';

describe('retention.util', () => {
  const now = new Date('2026-06-30T00:00:00.000Z');

  describe('cutoffIso', () => {
    it('subtracts whole days from now', () => {
      expect(cutoffIso(now, 7)).toBe('2026-06-23T00:00:00.000Z');
      expect(cutoffIso(now, 0)).toBe('2026-06-30T00:00:00.000Z');
    });
  });

  describe('buildPlan', () => {
    it('derives a cutoff per table from the default policy', () => {
      const plan = buildPlan(now);
      expect(plan.apiKeyUsage).toBe(cutoffIso(now, DEFAULT_RETENTION.apiKeyUsageDays));
      expect(plan.webhookDeliveries).toBe(cutoffIso(now, DEFAULT_RETENTION.webhookDeliveryDays));
      expect(plan.jobRuns).toBe(cutoffIso(now, DEFAULT_RETENTION.jobRunDays));
      // usage is kept the shortest, job runs the longest
      expect(plan.apiKeyUsage > plan.webhookDeliveries).toBe(true);
      expect(plan.webhookDeliveries > plan.jobRuns).toBe(true);
    });

    it('honours an overridden policy', () => {
      const plan = buildPlan(now, { apiKeyUsageDays: 1, webhookDeliveryDays: 2, jobRunDays: 3 });
      expect(plan.apiKeyUsage).toBe('2026-06-29T00:00:00.000Z');
      expect(plan.jobRuns).toBe('2026-06-27T00:00:00.000Z');
    });
  });

  describe('policyFromRow', () => {
    it('returns the defaults when there is no row', () => {
      expect(policyFromRow(null)).toEqual(DEFAULT_RETENTION);
    });
    it('reads a stored row (numbers may arrive as strings)', () => {
      expect(policyFromRow({ api_key_usage_days: '14', webhook_delivery_days: 60, job_run_days: '180' })).toEqual({
        apiKeyUsageDays: 14,
        webhookDeliveryDays: 60,
        jobRunDays: 180,
      });
    });
    it('falls back per field for an out-of-bounds or unparseable value', () => {
      const p = policyFromRow({ api_key_usage_days: 0, webhook_delivery_days: 99999, job_run_days: 'nope' });
      expect(p.apiKeyUsageDays).toBe(DEFAULT_RETENTION.apiKeyUsageDays);   // below min
      expect(p.webhookDeliveryDays).toBe(DEFAULT_RETENTION.webhookDeliveryDays); // above max
      expect(p.jobRunDays).toBe(DEFAULT_RETENTION.jobRunDays);             // NaN
    });
  });

  describe('totalPruned', () => {
    it('sums the per-table counts', () => {
      expect(totalPruned({ apiKeyUsage: 3, webhookDeliveries: 4, jobRuns: 5 })).toBe(12);
      expect(totalPruned({ apiKeyUsage: 0, webhookDeliveries: 0, jobRuns: 0 })).toBe(0);
    });
  });
});
