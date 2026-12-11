'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import { getAttendanceAnalytics, listAttendance, type AttendanceAnalytics, type AttendanceRecord } from '@/lib/api';

function GeofenceBadge({ within }: { within: boolean | null }) {
  if (within === null) return <span className="bc-muted" style={{ fontSize: 12 }}>no GPS</span>;
  return (
    <span
      className="bc-chip"
      style={within ? undefined : { background: 'rgba(192,57,43,0.12)', color: 'var(--bc-danger)' }}
    >
      {within ? 'in geofence' : 'outside geofence'}
    </span>
  );
}

export default function AttendancePage() {
  const { activeOrg } = useOrg();
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [stats, setStats] = useState<AttendanceAnalytics | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const [recs, an] = await Promise.all([
        listAttendance(activeOrg.id),
        getAttendanceAnalytics(activeOrg.id, 14).catch(() => null),
      ]);
      setRecords(recs);
      setStats(an);
    } catch (err) {
      // Requires attendance:administer — a 403 is surfaced here.
      setError(err instanceof Error ? err.message : 'Failed to load attendance');
    } finally {
      setLoading(false);
    }
  }, [activeOrg]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Attendance — {activeOrg.name}</h1>
      {error && <p className="bc-error">{error}</p>}

      {stats && stats.totalShifts > 0 && (() => {
        const maxHours = Math.max(1, ...stats.byDay.map((d) => d.hours));
        return (
          <div className="bc-card" style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Labour — last {stats.windowDays} days</div>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start', marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 24, fontWeight: 800 }}>{stats.totalHours.toLocaleString(undefined, { maximumFractionDigits: 1 })}</div>
                <div className="bc-muted" style={{ fontSize: 12 }}>Labour hours</div>
                <div className="bc-muted" style={{ fontSize: 11 }}>{stats.completedShifts} completed shifts</div>
              </div>
              <div>
                <div style={{ fontSize: 24, fontWeight: 800 }}>{stats.uniqueWorkers}</div>
                <div className="bc-muted" style={{ fontSize: 12 }}>Workers</div>
                <div className="bc-muted" style={{ fontSize: 11 }}>{stats.totalShifts} shifts total</div>
              </div>
              <div>
                <div style={{ fontSize: 24, fontWeight: 800 }}>{stats.avgShiftHours == null ? '—' : stats.avgShiftHours}</div>
                <div className="bc-muted" style={{ fontSize: 12 }}>Avg shift (h)</div>
                <div className="bc-muted" style={{ fontSize: 11 }}>{stats.openShifts} still open</div>
              </div>
              <div>
                <div style={{ fontSize: 24, fontWeight: 800, color: stats.gpsExceptions > 0 ? '#8a6d1f' : undefined }}>{stats.gpsExceptions}</div>
                <div className="bc-muted" style={{ fontSize: 12 }}>GPS exceptions</div>
                <div className="bc-muted" style={{ fontSize: 11 }}>flagged check-ins</div>
              </div>
            </div>
            {stats.byDay.length > 0 && (
              <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end', height: 70 }}>
                {stats.byDay.map((d) => (
                  <div key={d.date} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }} title={`${d.date}: ${d.hours}h · ${d.workers} worker(s)`}>
                    <div style={{ width: '100%', background: 'var(--bc-primary)', borderRadius: '3px 3px 0 0', height: `${Math.round((d.hours / maxHours) * 50)}px`, minHeight: d.hours > 0 ? 2 : 0 }} />
                    <div className="bc-muted" style={{ fontSize: 9 }}>{d.date.slice(5)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}
      {loading ? (
        <p className="bc-muted">Loading…</p>
      ) : records.length === 0 ? (
        <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No attendance records.</p></div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {records.map((r) => (
            <div key={r.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>
                  {new Date(r.check_in_at).toLocaleString()}
                  {r.check_out_at ? ` → ${new Date(r.check_out_at).toLocaleTimeString()}` : ''}
                </div>
                <div className="bc-muted" style={{ fontSize: 12 }}>user {r.user_id.slice(0, 8)}…</div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <GeofenceBadge within={r.within_geofence} />
                <span className="bc-chip">{r.status}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
