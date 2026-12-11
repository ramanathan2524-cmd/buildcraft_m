import { describe, it, expect } from 'vitest';
import {
  equipmentAnalytics,
  type EquipmentLogRow,
  type EquipmentRow,
} from '../equipment.util';

const eq = (status: string, daily_rate: number | string = 0): EquipmentRow => ({ status, daily_rate });
const log = (log_type: string, hours: number | string, cost: number | string): EquipmentLogRow => ({ log_type, hours, cost });

describe('equipment.util — equipmentAnalytics', () => {
  it('counts the status mix and excludes retired from the operational fleet', () => {
    const { fleet } = equipmentAnalytics(
      [eq('available'), eq('assigned'), eq('assigned'), eq('maintenance'), eq('retired')],
      [],
    );
    expect(fleet.total).toBe(5);
    expect(fleet.operational).toBe(4); // all but retired
    expect(fleet.byStatus).toEqual({ available: 1, assigned: 2, maintenance: 1, retired: 1 });
  });

  it('computes utilisation over the ready fleet and maintenance over operational', () => {
    // ready = available(1) + assigned(2) = 3 → utilisation 2/3 = 66.7
    // operational = 4 → maintenance 1/4 = 25.0
    const { fleet } = equipmentAnalytics(
      [eq('available'), eq('assigned'), eq('assigned'), eq('maintenance'), eq('retired')],
      [],
    );
    expect(fleet.utilizationRate).toBe(66.7);
    expect(fleet.maintenanceRate).toBe(25);
  });

  it('sums the committed day-rate over assigned equipment only', () => {
    const { fleet } = equipmentAnalytics(
      [eq('assigned', '1200.50'), eq('assigned', 800), eq('available', 999), eq('retired', 5000)],
      [],
    );
    expect(fleet.assignedDailyRate).toBe(2000.5); // available/retired excluded
  });

  it('rolls up log hours and cost by type with decimal-safe totals', () => {
    const { logs } = equipmentAnalytics(
      [eq('assigned')],
      [
        log('usage', 8, 0),
        log('usage', 7.5, 0),
        log('maintenance', 2, '1500.25'),
        log('breakdown', 0, '300.10'),
        log('transfer', 0, 0),
      ],
    );
    expect(logs.byType.usage).toEqual({ count: 2, hours: 15.5, cost: 0 });
    expect(logs.byType.maintenance).toEqual({ count: 1, hours: 2, cost: 1500.25 });
    expect(logs.byType.breakdown).toEqual({ count: 1, hours: 0, cost: 300.1 });
    expect(logs.byType.transfer.count).toBe(1);
    expect(logs.totalHours).toBe(17.5);
    expect(logs.totalCost).toBe(1800.35);
  });

  it('returns null rates when there is no ready / operational fleet', () => {
    const allRetired = equipmentAnalytics([eq('retired'), eq('retired')], []);
    expect(allRetired.fleet.utilizationRate).toBeNull();
    expect(allRetired.fleet.maintenanceRate).toBeNull();
  });

  it('is empty-safe and ignores unknown status / log types', () => {
    const a = equipmentAnalytics([eq('scrapped', 100)], [log('inspection', 5, 10)]);
    expect(a.fleet.total).toBe(1);
    expect(a.fleet.byStatus).toEqual({ available: 0, assigned: 0, maintenance: 0, retired: 0 });
    expect(a.fleet.assignedDailyRate).toBe(0);
    // unknown log type still counts toward totals, not any byType bucket
    expect(a.logs.totalHours).toBe(5);
    expect(a.logs.totalCost).toBe(10);
    expect(a.logs.byType.usage.count).toBe(0);
  });
});
