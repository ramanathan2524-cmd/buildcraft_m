'use client';

import { useOrg } from './OrgProvider';

export default function OverviewPage() {
  const { activeOrg, orgs, loading, error } = useOrg();

  if (loading) return <p className="bc-muted">Loading…</p>;
  if (error) return <p className="bc-error">{error}</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Overview</h1>
      {activeOrg ? (
        <div className="bc-card" style={{ maxWidth: 520 }}>
          <div className="bc-muted" style={{ fontSize: 13 }}>Active organization</div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{activeOrg.name}</div>
          <div style={{ marginTop: 8 }}>
            <span className="bc-chip">{activeOrg.primary_role}</span>
          </div>
          <p className="bc-muted" style={{ marginBottom: 0 }}>
            You belong to {orgs.length} organization{orgs.length === 1 ? '' : 's'}. Use the switcher
            in the header to change the active tenant.
          </p>
        </div>
      ) : (
        <div className="bc-card">
          <p style={{ margin: 0 }}>
            You are signed in but have no active organization. Ask an owner for an invitation.
          </p>
        </div>
      )}
    </section>
  );
}
