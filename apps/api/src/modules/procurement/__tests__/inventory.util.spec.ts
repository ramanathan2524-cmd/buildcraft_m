import { describe, expect, it } from 'vitest';
import { inventoryAnalytics, type StockBalanceRow } from '../inventory.util';

function row(itemKey: string, balance: number | string, unit = 'nos'): StockBalanceRow {
  return { item_key: itemKey, unit, balance };
}

describe('inventoryAnalytics', () => {
  it('returns zeroed counts for no stock', () => {
    const a = inventoryAnalytics([]);
    expect(a).toEqual({ totalItems: 0, inStock: 0, depleted: 0, negative: 0, negativeItems: [] });
  });

  it('classifies each item balance into in-stock / depleted / negative', () => {
    const a = inventoryAnalytics([
      row('cement', 120),
      row('sand', 0),
      row('steel', -5),
      row('bricks', 300),
    ]);
    expect(a.totalItems).toBe(4);
    expect(a.inStock).toBe(2);
    expect(a.depleted).toBe(1);
    expect(a.negative).toBe(1);
  });

  it('lists negative items most-negative first as an exception queue', () => {
    const a = inventoryAnalytics([
      row('a', -2, 'bags'),
      row('b', -10, 'kg'),
      row('c', 5),
      row('d', -10, 'nos'), // tie with b at -10 → tie-break by key
    ]);
    expect(a.negative).toBe(3);
    expect(a.negativeItems).toEqual([
      { item_key: 'b', unit: 'kg', balance: -10 },
      { item_key: 'd', unit: 'nos', balance: -10 },
      { item_key: 'a', unit: 'bags', balance: -2 },
    ]);
  });

  it('parses pg numeric strings and is decimal-safe', () => {
    const a = inventoryAnalytics([
      row('x', '12.5'),
      row('y', '-0.3'),
      row('z', '0'),
    ]);
    expect(a.inStock).toBe(1);
    expect(a.depleted).toBe(1);
    expect(a.negative).toBe(1);
    expect(a.negativeItems[0].balance).toBe(-0.3);
  });

  it('treats an unparseable balance as zero (depleted), never crashing', () => {
    const a = inventoryAnalytics([row('weird', 'not-a-number')]);
    expect(a.depleted).toBe(1);
    expect(a.negative).toBe(0);
    expect(a.inStock).toBe(0);
  });
});
