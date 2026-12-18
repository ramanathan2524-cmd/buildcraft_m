import { describe, expect, it } from 'vitest';
import { slugify } from '../onboarding.service';

describe('slugify', () => {
  it('lowercases and hyphenates words', () => {
    expect(slugify('Acme Builders')).toBe('acme-builders');
    expect(slugify('  Riverside  Tower  ')).toBe('riverside-tower');
  });

  it('strips punctuation and collapses separators', () => {
    expect(slugify('A.C.M.E — Co., Ltd.')).toBe('a-c-m-e-co-ltd');
    expect(slugify('Foo__Bar!!Baz')).toBe('foo-bar-baz');
  });

  it('never yields leading/trailing hyphens', () => {
    expect(slugify('***Hello***')).toBe('hello');
  });

  it('falls back to "org" for empty / too-short results', () => {
    expect(slugify('')).toBe('org');
    expect(slugify('!!!')).toBe('org');
    expect(slugify('x')).toBe('org'); // single char is below the 2-char floor
  });

  it('caps length at 60 characters with no trailing hyphen', () => {
    const s = slugify('word '.repeat(40));
    expect(s.length).toBeLessThanOrEqual(60);
    expect(s.endsWith('-')).toBe(false);
  });
});
