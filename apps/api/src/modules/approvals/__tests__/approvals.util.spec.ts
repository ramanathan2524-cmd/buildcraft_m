import { describe, expect, it } from 'vitest';
import { approvalAnalytics, type ApprovalRow } from '../approvals.util';

function row(state: string, workflowKey: string, amount: number | string | null = null): ApprovalRow {
  return { state, amount, workflow_key: workflowKey };
}

describe('approvalAnalytics', () => {
  it('returns zeroed buckets for no requests', () => {
    const a = approvalAnalytics([]);
    expect(a.total).toBe(0);
    expect(a.byState).toEqual({ pending: 0, approved: 0, rejected: 0 });
    expect(a.pendingValue).toBe(0);
    expect(a.byWorkflow).toEqual([]);
  });

  it('counts the state mix and totals every request', () => {
    const a = approvalAnalytics([
      row('pending', 'po_approval', 1000),
      row('approved', 'po_approval', 2000),
      row('rejected', 'po_approval', 3000),
      row('pending', 'expense_approval', 500),
    ]);
    expect(a.total).toBe(4);
    expect(a.byState).toEqual({ pending: 2, approved: 1, rejected: 1 });
  });

  it('sums only pending amounts into the pending value, treating null amounts as zero', () => {
    const a = approvalAnalytics([
      row('pending', 'po_approval', 1000),
      row('pending', 'po_approval', null), // no amount → 0
      row('approved', 'po_approval', 9999), // not pending → excluded
      row('pending', 'expense_approval', 250.5),
    ]);
    expect(a.pendingValue).toBe(1250.5);
  });

  it('breaks the backlog down per workflow, most-pending first', () => {
    const a = approvalAnalytics([
      row('pending', 'expense_approval', 100),
      row('pending', 'po_approval', 100),
      row('pending', 'po_approval', 100),
      row('approved', 'po_approval', 100),
      row('approved', 'leave_approval', 100),
    ]);
    expect(a.byWorkflow).toEqual([
      { workflow_key: 'po_approval', pending: 2, total: 3 },
      { workflow_key: 'expense_approval', pending: 1, total: 1 },
      { workflow_key: 'leave_approval', pending: 0, total: 1 },
    ]);
  });

  it('parses pg numeric strings and is decimal-safe', () => {
    const a = approvalAnalytics([
      row('pending', 'po_approval', '0.1'),
      row('pending', 'po_approval', '0.2'),
    ]);
    expect(a.pendingValue).toBe(0.3);
  });

  it('counts an unknown state in the total and per-workflow total but not the state mix', () => {
    const a = approvalAnalytics([
      row('cancelled' as string, 'po_approval', 500),
      row('pending', 'po_approval', 100),
    ]);
    expect(a.total).toBe(2);
    expect(a.byState).toEqual({ pending: 1, approved: 0, rejected: 0 });
    expect(a.byWorkflow).toEqual([{ workflow_key: 'po_approval', pending: 1, total: 2 }]);
  });

  it('falls back to "unknown" for a blank workflow key', () => {
    const a = approvalAnalytics([row('pending', '', 100)]);
    expect(a.byWorkflow).toEqual([{ workflow_key: 'unknown', pending: 1, total: 1 }]);
  });
});
