/**
 * Pure logic for configurable custom forms: the field-type model, validation of
 * a template's schema, validation+coercion of a submission against that schema,
 * and the template state machine. No NestJS/DB so it is fully unit-testable.
 */

export const FIELD_TYPES = ['text', 'textarea', 'number', 'boolean', 'date', 'select', 'multiselect'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: string[]; // select / multiselect
  min?: number; // number: value bound; text/textarea: length bound
  max?: number;
}

const KEY_RE = /^[a-z][a-z0-9_]*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Validate a template's field schema. Returns a list of problems (empty = ok). */
export function validateFieldDefs(fields: unknown): string[] {
  const errors: string[] = [];
  if (!Array.isArray(fields)) return ['fields must be an array'];
  if (fields.length === 0) return ['a template needs at least one field'];
  if (fields.length > 200) errors.push('a template may have at most 200 fields');

  const seen = new Set<string>();
  fields.forEach((raw, i) => {
    const f = raw as Partial<FieldDef>;
    const at = `field ${i + 1}`;
    if (typeof f.key !== 'string' || !KEY_RE.test(f.key)) {
      errors.push(`${at}: key must match ${KEY_RE}`);
    } else if (seen.has(f.key)) {
      errors.push(`${at}: duplicate key "${f.key}"`);
    } else {
      seen.add(f.key);
    }
    if (typeof f.label !== 'string' || f.label.trim() === '') errors.push(`${at}: label is required`);
    if (!f.type || !(FIELD_TYPES as readonly string[]).includes(f.type)) {
      errors.push(`${at}: type must be one of ${FIELD_TYPES.join(', ')}`);
    }
    if (f.type === 'select' || f.type === 'multiselect') {
      const opts = f.options;
      if (!Array.isArray(opts) || opts.length === 0 || opts.some((o) => typeof o !== 'string' || o.trim() === '')) {
        errors.push(`${at}: ${f.type} needs a non-empty options list of strings`);
      } else if (new Set(opts).size !== opts.length) {
        errors.push(`${at}: options must be unique`);
      }
    }
    if (f.min != null && f.max != null && f.min > f.max) errors.push(`${at}: min must not exceed max`);
  });
  return errors;
}

export type SubmissionResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; errors: string[] };

const isBlank = (v: unknown): boolean => v == null || v === '';

/**
 * Validate and coerce a submission's answers against a (already valid) field
 * schema. Unknown keys are rejected; missing required fields error; present
 * values are type-checked and normalised. Returns the clean value or errors.
 */
export function validateSubmission(fields: FieldDef[], data: unknown): SubmissionResult {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { ok: false, errors: ['submission data must be an object'] };
  }
  const input = data as Record<string, unknown>;
  const errors: string[] = [];
  const value: Record<string, unknown> = {};
  const known = new Set(fields.map((f) => f.key));

  for (const extra of Object.keys(input)) {
    if (!known.has(extra)) errors.push(`unknown field "${extra}"`);
  }

  for (const f of fields) {
    const raw = input[f.key];
    if (isBlank(raw)) {
      if (f.required) errors.push(`"${f.label}" is required`);
      continue;
    }
    switch (f.type) {
      case 'text':
      case 'textarea': {
        if (typeof raw !== 'string') { errors.push(`"${f.label}" must be text`); break; }
        if (f.min != null && raw.length < f.min) errors.push(`"${f.label}" must be at least ${f.min} characters`);
        if (f.max != null && raw.length > f.max) errors.push(`"${f.label}" must be at most ${f.max} characters`);
        value[f.key] = raw;
        break;
      }
      case 'number': {
        const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
        if (!Number.isFinite(n)) { errors.push(`"${f.label}" must be a number`); break; }
        if (f.min != null && n < f.min) errors.push(`"${f.label}" must be ≥ ${f.min}`);
        if (f.max != null && n > f.max) errors.push(`"${f.label}" must be ≤ ${f.max}`);
        value[f.key] = n;
        break;
      }
      case 'boolean': {
        if (typeof raw !== 'boolean') { errors.push(`"${f.label}" must be true or false`); break; }
        value[f.key] = raw;
        break;
      }
      case 'date': {
        if (typeof raw !== 'string' || !DATE_RE.test(raw) || Number.isNaN(Date.parse(raw))) {
          errors.push(`"${f.label}" must be a date (YYYY-MM-DD)`);
          break;
        }
        value[f.key] = raw;
        break;
      }
      case 'select': {
        if (typeof raw !== 'string' || !(f.options ?? []).includes(raw)) {
          errors.push(`"${f.label}" must be one of the allowed options`);
          break;
        }
        value[f.key] = raw;
        break;
      }
      case 'multiselect': {
        if (!Array.isArray(raw) || raw.some((v) => typeof v !== 'string' || !(f.options ?? []).includes(v))) {
          errors.push(`"${f.label}" must be a subset of the allowed options`);
          break;
        }
        if (new Set(raw).size !== raw.length) { errors.push(`"${f.label}" has duplicate selections`); break; }
        value[f.key] = raw;
        break;
      }
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true, value };
}

// ── Template state machine ──────────────────────────────────────────────────

export type TemplateStatus = 'draft' | 'published' | 'archived';

/** A template's schema and metadata may only change while it is a draft. */
export function isEditable(status: TemplateStatus): boolean {
  return status === 'draft';
}

/** Only a published template accepts submissions. */
export function acceptsSubmissions(status: TemplateStatus): boolean {
  return status === 'published';
}

/** Returns an error message if the status move is not allowed, else null. */
export function templateTransitionError(from: TemplateStatus, to: TemplateStatus): string | null {
  const allowed: Record<TemplateStatus, TemplateStatus[]> = {
    draft: ['published', 'archived'],
    published: ['archived'],
    archived: [],
  };
  return allowed[from].includes(to) ? null : `cannot move a ${from} template to ${to}`;
}

// ── Submissions → CSV export ────────────────────────────────────────────────

/** RFC-4180 cell: quote when it holds a comma, quote, CR or LF; double inner quotes. */
export function csvCell(v: string | number | null | undefined): string {
  if (v == null) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: Array<Array<string | number | null>>): string {
  const lines = [headers, ...rows].map((r) => r.map(csvCell).join(','));
  return lines.join('\r\n');
}

/**
 * Render one stored answer as a single CSV cell against its field: a boolean
 * reads yes/no, a multiselect joins its choices with "; ", a missing/blank
 * answer is empty, everything else is stringified. Pure — no row shape assumed
 * beyond the field type.
 */
export function formatAnswer(field: FieldDef, value: unknown): string {
  if (value == null || value === '') return '';
  switch (field.type) {
    case 'boolean':
      return value === true ? 'yes' : value === false ? 'no' : String(value);
    case 'multiselect':
      return Array.isArray(value) ? value.map((v) => String(v)).join('; ') : String(value);
    default:
      return String(value);
  }
}

export interface SubmissionRow {
  id: string;
  created_at: string;
  data: Record<string, unknown>;
}

/**
 * Flatten submissions into a CSV keyed by the template's ordered schema: two
 * fixed leading columns (submission id, submitted-at) then one column per
 * field (its label), each answer rendered by {@link formatAnswer}. A field the
 * schema defines but a submission omits is a blank cell; an answer whose key is
 * not in the schema is ignored (schema is the source of truth for columns), so
 * every row has the same shape even across template versions.
 */
export function submissionsToCsv(fields: FieldDef[], submissions: SubmissionRow[]): string {
  const headers = ['submission_id', 'submitted_at', ...fields.map((f) => f.label)];
  const rows = submissions.map((s) => [
    s.id,
    s.created_at,
    ...fields.map((f) => formatAnswer(f, s.data?.[f.key])),
  ]);
  return toCsv(headers, rows);
}
