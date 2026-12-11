import { describe, it, expect } from 'vitest';
import { reportCoverage, type ReportCoverageRow } from '../daily-reports.util';

const r = (report_date: string, status: string): ReportCoverageRow => ({ report_date, status });

describe('daily-reports.util — reportCoverage', () => {
  it('counts submitted / draft / missing days across the window', () => {
    // 5-day window; 2 submitted, 1 draft, 2 with no report
    const c = reportCoverage(
      [r('2026-03-02', 'submitted'), r('2026-03-04', 'submitted'), r('2026-03-05', 'draft')],
      { start: '2026-03-01', end: '2026-03-05' },
    );
    expect(c.windowDays).toBe(5);
    expect(c.submittedDays).toBe(2);
    expect(c.draftDays).toBe(1);
    expect(c.missingDays).toBe(2);
    expect(c.missingDates).toEqual(['2026-03-03', '2026-03-01']); // newest first
    expect(c.coverageRate).toBe(40); // 2/5
  });

  it('missingDays always equals windowDays - submitted - draft, and missingDates matches', () => {
    const c = reportCoverage(
      [r('2026-03-01', 'submitted'), r('2026-03-02', 'draft')],
      { start: '2026-03-01', end: '2026-03-03' },
    );
    expect(c.missingDays).toBe(1);
    expect(c.missingDates).toHaveLength(c.missingDays);
    expect(c.missingDates).toEqual(['2026-03-03']);
  });

  it('a submitted report wins over a draft on the same day', () => {
    const c = reportCoverage(
      [r('2026-03-01', 'draft'), r('2026-03-01', 'submitted')],
      { start: '2026-03-01', end: '2026-03-01' },
    );
    expect(c.submittedDays).toBe(1);
    expect(c.draftDays).toBe(0);
    expect(c.coverageRate).toBe(100);
  });

  it('computes the current streak back from the window end', () => {
    // last three days submitted → streak 3; gap before that stops it
    const c = reportCoverage(
      [r('2026-03-01', 'submitted'), r('2026-03-03', 'submitted'), r('2026-03-04', 'submitted'), r('2026-03-05', 'submitted')],
      { start: '2026-03-01', end: '2026-03-05' },
    );
    expect(c.currentStreak).toBe(3); // 03..05; 02 missing breaks it
    expect(c.lastSubmittedDate).toBe('2026-03-05');
  });

  it('streak is 0 when the last day is not submitted', () => {
    const c = reportCoverage(
      [r('2026-03-04', 'submitted')],
      { start: '2026-03-01', end: '2026-03-05' },
    );
    expect(c.currentStreak).toBe(0);
    expect(c.lastSubmittedDate).toBe('2026-03-04');
  });

  it('ignores rows outside the window and unparseable dates', () => {
    const c = reportCoverage(
      [r('2026-02-28', 'submitted'), r('2026-03-10', 'submitted'), r('not-a-date', 'submitted'), r('2026-03-02', 'submitted')],
      { start: '2026-03-01', end: '2026-03-03' },
    );
    expect(c.submittedDays).toBe(1);
    expect(c.windowDays).toBe(3);
  });

  it('handles an ISO timestamp report_date by its date part', () => {
    const c = reportCoverage(
      [r('2026-03-02T09:30:00.000Z', 'submitted')],
      { start: '2026-03-01', end: '2026-03-03' },
    );
    expect(c.submittedDays).toBe(1);
    expect(c.lastSubmittedDate).toBe('2026-03-02');
  });

  it('is empty-safe for a bad or inverted window', () => {
    const inverted = reportCoverage([r('2026-03-02', 'submitted')], { start: '2026-03-05', end: '2026-03-01' });
    expect(inverted.windowDays).toBe(0);
    expect(inverted.coverageRate).toBeNull();
    expect(inverted.missingDates).toEqual([]);

    const bad = reportCoverage([], { start: 'x', end: 'y' });
    expect(bad.windowDays).toBe(0);
    expect(bad.coverageRate).toBeNull();
  });

  it('a fully-covered single day reads 100%', () => {
    const c = reportCoverage([r('2026-03-01', 'submitted')], { start: '2026-03-01', end: '2026-03-01' });
    expect(c.windowDays).toBe(1);
    expect(c.coverageRate).toBe(100);
    expect(c.currentStreak).toBe(1);
  });
});
