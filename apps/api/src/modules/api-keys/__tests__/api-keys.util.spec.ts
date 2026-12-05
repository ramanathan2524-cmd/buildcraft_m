import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  API_KEY_PREFIX,
  generateApiKey,
  hashToken,
  isActive,
  looksLikeApiKey,
  scopeError,
} from '../api-keys.util';

describe('api-keys.util', () => {
  it('hashes with sha-256 and never echoes the raw value', () => {
    expect(hashToken('secret')).toBe(createHash('sha256').update('secret').digest('hex'));
    expect(hashToken('secret')).not.toContain('secret');
    expect(hashToken('a')).not.toBe(hashToken('b'));
  });

  it('recognises an API-key bearer token by its prefix', () => {
    expect(looksLikeApiKey(`${API_KEY_PREFIX}abc`)).toBe(true);
    expect(looksLikeApiKey('eyJhbGciOi...')).toBe(false); // a JWT
    expect(looksLikeApiKey('')).toBe(false);
  });

  describe('generateApiKey', () => {
    it('mints a prefixed secret whose stored hash matches, and shows a non-secret hint', () => {
      const rand = () => Buffer.from('ab'.repeat(32), 'hex'); // deterministic 32 bytes
      const gen = generateApiKey(rand);
      expect(gen.raw.startsWith(API_KEY_PREFIX)).toBe(true);
      expect(gen.hash).toBe(hashToken(gen.raw));
      // the hint never contains the full secret body
      expect(gen.prefix.length).toBeLessThan(gen.raw.length);
      expect(gen.raw).not.toBe(gen.hash);
    });

    it('produces a distinct secret each call under real randomness', () => {
      expect(generateApiKey().raw).not.toBe(generateApiKey().raw);
    });
  });

  describe('scopeError', () => {
    const available = new Set(['project:read', 'task:read', 'apikey:manage']);

    it('accepts a subset of the creator permissions', () => {
      expect(scopeError(['project:read', 'task:read'], available)).toBeNull();
    });

    it('rejects an empty scope list', () => {
      expect(scopeError([], available)).toMatch(/at least one/i);
    });

    it('rejects a scope the creator does not hold (no escalation)', () => {
      expect(scopeError(['finance:read'], available)).toMatch(/do not hold/i);
    });

    it('rejects key-management scopes even when the creator holds them', () => {
      expect(scopeError(['apikey:manage'], available)).toMatch(/not allowed/i);
      expect(scopeError(['apikey:read'], new Set(['apikey:read']))).toMatch(/not allowed/i);
    });

    it('rejects duplicate scopes', () => {
      expect(scopeError(['project:read', 'project:read'], available)).toMatch(/duplicate/i);
    });
  });

  describe('isActive', () => {
    const now = new Date('2026-06-01T00:00:00Z');
    it('is active when neither revoked nor expired', () => {
      expect(isActive({ revoked_at: null, expires_at: null }, now)).toBe(true);
      expect(isActive({ revoked_at: null, expires_at: '2026-12-01T00:00:00Z' }, now)).toBe(true);
    });
    it('is inactive once revoked', () => {
      expect(isActive({ revoked_at: '2026-05-01T00:00:00Z', expires_at: null }, now)).toBe(false);
    });
    it('is inactive once expired', () => {
      expect(isActive({ revoked_at: null, expires_at: '2026-05-01T00:00:00Z' }, now)).toBe(false);
    });
  });
});
