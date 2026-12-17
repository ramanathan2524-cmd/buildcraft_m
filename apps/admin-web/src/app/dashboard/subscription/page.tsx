'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  cancelSubscription,
  changePlan,
  checkoutInvoice,
  closeAccount,
  type ClosureStatus,
  exportAccount,
  getAccountClosure,
  getSubscription,
  purgeAccount,
  reopenAccount,
  type SubscriptionInvoice,
  listSubscriptionInvoices,
  listPlans,
  listSubscriptionEvents,
  paySubscriptionInvoice,
  renewSubscription,
  resumeSubscription,
  setSubscriptionSeats,
  suspendSubscription,
  voidSubscriptionInvoice,
  type Plan,
  type SubscriptionEvent,
  type SubscriptionView,
} from '@/lib/api';

const money = (cents: number | null) =>
  cents === null ? 'Contact us' : cents === 0 ? 'Free' : `₹${(cents / 100).toLocaleString('en-IN')}/mo`;
const lim = (n: number | null) => (n === null ? 'Unlimited' : String(n));
const gb = (bytes: number) => {
  const mb = bytes / 1024 / 1024;
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(0)} MB`;
};

const STATUS_COLOR: Record<string, string> = {
  active: '#1f7a4d',
  trialing: '#1f5fa8',
  past_due: '#b4690e',
  suspended: '#b4690e',
  canceled: '#b42318',
};

export default function SubscriptionPage() {
  const { activeOrg } = useOrg();
  const [view, setView] = useState<SubscriptionView | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [events, setEvents] = useState<SubscriptionEvent[]>([]);
  const [invoices, setInvoices] = useState<SubscriptionInvoice[]>([]);
  const [closure, setClosure] = useState<ClosureStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [seats, setSeats] = useState('');

  const load = useCallback(async () => {
    if (!activeOrg) return;
    try {
      const [v, p, e, inv, cl] = await Promise.all([
        getSubscription(activeOrg.id),
        listPlans(activeOrg.id),
        listSubscriptionEvents(activeOrg.id),
        listSubscriptionInvoices(activeOrg.id),
        getAccountClosure(activeOrg.id),
      ]);
      setView(v);
      setPlans(p);
      setEvents(e);
      setInvoices(inv);
      setClosure(cl);
      setSeats(String(v.subscription.seats));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load subscription');
    }
  }, [activeOrg]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      await load();
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  }

  async function startCheckout(invoiceId: string) {
    if (!activeOrg) return;
    setBusy(true);
    try {
      const c = await checkoutInvoice(activeOrg.id, invoiceId);
      // In production the client secret is handed to the provider's SDK to
      // capture the card; the invoice is marked paid when the provider's signed
      // webhook arrives. Here we surface the intent so the flow is visible.
      setNotice(
        `Payment intent opened via ${c.provider} for ₹${(c.amountCents / 100).toLocaleString('en-IN')}.\n` +
          `Reference: ${c.providerRef}\nComplete the payment with the provider; the invoice settles on their webhook.`,
      );
      setError(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Checkout failed');
    } finally {
      setBusy(false);
    }
  }

  async function downloadExport() {
    if (!activeOrg) return;
    setBusy(true);
    try {
      const data = await exportAccount(activeOrg.id);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `buildcraft-account-${activeOrg.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setBusy(false);
    }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const ent = view?.entitlements;
  const sub = view?.subscription;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Subscription &amp; plan</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>
        Your plan, seat &amp; project entitlements, live usage and the billing lifecycle.
      </p>
      {error && <p className="bc-error">{error}</p>}
      {notice && (
        <p className="bc-card" style={{ borderLeft: '3px solid #1f5fa8', fontSize: 13, whiteSpace: 'pre-wrap' }}>
          {notice}
        </p>
      )}

      {view && ent && sub && (
        <>
          {/* Current plan + status + usage */}
          <div className="bc-card" style={{ display: 'grid', gap: 12, marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 20, fontWeight: 800 }}>{view.plan.name}</span>
              <span
                style={{
                  background: STATUS_COLOR[sub.status] ?? '#555',
                  color: '#fff',
                  borderRadius: 999,
                  padding: '2px 10px',
                  fontSize: 12,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                }}
              >
                {sub.status}
              </span>
              {!ent.active && <span className="bc-muted" style={{ fontSize: 13 }}>Service is not active</span>}
              {sub.suspensionReason && (
                <span className="bc-muted" style={{ fontSize: 13 }}>Reason: {sub.suspensionReason}</span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
              <Usage label="Seats" usage={ent.usage.seats} limit={ent.limits.seats} at={ent.atLimit.seats} />
              <Usage label="Projects" usage={ent.usage.projects} limit={ent.limits.projects} at={ent.atLimit.projects} />
              <div>
                <div className="bc-muted" style={{ fontSize: 12 }}>Storage</div>
                <div style={{ fontWeight: 700 }}>
                  {view.storage ? gb(view.storage.usedBytes) : '0 GB'}
                  {' / '}
                  {ent.limits.storageGb === null ? '∞' : `${ent.limits.storageGb} GB`}
                </div>
              </div>
            </div>
            {ent.features.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {ent.features.map((f) => (
                  <span key={f} className="bc-pill" style={{ background: 'rgba(31,95,168,0.1)', borderRadius: 6, padding: '2px 8px', fontSize: 12 }}>
                    {f}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Seat management */}
          <div className="bc-card" style={{ display: 'grid', gap: 10, marginBottom: 16 }}>
            <div style={{ fontWeight: 700 }}>Seats</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                className="bc-input"
                type="number"
                min={0}
                value={seats}
                disabled={busy}
                onChange={(e) => setSeats(e.target.value)}
                style={{ width: 120 }}
              />
              <button className="bc-btn" disabled={busy} onClick={() => void run(() => setSubscriptionSeats(activeOrg.id, Number(seats)))}>
                Update seats
              </button>
              <span className="bc-muted" style={{ fontSize: 12 }}>
                {ent.usage.seats} in use · limit {lim(ent.limits.seats)}
              </span>
            </div>
          </div>

          {/* Lifecycle actions */}
          <div className="bc-card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
            {sub.status !== 'suspended' && sub.status !== 'canceled' && (
              <button className="bc-btn" disabled={busy} onClick={() => void run(() => suspendSubscription(activeOrg.id, 'Manual suspension'))}>
                Suspend
              </button>
            )}
            {(sub.status === 'suspended' || sub.status === 'canceled' || sub.status === 'past_due') && (
              <button className="bc-btn" disabled={busy} onClick={() => void run(() => resumeSubscription(activeOrg.id))}>
                {sub.status === 'canceled' ? 'Resubscribe' : 'Resume'}
              </button>
            )}
            {sub.status !== 'canceled' && (
              <button className="bc-btn" disabled={busy} onClick={() => void run(() => cancelSubscription(activeOrg.id))} style={{ background: '#b42318' }}>
                Cancel
              </button>
            )}
            {sub.status !== 'canceled' && (
              <button className="bc-btn" disabled={busy} onClick={() => void run(() => renewSubscription(activeOrg.id))} title="Advance the billing period and issue an invoice">
                Renew period
              </button>
            )}
          </div>

          {/* Plan catalog */}
          <h2 style={{ fontSize: 16 }}>Plans</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 20 }}>
            {plans.map((p) => {
              const current = p.code === view.plan.code;
              return (
                <div key={p.code} className="bc-card" style={{ border: current ? '2px solid var(--bc-primary)' : undefined, display: 'grid', gap: 6 }}>
                  <div style={{ fontWeight: 800 }}>{p.name}</div>
                  <div style={{ fontSize: 18, fontWeight: 700 }}>{money(p.monthlyPriceCents)}</div>
                  <div className="bc-muted" style={{ fontSize: 12 }}>
                    {lim(p.maxSeats)} seats · {lim(p.maxProjects)} projects · {lim(p.storageGb)}{p.storageGb !== null ? ' GB' : ''}
                  </div>
                  <div style={{ fontSize: 12 }}>{p.features.length ? p.features.join(', ') : 'Core features'}</div>
                  <button
                    className="bc-btn"
                    disabled={busy || current}
                    onClick={() => void run(() => changePlan(activeOrg.id, p.code))}
                  >
                    {current ? 'Current plan' : 'Switch to this plan'}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Invoices */}
          {invoices.length > 0 && (
            <>
              <h2 style={{ fontSize: 16 }}>Invoices</h2>
              <div className="bc-card" style={{ marginBottom: 20 }}>
                <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ textAlign: 'left' }}>
                      <th>Invoice</th>
                      <th>Plan</th>
                      <th>Period</th>
                      <th style={{ textAlign: 'right' }}>Amount</th>
                      <th>Status</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((inv) => (
                      <tr key={inv.id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)' }}>
                        <td style={{ fontWeight: 600 }}>{inv.number}</td>
                        <td className="bc-muted">{inv.planCode}</td>
                        <td className="bc-muted">
                          {new Date(inv.periodStart).toLocaleDateString()} – {new Date(inv.periodEnd).toLocaleDateString()}
                        </td>
                        <td style={{ textAlign: 'right' }}>₹{(inv.amountCents / 100).toLocaleString('en-IN')}</td>
                        <td>
                          <span
                            style={{
                              color: inv.status === 'paid' ? '#1f7a4d' : inv.status === 'void' ? '#777' : '#b4690e',
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              fontSize: 12,
                            }}
                          >
                            {inv.status}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {inv.status === 'open' && (
                            <span style={{ display: 'inline-flex', gap: 6 }}>
                              {inv.amountCents > 0 && (
                                <button className="bc-btn" disabled={busy} onClick={() => void startCheckout(inv.id)}>
                                  Pay by card
                                </button>
                              )}
                              <button className="bc-btn" disabled={busy} onClick={() => void run(() => paySubscriptionInvoice(activeOrg.id, inv.id))}>
                                Mark paid
                              </button>
                              <button className="bc-btn" disabled={busy} onClick={() => void run(() => voidSubscriptionInvoice(activeOrg.id, inv.id))} style={{ background: '#777' }}>
                                Void
                              </button>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* Lifecycle audit */}
          {events.length > 0 && (
            <>
              <h2 style={{ fontSize: 16 }}>Recent activity</h2>
              <div className="bc-card">
                <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ textAlign: 'left' }}>
                      <th>Event</th>
                      <th>Change</th>
                      <th>When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((e, i) => (
                      <tr key={i} style={{ borderTop: '1px solid rgba(0,0,0,0.06)' }}>
                        <td style={{ fontWeight: 600 }}>{e.event}</td>
                        <td className="bc-muted">
                          {e.from_status && e.to_status && e.from_status !== e.to_status
                            ? `${e.from_status} → ${e.to_status}`
                            : '—'}
                        </td>
                        <td className="bc-muted">{new Date(e.created_at).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* Account data + offboarding */}
          <h2 style={{ fontSize: 16 }}>Account</h2>
          <div className="bc-card" style={{ display: 'grid', gap: 12, borderLeft: '3px solid #b4690e' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button className="bc-btn" disabled={busy} onClick={() => void downloadExport()}>
                Export account data (JSON)
              </button>
              <span className="bc-muted" style={{ fontSize: 12 }}>
                A portable snapshot of your org, subscription, invoices, members &amp; projects.
              </span>
            </div>
            <div style={{ borderTop: '1px solid rgba(0,0,0,0.08)', paddingTop: 10 }}>
              {closure && closure.status === 'pending' ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ color: '#b42318', fontWeight: 700 }}>
                    Account closure pending — scheduled purge{' '}
                    {closure.scheduledPurgeAt ? new Date(closure.scheduledPurgeAt).toLocaleDateString() : ''}
                  </div>
                  <p className="bc-muted" style={{ margin: 0, fontSize: 13 }}>
                    Your subscription is canceled. You can reopen the account until the purge date.
                  </p>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button className="bc-btn" disabled={busy} onClick={() => void run(() => reopenAccount(activeOrg.id))}>
                      Reopen account
                    </button>
                    {closure.scheduledPurgeAt && new Date(closure.scheduledPurgeAt).getTime() <= Date.now() && (
                      <button
                        className="bc-btn"
                        disabled={busy}
                        style={{ background: '#7a1212' }}
                        onClick={() => {
                          if (
                            confirm(
                              'Permanently delete this account and ALL its data now? This cannot be undone.',
                            )
                          ) {
                            void run(async () => {
                              await purgeAccount(activeOrg.id);
                              setNotice('Account purged. All data for this organization has been erased.');
                            });
                          }
                        }}
                      >
                        Purge now (irreversible)
                      </button>
                    )}
                  </div>
                  <p className="bc-muted" style={{ margin: 0, fontSize: 12 }}>
                    After the purge date the account can be permanently deleted — by you here, or automatically by the
                    platform retention sweep.
                  </p>
                </div>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ fontWeight: 700 }}>Close account</div>
                  <p className="bc-muted" style={{ margin: 0, fontSize: 13 }}>
                    Cancels your subscription and schedules the account for closure after a 30-day grace period
                    (reversible until then). Data is not deleted immediately.
                  </p>
                  <div>
                    <button
                      className="bc-btn"
                      disabled={busy}
                      style={{ background: '#b42318' }}
                      onClick={() => {
                        if (confirm('Close this account? Your subscription will be canceled. You can reopen within 30 days.')) {
                          void run(() => closeAccount(activeOrg.id));
                        }
                      }}
                    >
                      Close account
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function Usage({ label, usage, limit, at }: { label: string; usage: number; limit: number | null; at: boolean }) {
  return (
    <div>
      <div className="bc-muted" style={{ fontSize: 12 }}>{label}</div>
      <div style={{ fontWeight: 700, color: at ? '#b42318' : undefined }}>
        {usage} / {limit === null ? '∞' : limit}
      </div>
    </div>
  );
}
