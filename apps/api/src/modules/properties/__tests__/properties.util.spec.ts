import { expect, it } from 'vitest';
import { comparePrices } from '../properties.util';

const p = (id: string, asking_price: number | null, village = 'Tambaram', kind = 'plot') => ({ id, kind, district: 'Chennai', village, asking_price, extent_sqm: 100 });
it('compares a price only with two or more others of the same kind and place', () => {
  const r = comparePrices([p('a', 1000), p('b', 2000), p('c', 4000, ' tambaram '), p('d', 9000, 'Avadi'), p('e', null), p('f', 500, 'Tambaram', 'flat')]);
  expect(r.get('a')).toEqual({ perSqm: 10, others: 2, othersPerSqm: 30 });
  expect(r.get('d')!.othersPerSqm).toBeNull();
  expect(r.get('e')).toMatchObject({ perSqm: null, others: 3 });
});
