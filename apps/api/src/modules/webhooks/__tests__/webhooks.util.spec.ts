import { createHmac } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  backoffSeconds,
  buildPayload,
  canRedeliver,
  deliveryStatusFilter,
  eventMatches,
  generateSecret,
  isPrivateHost,
  secretHint,
  signBody,
  validateWebhookUrl,
} from '../webhooks.util';

describe('webhooks.util', () => {
  it('generates distinct whsec_ secrets', () => {
    const a = generateSecret();
    const b = generateSecret();
    expect(a).toMatch(/^whsec_[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });

  it('hides the secret body in the hint', () => {
    const s = 'whsec_' + 'a'.repeat(64);
    const hint = secretHint(s);
    expect(hint.startsWith('whsec_a')).toBe(true);
    expect(hint).not.toContain('a'.repeat(64));
  });

  it('signs the body as sha256=<hmac> and is deterministic + secret-sensitive', () => {
    const body = JSON.stringify({ event: 'asset.created', id: '1' });
    const expected = 'sha256=' + createHmac('sha256', 'whsec_x').update(body, 'utf8').digest('hex');
    expect(signBody('whsec_x', body)).toBe(expected);
    expect(signBody('whsec_x', body)).toBe(signBody('whsec_x', body));
    expect(signBody('whsec_y', body)).not.toBe(expected);
  });

  describe('validateWebhookUrl', () => {
    it('accepts a public https URL', () => {
      expect(validateWebhookUrl('https://hooks.example.com/in', false).ok).toBe(true);
    });
    it('rejects non-http(s) and unparseable URLs', () => {
      expect(validateWebhookUrl('ftp://x/y', false).ok).toBe(false);
      expect(validateWebhookUrl('not a url', false).ok).toBe(false);
    });
    it('rejects private/loopback hosts unless explicitly allowed', () => {
      expect(validateWebhookUrl('http://localhost:3000/h', false).ok).toBe(false);
      expect(validateWebhookUrl('http://127.0.0.1/h', false).ok).toBe(false);
      expect(validateWebhookUrl('http://169.254.169.254/latest/meta-data', false).ok).toBe(false);
      expect(validateWebhookUrl('http://10.0.0.5/h', false).ok).toBe(false);
      // dev/test escape hatch
      expect(validateWebhookUrl('http://127.0.0.1/h', true).ok).toBe(true);
    });
  });

  it('classifies private hosts', () => {
    expect(isPrivateHost('10.1.2.3')).toBe(true);
    expect(isPrivateHost('172.16.0.1')).toBe(true);
    expect(isPrivateHost('172.32.0.1')).toBe(false); // outside 16-31
    expect(isPrivateHost('192.168.1.1')).toBe(true);
    expect(isPrivateHost('8.8.8.8')).toBe(false);
    expect(isPrivateHost('::1')).toBe(true);
    expect(isPrivateHost('example.com')).toBe(false);
  });

  it('matches events against an endpoint filter', () => {
    expect(eventMatches([], 'anything')).toBe(true);
    expect(eventMatches(['asset.created'], 'asset.created')).toBe(true);
    expect(eventMatches(['asset.created'], 'task.updated')).toBe(false);
  });

  it('backs off exponentially, capped at an hour', () => {
    expect(backoffSeconds(1)).toBe(60);
    expect(backoffSeconds(2)).toBe(120);
    expect(backoffSeconds(3)).toBe(240);
    expect(backoffSeconds(99)).toBe(3600);
  });

  it('allows requeuing only a settled delivery', () => {
    expect(canRedeliver('success')).toBe(true);
    expect(canRedeliver('exhausted')).toBe(true);
    expect(canRedeliver('failed')).toBe(true);
    expect(canRedeliver('pending')).toBe(false);
  });

  describe('deliveryStatusFilter', () => {
    it('treats empty/absent as no filter', () => {
      expect(deliveryStatusFilter(undefined)).toEqual({ status: null });
      expect(deliveryStatusFilter(null)).toEqual({ status: null });
      expect(deliveryStatusFilter('  ')).toEqual({ status: null });
    });
    it('accepts a known status case/space-insensitively', () => {
      expect(deliveryStatusFilter('pending')).toEqual({ status: 'pending' });
      expect(deliveryStatusFilter(' SUCCESS ')).toEqual({ status: 'success' });
      expect(deliveryStatusFilter('Exhausted')).toEqual({ status: 'exhausted' });
    });
    it('rejects an unknown status with a message', () => {
      const r = deliveryStatusFilter('bogus');
      expect(r.status).toBeNull();
      expect(r.error).toMatch(/must be one of/);
    });
  });

  it('builds a payload from an audit event', () => {
    const p = buildPayload('org1', {
      id: 'a1',
      action: 'asset.created',
      resource_type: 'asset',
      resource_id: 'r1',
      actor_id: 'u1',
      created_at: '2026-01-01T00:00:00Z',
    });
    expect(p).toEqual({
      id: 'a1',
      event: 'asset.created',
      occurredAt: '2026-01-01T00:00:00Z',
      org: 'org1',
      actor: 'u1',
      resource: { type: 'asset', id: 'r1' },
    });
  });
});
