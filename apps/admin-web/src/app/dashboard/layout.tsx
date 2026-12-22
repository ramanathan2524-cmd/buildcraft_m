'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { OrgProvider, useOrg } from './OrgProvider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getUnreadCount } from '@/lib/api';

function NotifBadge() {
  const { activeOrg } = useOrg();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!activeOrg) return;
    let on = true;
    getUnreadCount(activeOrg.id).then((c) => on && setCount(c)).catch(() => undefined);
    return () => { on = false; };
  }, [activeOrg]);
  if (count <= 0) return null;
  return (
    <span style={{ marginLeft: 6, background: 'var(--bc-accent)', color: 'var(--bc-text)', borderRadius: 999, padding: '0 7px', fontSize: 11, fontWeight: 800 }}>
      {count}
    </span>
  );
}

function OrgSwitcher() {
  const { orgs, activeOrg, setActiveOrgId, loading } = useOrg();
  if (loading) return <span className="bc-muted">Loading…</span>;
  if (orgs.length === 0) return <span className="bc-muted">No organizations</span>;
  return (
    <select
      className="bc-input"
      style={{ width: 'auto', minWidth: 200 }}
      value={activeOrg?.id ?? ''}
      onChange={(e) => setActiveOrgId(e.target.value)}
      aria-label="Active organization"
    >
      {orgs.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

function Header() {
  const router = useRouter();
  const pathname = usePathname();
  async function signOut() {
    await getSupabaseBrowserClient().auth.signOut();
    router.replace('/login');
    router.refresh();
  }
  const nav = [
    { href: '/dashboard', label: 'Overview' },
    { href: '/dashboard/portfolio', label: 'Portfolio' },
    { href: '/dashboard/approvals', label: 'Approvals' },
    { href: '/dashboard/chat', label: 'Chat' },
    { href: '/dashboard/land', label: 'Land map' },
    { href: '/dashboard/projects', label: 'Projects' },
    { href: '/dashboard/tasks', label: 'Tasks' },
    { href: '/dashboard/issues', label: 'Issues' },
    { href: '/dashboard/inspections', label: 'Inspections' },
    { href: '/dashboard/drawings', label: 'Drawings' },
    { href: '/dashboard/transmittals', label: 'Transmittals' },
    { href: '/dashboard/rfis', label: 'RFIs' },
    { href: '/dashboard/submittals', label: 'Submittals' },
    { href: '/dashboard/ncrs', label: 'NCRs' },
    { href: '/dashboard/procurement', label: 'Procurement' },
    { href: '/dashboard/rfqs', label: 'RFQs' },
    { href: '/dashboard/inventory', label: 'Inventory' },
    { href: '/dashboard/estimates', label: 'Estimates' },
    { href: '/dashboard/planning', label: 'Planning' },
    { href: '/dashboard/financials', label: 'Financials' },
    { href: '/dashboard/finance', label: 'Finance' },
    { href: '/dashboard/billing', label: 'Billing' },
    { href: '/dashboard/reconciliation', label: 'Reconciliation' },
    { href: '/dashboard/contracts', label: 'Contracts' },
    { href: '/dashboard/ra-bills', label: 'RA bills' },
    { href: '/dashboard/receipts', label: 'Receipts' },
    { href: '/dashboard/contractor-bills', label: 'Contractor bills' },
    { href: '/dashboard/reports', label: 'Daily reports' },
    { href: '/dashboard/safety', label: 'Safety' },
    { href: '/dashboard/media', label: 'Media' },
    { href: '/dashboard/attendance', label: 'Attendance' },
    { href: '/dashboard/notifications', label: 'Notifications' },
    { href: '/dashboard/assets', label: 'Assets' },
    { href: '/dashboard/equipment', label: 'Equipment' },
    { href: '/dashboard/maintenance', label: 'Maintenance' },
    { href: '/dashboard/handover', label: 'Handover' },
    { href: '/dashboard/meetings', label: 'Meetings' },
    { href: '/dashboard/team', label: 'Team' },
    { href: '/dashboard/roles', label: 'Roles' },
    { href: '/dashboard/jobs', label: 'Jobs' },
    { href: '/dashboard/webhooks', label: 'Webhooks' },
    { href: '/dashboard/support', label: 'Support' },
    { href: '/dashboard/leads', label: 'Leads (CRM)' },
    { href: '/dashboard/proposals', label: 'Proposals' },
    { href: '/dashboard/api-keys', label: 'API keys' },
    { href: '/dashboard/forms', label: 'Custom forms' },
    { href: '/dashboard/payroll', label: 'Payroll' },
    { href: '/dashboard/leave', label: 'Leave' },
    { href: '/dashboard/branding', label: 'Branding' },
    { href: '/dashboard/subscription', label: 'Subscription' },
    { href: '/dashboard/audit', label: 'Audit log' },
  ];
  return (
    <header
      className="bc-header"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 24,
        padding: '14px 24px',
        background: 'var(--bc-primary)',
        color: '#fff',
      }}
    >
      <div style={{ fontWeight: 800 }}>BuildCraft</div>
      <nav style={{ display: 'flex', gap: 16, overflowX: 'auto', minWidth: 0, whiteSpace: 'nowrap', scrollbarWidth: 'thin' }}>
        {nav.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            style={{
              color: pathname === n.href ? 'var(--bc-accent)' : 'rgba(255,255,255,0.85)',
              fontWeight: 600,
            }}
          >
            {n.label}
            {n.href === '/dashboard/notifications' && <NotifBadge />}
          </Link>
        ))}
      </nav>
      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 12 }}>
        <OrgSwitcher />
        <button className="bc-btn" style={{ background: 'rgba(255,255,255,0.15)', whiteSpace: 'nowrap' }} onClick={signOut}>
          Sign out
        </button>
      </div>
    </header>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <OrgProvider>
      <Header />
      <main style={{ maxWidth: 1100, margin: '0 auto', padding: 24 }}>{children}</main>
    </OrgProvider>
  );
}
