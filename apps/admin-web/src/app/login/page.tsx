'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { SUPABASE_CONFIGURED } from '@/lib/env';
import { designTokens } from '@buildcraft/design-tokens';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      router.replace('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div className="bc-card" style={{ width: 380, maxWidth: '100%' }}>
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontWeight: 800, fontSize: 22, color: 'var(--bc-primary)' }}>
            {designTokens.brand.name}
          </div>
          <div className="bc-muted" style={{ fontSize: 14 }}>{designTokens.brand.tagline}</div>
        </div>

        {!SUPABASE_CONFIGURED && (
          <p className="bc-muted" style={{ fontSize: 13, marginTop: 0 }}>
            Supabase is not configured yet — set <code>NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to enable sign in.
          </p>
        )}

        <form onSubmit={onSubmit}>
          <label className="bc-label" htmlFor="email">Email</label>
          <input
            id="email"
            className="bc-input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
          <div style={{ height: 14 }} />
          <label className="bc-label" htmlFor="password">Password</label>
          <input
            id="password"
            className="bc-input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
          {error && <p className="bc-error" style={{ marginTop: 12 }}>{error}</p>}
          <button className="bc-btn" style={{ width: '100%', marginTop: 18 }} disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </main>
  );
}
