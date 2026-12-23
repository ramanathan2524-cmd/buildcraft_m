'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addPermit, deletePermit, listBuildingPlans, listPermits, listProjects, savePermit, startPermits,
  type BuildingPlan, type Permit, type PermitChange, type PermitStage, type Project,
} from '@/lib/api';
import { useOrg } from '../OrgProvider';
import { PermitCard } from './PermitCard';
import { STAGES, alertText } from './text';
import './permits.css';

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

export default function PermitsPage() {
  const { activeOrg, permissions } = useOrg();
  const orgId = activeOrg?.id;
  const canEdit = !permissions || permissions.includes('drawing:create');
  const canPlans = !permissions || permissions.includes('estimate:read');
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [projectId, setProjectId] = useState('');
  const [plans, setPlans] = useState<BuildingPlan[]>([]);
  const [planId, setPlanId] = useState('');
  const [permits, setPermits] = useState<Permit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const wantedPlan = useRef<string | null>(null);

  useEffect(() => {
    if (!orgId) return;
    const q = new URLSearchParams(window.location.search);
    wantedPlan.current = q.get('plan');
    listProjects(orgId).then((p) => {
      setProjects(p);
      setProjectId(p.find((x) => x.id === q.get('project'))?.id ?? p[0]?.id ?? '');
    }).catch((e) => setError(message(e, 'Could not load projects')));
  }, [orgId]);

  useEffect(() => {
    if (!orgId || !projectId) return;
    let live = true;
    setPermits(null);
    setPlans([]);
    setPlanId('');
    setOpenId(null);
    setNotice(null);
    setError(null);
    listPermits(orgId, projectId).then((p) => live && setPermits(p)).catch((e) => live && setError(message(e, 'Could not load permits')));
    if (canPlans) {
      listBuildingPlans(orgId, projectId).then((p) => {
        if (!live) return;
        setPlans(p);
        setPlanId(p.find((x) => x.id === wantedPlan.current)?.id ?? p[0]?.id ?? '');
        wantedPlan.current = null;
      }).catch(() => undefined);
    }
    return () => { live = false; };
  }, [orgId, projectId, canPlans]);

  const change = useCallback(async (work: () => Promise<Permit[]>, done?: (p: Permit[]) => void): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await work();
      setPermits(next);
      done?.(next);
      return true;
    } catch (e) { setError(message(e, 'Could not save')); return false; } finally { setBusy(false); }
  }, []);

  if (!activeOrg || !orgId) return <p className="bc-muted">Select an organization first.</p>;

  const start = () => {
    const before = permits?.length ?? 0;
    return change(() => startPermits(orgId, projectId, planId || null), (p) => {
      const added = p.length - before;
      if (before) setNotice(added ? `${added} added.` : 'Nothing to add. Everything this design needs is already listed.');
    });
  };
  const needed = permits?.filter((p) => p.status !== 'not_needed') ?? [];
  const granted = needed.filter((p) => p.status === 'granted').length;
  const fees = needed.reduce((s, p) => s + (p.fee ?? 0), 0);
  const attention = needed.filter((p) => p.alert);
  const planPicker = plans.length > 0 && (
    <label><span className="bc-label">Design to follow</span>
      <select className="bc-input" value={planId} onChange={(e) => setPlanId(e.target.value)}>
        {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        <option value="">General list, no design</option>
      </select></label>
  );

  return (
    <section className="permits">
      <div className="permits-head">
        <div><h1>Permits</h1><p className="bc-muted">Every government approval for the project, from planning permission to the final connections.</p></div>
        <label><span className="bc-label">Project</span>
          <select className="bc-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            {projects?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
      </div>
      {error && <p className="bc-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {projects?.length === 0 && <p className="bc-muted">Create a project first.</p>}
      {!permits && projectId && !error && <p className="bc-muted">Loading…</p>}

      {permits?.length === 0 && (
        <div className="bc-card permits-start">
          <h2>No permits listed yet</h2>
          {canEdit ? (
            <>
              <p>{plans.length ? 'The list is made from the size, height and use of the design.' : 'Save a plan under Cost and rules first for a list that fits the design, or start with the general list.'}</p>
              <div className="permits-row">{planPicker}<button className="bc-btn" disabled={busy} onClick={() => void start()}>List the permits needed</button></div>
            </>
          ) : <p>Your team has not started this list.</p>}
        </div>
      )}

      {permits && permits.length > 0 && (
        <>
          <div className="permits-summary">
            <div>
              <strong>{granted} of {needed.length}</strong><span>granted</span>
              <progress max={needed.length || 1} value={granted} aria-label="Permits granted" />
            </div>
            <div><strong>₹{fees.toLocaleString('en-IN')}</strong><span>fees recorded</span></div>
            <div className={attention.length ? 'permits-alerts' : undefined}>
              <strong>{attention.length || 'Nothing'}</strong><span>{attention.length === 1 ? 'needs attention' : attention.length ? 'need attention' : 'late or running out'}</span>
              {attention.length > 0 && <ul>{attention.slice(0, 3).map((p) => <li key={p.id}><button onClick={() => setOpenId(p.id)}>{p.title}: {alertText(p)}</button></li>)}</ul>}
            </div>
          </div>

          {(Object.keys(STAGES) as PermitStage[]).map((stage) => {
            const items = permits.filter((p) => p.stage === stage);
            return items.length > 0 && (
              <section key={stage} className="permits-stage">
                <h2>{STAGES[stage]}</h2>
                {items.map((p) => (
                  <PermitCard key={`${p.id}:${p.version}`} permit={p} open={openId === p.id} busy={busy} canEdit={canEdit}
                    onToggle={() => setOpenId(openId === p.id ? null : p.id)}
                    onSave={(c: PermitChange) => void change(() => savePermit(orgId, p, c), () => setNotice(`${p.title} saved.`))}
                    onDelete={() => { if (window.confirm(`Delete "${p.title}" and its dates and papers? This cannot be undone.`)) void change(() => deletePermit(orgId, p.id)); }} />
                ))}
              </section>
            );
          })}

          {canEdit && (
            <div className="permits-row permits-foot">
              {adding ? <AddForm busy={busy} onCancel={() => setAdding(false)}
                onAdd={async (v) => { if (await change(() => addPermit(orgId, { projectId, ...v }))) setAdding(false); }} />
                : <button className="bc-btn permits-plain" onClick={() => setAdding(true)}>Add another permit</button>}
              {!adding && planPicker}
              {!adding && plans.length > 0 && <button className="bc-btn permits-plain" disabled={busy} onClick={() => void start()}>Add what this design needs</button>}
            </div>
          )}
          <p className="bc-muted permits-note">This list follows the 2019 Tamil Nadu building rules. Items marked &quot;Check if needed&quot; depend on your building or come from general practice. The authority&apos;s own list is final.</p>
        </>
      )}
    </section>
  );
}

function AddForm({ busy, onAdd, onCancel }: { busy: boolean; onAdd: (v: { title: string; authority: string; stage: PermitStage }) => void; onCancel: () => void }) {
  const [title, setTitle] = useState('');
  const [authority, setAuthority] = useState('');
  const [stage, setStage] = useState<PermitStage>('before');
  return (
    <form className="bc-card permits-add" onSubmit={(e) => { e.preventDefault(); onAdd({ title: title.trim(), authority: authority.trim(), stage }); }}>
      <label><span className="bc-label">Permit</span><input className="bc-input" autoFocus required minLength={2} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label><span className="bc-label">Office</span><input className="bc-input" maxLength={160} value={authority} onChange={(e) => setAuthority(e.target.value)} /></label>
      <label><span className="bc-label">When</span>
        <select className="bc-input" value={stage} onChange={(e) => setStage(e.target.value as PermitStage)}>{Object.entries(STAGES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <div className="permits-row"><button className="bc-btn" disabled={busy || title.trim().length < 2}>Add permit</button><button type="button" className="bc-btn permits-plain" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
