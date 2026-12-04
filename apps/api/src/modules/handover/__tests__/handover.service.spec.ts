import { describe, it, expect } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { HandoverService } from '../handover.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * The booted-app e2e drives the full handover lifecycle against a real database.
 * These unit tests pin the state guards and the maker-checker sign-off rule with
 * no database — fakeDb returns the single `for update` lookup row the service reads.
 */
const svc = (row: Record<string, unknown>) => new HandoverService(fakeDb([row]) as unknown as DbService);

describe('HandoverService — state machine', () => {
  it('only a draft package can be edited', async () => {
    await expect(svc({ status: 'issued', version: 1 }).update(CTX, 'p1', { title: 'x' }, 1))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('items can only be added to a draft package', async () => {
    await expect(svc({ status: 'issued', version: 1 }).addItem(CTX, 'p1', { itemType: 'note', title: 'x' }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('cannot accept a package that is not issued', async () => {
    await expect(svc({ status: 'draft', version: 1, issued_by: null }).accept(CTX, 'p1', 1))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('a stale version is a conflict', async () => {
    await expect(svc({ status: 'issued', version: 9, issued_by: 'u2' }).accept(CTX, 'p1', 1))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('maker-checker: whoever issued a package cannot accept it', async () => {
    await expect(svc({ status: 'issued', version: 1, issued_by: 'u1' }).accept(CTX, 'p1', 1))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('maker-checker also blocks the issuer from rejecting', async () => {
    await expect(svc({ status: 'issued', version: 1, issued_by: 'u1' }).reject(CTX, 'p1', { reason: 'no' }, 1))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('only a rejected package can be reopened', async () => {
    await expect(svc({ status: 'accepted', version: 1 }).reopen(CTX, 'p1', 1))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('issue requires an If-Match version', async () => {
    await expect(svc({ status: 'draft', version: 1 }).issue(CTX, 'p1', Number.NaN))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses when there is no active organization', async () => {
    await expect(svc({ status: 'draft', version: 1 }).list({ orgId: null, userId: 'u1' }, {}))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});
