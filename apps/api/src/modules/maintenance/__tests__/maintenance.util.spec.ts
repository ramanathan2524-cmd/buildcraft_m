import { describe, it, expect } from 'vitest';
import { maintenanceCompliance, type WorkOrderRow } from '../maintenance.util';

const NOW = '2026-03-31T12:00:00.000Z';
const wo = (status: string, due_date: string | null = null, completed_at: string | null = null): WorkOrderRow =>
  ({ status, due_date, completed_at });

describe('maintenance.util — maintenanceCompliance', () => {
  it('counts the status mix and the open / done / cancelled split', () => {
    const c = maintenanceCompliance(
      [wo('open', '2026-04-10'), wo('completed', '2026-03-01', '2026-03-01'), wo('verified', '2026-03-01', '2026-03-01'), wo('cancelled')],
      NOW,
    );
    expect(c.total).toBe(4);
    expect(c.open).toBe(1);
    expect(c.done).toBe(2); // completed + verified
    expect(c.cancelled).toBe(1);
    expect(c.byStatus).toEqual({ open: 1, completed: 1, verified: 1, cancelled: 1 });
  });

  it('completion rate excludes cancelled from the denominator', () => {
    // done 2, total 4, cancelled 1 → 2 / (4-1) = 66.7
    const c = maintenanceCompliance(
      [wo('completed', '2026-03-01', '2026-03-01'), wo('verified', '2026-03-01', '2026-03-01'), wo('open', '2026-04-01'), wo('cancelled')],
      NOW,
    );
    expect(c.completionRate).toBe(66.7);
  });

  it('counts overdue and due-soon over OPEN orders (due today not overdue, 7d window)', () => {
    const c = maintenanceCompliance(
      [
        wo('open', '2026-03-30'), // yesterday → overdue
        wo('open', '2026-03-31'), // today → due soon
        wo('open', '2026-04-06'), // +6 → due soon (within 7)
        wo('open', '2026-04-20'), // far → neither
        wo('completed', '2026-01-01', '2026-01-01'), // done → ignored
      ],
      NOW,
    );
    expect(c.overdue).toBe(1);
    expect(c.dueSoon).toBe(2);
  });

  it('on-time rate = done on/before due, over done orders with a completion date', () => {
    const c = maintenanceCompliance(
      [
        wo('completed', '2026-03-10', '2026-03-09'), // before due → on time
        wo('completed', '2026-03-10', '2026-03-10'), // on due → on time
        wo('verified', '2026-03-10', '2026-03-15'), // after due → late
      ],
      NOW,
    );
    expect(c.onTimeRate).toBe(66.7); // 2 of 3
  });

  it('a done order with no completion date does not count toward the on-time rate', () => {
    const c = maintenanceCompliance(
      [wo('completed', '2026-03-10', null), wo('completed', '2026-03-10', '2026-03-09')],
      NOW,
    );
    expect(c.onTimeRate).toBe(100); // only the one with a date, and it was on time
  });

  it('respects a custom due-soon window', () => {
    expect(maintenanceCompliance([wo('open', '2026-04-10')], NOW, 14).dueSoon).toBe(1); // +10
    expect(maintenanceCompliance([wo('open', '2026-04-10')], NOW, 7).dueSoon).toBe(0);
  });

  it('is empty-safe — null rates, zero counts', () => {
    const c = maintenanceCompliance([], NOW);
    expect(c.total).toBe(0);
    expect(c.completionRate).toBeNull();
    expect(c.onTimeRate).toBeNull();
  });

  it('on-time rate is null when nothing is done', () => {
    const c = maintenanceCompliance([wo('open', '2026-04-01')], NOW);
    expect(c.onTimeRate).toBeNull();
    expect(c.completionRate).toBe(0); // 0 of 1 in scope
  });

  it('ignores unknown statuses for buckets but counts the total', () => {
    const c = maintenanceCompliance([wo('deferred', '2026-01-01')], NOW);
    expect(c.total).toBe(1);
    expect(c.open).toBe(0);
    expect(c.overdue).toBe(0);
    expect(c.byStatus).toEqual({ open: 0, completed: 0, verified: 0, cancelled: 0 });
  });
});
