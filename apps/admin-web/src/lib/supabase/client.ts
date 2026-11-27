'use client';

import { createBrowserClient } from '@supabase/ssr';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/env';

let cached: ReturnType<typeof createBrowserClient> | null = null;

/** Memoized browser Supabase client (auth lives in cookies via @supabase/ssr). */
export function getSupabaseBrowserClient() {
  if (!cached) cached = createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return cached;
}
