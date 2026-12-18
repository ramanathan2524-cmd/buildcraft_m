'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { acceptInvitation, createOrganization, getOnboarding, type OnboardingStatus } from '@/lib/api';

export default function OnboardingPage() {
  const router = useRouter();
  const [status, setStatus] = useState<OnboardingStatus | null>(null);
  const [token, setToken] = useState('');
  const [orgName, setOrgName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setStatus(await getOnboarding());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load onboarding');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function accept(t: string) {
    if (!t.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await acceptInvitation(t.trim());
      router.replace('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept invitation');
    } finally {
      setBusy(false);
    }
  }

  async function createOrg(name: string) {
    if (name.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await createOrganization({ name: name.trim() });
      router.replace('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create organization');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 560, margin: '0 auto', padding: 24 }}>
      <h1>Welcome to BuildCraft</h1>
      {status?.memberships && status.memberships.length > 0 && (
        <div className="bc-card" style={{ marginBottom: 16 }}>
          <p style={{ margin: 0 }}>
            You already belong to {status.memberships.length} organization
            {status.memberships.length === 1 ? '' : 's'}.{' '}
            <a href="/dashboard">Go to dashboard →</a>
          </p>
        </div>
      )}

      <p className="bc-muted">
        Signed in as <strong>{status?.email ?? '…'}</strong>. Accept an invitation to join an
        organization. You have no access to any organization&apos;s data until you do.
      </p>

      {status?.invitations && status.invitations.length > 0 ? (
        <div style={{ display: 'grid', gap: 12 }}>
          {status.invitations.map((inv) => (
            <div key={inv.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 700 }}>Invitation</div>
                <div className="bc-muted" style={{ fontSize: 13 }}>Role: {inv.role_key}</div>
              </div>
              <span className="bc-chip">pending</span>
            </div>
          ))}
          <p className="bc-muted" style={{ fontSize: 13 }}>
            Paste the invitation token you received to accept:
          </p>
        </div>
      ) : (
        <p className="bc-muted">No pending invitations found for your email.</p>
      )}

      <div className="bc-card" style={{ marginTop: 12 }}>
        <label className="bc-label" htmlFor="tok">Invitation token</label>
        <input id="tok" className="bc-input" value={token} onChange={(e) => setToken(e.target.value)} />
        <button className="bc-btn" style={{ marginTop: 12 }} disabled={busy || !token.trim()} onClick={() => accept(token)}>
          {busy ? 'Accepting…' : 'Accept invitation'}
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '20px 0 8px' }}>
        <hr style={{ flex: 1, border: 0, borderTop: '1px solid rgba(0,0,0,0.1)' }} />
        <span className="bc-muted" style={{ fontSize: 12 }}>OR</span>
        <hr style={{ flex: 1, border: 0, borderTop: '1px solid rgba(0,0,0,0.1)' }} />
      </div>

      <div className="bc-card">
        <div style={{ fontWeight: 700, marginBottom: 4 }}>Start a new organization</div>
        <p className="bc-muted" style={{ margin: '0 0 12px', fontSize: 13 }}>
          Create your own workspace. You become its owner, and it starts on the Free plan — upgrade
          any time from the Subscription page.
        </p>
        <label className="bc-label" htmlFor="orgname">Organization name</label>
        <input
          id="orgname"
          className="bc-input"
          value={orgName}
          placeholder="e.g. Summit Builders"
          onChange={(e) => setOrgName(e.target.value)}
        />
        <button
          className="bc-btn"
          style={{ marginTop: 12 }}
          disabled={busy || orgName.trim().length < 2}
          onClick={() => createOrg(orgName)}
        >
          {busy ? 'Creating…' : 'Create organization'}
        </button>
      </div>

      {error && <p className="bc-error" style={{ marginTop: 16 }}>{error}</p>}
    </main>
  );
}
