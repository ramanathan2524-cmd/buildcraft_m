import { createHash } from 'node:crypto';
import { publicBranding, type BrandingRow, type PublicBranding } from '../branding/branding.util';

/** SHA-256 hex of a raw QR token — only the hash is ever stored. */
export const hashToken = (raw: string): string => createHash('sha256').update(raw).digest('hex');

/** The full asset row (with sensitive/internal columns) read behind a QR token. */
export interface AssetScanRow {
  tag: string;
  name: string;
  category: string;
  location: string | null;
  manufacturer: string | null;
  model: string | null;
  serial_no: string | null;
  status: string;
  commissioned_at: string | null;
  warranty_end: string | null;
  defect_liability_until: string | null;
  within_warranty_now: boolean;
  within_dlp_now: boolean;
  warranty_days_left: number | null;
  dlp_days_left: number | null;
  open_defect_count: number;
  project_name: string | null;
  // sensitive fields that may also be present on the row — never surfaced:
  [extra: string]: unknown;
}

export interface PublicAssetView {
  tag: string;
  name: string;
  category: string;
  location: string | null;
  manufacturer: string | null;
  model: string | null;
  serial_no: string | null;
  status: string;
  commissioned_at: string | null;
  warranty_end: string | null;
  defect_liability_until: string | null;
  within_warranty_now: boolean;
  within_dlp_now: boolean;
  warranty_days_left: number | null;
  dlp_days_left: number | null;
  open_defect_count: number;
  project_name: string | null;
  /** The org's client-facing branding (name/colour/foreground/support contacts). */
  branding: PublicBranding;
}

/**
 * Whitelist projection for the public QR scan — copies only the fields safe to
 * show a session-less scanner, so no internal id, org, audit column or token
 * hash can leak even if the query selects extra columns. The org's branding is
 * attached from its own (also whitelisted) projection.
 */
export function toPublicAssetView(row: AssetScanRow, branding?: BrandingRow): PublicAssetView {
  return {
    tag: row.tag,
    name: row.name,
    category: row.category,
    location: row.location,
    manufacturer: row.manufacturer,
    model: row.model,
    serial_no: row.serial_no,
    status: row.status,
    commissioned_at: row.commissioned_at,
    warranty_end: row.warranty_end,
    defect_liability_until: row.defect_liability_until,
    within_warranty_now: row.within_warranty_now,
    within_dlp_now: row.within_dlp_now,
    warranty_days_left: row.warranty_days_left === null ? null : Number(row.warranty_days_left),
    dlp_days_left: row.dlp_days_left === null ? null : Number(row.dlp_days_left),
    open_defect_count: Number(row.open_defect_count),
    project_name: row.project_name,
    branding: publicBranding(branding),
  };
}
