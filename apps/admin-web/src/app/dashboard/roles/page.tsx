'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOrg } from '../OrgProvider';
import {
  applyRolePreset,
  applyRoleStarterSet,
  createRole,
  deleteRole,
  listPermissionCatalog,
  listRolePresets,
  listRoles,
  updateRole,
  type PermissionCatalogEntry,
  type RoleDetail,
  type RolePresetInfo,
} from '@/lib/api';

type Editing = { mode: 'new' } | { mode: 'edit'; role: RoleDetail } | null;

export default function RolesPage() {
  const { activeOrg } = useOrg();
  const [roles, setRoles] = useState<RoleDetail[]>([]);
  const [catalog, setCatalog] = useState<PermissionCatalogEntry[]>([]);
  const [presets, setPresets] = useState<RolePresetInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [editing, setEditing] = useState<Editing>(null);
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [applyingAll, setApplyingAll] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      setRoles(await listRoles(activeOrg.id));
      setCatalog(await listPermissionCatalog(activeOrg.id));
      setPresets(await listRolePresets(activeOrg.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load roles (needs membership:administer)');
    } finally {
      setLoading(false);
    }
  }, [activeOrg]);

  useEffect(() => {
    void load();
  }, [load]);

  // Catalog grouped by resource, for the permission editor.
  const groups = useMemo(() => {
    const m = new Map<string, PermissionCatalogEntry[]>();
    for (const c of catalog) {
      const g = m.get(c.group) ?? [];
      g.push(c);
      m.set(c.group, g);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [catalog]);

  function startNew() {
    setEditing({ mode: 'new' });
    setName('');
    setSelected(new Set());
    setError(null);
  }
  function startEdit(role: RoleDetail) {
    setEditing({ mode: 'edit', role });
    setName(role.name);
    setSelected(new Set(role.permissions));
    setError(null);
  }
  function cancel() {
    setEditing(null);
    setName('');
    setSelected(new Set());
  }
  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  function toggleGroup(entries: PermissionCatalogEntry[], on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const e of entries) {
        if (on) next.add(e.key);
        else next.delete(e.key);
      }
      return next;
    });
  }

  async function save() {
    if (!activeOrg || !editing) return;
    if (!name.trim()) return setError('Give the role a name');
    if (selected.size === 0) return setError('Select at least one permission');
    setSaving(true);
    setError(null);
    try {
      if (editing.mode === 'new') {
        await createRole(activeOrg.id, { name: name.trim(), permissionKeys: [...selected] });
      } else {
        await updateRole(activeOrg.id, editing.role.id, { name: name.trim(), permissionKeys: [...selected] });
      }
      cancel();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save role');
    } finally {
      setSaving(false);
    }
  }

  const remainingPresets = presets.filter((p) => !p.already_exists).length;

  async function onApplyStarterSet() {
    if (!activeOrg) return;
    if (!window.confirm('Create the full recommended set of architecture-firm roles? Roles you already have are skipped.')) return;
    setApplyingAll(true);
    setError(null);
    setNotice(null);
    try {
      const res = await applyRoleStarterSet(activeOrg.id);
      setNotice(
        `Starter set applied — created ${res.created.length} role${res.created.length === 1 ? '' : 's'}` +
          (res.skipped.length ? `, skipped ${res.skipped.length} already present.` : '.'),
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply the starter set');
    } finally {
      setApplyingAll(false);
    }
  }

  async function onApplyPreset(key: string) {
    if (!activeOrg) return;
    setError(null);
    try {
      await applyRolePreset(activeOrg.id, key);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply preset');
    }
  }

  async function onDelete(role: RoleDetail) {
    if (!activeOrg) return;
    if (!window.confirm(`Delete the "${role.name}" role? This cannot be undone.`)) return;
    setError(null);
    try {
      await deleteRole(activeOrg.id, role.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete role');
    }
  }

  if (!activeOrg) return <p className="bc-muted">Select an organization first.</p>;

  return (
    <section>
      <h1 style={{ marginTop: 0 }}>Roles &amp; permissions — {activeOrg.name}</h1>
      <p className="bc-muted" style={{ marginTop: 0 }}>
        Build exact-fit roles for your firm from {catalog.length || 'the'} fine-grained permissions. Assign them to people on
        the <a href="/dashboard/team">Team</a> page. Built-in roles are read-only.
      </p>

      {error && <p className="bc-error">{error}</p>}
      {notice && (
        <p className="bc-card" style={{ background: 'rgba(31,122,77,0.12)', color: 'var(--bc-success, #1f7a4d)', fontWeight: 600 }}>
          {notice}
        </p>
      )}

      {/* One-click recommended set ----------------------------------------- */}
      {!editing && (
        <div
          className="bc-card"
          style={{
            display: 'flex', gap: 16, alignItems: 'center', justifyContent: 'space-between',
            flexWrap: 'wrap', background: 'rgba(244,182,93,0.10)', border: '1px solid rgba(244,182,93,0.4)',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: 16 }}>Recommended starter set</div>
            <div className="bc-muted" style={{ fontSize: 13 }}>
              {remainingPresets > 0
                ? `Create all ${presets.length} architecture-firm roles at once — a complete org structure in one click. ${remainingPresets} not yet added.`
                : 'All recommended roles are already in place. You can still edit any of them below.'}
            </div>
          </div>
          <button className="bc-btn" disabled={applyingAll || remainingPresets === 0} onClick={onApplyStarterSet}>
            {applyingAll ? 'Setting up…' : remainingPresets === 0 ? 'All added' : `Set up all ${remainingPresets} roles`}
          </button>
        </div>
      )}

      {/* Presets ------------------------------------------------------------ */}
      {!editing && (
        <>
          <h2 style={{ fontSize: 18, marginTop: 24 }}>Architecture-firm presets</h2>
          <p className="bc-muted" style={{ fontSize: 13, marginTop: 0 }}>
            One-click starting points. Create one, then edit its permissions to suit your practice.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            {presets.map((p) => (
              <div key={p.key} className="bc-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontWeight: 700 }}>{p.name}</div>
                <div className="bc-muted" style={{ fontSize: 13, flex: 1 }}>{p.description}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="bc-chip">{p.permissions.length} permissions</span>
                  <button
                    className="bc-btn"
                    disabled={p.already_exists}
                    onClick={() => onApplyPreset(p.key)}
                    title={p.already_exists ? 'Already created' : 'Create this role'}
                  >
                    {p.already_exists ? 'Added' : 'Add role'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Editor ------------------------------------------------------------- */}
      {editing && (
        <div className="bc-card" style={{ marginTop: 8 }}>
          <h2 style={{ fontSize: 18, marginTop: 0 }}>
            {editing.mode === 'new' ? 'New custom role' : `Edit role — ${editing.role.name}`}
          </h2>
          <div style={{ maxWidth: 360 }}>
            <label className="bc-label" htmlFor="rolename">Role name</label>
            <input id="rolename" className="bc-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Junior Architect" />
          </div>

          <div style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>Permissions</strong>
            <span className="bc-muted" style={{ fontSize: 13 }}>{selected.size} selected</span>
          </div>

          <div style={{ marginTop: 10, display: 'grid', gap: 14 }}>
            {groups.map(([group, entries]) => {
              const allOn = entries.every((e) => selected.has(e.key));
              return (
                <div key={group} style={{ border: '1px solid var(--bc-border, #e2e8e7)', borderRadius: 10, padding: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <strong style={{ textTransform: 'capitalize' }}>{group}</strong>
                    <button type="button" className="bc-btn" style={{ padding: '2px 10px', fontSize: 12 }} onClick={() => toggleGroup(entries, !allOn)}>
                      {allOn ? 'Clear' : 'All'}
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 6 }}>
                    {entries.map((e) => (
                      <label key={e.key} style={{ display: 'flex', gap: 8, alignItems: 'start', fontSize: 13, cursor: 'pointer' }}>
                        <input type="checkbox" checked={selected.has(e.key)} onChange={() => toggle(e.key)} />
                        <span>
                          <code style={{ fontSize: 12 }}>{e.key}</code>
                          {e.description && <span className="bc-muted" style={{ display: 'block', fontSize: 12 }}>{e.description}</span>}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {editing.mode === 'edit' && editing.role.is_system && (
            <p className="bc-muted" style={{ fontSize: 13, marginTop: 14 }}>
              This is a built-in role, shown for reference. Create a custom role to change permissions.
            </p>
          )}
          <div style={{ marginTop: 16, display: 'flex', gap: 10 }}>
            {!(editing.mode === 'edit' && editing.role.is_system) && (
              <button className="bc-btn" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save role'}</button>
            )}
            <button className="bc-btn" style={{ background: 'var(--bc-muted, #64726f)' }} onClick={cancel}>
              {editing.mode === 'edit' && editing.role.is_system ? 'Back' : 'Cancel'}
            </button>
          </div>
        </div>
      )}

      {/* Role list ---------------------------------------------------------- */}
      {!editing && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 28 }}>
            <h2 style={{ fontSize: 18, margin: 0 }}>All roles</h2>
            <button className="bc-btn" onClick={startNew}>+ New custom role</button>
          </div>
          {loading ? (
            <p className="bc-muted">Loading…</p>
          ) : (
            <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
              {roles.map((r) => (
                <div key={r.id} className="bc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700 }}>
                      {r.name} {r.is_system && <span className="bc-chip" style={{ marginLeft: 6 }}>built-in</span>}
                    </div>
                    <div className="bc-muted" style={{ fontSize: 13 }}>
                      <code>{r.key}</code> · {r.permissions.length} permissions · {r.member_count} member{r.member_count === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 10, flexShrink: 0 }}>
                    {r.is_system ? (
                      <button className="bc-btn" style={{ background: 'var(--bc-muted, #64726f)' }} onClick={() => startEdit(r)} title="View permissions (read-only)">View</button>
                    ) : (
                      <>
                        <button className="bc-btn" onClick={() => startEdit(r)}>Edit</button>
                        <button className="bc-btn" style={{ background: 'var(--bc-danger)' }} onClick={() => onDelete(r)}>Delete</button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
