/**
 * Pure helpers for asset warranty / defect-liability health analytics — of a
 * project's commissioned assets, how many are still under manufacturer warranty
 * or within their defect-liability period (DLP), which of those windows are
 * about to lapse, and — across the open defects — how many are serious and how
 * many are still recoverable from the contractor because the asset is under
 * coverage. No NestJS/DB so it unit-tests directly, mirroring the other
 * analytics utilities. This is a facilities/defect-liability control surface:
 * an open defect on an asset still under warranty or DLP can be claimed, so it
 * must be chased before the window closes.
 *
 * Asset status is active | decommissioned. A defect's status is
 * open | acknowledged | resolved | closed, with a severity and flags for
 * whether it fell within warranty / DLP when it was raised.
 *
 * Day-granular, matching the rest of the app: a window ending today is still
 * in force today (0 days left), and "expiring soon" means 0..soonDays left.
 */

const DAY_MS = 86_400_000;

function dayEpoch(value: string | null | undefined): number {
  if (!value) return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export interface AssetRow {
  status: string;
  warranty_end: string | null;
  defect_liability_until: string | null;
}

export interface AssetDefectRow {
  status: string;
  severity: string;
  within_warranty: boolean;
  within_dlp: boolean;
}

export interface AssetAnalytics {
  totalAssets: number;
  active: number;
  decommissioned: number;
  underWarranty: number; // active assets whose warranty is still in force
  warrantyExpiringSoon: number; // active assets with 0..soonDays of warranty left
  inDlp: number; // active assets still within the defect-liability period
  dlpExpiringSoon: number; // active assets with 0..soonDays of DLP left
  defectsTotal: number;
  openDefects: number; // open + acknowledged
  openSerious: number; // open/acknowledged AND high/critical
  recoverableOpenDefects: number; // open/acknowledged AND (within warranty or DLP) → claimable
}

const OPEN_DEFECT = new Set(['open', 'acknowledged']);
const SERIOUS = new Set(['high', 'critical']);

/**
 * Roll a project's assets and their defects up into the warranty/DLP coverage
 * counts (with soon-to-expire windows) and the open-defect exposure (serious +
 * still-recoverable-under-coverage). Only active assets count toward the
 * coverage buckets — a decommissioned asset's warranty is moot. `nowIso` and
 * each date compare at day granularity. Pure — unit-testable.
 */
export function assetAnalytics(
  assets: AssetRow[],
  defects: AssetDefectRow[],
  nowIso: string,
  soonDays = 30,
): AssetAnalytics {
  const now = dayEpoch(nowIso);
  let active = 0;
  let decommissioned = 0;
  let underWarranty = 0;
  let warrantyExpiringSoon = 0;
  let inDlp = 0;
  let dlpExpiringSoon = 0;

  const daysLeft = (value: string | null): number | null => {
    const end = dayEpoch(value);
    if (Number.isNaN(end) || Number.isNaN(now)) return null;
    return Math.floor((end - now) / DAY_MS);
  };

  for (const a of assets) {
    if (a.status === 'decommissioned') { decommissioned += 1; continue; }
    if (a.status === 'active') active += 1;
    else continue; // unknown status: counts in total only

    const w = daysLeft(a.warranty_end);
    if (w !== null && w >= 0) {
      underWarranty += 1;
      if (w <= soonDays) warrantyExpiringSoon += 1;
    }
    const d = daysLeft(a.defect_liability_until);
    if (d !== null && d >= 0) {
      inDlp += 1;
      if (d <= soonDays) dlpExpiringSoon += 1;
    }
  }

  let openDefects = 0;
  let openSerious = 0;
  let recoverableOpenDefects = 0;
  for (const def of defects) {
    if (!OPEN_DEFECT.has(def.status)) continue;
    openDefects += 1;
    if (SERIOUS.has(def.severity)) openSerious += 1;
    if (def.within_warranty || def.within_dlp) recoverableOpenDefects += 1;
  }

  return {
    totalAssets: assets.length,
    active,
    decommissioned,
    underWarranty,
    warrantyExpiringSoon,
    inDlp,
    dlpExpiringSoon,
    defectsTotal: defects.length,
    openDefects,
    openSerious,
    recoverableOpenDefects,
  };
}
