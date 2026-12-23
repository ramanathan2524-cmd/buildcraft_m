import type { Permit, PermitStage, PermitStatus } from '@/lib/api';

export const STAGES: Record<PermitStage, string> = { before: 'Before work starts', during: 'While building', finish: 'When the building is finished' };
export const STATUS: Record<PermitStatus, string> = { todo: 'To do', applied: 'Applied', granted: 'Granted', rejected: 'Rejected', not_needed: 'Not needed' };

const span = (n: number) => { const d = Math.abs(n); return d > 60 ? `${Math.round(d / 30)} months` : `${d} day${d === 1 ? '' : 's'}`; };
export function alertText(p: Permit): string | null {
  const d = p.days ?? 0;
  switch (p.alert) {
    case 'overdue': return `${span(d)} late`;
    case 'due_soon': return d === 0 ? 'due today' : `due in ${span(d)}`;
    case 'expired': return `ran out ${span(d)} ago`;
    case 'expiring': return d === 0 ? 'runs out today' : `runs out in ${span(d)}`;
    default: return null;
  }
}
export const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
