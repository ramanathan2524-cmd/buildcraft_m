'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import { getBranding, updateBranding, type Branding } from '@/lib/api';

export default function BrandingPage() {
  const { activeOrg } = useOrg();
  const [branding, setBranding] = useState<Branding | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  // form fields
  const [displayName, setDisplayName] = useState('');
  const [brandColor, setBrandColor] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportUrl, setSupportUrl] = useState('');

  const hydrate = useCallback((b: Branding) => {
    setBranding(b);
    setDisplayName(b.displayName ?? '');
    setBrandColor(b.brandColor ?? '');
    setSupportEmail(b.supportEmail ?? '');
    setSupportUrl(b.supportUrl ?? '');
  }, []);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try { hydrate(await getBranding(activeOrg.id)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load branding'); }
  }, [activeOrg, hydrate]);

  useEffect(() => { void load(); }, [load]);

  async function save() {
    if (!activeOrg) return;
    setBusy(true);
    try {
      hydrate(await updateBranding(activeOrg.id, {
        displayName: displayName.trim(),
        brandColor: brandColor.trim(),
        supportEmail: supportEmail.trim(),
        supportUrl: supportUrl.trim(),
      }));
      setSaved(true); setError(null);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to save branding'); }
    finally { setBusy(false); }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const effectiveColor = branding?.effectiveColor ?? '#1f5fa8';
  const textColor = branding?.textColor ?? '#ffffff';

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Branding</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>
        Customise the login-free client pages (handover sign-off and QR asset status) with your firm&apos;s name, colour and support contacts.
      </p>
      {error && <p className="bc-error">{error}</p>}

      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div className="bc-card" style={{ flex: '1 1 320px', display: 'grid', gap: 10 }}>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Display name</span>
            <input className="bc-input" placeholder="e.g. Acme Constructions" value={displayName} disabled={busy}
              onChange={(e) => setDisplayName(e.target.value)} />
          </label>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Brand colour</span>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(brandColor) ? brandColor : effectiveColor} disabled={busy}
                onChange={(e) => setBrandColor(e.target.value)} style={{ width: 44, height: 32, padding: 0, border: 'none', background: 'none' }} />
              <input className="bc-input" placeholder="#1f5fa8 (blank = default)" value={brandColor} disabled={busy}
                onChange={(e) => setBrandColor(e.target.value)} style={{ width: 160 }} />
            </div>
          </label>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Support email</span>
            <input className="bc-input" placeholder="help@yourfirm.com" value={supportEmail} disabled={busy}
              onChange={(e) => setSupportEmail(e.target.value)} />
          </label>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>Support URL</span>
            <input className="bc-input" placeholder="https://yourfirm.com/support" value={supportUrl} disabled={busy}
              onChange={(e) => setSupportUrl(e.target.value)} />
          </label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button className="bc-btn" disabled={busy} onClick={() => void save()}>Save branding</button>
            {saved && <span style={{ color: '#1f7a4d', fontSize: 13 }}>Saved ✓</span>}
          </div>
        </div>

        {/* Live preview of the client-facing header */}
        <div className="bc-card" style={{ flex: '1 1 280px' }}>
          <div style={{ fontWeight: 700, marginBottom: 8, fontSize: 13 }}>Client page preview</div>
          <div style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid rgba(0,0,0,0.1)' }}>
            <div style={{ background: effectiveColor, color: textColor, padding: '14px 16px', fontWeight: 700 }}>
              {displayName.trim() || 'Your firm'}
            </div>
            <div style={{ padding: '12px 16px', fontSize: 13 }}>
              <div style={{ fontWeight: 600 }}>Handover HO-012 · issued</div>
              <p className="bc-muted" style={{ margin: '6px 0' }}>This is how the colour and name appear to a client opening a share link.</p>
              {(supportEmail.trim() || supportUrl.trim()) && (
                <p className="bc-muted" style={{ margin: 0, fontSize: 12 }}>
                  Support: {supportEmail.trim() || supportUrl.trim()}
                </p>
              )}
            </div>
          </div>
          <p className="bc-muted" style={{ fontSize: 12, marginBottom: 0 }}>
            Foreground text is chosen automatically for contrast ({textColor === '#000000' ? 'dark' : 'light'}).
          </p>
        </div>
      </div>
    </section>
  );
}
