/**
 * Pure helpers for support tickets — the status state machine, the
 * resolve-needs-resolution rule, the internal-comment visibility split and the
 * first-response bookkeeping. Kept free of db so they unit-test directly.
 */

export const TICKET_TRANSITIONS: Record<string, string[]> = {
  open: ['in_progress', 'closed'],
  in_progress: ['waiting', 'resolved', 'open'],
  waiting: ['in_progress', 'resolved'],
  resolved: ['closed', 'in_progress'], // reopen → in_progress
  closed: ['in_progress'], // reopen
};

/** null if `from → to` is allowed (or a no-op), else a human-readable reason. */
export function transitionError(from: string, to: string): string | null {
  if (from === to) return null;
  const allowed = TICKET_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) return `Invalid status transition: ${from} → ${to}`;
  return null;
}

/** Only resolving demands a resolution note; closing/cancelling does not. */
export function requiresResolution(to: string): boolean {
  return to === 'resolved';
}

/** Internal notes are visible only to agents (ticket:manage holders). */
export function visibleComments<T extends { internal: boolean }>(comments: T[], canSeeInternal: boolean): T[] {
  return canSeeInternal ? comments : comments.filter((c) => !c.internal);
}

/**
 * The first response is the first comment from someone other than the
 * requester, recorded once for SLA reporting.
 */
export function shouldStampFirstResponse(
  authorId: string,
  requesterId: string | null,
  firstResponseAt: string | null,
): boolean {
  return firstResponseAt === null && authorId !== requesterId;
}
