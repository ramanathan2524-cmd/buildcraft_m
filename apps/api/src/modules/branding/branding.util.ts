/**
 * Pure helpers for per-org custom branding: hex-colour normalisation and a
 * WCAG-contrast-based readable foreground. Kept free of db / Nest so they
 * unit-test directly and can be reused by the public (login-free) projections.
 */

/** A neutral brand colour used on client-facing pages when an org has set none. */
export const DEFAULT_BRAND_COLOR = '#1f5fa8';

/**
 * Normalise a user-supplied hex colour to lowercase `#rrggbb`, or null if it is
 * not a valid 3- or 6-digit hex colour. Accepts an optional leading `#` and any
 * case; a 3-digit shorthand (`#abc`) expands to `#aabbcc`.
 */
export function normalizeHexColor(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(s)) {
    return `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`;
  }
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
  return null;
}

/** Linearised sRGB channel (WCAG 2.x). Input 0..255. */
function channelLuminance(c: number): number {
  const cs = c / 255;
  return cs <= 0.03928 ? cs / 12.92 : ((cs + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance (0 = black, 1 = white) of a normalised `#rrggbb`. */
export function relativeLuminance(hex: string): number {
  const h = normalizeHexColor(hex);
  if (!h) return 0;
  const r = parseInt(h.slice(1, 3), 16);
  const g = parseInt(h.slice(3, 5), 16);
  const b = parseInt(h.slice(5, 7), 16);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

/** WCAG contrast ratio (1 .. 21) between two normalised colours. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Black or white, whichever reads better on the given background — so a brand
 * colour always gets a legible foreground on the public pages. Invalid input
 * falls back to the default brand colour's foreground.
 */
export function readableTextColor(bg: string | null | undefined): '#000000' | '#ffffff' {
  const h = normalizeHexColor(bg) ?? DEFAULT_BRAND_COLOR;
  return contrastRatio(h, '#000000') >= contrastRatio(h, '#ffffff') ? '#000000' : '#ffffff';
}

/** A stored branding row (text columns may be null). */
export interface BrandingRow {
  display_name: string | null;
  brand_color: string | null;
  support_email: string | null;
  support_url: string | null;
}

export interface PublicBranding {
  displayName: string | null;
  brandColor: string;
  textColor: '#000000' | '#ffffff';
  supportEmail: string | null;
  supportUrl: string | null;
}

/**
 * The safe, client-facing branding projection: the org's colour (or the neutral
 * default) with a legible foreground, plus the display name and support
 * contacts. Never exposes ids or internal columns.
 */
export function publicBranding(row: BrandingRow | null | undefined): PublicBranding {
  const brandColor = normalizeHexColor(row?.brand_color) ?? DEFAULT_BRAND_COLOR;
  return {
    displayName: row?.display_name ?? null,
    brandColor,
    textColor: readableTextColor(brandColor),
    supportEmail: row?.support_email ?? null,
    supportUrl: row?.support_url ?? null,
  };
}
