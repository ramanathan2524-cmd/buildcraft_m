import { describe, it, expect } from 'vitest';
import { attendanceAnalytics, type AttendanceRow } from '../attendance.util';

const shift = (
  user_id: string,
  check_in_at: string,
  check_out_at: string | null = null,
  gps_exception = false,
): AttendanceRow => ({ user_id, check_in_at, check_out_at, gps_exception });

describe('attendance.util — attendanceAnalytics', () => {
  it('counts shifts, unique workers and completed vs open', () => {
    const a = attendanceAnalytics([
      shift('u1', '2026-03-31T08:00:00Z', '2026-03-31T16:00:00Z'),
      shift('u2', '2026-03-31T08:00:00Z', '2026-03-31T17:00:00Z'),
      shift('u1', '2026-04-01T08:00:00Z'), // open
    ]);
    expect(a.totalShifts).toBe(3);
    expect(a.uniqueWorkers).toBe(2); // u1, u2
    expect(a.completedShifts).toBe(2);
    expect(a.openShifts).toBe(1);
  });

  it('sums hours over completed shifts and averages them', () => {
    const a = attendanceAnalytics([
      shift('u1', '2026-03-31T08:00:00Z', '2026-03-31T16:00:00Z'), // 8h
      shift('u2', '2026-03-31T08:00:00Z', '2026-03-31T17:30:00Z'), // 9.5h
      shift('u3', '2026-03-31T08:00:00Z'), // open — no hours
    ]);
    expect(a.totalHours).toBe(17.5);
    expect(a.avgShiftHours).toBe(8.75); // 17.5 / 2
  });

  it('builds a per-day labour histogram bucketed by UTC check-in date', () => {
    const a = attendanceAnalytics([
      shift('u1', '2026-03-31T08:00:00Z', '2026-03-31T16:00:00Z'), // 8h on 03-31
      shift('u2', '2026-03-31T09:00:00Z', '2026-03-31T13:00:00Z'), // 4h on 03-31
      shift('u1', '2026-04-01T08:00:00Z', '2026-04-01T12:00:00Z'), // 4h on 04-01
    ]);
    expect(a.byDay).toEqual([
      { date: '2026-03-31', workers: 2, shifts: 2, hours: 12 },
      { date: '2026-04-01', workers: 1, shifts: 1, hours: 4 },
    ]);
  });

  it('counts the same worker once per day for headcount', () => {
    const a = attendanceAnalytics([
      shift('u1', '2026-03-31T08:00:00Z', '2026-03-31T10:00:00Z'),
      shift('u1', '2026-03-31T13:00:00Z', '2026-03-31T17:00:00Z'), // split shift, same day
    ]);
    expect(a.byDay[0]).toEqual({ date: '2026-03-31', workers: 1, shifts: 2, hours: 6 });
    expect(a.uniqueWorkers).toBe(1);
  });

  it('counts GPS exceptions', () => {
    const a = attendanceAnalytics([
      shift('u1', '2026-03-31T08:00:00Z', '2026-03-31T16:00:00Z', true),
      shift('u2', '2026-03-31T08:00:00Z', '2026-03-31T16:00:00Z', false),
    ]);
    expect(a.gpsExceptions).toBe(1);
  });

  it('never subtracts hours when check-out precedes check-in', () => {
    const a = attendanceAnalytics([shift('u1', '2026-03-31T16:00:00Z', '2026-03-31T08:00:00Z')]);
    expect(a.totalHours).toBe(0);
    expect(a.completedShifts).toBe(1);
    expect(a.avgShiftHours).toBe(0);
  });

  it('is empty-safe — null average, empty histogram', () => {
    const a = attendanceAnalytics([]);
    expect(a.totalShifts).toBe(0);
    expect(a.uniqueWorkers).toBe(0);
    expect(a.totalHours).toBe(0);
    expect(a.avgShiftHours).toBeNull();
    expect(a.byDay).toEqual([]);
  });

  it('spans a shift that crosses midnight UTC on its check-in day', () => {
    // 22:00 → 06:00 next day = 8h, bucketed on the check-in date
    const a = attendanceAnalytics([shift('u1', '2026-03-31T22:00:00Z', '2026-04-01T06:00:00Z')]);
    expect(a.totalHours).toBe(8);
    expect(a.byDay).toEqual([{ date: '2026-03-31', workers: 1, shifts: 1, hours: 8 }]);
  });
});
