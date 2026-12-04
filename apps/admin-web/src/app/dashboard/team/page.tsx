'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  createInvitation,
  listAssignableRoles,
  listInvitations,
  listMembers,
  memberAction,
  revokeInvitation,
  setMemberRole,
  type AssignableRole,
  type Invitation,
  type Member,
} from '@/lib/api';

const ROLES = [
  'OrganizationOwner',
  'ProjectManager',
  'Architect',
  'SiteEngineer',
  'Accountant',
  'Contractor',
  'Worker',
  'Client',
  'Vendor',
];

export default function TeamPage() {
  const { activeOrg } = useOrg();
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [assignable, setAssignable] = useState<AssignableRole[]>([]);
  const [email, setEmail] = useState('');
  const [roleKey, setRoleKey] = useState('SiteEngineer');
  const [error, setError] = useState<string | null>(null);
  const [lastToken, setLastToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      setInvites(await listInvitations(activeOrg.id));
      setMembers(await listMembers(activeOrg.id).catch(() => []));
      setAssignable(await listAssignableRoles(activeOrg.id).catch(() => []));
    } catch (err) {
      // A user without membership:administer gets a 403 here.
      setError(err instanceof Error ? err.message : 'Failed to load invitations');
    } finally {
      setLoading(false);
    }
  }, [activeOrg]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrg || !email.trim()) return;
    setError(null);
    setLastToken(null);
    try {
      const inv = await createInvitation(activeOrg.id, { email: email.trim(), roleKey });
      setLastToken(inv.token ?? null);
      setEmail('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create invitation');
    }
  }

  async function onRevoke(id: string) {
    if (!activeOrg) return;
    try {
      await revokeInvitation(activeOrg.id, id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke');
    }
  }

  async function onSetRole(userId: string, newRole: string) {
    if (!activeOrg) return;
    setError(null);
    try {
      await setMemberRole(activeOrg.id, userId, newRole);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change role');
    }
  }

  async function onMemberAction(userId: string, action: 'suspend' | 'reactivate' | 'revoke') {
    if (!activeOrg) return;
    if (action === 'revoke' && !window.confirm('Revoke this member’s access? They will be removed from the organization.')) return;
    setError(null);
    try {
      await memberAction(activeOrg.id, userId, action);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${action}`);
    }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Team &amp; invitations — {activeOrg.name}</h1>

      <form onSubmit={onInvite} className="bc-card" style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 240px' }}>
          <label className="bc-label" htmlFor="invemail">Invite by email</label>
          <input id="invemail" className="bc-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label className="bc-label" htmlFor="invrole">Role</label>
          <select id="invrole" className="bc-input" value={roleKey} onChange={(e) => setRoleKey(e.target.value)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>
        <button className="bc-btn" disabled={!email.trim()}>Send invite</button>
      </form>

      {lastToken && (
        <div className="bc-card" style={{ marginTop: 12, background: 'rgba(244,182,93,0.12)' }}>
          <div className="bc-label" style={{ marginBottom: 4 }}>Invitation token (share securely)</div>
          <code style={{ wordBreak: 'break-all' }}>{lastToken}</code>
          <p className="bc-muted" style={{ fontSize: 12, marginBottom: 0 }}>
            The invitee accepts this at <code>/onboarding</code> after signing in with the invited email.
          </p>
        </div>
      )}

      {error && <p className="bc-error" style={{ marginTop: 16 }}>{error}</p>}

      <div style={{ marginTop: 20, display: 'grid', gap: 12 }}>
        {loading ? (
          <p className="bc-muted">Loading…</p>
        ) : invites.length === 0 ? (
          <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No invitations yet.</p></div>
        ) : (
          invites.map((inv) => (
            <div key={inv.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 700 }}>{inv.email}</div>
                <div className="bc-muted" style={{ fontSize: 13 }}>{inv.role_key}</div>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <span className="bc-chip">{inv.status}</span>
                {inv.status === 'pending' && (
                  <button
                    className="bc-btn"
                    style={{ background: 'var(--bc-danger)' }}
                    onClick={() => onRevoke(inv.id)}
                  >
                    Revoke
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <h2 style={{ fontSize: 18, marginTop: 28 }}>Members</h2>
      <p className="bc-muted" style={{ fontSize: 13, marginTop: 0 }}>
        Change a member’s role or suspend/revoke their access. You cannot modify your own membership, and the last organization owner cannot be removed.
      </p>
      <div style={{ display: 'grid', gap: 10 }}>
        {members.length === 0 ? (
          <div className="bc-card"><p className="bc-muted" style={{ margin: 0 }}>No members visible (needs membership:administer).</p></div>
        ) : (
          members.map((m) => (
            <div key={m.user_id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', opacity: m.status === 'revoked' ? 0.6 : 1 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>{m.display_name || m.email || m.user_id}</div>
                <div className="bc-muted" style={{ fontSize: 13 }}>{m.email} · {m.roles.join(', ') || m.primary_role}</div>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexShrink: 0 }}>
                <span className="bc-chip">{m.status}</span>
                <select
                  className="bc-input"
                  value={m.roles[0] ?? m.primary_role}
                  disabled={m.status === 'revoked'}
                  onChange={(e) => onSetRole(m.user_id, e.target.value)}
                  aria-label={`Role for ${m.email ?? m.user_id}`}
                >
                  {assignable.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
                </select>
                {m.status === 'active' && <button className="bc-btn" onClick={() => onMemberAction(m.user_id, 'suspend')}>Suspend</button>}
                {m.status === 'suspended' && <button className="bc-btn" onClick={() => onMemberAction(m.user_id, 'reactivate')}>Reactivate</button>}
                {m.status !== 'revoked' && <button className="bc-btn" style={{ background: 'var(--bc-danger)' }} onClick={() => onMemberAction(m.user_id, 'revoke')}>Revoke</button>}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
