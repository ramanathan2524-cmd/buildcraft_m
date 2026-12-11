import { describe, it, expect } from 'vitest';
import { contractAnalytics, type ContractRow } from '../contracts.util';

const c = (
  kind: string,
  status: string,
  original_value: number | string,
  change_orders_approved: number | string = 0,
): ContractRow => ({ kind, status, original_value, change_orders_approved });

describe('contracts.util — contractAnalytics', () => {
  it('counts the status mix across all contracts', () => {
    const a = contractAnalytics([
      c('client', 'draft', 100),
      c('client', 'active', 100),
      c('subcontract', 'closed', 100),
      c('subcontract', 'cancelled', 100),
    ]);
    expect(a.total).toBe(4);
    expect(a.byStatus).toEqual({ draft: 1, active: 1, closed: 1, cancelled: 1 });
  });

  it('rolls client vs subcontract value with approved change orders', () => {
    const a = contractAnalytics([
      c('client', 'active', 100000, 15000),
      c('subcontract', 'active', 40000, 5000),
    ]);
    expect(a.client).toEqual({ count: 1, original: 100000, changeOrders: 15000, revised: 115000 });
    expect(a.subcontract).toEqual({ count: 1, original: 40000, changeOrders: 5000, revised: 45000 });
    expect(a.netPosition).toBe(70000); // 115000 − 45000
  });

  it('excludes cancelled contracts from the value rollups but counts them in the mix', () => {
    const a = contractAnalytics([
      c('client', 'active', 100000),
      c('client', 'cancelled', 999999),
    ]);
    expect(a.client.count).toBe(1);
    expect(a.client.revised).toBe(100000);
    expect(a.byStatus.cancelled).toBe(1);
  });

  it('handles negative change orders (a de-scope) moving value down', () => {
    const a = contractAnalytics([c('client', 'active', 100000, -20000)]);
    expect(a.client.revised).toBe(80000);
  });

  it('parses string numerics decimal-safely', () => {
    const a = contractAnalytics([c('client', 'active', '0.1', '0.2')]);
    expect(a.client.revised).toBe(0.3);
    expect(a.netPosition).toBe(0.3);
  });

  it('is empty-safe', () => {
    const a = contractAnalytics([]);
    expect(a.total).toBe(0);
    expect(a.client).toEqual({ count: 0, original: 0, changeOrders: 0, revised: 0 });
    expect(a.subcontract).toEqual({ count: 0, original: 0, changeOrders: 0, revised: 0 });
    expect(a.netPosition).toBe(0);
  });

  it('ignores unknown kinds in value rollups but counts them in the total', () => {
    const a = contractAnalytics([c('supplier', 'active', 50000)]);
    expect(a.total).toBe(1);
    expect(a.client.count).toBe(0);
    expect(a.subcontract.count).toBe(0);
    expect(a.netPosition).toBe(0);
  });

  it('sums multiple contracts per side', () => {
    const a = contractAnalytics([
      c('client', 'active', 100000, 10000),
      c('client', 'closed', 50000),
      c('subcontract', 'active', 30000),
      c('subcontract', 'active', 20000, 2000),
    ]);
    expect(a.client).toEqual({ count: 2, original: 150000, changeOrders: 10000, revised: 160000 });
    expect(a.subcontract).toEqual({ count: 2, original: 50000, changeOrders: 2000, revised: 52000 });
    expect(a.netPosition).toBe(108000);
  });
});
