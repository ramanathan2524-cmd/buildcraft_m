import { describe, it, expect, vi } from 'vitest';
import { ForbiddenException, HttpStatus } from '@nestjs/common';
import { AllExceptionsFilter } from '../http-exception.filter';

function mockHost(captured: { status?: number; body?: unknown; type?: string }) {
  const res = {
    status: vi.fn((s: number) => {
      captured.status = s;
      return res;
    }),
    type: vi.fn((t: string) => {
      captured.type = t;
      return res;
    }),
    send: vi.fn((b: unknown) => {
      captured.body = b;
      return res;
    }),
  };
  return { switchToHttp: () => ({ getResponse: () => res }) } as never;
}

describe('AllExceptionsFilter', () => {
  it('emits problem+json with the HTTP status', () => {
    const captured: { status?: number; body?: unknown; type?: string } = {};
    new AllExceptionsFilter().catch(new ForbiddenException('nope'), mockHost(captured));
    expect(captured.status).toBe(HttpStatus.FORBIDDEN);
    expect(captured.type).toBe('application/problem+json');
    expect((captured.body as { status: number }).status).toBe(HttpStatus.FORBIDDEN);
  });

  it('maps unknown errors to 500 without leaking internals', () => {
    const captured: { status?: number; body?: unknown; type?: string } = {};
    new AllExceptionsFilter().catch(new Error('secret db string'), mockHost(captured));
    expect(captured.status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(JSON.stringify(captured.body)).not.toContain('secret db string');
  });
});
