'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import { actOnApproval, getApprovalInbox, type ApprovalInboxItem } from '@/lib/api';

export default function ApprovalsPage() {
  const { activeOrg } = useOrg();
  const [items, setItems] = useState<ApprovalInboxItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      setItems(await getApprovalInbox(activeOrg.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load approvals');
    } finally {
      setLoading(false);
    }
  }, [activeOrg]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(id: string, action: 'approve' | 'reject' | 'revise') {
    if (!activeOrg) return;
    let comment: string | undefined;
    if (action !== 'approve') {
      comment = window.prompt(`${action} — add a comment (optional):`) ?? undefined;
    }
    try {
      await actOnApproval(activeOrg.id, id, action, comment);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
      await load();
    }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Approvals inbox</h1>
      <p className="bc-muted">Requests awaiting your decision. You can&apos;t act on your own requests (maker-checker).</p>
      {error && <p className="bc-error">{error}</p>}

      <div style={{ display: 'grid', gap: 10 }}>
        {loading ? (
          <p className="bc-muted">Loading…</p>
        ) : items.length === 0 ? (
          <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>Nothing awaiting your approval.</p></div>
        ) : (
          items.map(({ request, currentStep }) => (
            <div key={request.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <div style={{ fontWeight: 700 }}>
                  {request.resource_type}
                  {request.amount ? ` · ₹${Number(request.amount).toLocaleString('en-IN')}` : ''}
                </div>
                <div className="bc-muted" style={{ fontSize: 12 }}>
                  workflow: {request.workflow_key} · step {currentStep.step_index + 1} ({currentStep.approver_ref})
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="bc-btn" onClick={() => act(request.id, 'approve')}>Approve</button>
                <button className="bc-btn" style={{ background: 'var(--bc-accent)', color: 'var(--bc-text)' }} onClick={() => act(request.id, 'revise')}>Revise</button>
                <button className="bc-btn" style={{ background: 'var(--bc-danger)' }} onClick={() => act(request.id, 'reject')}>Reject</button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
