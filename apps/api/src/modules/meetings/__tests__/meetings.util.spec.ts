import { describe, it, expect } from 'vitest';
import { meetingActionAnalytics, UNASSIGNED, type MeetingActionRow } from '../meetings.util';

const NOW = '2026-03-31T12:00:00.000Z';
const a = (status: string, due_date: string | null = null, assignee: string | null = null): MeetingActionRow => ({ status, due_date, assignee });

describe('meetings.util — meetingActionAnalytics', () => {
  it('counts open / done / cancelled with open = open + in_progress', () => {
    const r = meetingActionAnalytics(
      [a('open'), a('in_progress'), a('done'), a('cancelled')],
      NOW,
    );
    expect(r.total).toBe(4);
    expect(r.open).toBe(2);
    expect(r.done).toBe(1);
    expect(r.cancelled).toBe(1);
  });

  it('completion rate excludes cancelled from the denominator', () => {
    // done 2, total 4, cancelled 1 → 2 / (4-1) = 66.7
    const r = meetingActionAnalytics([a('done'), a('done'), a('open'), a('cancelled')], NOW);
    expect(r.completionRate).toBe(66.7);
  });

  it('counts overdue and due-soon over open items (due today not overdue)', () => {
    const r = meetingActionAnalytics(
      [
        a('open', '2026-03-30'), // yesterday → overdue
        a('in_progress', '2026-03-31'), // today → due soon
        a('open', '2026-04-02'), // +2 → due soon
        a('open', '2026-04-20'), // far → neither
        a('done', '2026-01-01'), // done → ignored
      ],
      NOW,
    );
    expect(r.overdue).toBe(1);
    expect(r.dueSoon).toBe(2);
  });

  it('groups the open-item load by assignee, worst first', () => {
    const r = meetingActionAnalytics(
      [
        a('open', '2026-03-01', 'Asha'), // overdue
        a('open', '2026-04-20', 'Asha'), // open, not overdue
        a('open', '2026-03-01', 'Ben'), // overdue
        a('done', '2026-01-01', 'Ben'), // done — not counted in load
      ],
      NOW,
    );
    expect(r.byAssignee).toEqual([
      // Asha and Ben both have 1 overdue; Asha has more open → Asha first
      { assignee: 'Asha', open: 2, overdue: 1 },
      { assignee: 'Ben', open: 1, overdue: 1 },
    ]);
  });

  it('groups blank / null assignees under Unassigned', () => {
    const r = meetingActionAnalytics([a('open', null, null), a('open', null, '   ')], NOW);
    expect(r.byAssignee).toEqual([{ assignee: UNASSIGNED, open: 2, overdue: 0 }]);
  });

  it('is empty-safe — null rate, empty load', () => {
    const r = meetingActionAnalytics([], NOW);
    expect(r.total).toBe(0);
    expect(r.completionRate).toBeNull();
    expect(r.byAssignee).toEqual([]);
  });

  it('completion rate is null when everything is cancelled', () => {
    const r = meetingActionAnalytics([a('cancelled'), a('cancelled')], NOW);
    expect(r.completionRate).toBeNull();
  });

  it('respects a custom due-soon window', () => {
    expect(meetingActionAnalytics([a('open', '2026-04-05')], NOW, 7).dueSoon).toBe(1); // +5
    expect(meetingActionAnalytics([a('open', '2026-04-05')], NOW, 3).dueSoon).toBe(0);
  });

  it('ignores unknown statuses for buckets but counts the total', () => {
    const r = meetingActionAnalytics([a('deferred', '2026-01-01', 'X')], NOW);
    expect(r.total).toBe(1);
    expect(r.open).toBe(0);
    expect(r.overdue).toBe(0);
    expect(r.byAssignee).toEqual([]);
  });
});
