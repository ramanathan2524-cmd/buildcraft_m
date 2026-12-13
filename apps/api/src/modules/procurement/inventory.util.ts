/**
 * Pure helpers for site-inventory stock-position analytics — of a project's
 * material stock balances (each the signed sum of its stock-ledger movements),
 * how many distinct items are held, how many are in stock, how many are
 * depleted (exactly zero), and how many have gone negative. No NestJS/DB so it
 * unit-tests directly, mirroring the other analytics utilities. This is a
 * site-materials control surface.
 *
 * A negative balance means more of an item has been consumed/issued than was
 * ever received into stock — a data-integrity or over-consumption red flag that
 * a storekeeper needs to chase, so the negative items are listed out
 * (most-negative first) as an exception queue.
 *
 * Note: the stock ledger carries quantities per unit, not unit costs, so this
 * is deliberately a quantity/position view — there is no monetary stock value
 * to report here, and none is invented.
 */

export interface StockBalanceRow {
  item_key: string;
  unit: string;
  balance: number | string;
}

export interface NegativeStockItem {
  item_key: string;
  unit: string;
  balance: number;
}

export interface InventoryAnalytics {
  totalItems: number; // distinct item_keys with ledger movement
  inStock: number; // balance > 0
  depleted: number; // balance == 0
  negative: number; // balance < 0
  negativeItems: NegativeStockItem[]; // the exception queue, most-negative first
}

function num(v: number | string): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}
function round4(x: number): number {
  return Math.round((x + Number.EPSILON) * 1e4) / 1e4;
}

/**
 * Roll a project's stock balances up into the in-stock / depleted / negative
 * position counts, and list the negative-balance items (most-negative first,
 * tie-broken by item key) as an exception queue. Decimal-safe; parses pg
 * numeric strings. Pure — unit-testable.
 */
export function inventoryAnalytics(rows: StockBalanceRow[]): InventoryAnalytics {
  let inStock = 0;
  let depleted = 0;
  let negative = 0;
  const negativeItems: NegativeStockItem[] = [];

  for (const r of rows) {
    const balance = num(r.balance);
    if (balance > 0) inStock += 1;
    else if (balance < 0) {
      negative += 1;
      negativeItems.push({ item_key: r.item_key, unit: r.unit, balance: round4(balance) });
    } else depleted += 1;
  }

  negativeItems.sort((a, b) => a.balance - b.balance || a.item_key.localeCompare(b.item_key));

  return {
    totalItems: rows.length,
    inStock,
    depleted,
    negative,
    negativeItems,
  };
}
