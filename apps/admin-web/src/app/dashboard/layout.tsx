'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { OrgProvider, useOrg } from './OrgProvider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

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
    { href: '/dashboard/approvals', label: 'Approvals' },
    { href: '/dashboard/projects', label: 'Projects' },
    { href: '/dashboard/tasks', label: 'Tasks' },
    { href: '/dashboard/issues', label: 'Issues' },
    { href: '/dashboard/inspections', label: 'Inspections' },
    { href: '/dashboard/reports', label: 'Daily reports' },
    { href: '/dashboard/safety', label: 'Safety' },
    { href: '/dashboard/media', label: 'Media' },
    { href: '/dashboard/attendance', label: 'Attendance' },
    { href: '/dashboard/team', label: 'Team' },
  ];
  return (
    <header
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
      <nav style={{ display: 'flex', gap: 16 }}>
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
          </Link>
        ))}
      </nav>
      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 12 }}>
        <OrgSwitcher />
        <button className="bc-btn" style={{ background: 'rgba(255,255,255,0.15)' }} onClick={signOut}>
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
