import { describe, it, expect } from 'vitest';
import {
  aggregateDailyHours,
  computeLine,
  csvCell,
  hoursBetween,
  inPeriod,
  leavePay,
  toCsv,
  type AttendanceRecord,
} from '../payroll.util';

describe('payroll.util', () => {
  describe('hoursBetween', () => {
    it('computes decimal hours rounded to 2dp', () => {
      expect(hoursBetween('2026-06-01T08:00:00Z', '2026-06-01T16:30:00Z')).toBe(8.5);
    });
    it('is zero for a missing/negative/zero span', () => {
      expect(hoursBetween('2026-06-01T16:00:00Z', '2026-06-01T08:00:00Z')).toBe(0);
      expect(hoursBetween('2026-06-01T08:00:00Z', '2026-06-01T08:00:00Z')).toBe(0);
    });
  });

  describe('inPeriod', () => {
    it('is inclusive of both bounds on the calendar day', () => {
      expect(inPeriod('2026-06-01T23:59:00Z', '2026-06-01', '2026-06-30')).toBe(true);
      expect(inPeriod('2026-06-30T00:01:00Z', '2026-06-01', '2026-06-30')).toBe(true);
      expect(inPeriod('2026-07-01T00:01:00Z', '2026-06-01', '2026-06-30')).toBe(false);
    });
  });

  describe('aggregateDailyHours', () => {
    const recs: AttendanceRecord[] = [
      { user_id: 'u1', check_in_at: '2026-06-01T08:00:00Z', check_out_at: '2026-06-01T17:00:00Z' }, // 9h
      { user_id: 'u1', check_in_at: '2026-06-02T08:00:00Z', check_out_at: '2026-06-02T12:00:00Z' }, // 4h
      { user_id: 'u1', check_in_at: '2026-06-02T13:00:00Z', check_out_at: '2026-06-02T17:00:00Z' }, // +4h same day => 8
      { user_id: 'u2', check_in_at: '2026-06-01T08:00:00Z', check_out_at: null }, // open — ignored
      { user_id: 'u1', check_in_at: '2026-05-31T08:00:00Z', check_out_at: '2026-05-31T17:00:00Z' }, // out of period
    ];

    it('sums multiple same-day sessions and keeps only closed, in-period records', () => {
      const m = aggregateDailyHours(recs, '2026-06-01', '2026-06-30');
      expect(m.get('u1')).toEqual([9, 8]); // Jun-01 = 9, Jun-02 = 4+4
      expect(m.has('u2')).toBe(false); // only an open record
    });
  });

  describe('computeLine', () => {
    it('splits regular vs overtime per day at the daily standard', () => {
      // 9h day -> 8 reg + 1 ot; 8h day -> 8 reg + 0 ot
      const line = computeLine([9, 8], { hourlyRate: 100, overtimeMultiplier: 1.5, standardDailyHours: 8 });
      expect(line.regularHours).toBe(16);
      expect(line.overtimeHours).toBe(1);
      expect(line.daysWorked).toBe(2);
      // 16*100 + 1*100*1.5 = 1750
      expect(line.grossPay).toBe(1750);
    });
    it('ignores zero-hour days and handles a zero rate', () => {
      const line = computeLine([0, 6], { hourlyRate: 0, overtimeMultiplier: 1.5, standardDailyHours: 8 });
      expect(line.daysWorked).toBe(1);
      expect(line.grossPay).toBe(0);
    });
    it('is decimal-safe', () => {
      const line = computeLine([8.1], { hourlyRate: 10.1, overtimeMultiplier: 2, standardDailyHours: 8 });
      // reg 8*10.1=80.8 ; ot 0.1*10.1*2=2.02 => 82.82
      expect(line.grossPay).toBe(82.82);
    });
  });

  describe('leavePay', () => {
    it('pays leave days at the flat daily rate (no overtime)', () => {
      // 3 days × 8h × 100 = 2400
      expect(leavePay(3, 100, 8)).toBe(2400);
      // half a day counts proportionally
      expect(leavePay(0.5, 100, 8)).toBe(400);
    });
    it('is zero for no days or no rate, and decimal-safe', () => {
      expect(leavePay(0, 100, 8)).toBe(0);
      expect(leavePay(2, 0, 8)).toBe(0);
      expect(leavePay(1, 10.1, 7.5)).toBe(75.75);
    });
  });

  describe('csv', () => {
    it('quotes only cells needing it and escapes quotes', () => {
      expect(csvCell('plain')).toBe('plain');
      expect(csvCell('a,b')).toBe('"a,b"');
      expect(csvCell('she said "hi"')).toBe('"she said ""hi"""');
      expect(csvCell(42)).toBe('42');
      expect(csvCell(null)).toBe('');
    });
    it('joins a header + rows with CRLF', () => {
      const csv = toCsv(['name', 'gross'], [['Bob', 100], ['A, B', 200]]);
      expect(csv).toBe('name,gross\r\nBob,100\r\n"A, B",200');
    });
  });
});
