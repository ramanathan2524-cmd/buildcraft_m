'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { listOrganizations, type Org } from '@/lib/api';

interface OrgState {
  orgs: Org[];
  activeOrg: Org | null;
  setActiveOrgId: (id: string) => void;
  loading: boolean;
  error: string | null;
}

const OrgContext = createContext<OrgState | null>(null);
const STORAGE_KEY = 'bc.activeOrgId';

export function OrgProvider({ children }: { children: React.ReactNode }) {
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await listOrganizations();
        if (cancelled) return;
        setOrgs(data);
        const stored = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
        const initial = data.find((o) => o.id === stored)?.id ?? data[0]?.id ?? null;
        setActiveId(initial);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load organizations');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function setActiveOrgId(id: string) {
    setActiveId(id);
    if (typeof window !== 'undefined') localStorage.setItem(STORAGE_KEY, id);
  }

  const activeOrg = orgs.find((o) => o.id === activeId) ?? null;

  return (
    <OrgContext.Provider value={{ orgs, activeOrg, setActiveOrgId, loading, error }}>
      {children}
    </OrgContext.Provider>
  );
}

export function useOrg(): OrgState {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error('useOrg must be used within OrgProvider');
  return ctx;
}
