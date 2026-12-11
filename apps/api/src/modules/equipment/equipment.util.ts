/**
 * Pure helpers for equipment fleet analytics — the status mix, utilisation of
 * the ready fleet, committed day-rate of deployed plant, and a usage/maintenance
 * cost-and-hours rollup from the logs. No NestJS/DB, so it unit-tests directly,
 * mirroring the inspection / support-ticket analytics.
 *
 * Status machine: available → assigned (deployed to a project) → back to
 * available; maintenance (down); retired (out of service, excluded from the
 * live fleet). Logs are usage | maintenance | breakdown | transfer with hours
 * and cost.
 */

export interface EquipmentRow {
  status: string; // available | assigned | maintenance | retired
  daily_rate: number | string;
}

export interface EquipmentLogRow {
  log_type: string; // usage | maintenance | breakdown | transfer
  hours: number | string;
  cost: number | string;
}

export interface EquipmentStatusMix {
  available: number;
  assigned: number;
  maintenance: number;
  retired: number;
}

export interface LogTypeStat {
  count: number;
  hours: number;
  cost: number;
}

export interface EquipmentAnalytics {
  fleet: {
    total: number;
    operational: number; // not retired
    byStatus: EquipmentStatusMix;
    /** assigned / (available + assigned) as a 0–100 percent; null when the ready fleet is empty. */
    utilizationRate: number | null;
    /** maintenance / operational as a 0–100 percent; null when nothing operational. */
    maintenanceRate: number | null;
    /** Sum of daily_rate over assigned (deployed) equipment — the committed day cost. */
    assignedDailyRate: number;
  };
  logs: {
    byType: { usage: LogTypeStat; maintenance: LogTypeStat; breakdown: LogTypeStat; transfer: LogTypeStat };
    totalHours: number;
    totalCost: number;
  };
}

const num = (v: unknown): number => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};
const round2 = (x: number): number => Math.round(x * 100) / 100;
/** n/d as a 0–100 percent to 1dp; null when the denominator is non-positive. */
const pct = (n: number, d: number): number | null => (d <= 0 ? null : Math.round((n / d) * 1000) / 10);

function emptyStat(): LogTypeStat {
  return { count: 0, hours: 0, cost: 0 };
}

/** Fleet + log analytics over all equipment and logs in scope. Pure. */
export function equipmentAnalytics(
  equipment: EquipmentRow[],
  logs: EquipmentLogRow[],
): EquipmentAnalytics {
  const byStatus: EquipmentStatusMix = { available: 0, assigned: 0, maintenance: 0, retired: 0 };
  let assignedDailyRate = 0;
  for (const e of equipment) {
    if (e.status in byStatus) byStatus[e.status as keyof EquipmentStatusMix] += 1;
    if (e.status === 'assigned') assignedDailyRate += num(e.daily_rate);
  }
  const operational = byStatus.available + byStatus.assigned + byStatus.maintenance; // everything but retired
  const ready = byStatus.available + byStatus.assigned;

  const byType = { usage: emptyStat(), maintenance: emptyStat(), breakdown: emptyStat(), transfer: emptyStat() };
  let totalHours = 0;
  let totalCost = 0;
  for (const l of logs) {
    const bucket = byType[l.log_type as keyof typeof byType];
    const hours = num(l.hours);
    const cost = num(l.cost);
    totalHours += hours;
    totalCost += cost;
    if (bucket) {
      bucket.count += 1;
      bucket.hours = round2(bucket.hours + hours);
      bucket.cost = round2(bucket.cost + cost);
    }
  }

  return {
    fleet: {
      total: equipment.length,
      operational,
      byStatus,
      utilizationRate: pct(byStatus.assigned, ready),
      maintenanceRate: pct(byStatus.maintenance, operational),
      assignedDailyRate: round2(assignedDailyRate),
    },
    logs: {
      byType,
      totalHours: round2(totalHours),
      totalCost: round2(totalCost),
    },
  };
}
