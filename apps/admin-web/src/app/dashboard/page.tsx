'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useOrg } from './OrgProvider';
import { getPortfolioActionItems, type PortfolioActionItems } from '@/lib/api';

function Stat({ value, label, tone }: { value: number; label: string; tone?: string }) {
  return (
    <div>
      <div style={{ fontSize: 28, fontWeight: 800, color: value > 0 ? tone : undefined }}>{value}</div>
      <div className="bc-muted" style={{ fontSize: 12 }}>{label}</div>
    </div>
  );
}

const QUICK_LINKS: { href: string; label: string }[] = [
  { href: '/dashboard/portfolio', label: 'Portfolio' },
  { href: '/dashboard/rfis', label: 'RFIs' },
  { href: '/dashboard/submittals', label: 'Submittals' },
  { href: '/dashboard/ncrs', label: 'NCRs' },
  { href: '/dashboard/tasks', label: 'Tasks' },
  { href: '/dashboard/issues', label: 'Issues' },
  { href: '/dashboard/inspections', label: 'Inspections' },
  { href: '/dashboard/safety', label: 'Safety' },
  { href: '/dashboard/procurement', label: 'Procurement' },
  { href: '/dashboard/billing', label: 'Billing' },
];

export default function OverviewPage() {
  const { activeOrg, orgs, loading, error } = useOrg();
  const [actions, setActions] = useState<PortfolioActionItems | null>(null);
  const [actionsError, setActionsError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrg) { setActions(null); return; }
    let on = true;
    setActions(null);
    setActionsError(null);
    getPortfolioActionItems(activeOrg.id)
      .then((a) => on && setActions(a))
      .catch((e) => on && setActionsError(e instanceof Error ? e.message : 'Could not load action items'));
    return () => { on = false; };
  }, [activeOrg]);

  if (loading) return <p className="bc-muted">Loading…</p>;
  if (error) return <p className="bc-error">{error}</p>;

  if (!activeOrg) {
    return (
      <section>
        <h1 style={{ marginTop: 0 }}>Overview</h1>
        <div className="bc-card">
          <p style={{ margin: 0 }}>
            You are signed in but have no active organization. Ask an owner for an invitation.
          </p>
        </div>
      </section>
    );
  }

  const worst = actions?.byProject.filter((p) => p.overdue > 0 || p.dueSoon > 0).slice(0, 5) ?? [];

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Overview</h1>

      <div className="bc-card" style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div className="bc-muted" style={{ fontSize: 13 }}>Active organization</div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{activeOrg.name}</div>
          <div style={{ marginTop: 6 }}><span className="bc-chip">{activeOrg.primary_role}</span></div>
        </div>
        <div className="bc-muted" style={{ fontSize: 12, maxWidth: 260 }}>
          You belong to {orgs.length} organization{orgs.length === 1 ? '' : 's'}. Use the switcher in the header to change the active tenant.
        </div>
      </div>

      {/* Action command-center — reuses the portfolio action rollup. */}
      <div className="bc-card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
          <div style={{ fontWeight: 700 }}>Needs attention — across projects</div>
          <Link href="/dashboard/portfolio" style={{ fontSize: 13 }}>Open portfolio →</Link>
        </div>

        {actionsError ? (
          <p className="bc-muted" style={{ margin: 0, fontSize: 13 }}>{actionsError}</p>
        ) : !actions ? (
          <p className="bc-muted" style={{ margin: 0 }}>Loading action items…</p>
        ) : actions.totals.overdue === 0 && actions.totals.dueSoon === 0 ? (
          <p className="bc-muted" style={{ margin: 0 }}>Nothing overdue or due soon across RFIs, submittals and NCRs. 🎉</p>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap', marginBottom: 14 }}>
              <Stat value={actions.totals.overdue} label="Overdue" tone="#b23b3b" />
              <Stat value={actions.totals.dueSoon} label="Due soon" tone="#8a6d1f" />
              <div style={{ alignSelf: 'center', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className="bc-chip">RFIs {actions.totals.rfis.overdue}/{actions.totals.rfis.dueSoon}</span>
                <span className="bc-chip">Submittals {actions.totals.submittals.overdue}/{actions.totals.submittals.dueSoon}</span>
                <span className="bc-chip">NCRs {actions.totals.ncrs.overdue}/{actions.totals.ncrs.dueSoon}</span>
                <span className="bc-muted" style={{ fontSize: 11, alignSelf: 'center' }}>(overdue/due-soon)</span>
              </div>
            </div>

            {worst.length > 0 && (
              <div style={{ display: 'grid', gap: 4 }}>
                {worst.map((p) => (
                  <div key={p.projectId} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, borderBottom: '1px solid var(--bc-border)', paddingBottom: 3 }}>
                    <span>{p.projectName}</span>
                    <span style={{ display: 'flex', gap: 8 }}>
                      {p.overdue > 0 && <span style={{ color: '#b23b3b', fontWeight: 700 }}>{p.overdue} overdue</span>}
                      {p.dueSoon > 0 && <span style={{ color: '#8a6d1f' }}>{p.dueSoon} due soon</span>}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <div className="bc-card">
        <div style={{ fontWeight: 700, marginBottom: 10 }}>Jump to</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {QUICK_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="bc-chip" style={{ textDecoration: 'none' }}>
              {l.label}
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
