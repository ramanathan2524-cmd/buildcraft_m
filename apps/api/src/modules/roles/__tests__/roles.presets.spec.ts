import { describe, expect, it } from 'vitest';
import { ROLE_PRESETS, findPreset } from '../roles.presets';
import { roleKeyFromName } from '../roles.service';

describe('role presets', () => {
  it('every preset is well-formed', () => {
    for (const p of ROLE_PRESETS) {
      expect(p.key, `${p.key} key`).toMatch(/^[A-Za-z][A-Za-z0-9]*$/);
      expect(p.name.length, `${p.key} name`).toBeGreaterThanOrEqual(2);
      expect(p.description.length, `${p.key} description`).toBeGreaterThan(0);
      expect(p.permissions.length, `${p.key} permissions`).toBeGreaterThan(0);
      // no duplicate permissions within a preset
      expect(new Set(p.permissions).size, `${p.key} has duplicate perms`).toBe(p.permissions.length);
      // every permission looks like resource:action
      for (const key of p.permissions) expect(key, `${p.key} perm ${key}`).toMatch(/^[a-z]+:[a-z]+$/);
    }
  });

  it('preset keys are unique', () => {
    const keys = ROLE_PRESETS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('does not redefine the built-in roles', () => {
    const builtins = new Set(['OrganizationOwner', 'SiteEngineer', 'Worker', 'Client']);
    for (const p of ROLE_PRESETS) expect(builtins.has(p.key), `${p.key} shadows a built-in`).toBe(false);
  });

  it('findPreset resolves known keys and rejects unknown', () => {
    expect(findPreset('JuniorArchitect')?.name).toContain('Junior');
    expect(findPreset('nope')).toBeUndefined();
  });
});

describe('roleKeyFromName', () => {
  it('derives a PascalCase key', () => {
    expect(roleKeyFromName('Junior Architect')).toBe('JuniorArchitect');
    expect(roleKeyFromName('BIM  Coordinator')).toBe('BIMCoordinator');
    expect(roleKeyFromName('Site & Safety Officer')).toBe('SiteSafetyOfficer');
    expect(roleKeyFromName('  draughtsperson ')).toBe('Draughtsperson');
  });

  it('never yields an empty key', () => {
    expect(roleKeyFromName('!!!')).toBe('Role');
  });
});
