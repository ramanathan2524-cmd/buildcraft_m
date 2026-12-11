'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import { getPortfolioOverview, runPortfolioAlerts, type PortfolioOverview } from '@/lib/api';

function Tile({ label, value, tone }: { label: string; value: number; tone?: 'warn' | 'bad' | 'ok' }) {
  const color = tone === 'bad' ? '#b23b3b' : tone === 'warn' ? '#b57f00' : tone === 'ok' ? '#1f7a4d' : 'var(--bc-text)';
  return (
    <div className="bc-card" style={{ flex: '1 1 150px', minWidth: 140 }}>
      <div style={{ fontSize: 28, fontWeight: 800, color }}>{value}</div>
      <div className="bc-muted" style={{ fontSize: 12 }}>{label}</div>
    </div>
  );
}

function num(n: number, tone?: 'warn' | 'bad') {
  if (n === 0) return <span className="bc-muted">0</span>;
  const color = tone === 'bad' ? '#b23b3b' : tone === 'warn' ? '#b57f00' : undefined;
  return <strong style={{ color }}>{n}</strong>;
}

export default function PortfolioPage() {
  const { activeOrg } = useOrg();
  const [data, setData] = useState<PortfolioOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sweep, setSweep] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    try { setData(await getPortfolioOverview(activeOrg.id)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
    finally { setLoading(false); }
  }, [activeOrg]);

  useEffect(() => { void load(); }, [load]);

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const t = data?.totals;
  const sev = t?.defectsBySeverity;

  return (
    <section>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 16 }}>
        <div>
          <h1 style={{ marginTop: 0 }}>Portfolio</h1>
          <p className="bc-muted" style={{ marginTop: 0 }}>
            Operational health across all active projects.{data ? ` As of ${new Date(data.generatedAt).toLocaleString()}.` : ''}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="bc-btn" disabled={loading} style={{ background: 'var(--bc-secondary)' }} onClick={async () => {
            if (!activeOrg) return;
            setSweep(null); setError(null);
            try {
              const s = await runPortfolioAlerts(activeOrg.id);
              setSweep(`Alerts sweep: ${s.notificationsCreated} new notification(s) for ${s.subjects.warrantyExpiring} warranty, ${s.subjects.dlpExpiring} DLP, ${s.subjects.workOrdersOverdue} overdue work order(s), ${s.subjects.schedulesOverdue} overdue schedule(s), ${s.subjects.leadFollowUpsDue ?? 0} lead follow-up(s) due, ${s.subjects.budgetOverruns ?? 0} budget overrun(s), ${s.subjects.rfisOverdue ?? 0} overdue RFI(s), ${s.subjects.submittalsOverdue ?? 0} overdue submittal(s), ${s.subjects.ncrsOverdue ?? 0} overdue NCR(s).`);
            } catch (e) { setError(e instanceof Error ? e.message : 'Sweep failed'); }
          }}>Run alerts sweep</button>
          <button className="bc-btn" disabled={loading} onClick={() => load()}>Refresh</button>
        </div>
      </div>

      {error && <p className="bc-error">{error}</p>}
      {sweep && <p className="bc-chip" style={{ background: '#1f7a4d', color: '#fff' }}>{sweep}</p>}
      {!data ? <p className="bc-muted">{loading ? 'Loading…' : 'No data.'}</p> : (
        <>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
            <Tile label="Active projects" value={t!.projects} />
            <Tile label="Active assets" value={t!.assetsActive} />
            <Tile label="Warranty expiring ≤90d" value={t!.warrantyExpiring} tone={t!.warrantyExpiring ? 'warn' : undefined} />
            <Tile label="DLP expiring ≤90d" value={t!.dlpExpiring} tone={t!.dlpExpiring ? 'warn' : undefined} />
            <Tile label="Open asset defects" value={t!.openDefects} tone={t!.openDefects ? 'bad' : 'ok'} />
            <Tile label="Overdue PPM work orders" value={t!.overdueWorkOrders} tone={t!.overdueWorkOrders ? 'bad' : 'ok'} />
            <Tile label="Open NCRs" value={t!.openNcrs} tone={t!.openNcrs ? 'bad' : 'ok'} />
            <Tile label="Handover issued (awaiting client)" value={t!.handover.issued} tone={t!.handover.issued ? 'warn' : undefined} />
          </div>

          <div className="bc-card" style={{ marginBottom: 16 }}>
            <strong>Open defects by severity:</strong>{' '}
            <span className="bc-chip" style={{ background: '#b23b3b', color: '#fff' }}>critical {sev!.critical}</span>{' '}
            <span className="bc-chip" style={{ background: '#d9822b', color: '#fff' }}>high {sev!.high}</span>{' '}
            <span className="bc-chip">medium {sev!.medium}</span>{' '}
            <span className="bc-chip">low {sev!.low}</span>
          </div>

          <div className="bc-card" style={{ padding: 0, overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, whiteSpace: 'nowrap' }}>
              <thead>
                <tr style={{ textAlign: 'left', background: 'rgba(0,0,0,0.03)' }}>
                  <th style={{ padding: '8px 10px' }}>Project</th>
                  <th style={{ padding: '8px 10px' }}>Assets</th>
                  <th style={{ padding: '8px 10px' }} title="Warranty / DLP expiring within 90 days">Warr / DLP ≤90d</th>
                  <th style={{ padding: '8px 10px' }}>Open defects</th>
                  <th style={{ padding: '8px 10px' }}>PPM (active / overdue)</th>
                  <th style={{ padding: '8px 10px' }}>Overdue WOs</th>
                  <th style={{ padding: '8px 10px' }}>Open NCRs</th>
                  <th style={{ padding: '8px 10px' }}>Open issues</th>
                  <th style={{ padding: '8px 10px' }}>Handover</th>
                </tr>
              </thead>
              <tbody>
                {data.byProject.length === 0
                  ? <tr><td colSpan={9} className="bc-muted" style={{ padding: 10 }}>No active projects.</td></tr>
                  : data.byProject.map((p) => (
                    <tr key={p.projectId} style={{ borderTop: '1px solid rgba(0,0,0,0.06)' }}>
                      <td style={{ padding: '8px 10px' }}>{p.projectName}</td>
                      <td style={{ padding: '8px 10px' }}>{p.assetsActive}/{p.assets}</td>
                      <td style={{ padding: '8px 10px' }}>{num(p.warrantyExpiring, 'warn')} / {num(p.dlpExpiring, 'warn')}</td>
                      <td style={{ padding: '8px 10px' }}>{num(p.openDefects, 'bad')}</td>
                      <td style={{ padding: '8px 10px' }}>{p.schedulesActive} / {num(p.overdueSchedules, 'warn')}</td>
                      <td style={{ padding: '8px 10px' }}>{num(p.overdueWorkOrders, 'bad')}</td>
                      <td style={{ padding: '8px 10px' }}>{num(p.openNcrs, 'bad')}</td>
                      <td style={{ padding: '8px 10px' }}>{num(p.openIssues, 'warn')}</td>
                      <td style={{ padding: '8px 10px' }}>
                        <span className="bc-muted">d{p.handover.draft} · i{p.handover.issued} · a{p.handover.accepted} · r{p.handover.rejected}</span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
