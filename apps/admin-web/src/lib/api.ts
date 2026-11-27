'use client';

import { API_BASE_URL } from '@/lib/env';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export interface Org {
  id: string;
  name: string;
  slug: string;
  primary_role: string;
}
export interface Project {
  id: string;
  name: string;
  type: string;
  status: string;
  address: string | null;
  created_at: string;
}

/** Calls the BuildCraft API with the current access token and active org. */
async function apiFetch<T>(path: string, orgId?: string, init?: RequestInit): Promise<T> {
  const supabase = getSupabaseBrowserClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const headers: Record<string, string> = {
    authorization: `Bearer ${session.access_token}`,
    ...(init?.headers as Record<string, string>),
  };
  if (orgId) headers['x-org-id'] = orgId;
  if (init?.body) headers['content-type'] = 'application/json';

  const res = await fetch(`${API_BASE_URL}/api/v1${path}`, { ...init, headers });
  if (!res.ok) {
    const problem = await res.json().catch(() => ({}));
    throw new Error((problem as { detail?: string }).detail || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export async function listOrganizations(): Promise<Org[]> {
  return (await apiFetch<{ data: Org[] }>('/organizations')).data;
}

export async function listProjects(orgId: string): Promise<Project[]> {
  return (await apiFetch<{ data: Project[] }>('/projects', orgId)).data;
}

export async function createProject(
  orgId: string,
  input: { name: string; type?: string; address?: string },
): Promise<Project> {
  return (
    await apiFetch<{ data: Project }>('/projects', orgId, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  ).data;
}
