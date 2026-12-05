import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  API_KEY_PREFIX,
  cidrListError,
  clientIpFrom,
  generateApiKey,
  hashToken,
  ipAllowed,
  ipInCidr,
  isActive,
  looksLikeApiKey,
  normalizeIp,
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

  describe('ip allowlist', () => {
    it('normalizes IPv6-mapped IPv4', () => {
      expect(normalizeIp('::ffff:10.0.0.4')).toBe('10.0.0.4');
      expect(normalizeIp('  203.0.113.9 ')).toBe('203.0.113.9');
    });

    it('matches an exact address (implicit /32) and a CIDR block', () => {
      expect(ipInCidr('10.0.0.5', '10.0.0.5')).toBe(true);
      expect(ipInCidr('10.0.0.6', '10.0.0.5')).toBe(false);
      expect(ipInCidr('10.1.2.3', '10.1.0.0/16')).toBe(true);
      expect(ipInCidr('10.2.2.3', '10.1.0.0/16')).toBe(false);
      expect(ipInCidr('192.168.1.130', '192.168.1.128/25')).toBe(true);
      expect(ipInCidr('192.168.1.100', '192.168.1.128/25')).toBe(false);
      expect(ipInCidr('8.8.8.8', '0.0.0.0/0')).toBe(true); // match-all
    });

    it('rejects malformed input and bad prefix lengths', () => {
      expect(ipInCidr('10.0.0.999', '10.0.0.0/8')).toBe(false);
      expect(ipInCidr('10.0.0.1', '10.0.0.0/33')).toBe(false);
      expect(ipInCidr('not-an-ip', '10.0.0.0/8')).toBe(false);
    });

    it('allows any source for an empty list, and denies on no match / missing ip', () => {
      expect(ipAllowed('10.0.0.1', [])).toBe(true);
      expect(ipAllowed('10.0.0.1', null)).toBe(true);
      expect(ipAllowed('10.0.0.1', ['10.0.0.0/24', '192.168.0.0/16'])).toBe(true);
      expect(ipAllowed('172.16.0.1', ['10.0.0.0/24'])).toBe(false);
      expect(ipAllowed(undefined, ['10.0.0.0/24'])).toBe(false);
    });

    it('picks the first X-Forwarded-For hop, else the socket address', () => {
      expect(clientIpFrom('203.0.113.9, 10.0.0.1', '10.9.9.9')).toBe('203.0.113.9');
      expect(clientIpFrom(undefined, '::ffff:10.9.9.9')).toBe('10.9.9.9');
      expect(clientIpFrom('', undefined)).toBeUndefined();
    });

    it('validates a stored CIDR list', () => {
      expect(cidrListError(['10.0.0.0/8', '203.0.113.9'])).toBeNull();
      expect(cidrListError(['10.0.0.0/8', 'nope'])).toMatch(/valid IPv4/);
      expect(cidrListError(['10.0.0.0/40'])).toMatch(/prefix length/);
    });
  });
});
