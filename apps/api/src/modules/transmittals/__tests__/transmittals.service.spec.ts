import { describe, it, expect } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { TransmittalsService } from '../transmittals.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * A transmittal is editable and issuable only from draft; the booted-app e2e
 * covers the happy path, the ≥1-item issue rule and acknowledgement against a
 * real database. These unit tests pin the state guards with no database.
 */
const svc = (row: Record<string, unknown>) =>
  new TransmittalsService(fakeDb([{ status: 'issued', version: 1, ...row }]) as unknown as DbService);

describe('TransmittalsService — state guards', () => {
  it('only a draft transmittal can be edited', async () => {
    await expect(svc({ status: 'issued' }).update(CTX, 't1', { subject: 'x' }, 1)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a non-draft transmittal cannot be issued again', async () => {
    await expect(svc({ status: 'issued' }).issue(CTX, 't1', 1)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a stale version is a conflict', async () => {
    await expect(svc({ status: 'draft', version: 5 }).update(CTX, 't1', { subject: 'x' }, 1)).rejects.toBeInstanceOf(ConflictException);
  });
});
