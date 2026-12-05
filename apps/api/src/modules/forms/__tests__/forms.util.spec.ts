import { describe, it, expect } from 'vitest';
import {
  acceptsSubmissions,
  isEditable,
  templateTransitionError,
  validateFieldDefs,
  validateSubmission,
  type FieldDef,
} from '../forms.util';

describe('forms.util', () => {
  describe('validateFieldDefs', () => {
    it('accepts a well-formed schema', () => {
      const fields: FieldDef[] = [
        { key: 'site_name', label: 'Site', type: 'text', required: true, max: 100 },
        { key: 'rating', label: 'Rating', type: 'number', min: 1, max: 5 },
        { key: 'passed', label: 'Passed?', type: 'boolean' },
        { key: 'zone', label: 'Zone', type: 'select', options: ['A', 'B'] },
      ];
      expect(validateFieldDefs(fields)).toEqual([]);
    });

    it('rejects a non-array and an empty schema', () => {
      expect(validateFieldDefs({} as unknown)).toContain('fields must be an array');
      expect(validateFieldDefs([])).toContain('a template needs at least one field');
    });

    it('rejects bad keys, duplicates, missing labels and bad types', () => {
      const errs = validateFieldDefs([
        { key: 'Bad Key', label: 'x', type: 'text' },
        { key: 'ok', label: '', type: 'text' },
        { key: 'ok', label: 'dup', type: 'text' },
        { key: 'weird', label: 'y', type: 'rainbow' as unknown as FieldDef['type'] },
      ]);
      expect(errs.some((e) => /key must match/.test(e))).toBe(true);
      expect(errs.some((e) => /duplicate key/.test(e))).toBe(true);
      expect(errs.some((e) => /label is required/.test(e))).toBe(true);
      expect(errs.some((e) => /type must be one of/.test(e))).toBe(true);
    });

    it('requires non-empty unique options for select/multiselect and min<=max', () => {
      expect(validateFieldDefs([{ key: 'a', label: 'A', type: 'select', options: [] }]).some((e) => /options list/.test(e))).toBe(true);
      expect(validateFieldDefs([{ key: 'a', label: 'A', type: 'select', options: ['x', 'x'] }]).some((e) => /unique/.test(e))).toBe(true);
      expect(validateFieldDefs([{ key: 'a', label: 'A', type: 'number', min: 5, max: 2 }]).some((e) => /min must not exceed max/.test(e))).toBe(true);
    });
  });

  describe('validateSubmission', () => {
    const fields: FieldDef[] = [
      { key: 'name', label: 'Name', type: 'text', required: true, max: 5 },
      { key: 'score', label: 'Score', type: 'number', min: 0, max: 10 },
      { key: 'ok', label: 'OK', type: 'boolean' },
      { key: 'on', label: 'On', type: 'date' },
      { key: 'zone', label: 'Zone', type: 'select', options: ['A', 'B'] },
      { key: 'tags', label: 'Tags', type: 'multiselect', options: ['x', 'y', 'z'] },
    ];

    it('accepts and coerces a valid submission', () => {
      const r = validateSubmission(fields, { name: 'Bob', score: '7', ok: true, on: '2026-06-01', zone: 'A', tags: ['x', 'z'] });
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.value.score).toBe(7); // numeric string coerced to number
        expect(r.value.tags).toEqual(['x', 'z']);
      }
    });

    it('omits optional blanks but flags missing required', () => {
      const r = validateSubmission(fields, { score: 3 });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.some((e) => /"Name" is required/.test(e))).toBe(true);
    });

    it('rejects unknown keys', () => {
      const r = validateSubmission(fields, { name: 'ok', mystery: 1 });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.some((e) => /unknown field "mystery"/.test(e))).toBe(true);
    });

    it('enforces number range, text length, option membership and multiselect subset', () => {
      const r = validateSubmission(fields, { name: 'toolong', score: 99, on: '06/01/2026', zone: 'Z', tags: ['q'] });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.errors.some((e) => /at most 5 characters/.test(e))).toBe(true);
        expect(r.errors.some((e) => /≤ 10/.test(e))).toBe(true);
        expect(r.errors.some((e) => /must be a date/.test(e))).toBe(true);
        expect(r.errors.some((e) => /allowed options/.test(e))).toBe(true);
        expect(r.errors.some((e) => /subset of the allowed options/.test(e))).toBe(true);
      }
    });

    it('rejects non-object data and wrong-typed scalars', () => {
      expect(validateSubmission(fields, [] as unknown).ok).toBe(false);
      const r = validateSubmission(fields, { name: 'ok', ok: 'yes' });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.some((e) => /must be true or false/.test(e))).toBe(true);
    });
  });

  describe('template state machine', () => {
    it('allows edits & no submissions while draft', () => {
      expect(isEditable('draft')).toBe(true);
      expect(acceptsSubmissions('draft')).toBe(false);
    });
    it('freezes edits & accepts submissions once published', () => {
      expect(isEditable('published')).toBe(false);
      expect(acceptsSubmissions('published')).toBe(true);
    });
    it('does neither once archived', () => {
      expect(isEditable('archived')).toBe(false);
      expect(acceptsSubmissions('archived')).toBe(false);
    });
    it('permits only draft→published/archived and published→archived', () => {
      expect(templateTransitionError('draft', 'published')).toBeNull();
      expect(templateTransitionError('draft', 'archived')).toBeNull();
      expect(templateTransitionError('published', 'archived')).toBeNull();
      expect(templateTransitionError('published', 'draft')).toMatch(/cannot move/);
      expect(templateTransitionError('archived', 'published')).toMatch(/cannot move/);
    });
  });
});
