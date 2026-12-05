/**
 * Pure helpers for proposals — decimal-safe line/total maths and the status
 * state machine. Kept free of db so they unit-test directly.
 */

import { createHash } from 'node:crypto';
import { publicBranding, type BrandingRow, type PublicBranding } from '../branding/branding.util';

export function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e4) / 1e4;
}

export interface LineInput {
  quantity: number;
  rate: number;
}

export interface Totals {
  subtotal: number;
  taxAmount: number;
  total: number;
}

/** amount = qty × rate per line (round4); subtotal = Σ amounts; tax = subtotal × pct%. */
export function computeTotals(items: LineInput[], taxPercent: number): Totals {
  const subtotal = round4(items.reduce((s, i) => s + round4(i.quantity * i.rate), 0));
  const taxAmount = round4((subtotal * taxPercent) / 100);
  return { subtotal, taxAmount, total: round4(subtotal + taxAmount) };
}

/** Items may be edited only while the proposal is a draft. */
export function isDraft(status: string): boolean {
  return status === 'draft';
}

const DECISIONS: Record<string, string> = {
  accept: 'accepted',
  reject: 'rejected',
  withdraw: 'withdrawn',
};

/** The status a decision moves a SENT proposal to, or null if not a decision. */
export function decisionTarget(decision: string): string | null {
  return DECISIONS[decision] ?? null;
}

/** A proposal can be revised back to draft from these states. */
export function canRevise(status: string): boolean {
  return status === 'sent' || status === 'rejected' || status === 'withdrawn';
}

/** True once a sent proposal's validity date has passed (computed, not stored). */
export function isExpired(status: string, validUntil: string | null, today: string): boolean {
  return status === 'sent' && validUntil !== null && validUntil < today;
}

/**
 * Whether a proposal may be converted to a project estimate: it must be
 * ACCEPTED (the client agreed) and not already converted. Returns a reason
 * string when it may not, else null.
 */
export function convertError(status: string, convertedEstimateId: string | null): string | null {
  if (status !== 'accepted') return 'Only an accepted proposal can be converted to an estimate';
  if (convertedEstimateId) return 'This proposal has already been converted to an estimate';
  return null;
}

// ── Client-facing proposal portal (0070) ────────────────────────────────────

/** SHA-256 hex of a raw share token — only the hash is ever stored. */
export const hashToken = (raw: string): string => createHash('sha256').update(raw).digest('hex');

/** Days a freshly minted client proposal link stays valid. */
export const PROPOSAL_SHARE_TTL_DAYS = 30;

/** Only a SENT proposal may be shared for a client decision (not a draft/decided one). */
export function canShareProposal(status: string): boolean {
  return status === 'sent';
}

/**
 * Whether a client may decide a proposal through the public link: it must be
 * SENT, not past its validity, and the decision must be accept or reject
 * (withdraw is a staff-only action). Returns a reason when it may not, else null.
 */
export function publicDecisionError(status: string, decision: string, expired: boolean): string | null {
  if (status !== 'sent') return 'This proposal is no longer open for a decision';
  if (expired) return 'This proposal has expired';
  if (decision !== 'accept' && decision !== 'reject') return 'Decision must be accept or reject';
  return null;
}

/** A proposal row as read for the public projection (internal columns may also be present). */
export interface ProposalShareRow {
  number: string;
  title: string;
  status: string;
  client_name: string | null;
  currency: string;
  tax_percent: number | string;
  subtotal: number | string;
  tax_amount: number | string;
  total: number | string;
  valid_until: string | null;
  notes: string | null;
  terms: string | null;
  decided_at: string | null;
  decision_note: string | null;
  client_decided_name: string | null;
  // internal columns that may be present but must never surface:
  [extra: string]: unknown;
}

export interface ProposalShareItemRow {
  description: string;
  unit: string;
  quantity: number | string;
  rate: number | string;
  amount: number | string;
}

export interface PublicProposalItem {
  description: string;
  unit: string;
  quantity: number;
  rate: number;
  amount: number;
}

export interface PublicProposalView {
  number: string;
  title: string;
  status: string;
  clientName: string | null;
  currency: string;
  taxPercent: number;
  subtotal: number;
  taxAmount: number;
  total: number;
  validUntil: string | null;
  notes: string | null;
  terms: string | null;
  isExpired: boolean;
  decidedAt: string | null;
  decidedByName: string | null;
  decisionNote: string | null;
  items: PublicProposalItem[];
  branding: PublicBranding;
}

const num = (v: number | string): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Whitelist projection for the client proposal page — copies only the fields
 * safe to show a session-less prospect (number, title, pricing, validity,
 * notes/terms, who decided online), never an id, org, lead, creator, token
 * hash, version or the staff decider, even if the query selects extras. Each
 * line's amount is re-derived (qty × rate), not trusted from the row.
 */
export function toPublicProposalView(
  p: ProposalShareRow,
  items: ProposalShareItemRow[],
  expired: boolean,
  branding?: BrandingRow | null,
): PublicProposalView {
  return {
    number: p.number,
    title: p.title,
    status: p.status,
    clientName: p.client_name,
    currency: p.currency,
    taxPercent: num(p.tax_percent),
    subtotal: num(p.subtotal),
    taxAmount: num(p.tax_amount),
    total: num(p.total),
    validUntil: p.valid_until,
    notes: p.notes,
    terms: p.terms,
    isExpired: expired,
    decidedAt: p.decided_at,
    decidedByName: p.client_decided_name,
    decisionNote: p.decision_note,
    items: items.map((i) => ({
      description: i.description,
      unit: i.unit,
      quantity: num(i.quantity),
      rate: num(i.rate),
      amount: round4(num(i.quantity) * num(i.rate)),
    })),
    branding: publicBranding(branding),
  };
}
