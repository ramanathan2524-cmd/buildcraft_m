'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import { listAttendance, type AttendanceRecord } from '@/lib/api';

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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      setRecords(await listAttendance(activeOrg.id));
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
