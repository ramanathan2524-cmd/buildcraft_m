'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type Notification,
} from '@/lib/api';

function describe(n: Notification): string {
  const rt = (n.payload.resourceType as string) ?? 'item';
  switch (n.type) {
    case 'chat.mention': {
      const who = (n.payload.senderName as string) ?? 'Someone';
      const where = n.payload.channelName ? ` in #${n.payload.channelName as string}` : ' in chat';
      const preview = (n.payload.preview as string) ?? '';
      return `${who} tagged you${where}${preview ? `: ${preview}` : ''}`;
    }
    case 'approval.requested': return `New approval needed for a ${rt}`;
    case 'approval.pending': return `An approval for a ${rt} awaits your step`;
    case 'approval.approved': return `Your ${rt} request was approved`;
    case 'approval.rejected': return `Your ${rt} request was rejected`;
    case 'approval.revision': return `Your ${rt} request needs revision`;
    case 'lead.followup_due': {
      const num = (n.payload.number as string) ?? 'a lead';
      const title = (n.payload.title as string) ?? '';
      return `Lead follow-up due: ${num}${title ? ` — ${title}` : ''}`;
    }
    case 'finance.budget_overrun': {
      const code = (n.payload.code as string) ?? 'a cost code';
      const project = (n.payload.projectName as string) ?? 'a project';
      const overBy = n.payload.overBy;
      return `Budget overrun: ${code} on ${project}${overBy != null ? ` — over by ${overBy}` : ''}`;
    }
    case 'rfi.response_overdue': {
      const num = (n.payload.number as string) ?? 'an RFI';
      const days = n.payload.daysOverdue;
      return `RFI response overdue: ${num}${days != null ? ` — ${days}d late` : ''}`;
    }
    case 'submittal.review_overdue': {
      const num = (n.payload.number as string) ?? 'a submittal';
      const title = (n.payload.title as string) ?? '';
      const days = n.payload.daysOverdue;
      return `Submittal review overdue: ${num}${title ? ` — ${title}` : ''}${days != null ? ` (${days}d late)` : ''}`;
    }
    case 'ncr.close_overdue': {
      const num = (n.payload.number as string) ?? 'an NCR';
      const title = (n.payload.title as string) ?? '';
      const days = n.payload.daysOverdue;
      return `NCR close-out overdue: ${num}${title ? ` — ${title}` : ''}${days != null ? ` (${days}d late)` : ''}`;
    }
    case 'permit.overdue': case 'permit.due_soon': case 'permit.expired': case 'permit.expiring': {
      const days = Number(n.payload.days ?? 0);
      const count = `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}`;
      const when = { overdue: `is ${count} past its target date`, due_soon: days ? `is due in ${count}` : 'is due today', expired: `ran out ${count} ago`, expiring: days ? `runs out in ${count}` : 'runs out today' }[n.type.slice(7)];
      return `${n.payload.title as string} ${when} (${n.payload.projectName as string})`;
    }
    default: return n.type;
  }
}

export default function NotificationsPage() {
  const { activeOrg } = useOrg();
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      setItems(await listNotifications(activeOrg.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, [activeOrg]);

  useEffect(() => {
    void load();
  }, [load]);

  async function read(id: string) {
    if (!activeOrg) return;
    await markNotificationRead(activeOrg.id, id);
    await load();
  }
  async function readAll() {
    if (!activeOrg) return;
    await markAllNotificationsRead(activeOrg.id);
    await load();
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ marginTop: 0 }}>Notifications</h1>
        <button className="bc-btn" onClick={readAll}>Mark all read</button>
      </div>
      {error && <p className="bc-error">{error}</p>}

      <div style={{ display: 'grid', gap: 10 }}>
        {loading ? (
          <p className="bc-muted">Loading…</p>
        ) : items.length === 0 ? (
          <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No notifications.</p></div>
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className="bc-card"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, borderLeft: n.read_at ? '3px solid transparent' : '3px solid var(--bc-secondary)' }}
            >
              <div>
                <div style={{ fontWeight: n.read_at ? 500 : 700 }}>{describe(n)}</div>
                <div className="bc-muted" style={{ fontSize: 12 }}>{new Date(n.created_at).toLocaleString()}</div>
              </div>
              {!n.read_at && <button className="bc-btn" style={{ background: 'var(--bc-primary)' }} onClick={() => read(n.id)}>Mark read</button>}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
