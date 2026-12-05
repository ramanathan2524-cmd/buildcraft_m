import { describe, it, expect } from 'vitest';
import {
  acceptsSubmissions,
  csvCell,
  formatAnswer,
  isEditable,
  submissionsToCsv,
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

  describe('CSV export', () => {
    it('csvCell quotes only when needed and doubles inner quotes', () => {
      expect(csvCell('plain')).toBe('plain');
      expect(csvCell(42)).toBe('42');
      expect(csvCell(null)).toBe('');
      expect(csvCell('a,b')).toBe('"a,b"');
      expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
      expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    });

    it('formatAnswer renders by field type', () => {
      const bool: FieldDef = { key: 'ok', label: 'OK', type: 'boolean' };
      const multi: FieldDef = { key: 'tags', label: 'Tags', type: 'multiselect', options: ['a', 'b', 'c'] };
      const text: FieldDef = { key: 'name', label: 'Name', type: 'text' };
      expect(formatAnswer(bool, true)).toBe('yes');
      expect(formatAnswer(bool, false)).toBe('no');
      expect(formatAnswer(multi, ['a', 'c'])).toBe('a; c');
      expect(formatAnswer(text, 'Jo')).toBe('Jo');
      expect(formatAnswer(text, undefined)).toBe('');
      expect(formatAnswer(text, '')).toBe('');
    });

    it('submissionsToCsv keys rows by the schema, blanks missing answers, ignores stray keys', () => {
      const fields: FieldDef[] = [
        { key: 'name', label: 'Full name', type: 'text' },
        { key: 'score', label: 'Score', type: 'number' },
        { key: 'agree', label: 'Agreed', type: 'boolean' },
      ];
      const csv = submissionsToCsv(fields, [
        { id: 's1', created_at: '2026-12-01T10:00:00Z', data: { name: 'Ann, Lee', score: 9, agree: true } },
        { id: 's2', created_at: '2026-12-02T10:00:00Z', data: { name: 'Bo', stray: 'ignored' } }, // missing score/agree; stray dropped
      ]);
      const lines = csv.split('\r\n');
      expect(lines[0]).toBe('submission_id,submitted_at,Full name,Score,Agreed');
      expect(lines[1]).toBe('s1,2026-12-01T10:00:00Z,"Ann, Lee",9,yes'); // comma-quoted
      expect(lines[2]).toBe('s2,2026-12-02T10:00:00Z,Bo,,'); // trailing blanks for the omitted fields
      expect(lines).toHaveLength(3);
    });

    it('submissionsToCsv emits just the header when there are no submissions', () => {
      const csv = submissionsToCsv([{ key: 'x', label: 'X', type: 'text' }], []);
      expect(csv).toBe('submission_id,submitted_at,X');
    });
  });
});
