'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { OrgProvider, useOrg } from './OrgProvider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getUnreadCount, listChatChannels } from '@/lib/api';
import { isCurrent, visibleNav } from './nav';
import './nav.css';

const REFRESH_MS = 30_000;

/** Unread chat messages and notifications. Refreshes while the tab is visible and after moving between pages. */
function useUnread(pathname: string): Record<string, number> {
  const { activeOrg, permissions, permissionsLoading } = useOrg();
  const orgId = activeOrg?.id;
  const canChat = !permissionsLoading && (!permissions || permissions.includes('chat:read'));
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => { setCounts({}); }, [orgId]);
  useEffect(() => {
    if (!orgId) return;
    let on = true;
    const load = () => {
      if (document.hidden) return;
      const put = (href: string) => (n: number) => { if (on) setCounts((c) => ({ ...c, [href]: n })); };
      getUnreadCount(orgId).then(put('/dashboard/notifications')).catch(() => undefined);
      if (canChat) {
        listChatChannels(orgId).then((all) => all.reduce((n, c) => n + (c.unread ?? 0), 0))
          .then(put('/dashboard/chat')).catch(() => undefined);
      }
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    document.addEventListener('visibilitychange', load);
    return () => { on = false; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [orgId, canChat, pathname]);
  return counts;
}

function OrgSwitcher() {
  const { orgs, activeOrg, setActiveOrgId, loading } = useOrg();
  if (loading) return <span className="nav-quiet">Loading…</span>;
  if (orgs.length === 0) return <span className="nav-quiet">No organizations</span>;
  return (
    <select className="bc-input" value={activeOrg?.id ?? ''} onChange={(e) => setActiveOrgId(e.target.value)} aria-label="Active organization">
      {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { permissions, permissionsLoading } = useOrg();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false); // small screens only
  const menuButton = useRef<HTMLButtonElement>(null);
  const unread = useUnread(pathname);
  // While permissions load, show only what everyone may open, so links do not appear and then vanish.
  const groups = useMemo(
    () => visibleNav(permissionsLoading ? [] : permissions, search), [permissions, permissionsLoading, search]);
  const total = Object.values(unread).reduce((a, b) => a + b, 0);

  useEffect(() => { setOpen(false); setSearch(''); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); menuButton.current?.focus(); } };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [open]);

  async function signOut() {
    await getSupabaseBrowserClient().auth.signOut();
    router.replace('/login');
    router.refresh();
  }

  return (
    <div className="nav-shell">
      <div className="nav-topbar">
        <button ref={menuButton} className="nav-toggle" aria-expanded={open} aria-controls="main-nav" onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Menu'}{!open && total > 0 && <span className="nav-count">{total > 99 ? '99+' : total}</span>}
        </button>
        <strong>BuildCraft</strong>
      </div>
      <aside id="main-nav" className={`nav-side${open ? ' open' : ''}`}>
        <div className="nav-head">
          <strong className="nav-brand">BuildCraft</strong>
          <OrgSwitcher />
          <input className="bc-input" type="search" placeholder="Find a page" aria-label="Find a page" value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && search.trim() && groups[0]) router.push(groups[0].items[0].href); }} />
        </div>
        <nav aria-label="Main">
          {groups.length === 0 && <p className="nav-quiet">No page matches.</p>}
          {groups.map((g) => (
            <div key={g.title} className="nav-group">
              {g.title && <h2>{g.title}</h2>}
              {g.items.map((i) => (
                <Link key={i.href} href={i.href} aria-current={isCurrent(pathname, i.href) ? 'page' : undefined}>
                  {i.label}
                  {unread[i.href] > 0 && <span className="nav-count">{unread[i.href] > 99 ? '99+' : unread[i.href]}<span className="nav-sr"> unread</span></span>}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <button className="nav-signout" onClick={signOut}>Sign out</button>
      </aside>
      <main className={pathname === '/dashboard/land' ? 'nav-main wide' : 'nav-main'}>{children}</main>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <OrgProvider><Shell>{children}</Shell></OrgProvider>;
}
