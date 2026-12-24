import { useEffect, useState } from 'react';
import { listProjects, type Project } from '@/lib/api';

export const problem = (e: unknown, fallback = 'Something went wrong. Try again.') => (e instanceof Error ? e.message : fallback);
export const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
/** A typed amount as a number, or null when empty. Commas are fine. */
export const numberOf = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(/[,₹\s]/g, '')));

/** The project list and the chosen project, starting from ?project= in the address. */
export function useProjects(orgId: string | undefined, onError: (m: string) => void) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [projectId, setProjectId] = useState('');
  useEffect(() => {
    if (!orgId) return;
    let live = true;
    const wanted = new URLSearchParams(window.location.search).get('project');
    listProjects(orgId).then((p) => {
      if (!live) return;
      setProjects(p);
      setProjectId(p.find((x) => x.id === wanted)?.id ?? p[0]?.id ?? '');
    }).catch((e) => live && onError(problem(e, 'Could not load projects')));
    return () => { live = false; };
  }, [orgId, onError]);
  return { projects, projectId, setProjectId };
}
