/**
 * Pure helpers for submittal review tracking — the day-granular due/overdue state
 * of an open submittal and the actionable review worklist. No NestJS/DB so they
 * unit-test directly, mirroring the RFI response-tracking helpers.
 *
 * A submittal carries a `required_by` DATE: the date by which its review must be
 * complete. State is judged on calendar days against the server day, so a
 * submittal due today reads as due all day, not overdue the instant a time
 * passes — the same convention the RFI and lead follow-ups use.
 */

/** Days before `required_by` within which an open submittal counts as "due soon". */
export const SUBMITTAL_DUE_SOON_DAYS = 3;

export type SubmittalReviewState =
  | 'no_due_date' // open, no required_by set — nothing to track
  | 'on_track' // open, due further out than the due-soon window
  | 'due_soon' // open, due within the window (today included)
  | 'overdue' // open, past required_by
  | 'closed'; // closed (terminal for review tracking)

export interface SubmittalReviewInput {
  status: string;
  required_by: string | null;
}

export interface SubmittalReview {
  state: SubmittalReviewState;
  requiredBy: string | null;
  /** Whole days from today to `required_by`; negative = overdue. Null when untracked. */
  daysRemaining: number | null;
  /** Open & past due. */
  overdue: boolean;
}

/** Midnight-UTC epoch of a YYYY-MM-DD (or the date part of an ISO timestamp); NaN if unparseable. */
function dayEpoch(value: string | null | undefined): number {
  if (!value) return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Whole-day difference `a - b` (both YYYY-MM-DD / ISO), or null if either is unparseable. */
function dayDiff(a: string | null | undefined, b: string | null | undefined): number | null {
  const ea = dayEpoch(a);
  const eb = dayEpoch(b);
  if (!Number.isFinite(ea) || !Number.isFinite(eb)) return null;
  return Math.round((ea - eb) / 86_400_000);
}

/**
 * Classify a submittal's review state relative to `nowIso` (day-granular). Closed
 * is terminal. An open submittal with a `required_by` is overdue (past), due_soon
 * (within the window, today counts) or on_track; with no `required_by` it is
 * untracked.
 */
export function submittalReviewState(
  submittal: SubmittalReviewInput,
  nowIso: string,
  dueSoonDays: number = SUBMITTAL_DUE_SOON_DAYS,
): SubmittalReview {
  const requiredBy = submittal.required_by ?? null;
  if (submittal.status === 'closed') {
    return { state: 'closed', requiredBy, daysRemaining: null, overdue: false };
  }
  // Open.
  if (!requiredBy) return { state: 'no_due_date', requiredBy: null, daysRemaining: null, overdue: false };
  const daysRemaining = dayDiff(requiredBy, nowIso);
  if (daysRemaining === null) {
    return { state: 'no_due_date', requiredBy, daysRemaining: null, overdue: false };
  }
  const window = Math.max(0, dueSoonDays);
  const state: SubmittalReviewState = daysRemaining < 0 ? 'overdue' : daysRemaining <= window ? 'due_soon' : 'on_track';
  return { state, requiredBy, daysRemaining, overdue: daysRemaining < 0 };
}

// ── Review worklist ────────────────────────────────────────────────────────────

export interface SubmittalWorklistRow extends SubmittalReviewInput {
  id: string;
  number: string;
  title: string;
  project_id: string;
  submittal_type: string;
  ball_in_court: string | null;
}

export interface SubmittalWorklistItem {
  id: string;
  number: string;
  title: string;
  projectId: string;
  submittalType: string;
  ballInCourt: string | null;
  state: 'overdue' | 'due_soon';
  requiredBy: string;
  daysRemaining: number;
}

/**
 * The actionable submittal worklist: open submittals with a `required_by` that are
 * overdue or due soon, most-urgent-first (overdue before due-soon, then fewest
 * days remaining, then number). On-track and un-dated submittals are left off.
 * Pure — `now` and the window are passed in, so it unit-tests directly.
 */
export function buildSubmittalReviewWorklist(
  rows: SubmittalWorklistRow[],
  nowIso: string,
  dueSoonDays: number = SUBMITTAL_DUE_SOON_DAYS,
): SubmittalWorklistItem[] {
  const items: SubmittalWorklistItem[] = [];
  for (const r of rows) {
    const review = submittalReviewState(r, nowIso, dueSoonDays);
    if ((review.state === 'overdue' || review.state === 'due_soon') && review.requiredBy && review.daysRemaining !== null) {
      items.push({
        id: r.id,
        number: r.number,
        title: r.title,
        projectId: r.project_id,
        submittalType: r.submittal_type,
        ballInCourt: r.ball_in_court,
        state: review.state,
        requiredBy: review.requiredBy,
        daysRemaining: review.daysRemaining,
      });
    }
  }
  const rank = (s: 'overdue' | 'due_soon') => (s === 'overdue' ? 1 : 0);
  items.sort(
    (a, b) => rank(b.state) - rank(a.state) || a.daysRemaining - b.daysRemaining || a.number.localeCompare(b.number),
  );
  return items;
}
