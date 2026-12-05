import { createHash } from 'node:crypto';
import { publicBranding, type BrandingRow, type PublicBranding } from '../branding/branding.util';

/** SHA-256 hex of a raw share token — only the hash is ever stored. */
export const hashToken = (raw: string): string => createHash('sha256').update(raw).digest('hex');

/** Days a freshly minted vendor share link stays valid. */
export const PO_SHARE_TTL_DAYS = 14;

/** A PO row as read for the public projection (internal columns may also be present). */
export interface PoShareRow {
  number: string;
  status: string;
  total: number | string;
  issued_at: string | null;
  vendor_ack_at: string | null;
  vendor_ack_name: string | null;
  vendor_ack_note: string | null;
  // internal columns that may be present but must never surface:
  [extra: string]: unknown;
}

export interface PoShareItemRow {
  description: string;
  quantity: number | string;
  unit: string;
  unit_price: number | string;
  received_qty: number | string;
}

export interface PublicPoItem {
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  amount: number;
  receivedQty: number;
}

export interface PublicPoView {
  number: string;
  status: string;
  total: number;
  issuedAt: string | null;
  vendorName: string | null;
  acknowledgedAt: string | null;
  acknowledgedByName: string | null;
  acknowledgementNote: string | null;
  items: PublicPoItem[];
  branding: PublicBranding;
}

const num = (v: number | string): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Whitelist projection for the public vendor view — copies only the fields safe
 * to show a session-less supplier (order number, status, line items + delivery
 * progress, the vendor's own name, acknowledgement), never an id, org, creator,
 * token hash or any other internal column, even if the query selects extras.
 * Each line's amount is derived (qty × unit price), not trusted from the row.
 */
export function toPublicPoView(
  po: PoShareRow,
  items: PoShareItemRow[],
  vendorName: string | null,
  branding?: BrandingRow,
): PublicPoView {
  return {
    number: po.number,
    status: po.status,
    total: num(po.total),
    issuedAt: po.issued_at,
    vendorName,
    acknowledgedAt: po.vendor_ack_at,
    acknowledgedByName: po.vendor_ack_name,
    acknowledgementNote: po.vendor_ack_note,
    items: items.map((i) => ({
      description: i.description,
      quantity: num(i.quantity),
      unit: i.unit,
      unitPrice: num(i.unit_price),
      amount: Math.round(num(i.quantity) * num(i.unit_price) * 10000) / 10000,
      receivedQty: num(i.received_qty),
    })),
    branding: publicBranding(branding),
  };
}

/** Only an issued (or received) PO may be shared — never a draft or cancelled one. */
export function canSharePo(status: string): boolean {
  return status === 'issued' || status === 'received';
}

/**
 * Whether the vendor may acknowledge now: the PO must be shareable-state and not
 * already acknowledged. Returns a reason string when it may not, else null.
 */
export function acknowledgeError(status: string, alreadyAcked: boolean): string | null {
  if (!canSharePo(status)) return `This purchase order can no longer be acknowledged (it is ${status})`;
  if (alreadyAcked) return 'This purchase order has already been acknowledged';
  return null;
}
