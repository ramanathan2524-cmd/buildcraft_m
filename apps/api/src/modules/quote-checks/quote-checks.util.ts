export interface QuoteLine { description: string; unit: string; quantity: number; rate: number; amount?: number | null }
export interface PriceSeen { item: string; unit: string; rate: number; source: 'order' | 'quote' }
export interface QuoteFinding {
  kind: 'sum' | 'total' | 'duplicate' | 'high' | 'low' | 'vague' | 'tax';
  /** Index of the line, or null when it is about the whole quotation. */
  line: number | null;
  text: string;
  /** Rupees at stake, when that can be worked out. */
  amount: number | null;
}
export interface QuoteResult { findings: QuoteFinding[]; subtotal: number; tax: number; total: number; compared: number; saving: number }

const UNITS: Record<string, string> = {
  no: 'nos', number: 'nos', numbers: 'nos', each: 'nos', pcs: 'nos', piece: 'nos', pieces: 'nos', bag: 'bags', 'sq ft': 'sqft', sft: 'sqft', 'sq m': 'sqm',
  'cu ft': 'cft', 'cu m': 'cum', m3: 'cum', m2: 'sqm', ton: 'tonne', tons: 'tonne', tonnes: 'tonne', mt: 'tonne', kgs: 'kg', ltr: 'litre', litres: 'litre',
  'l s': 'lumpsum', ls: 'lumpsum', lot: 'lumpsum', job: 'lumpsum', 'lump sum': 'lumpsum',
};
/** Must match the SQL in quote-checks.service.ts. */
export const normText = (s: string): string => s.toLowerCase().replace(/[\s,.;:()/-]+/g, ' ').trim();
export const normUnit = (u: string): string => UNITS[normText(u)] ?? normText(u);

const HIGH = 1.1;
const LOW = 0.7;
const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const rupees = (n: number): string => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const median = (all: number[]): number => {
  const s = [...all].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const lineAmount = (l: QuoteLine): number => l.amount ?? round2(l.quantity * l.rate);

export function checkQuote(lines: QuoteLine[], taxPct: number | null, statedTotal: number | null, seen: PriceSeen[]): QuoteResult {
  const findings: QuoteFinding[] = [];
  const first = new Map<string, number>();
  let compared = 0;
  let saving = 0;
  lines.forEach((l, i) => {
    const right = round2(l.quantity * l.rate);
    if (l.amount != null && Math.abs(l.amount - right) > 1) {
      findings.push({ kind: 'sum', line: i, amount: round2(l.amount - right), text: `${l.quantity} × ${rupees(l.rate)} is ${rupees(right)}, but the quotation says ${rupees(l.amount)}.` });
    }
    const item = normText(l.description);
    const unit = normUnit(l.unit);
    const key = `${item}|${unit}`;
    const before = first.get(key);
    if (before === undefined) first.set(key, i);
    else findings.push({ kind: 'duplicate', line: i, amount: lineAmount(l), text: `Same item as line ${before + 1}. Check it is not charged twice.` });
    if (unit === 'lumpsum') findings.push({ kind: 'vague', line: i, amount: null, text: 'One price for the whole job. Ask for the quantities and rates behind it.' });
    const rates = seen.filter((p) => normText(p.item) === item && normUnit(p.unit) === unit).map((p) => p.rate);
    if (!rates.length || unit === 'lumpsum') return;
    compared += 1;
    const usual = round2(median(rates));
    if (l.rate > usual * HIGH) {
      const extra = round2((l.rate - usual) * l.quantity);
      saving = round2(saving + extra);
      findings.push({ kind: 'high', line: i, amount: extra, text: `${Math.round((l.rate / usual - 1) * 100)}% above your usual ${rupees(usual)} for one ${l.unit}.` });
    } else if (l.rate < usual * LOW) {
      findings.push({ kind: 'low', line: i, amount: null, text: `${Math.round((1 - l.rate / usual) * 100)}% below your usual ${rupees(usual)}. Check the brand, size and quality.` });
    }
  });
  const subtotal = round2(lines.reduce((s, l) => s + lineAmount(l), 0));
  const tax = round2((subtotal * (taxPct ?? 0)) / 100);
  const total = round2(subtotal + tax);
  if (taxPct === null) findings.push({ kind: 'tax', line: null, amount: null, text: 'GST is not stated. Ask if the prices include it.' });
  if (statedTotal !== null && Math.abs(statedTotal - total) > Math.max(1, lines.length * 0.01)) {
    findings.push({ kind: 'total', line: null, amount: round2(statedTotal - total), text: `The lines${tax ? ' and GST' : ''} add up to ${rupees(total)}, but the quotation says ${rupees(statedTotal)}.` });
  }
  return { findings, subtotal, tax, total, compared, saving };
}
