import type { PlanInput, PlanRules } from '../building/plan-rules.util';

export type PermitStage = 'before' | 'during' | 'finish';
export type PermitStatus = 'todo' | 'applied' | 'granted' | 'rejected' | 'not_needed';
export interface PermitTemplate {
  key: string;
  stage: PermitStage;
  title: string;
  authority: string;
  why: string;
  /** false: ask the authority whether this building needs it. */
  certain: boolean;
  documents: string[];
}

/** Warn this long before a permit runs out. An extension must be asked for before the end date (Rule 14). */
export const EXPIRY_NOTICE_DAYS = 90;
/** Rule 14(1): planning and building permits are valid for five years. */
export const PERMIT_YEARS = 5;
const DATED = ['planning', 'building'];

/**
 * Approvals a building in Tamil Nadu needs, in the order they are applied for.
 * Rule numbers are from the 2019 TNCDBR. Papers the rules do not name are only
 * the ones offices usually ask for, and items outside the rules are uncertain.
 */
export function permitList(plan: { input: PlanInput; rules: PlanRules } | null): PermitTemplate[] {
  const list: PermitTemplate[] = [];
  const add = (stage: PermitStage, key: string, title: string, authority: string, why: string, documents: string[], certain = true): void => {
    list.push({ key, stage, title, authority, why, certain, documents });
  };
  const input = plan?.input;
  const rules = plan?.rules;
  const highRise = rules?.category === 'high_rise';
  const authority = rules?.authority ?? 'Planning authority for the area';
  const selfCertified = rules?.selfCertification ?? false;
  const completion = rules?.checks.find((c) => c.key === 'completion')?.status;
  const papers = [
    'Proof of ownership (sale deed or gift deed)', 'Patta', 'Survey sketch (FMB)', 'Encumbrance certificate',
    'Site plan, key plan and floor plans', 'Site photos showing the road',
  ];
  const technical = ['Registered professional\'s undertaking (Form C)', 'Structural design signed by a structural engineer', 'Soil test report'];

  add('before', 'demolition', 'Permission to demolish an old building', 'Local body', 'Only if a building on the plot will be pulled down. Rule 12.', ['Demolition deed'], false);
  if (selfCertified) {
    add('before', 'building', 'Building plan approval by self-certification', 'State single window portal',
      'The design looks small enough for this route. Confirm on the portal. Valid for five years. Rule 14.', [...papers, 'Self-certification signed by the owner'], false);
  } else {
    add('before', 'planning', 'Planning permission', authority,
      'Needed before you build. Valid for five years, and can be extended once for three. Rules 6 and 14.', [...papers, ...(plan ? technical : technical.slice(0, 1))]);
    add('before', 'building', 'Building permit', 'Local body', 'Given after planning permission. Rule 14.', ['Planning permission letter', 'Approved plan']);
  }
  if (highRise) {
    add('before', 'fire', 'Fire service no objection certificate', 'Fire and Rescue Services', 'Needed for a high-rise building.',
      ['Fire safety layout', 'Vehicle access and turning plan']);
  } else if (rules && (rules.category === 'large' || rules.areas.shopsSqm > 0)) {
    add('before', 'fire', 'Fire service no objection certificate', 'Fire and Rescue Services', 'Often asked for with shops, offices and larger buildings.', ['Fire safety layout'], false);
  }
  if (input && input.heightM >= 30) {
    add('before', 'airport', 'Height clearance', 'Airports Authority of India', 'For buildings of 30 m or more within 20 km of an airport.', ['Site coordinates and ground level'], false);
  }
  if (rules && rules.areas.builtUpSqm >= 20000) {
    add('before', 'environment', 'Environmental clearance', 'State environment authority', 'For projects of 20,000 sq m or more.', ['Environmental report'], false);
  }
  if (input && (input.homes > 8 || input.plotAreaSqm > 500)) {
    add('before', 'rera', 'TNRERA registration', 'Tamil Nadu Real Estate Regulatory Authority',
      'If you will sell homes or shops: over 500 sq m of land or over 8 homes. Register before you advertise.', ['Approved plan', 'Title papers', 'Project bank account'], false);
  }
  add('before', 'labour', 'Construction workers\' welfare fund', 'Labour department, usually paid through the local body',
    'About 1% of the construction cost, often collected with the plan approval.', ['Cost estimate'], false);
  add('before', 'temporary-power', 'Temporary power for the site', 'TNPDCL', 'For construction use only. It must stop when the building is complete. Rule 20(11).', ['Building permit', 'Identity proof'], false);
  add('before', 'commencement', 'Notice that work is starting', authority, 'Give this before work starts. Rule 9(1)(f).', ['Form 2']);

  if (!rules || completion !== 'ok') {
    const sure = completion === 'include';
    const forms = ['Progress certificate (Form 3)', 'Progress certificate (Form 4)', 'Structural inspection report (Form 9)'];
    add('during', 'plinth', 'Plinth level check', authority,
      'Ask for permission to continue once the plinth is done. If there is no answer in 15 days, you may go on. Rule 20.', forms, sure);
    add('during', 'last-storey', 'Last storey check', authority, 'Send the progress certificate again at the last storey. Rules 9(2) and 20(3).', forms, sure);
  }
  if (highRise) {
    add('finish', 'fire-final', 'Fire safety completion certificate', 'Fire and Rescue Services', 'Needed for the completion certificate. Rule 20(7).', ['Fire system test report']);
  }
  if (input && input.lifts > 0) {
    add('finish', 'lift', 'Lift inspector\'s certificate', 'Lift inspectorate', 'Needed for the completion certificate. Rule 20(7).', ['Lift installer\'s completion report']);
  }
  if (!rules || completion !== 'ok') {
    add('finish', 'completion', 'Completion certificate', authority,
      completion === 'include' ? 'Needed before permanent power, water and sewer connections. Rule 20.' : 'Small homes may be exempt. Ask before you apply. Rule 20.',
      ['Completion report (Form 5)', 'Forms 6, 7 and 8', 'As-built drawings', 'Photos of parking and rainwater harvesting'], completion === 'include');
  }
  const service = ['Proof of ownership', 'Identity proof', ...(completion === 'ok' ? [] : ['Completion certificate, if this building needs one'])];
  add('finish', 'power', 'Permanent power connection', 'TNPDCL', 'Apply when the wiring is ready.', service);
  add('finish', 'water', 'Water and sewer connection', input?.city === 'chennai' ? 'Chennai Metrowater' : 'Local body',
    input && !input.hasSewer ? 'Water only. With no public sewer, the building treats its own sewage.' : 'Apply when the plumbing is ready.', service);
  add('finish', 'tax', 'Property tax assessment', 'Local body', 'Register the finished building for property tax.', ['Building permit', 'Proof of ownership']);
  return list;
}

export interface PermitDates {
  key: string | null; status: PermitStatus; due_on: string | null; granted_on: string | null; expires_on: string | null;
}
export type PermitAlert = 'overdue' | 'due_soon' | 'expired' | 'expiring' | null;

const days = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

/** What needs attention today. Once the building is complete its build permits no longer matter. */
export function permitAlert(p: PermitDates, today: string, complete = false): { alert: PermitAlert; days: number | null } {
  if (p.status === 'granted') {
    if (!p.expires_on || (complete && DATED.includes(p.key ?? ''))) return { alert: null, days: null };
    const left = days(today, p.expires_on);
    return left < 0 ? { alert: 'expired', days: left } : { alert: left <= EXPIRY_NOTICE_DAYS ? 'expiring' : null, days: left };
  }
  if (p.status === 'not_needed' || !p.due_on) return { alert: null, days: null };
  const left = days(today, p.due_on);
  return left < 0 ? { alert: 'overdue', days: left } : { alert: left <= 7 ? 'due_soon' : null, days: left };
}

/** Last valid day of a permit granted today, or null when the rules set no period. */
export function defaultExpiry(key: string | null, grantedOn: string): string | null {
  if (!DATED.includes(key ?? '')) return null;
  const [y, m, d] = grantedOn.split('-').map(Number);
  // The day before the fifth anniversary. Handles 29 February too.
  return new Date(Date.UTC(y + PERMIT_YEARS, m - 1, d - 1)).toISOString().slice(0, 10);
}
