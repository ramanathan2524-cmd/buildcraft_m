import { describe, it, expect } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { AssetsService } from '../assets.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * Assets and their defects move through guarded transitions; the booted-app e2e
 * drives the full lifecycle (and the SQL coverage computation) against a real
 * database. These unit tests pin the state guards and the maker-checker rule
 * with no database — fakeDb returns the single lookup row the service reads.
 */
const svc = (row: Record<string, unknown>) => new AssetsService(fakeDb([row]) as unknown as DbService);

describe('AssetsService — defect state machine', () => {
  it('cannot close a defect that is not resolved', async () => {
    await expect(svc({ status: 'open', version: 1, resolved_by: null }).closeDefect(CTX, 'd1', 1))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('cannot acknowledge a defect that is already closed', async () => {
    await expect(svc({ status: 'closed', version: 1, resolved_by: 'u2' }).acknowledgeDefect(CTX, 'd1', 1))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('a stale version is a conflict', async () => {
    await expect(svc({ status: 'resolved', version: 7, resolved_by: 'u2' }).closeDefect(CTX, 'd1', 1))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('maker-checker: the resolver cannot also close the defect', async () => {
    await expect(svc({ status: 'resolved', version: 1, resolved_by: 'u1' }).closeDefect(CTX, 'd1', 1))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('AssetsService — asset guards', () => {
  it('a decommissioned asset cannot be edited', async () => {
    await expect(svc({ status: 'decommissioned', version: 1 }).update(CTX, 'a1', { name: 'x' }, 1))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('decommission requires an If-Match version', async () => {
    await expect(svc({ status: 'active', version: 1 }).decommission(CTX, 'a1', Number.NaN))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses when there is no active organization', async () => {
    await expect(svc({ status: 'active', version: 1 }).list({ orgId: null, userId: 'u1' }, {}))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});
