'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrg } from '../OrgProvider';
import { getFinanceSummary, getGstPosition, listProjects, type FinanceSummary, type GstPosition, type Project } from '@/lib/api';

const inr = (v: string | number) => `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'pos' | 'neg' }) {
  const color = tone === 'pos' ? 'var(--bc-success, #1a7f37)' : tone === 'neg' ? 'var(--bc-danger, #c0392b)' : 'inherit';
  return (
    <div className="bc-card" style={{ minWidth: 0 }}>
      <div className="bc-muted" style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.4 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color, marginTop: 4 }}>{value}</div>
      {sub && <div className="bc-muted" style={{ fontSize: 13, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <h2 style={{ fontSize: 15, margin: '0 0 8px' }}>{title}</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>{children}</div>
    </div>
  );
}

export default function FinancialsPage() {
  const { activeOrg } = useOrg();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [sum, setSum] = useState<FinanceSummary | null>(null);
  const [gst, setGst] = useState<GstPosition | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrg) return;
    listProjects(activeOrg.id).then((p) => { setProjects(p); setProjectId((c) => c || p[0]?.id || ''); }).catch(() => undefined);
  }, [activeOrg]);

  const load = useCallback(async () => {
    if (!activeOrg || !projectId) return;
    try {
      setSum(await getFinanceSummary(activeOrg.id, projectId));
      setGst(await getGstPosition(activeOrg.id, projectId).catch(() => null));
      setError(null);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); setSum(null); }
  }, [activeOrg, projectId]);

  useEffect(() => { void load(); }, [load]);

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  const profit = sum ? Number(sum.profitability.grossProfit) : 0;
  const cashNet = sum ? Number(sum.cash.net) : 0;
  const variance = sum ? Number(sum.budget.variance) : 0;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Project financials</h1>
      {error && <p className="bc-error">{error}</p>}

      <div className="bc-card" style={{ marginBottom: 16 }}>
        <label className="bc-label" htmlFor="fsp">Project</label>
        <select id="fsp" className="bc-input" style={{ maxWidth: 360 }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {!sum ? <p className="bc-muted">No data.</p> : (
        <>
          <Group title="Profitability">
            <Stat label="Revenue (certified)" value={inr(sum.profitability.revenueCertified)} />
            <Stat label="Cost to date" value={inr(sum.profitability.costToDate)} />
            <Stat label="Gross profit" value={inr(sum.profitability.grossProfit)} sub={`${sum.profitability.marginPct}% margin`} tone={profit >= 0 ? 'pos' : 'neg'} />
          </Group>

          <Group title="Budget">
            <Stat label="Budgeted" value={inr(sum.budget.budgeted)} />
            <Stat label="Actual cost" value={inr(sum.budget.actualCost)} />
            <Stat label="Variance" value={inr(sum.budget.variance)} tone={variance >= 0 ? 'pos' : 'neg'} />
            <Stat label="Committed (issued POs)" value={inr(sum.commitments.issuedPoTotal)} />
          </Group>

          <Group title="Contracts & receivables">
            <Stat label="Revised contract value" value={inr(sum.contracts.revisedValue)} sub={`${inr(sum.contracts.originalValue)} + ${inr(sum.contracts.approvedChangeOrders)} COs`} />
            <Stat label="Certified (gross)" value={inr(sum.receivable.certifiedGross)} />
            <Stat label="Received" value={inr(sum.receivable.received)} />
            <Stat label="Receivable outstanding" value={inr(sum.receivable.outstanding)} />
          </Group>

          <Group title="Payables & cash">
            <Stat label="Invoiced (approved)" value={inr(sum.payable.invoicedApproved)} />
            <Stat label="Paid" value={inr(sum.payable.paid)} />
            <Stat label="Payable outstanding" value={inr(sum.payable.outstanding)} />
            <Stat label="Net cash (in − out)" value={inr(sum.cash.net)} sub={`${inr(sum.cash.cashIn)} in · ${inr(sum.cash.cashOut)} out`} tone={cashNet >= 0 ? 'pos' : 'neg'} />
          </Group>

          {gst && (
            <Group title="GST / TDS position">
              <Stat label="Output GST (on sales)" value={inr(gst.outputGst.total)} sub="certified RA bills" />
              <Stat label="Input GST (credit)" value={inr(gst.inputGst.total)} sub="approved vendor invoices" />
              <Stat label="Net GST payable" value={inr(gst.netGstPayable)} tone={Number(gst.netGstPayable) <= 0 ? 'pos' : undefined} />
              <Stat label="TDS payable to govt" value={inr(gst.tds.payableToGovt)} sub="withheld from vendors" />
              <Stat label="TDS credit receivable" value={inr(gst.tds.creditReceivable)} sub="withheld by clients" />
            </Group>
          )}
        </>
      )}
    </section>
  );
}
