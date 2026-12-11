import { describe, it, expect } from 'vitest';
import { taskAnalytics, type TaskAnalyticsRow } from '../tasks.util';

const NOW = '2026-03-31T12:00:00.000Z';
const t = (status: string, priority = 'medium', due_at: string | null = null): TaskAnalyticsRow => ({ status, priority, due_at });

describe('tasks.util — taskAnalytics', () => {
  it('counts the status / priority mix and the active vs completed split', () => {
    const a = taskAnalytics(
      [
        t('open', 'low'),
        t('in_progress', 'high'),
        t('blocked', 'urgent'),
        t('done', 'medium'),
        t('verified', 'medium'),
        t('cancelled', 'low'),
      ],
      NOW,
    );
    expect(a.total).toBe(6);
    expect(a.active).toBe(3); // open + in_progress + blocked
    expect(a.completed).toBe(2); // done + verified
    expect(a.blocked).toBe(1);
    expect(a.byStatus).toEqual({ open: 1, in_progress: 1, blocked: 1, done: 1, verified: 1, cancelled: 1 });
    expect(a.byPriority).toEqual({ low: 2, medium: 2, high: 1, urgent: 1 });
  });

  it('completion rate excludes cancelled from the denominator', () => {
    // completed 2, total 4, cancelled 1 → 2 / (4-1) = 66.7
    const a = taskAnalytics([t('done'), t('verified'), t('open'), t('cancelled')], NOW);
    expect(a.completionRate).toBe(66.7);
  });

  it('flags active high/urgent tasks as high-priority pressure', () => {
    const a = taskAnalytics(
      [
        t('open', 'urgent'), // ✓
        t('in_progress', 'high'), // ✓
        t('done', 'urgent'), // completed, not active ✗
        t('open', 'medium'), // not high ✗
      ],
      NOW,
    );
    expect(a.highPriorityActive).toBe(2);
  });

  it('counts overdue and due-soon over active tasks (day-granular, due today not overdue)', () => {
    const a = taskAnalytics(
      [
        t('open', 'medium', '2026-03-30'), // yesterday → overdue
        t('in_progress', 'medium', '2026-03-31'), // today → due_soon (not overdue)
        t('open', 'medium', '2026-04-02'), // +2 → due_soon
        t('open', 'medium', '2026-04-10'), // +10 → neither
        t('done', 'medium', '2026-01-01'), // completed → ignored
      ],
      NOW,
    );
    expect(a.overdue).toBe(1);
    expect(a.dueSoon).toBe(2); // today + the +2
  });

  it('respects a custom due-soon window', () => {
    const a = taskAnalytics([t('open', 'medium', '2026-04-05')], NOW, 7); // +5 days
    expect(a.dueSoon).toBe(1);
    const narrow = taskAnalytics([t('open', 'medium', '2026-04-05')], NOW, 3);
    expect(narrow.dueSoon).toBe(0);
  });

  it('ignores due dates on completed/cancelled tasks', () => {
    const a = taskAnalytics([t('done', 'medium', '2020-01-01'), t('cancelled', 'medium', '2020-01-01')], NOW);
    expect(a.overdue).toBe(0);
    expect(a.dueSoon).toBe(0);
  });

  it('is empty-safe — null rate, zero counts', () => {
    const a = taskAnalytics([], NOW);
    expect(a.total).toBe(0);
    expect(a.active).toBe(0);
    expect(a.completionRate).toBeNull();
  });

  it('completion rate is null when every task is cancelled', () => {
    const a = taskAnalytics([t('cancelled'), t('cancelled')], NOW);
    expect(a.completionRate).toBeNull();
  });

  it('ignores unknown status/priority in buckets but still counts the total', () => {
    const a = taskAnalytics([t('archived', 'critical', '2026-03-30')], NOW);
    expect(a.total).toBe(1);
    expect(a.active).toBe(0);
    expect(a.overdue).toBe(0); // not active
    expect(a.byStatus).toEqual({ open: 0, in_progress: 0, blocked: 0, done: 0, verified: 0, cancelled: 0 });
    expect(a.byPriority).toEqual({ low: 0, medium: 0, high: 0, urgent: 0 });
  });
});
