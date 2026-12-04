import { describe, it, expect } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { MaintenanceService } from '../maintenance.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * The booted-app e2e drives the full PPM lifecycle (generation, completion,
 * verification) against a real database. These unit tests pin the work-order
 * state guards and the maker-checker rule with no database — fakeDb returns the
 * single lookup row the service reads.
 */
const svc = (row: Record<string, unknown>) => new MaintenanceService(fakeDb([row]) as unknown as DbService);

describe('MaintenanceService — work-order state machine', () => {
  it('cannot complete a work order that is not open', async () => {
    await expect(svc({ status: 'completed', version: 1 }).completeWorkOrder(CTX, 'w1', { notes: 'x' }, 1))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('cannot verify a work order that is not completed', async () => {
    await expect(svc({ status: 'open', version: 1, completed_by: null }).verifyWorkOrder(CTX, 'w1', 1))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('a stale version is a conflict', async () => {
    await expect(svc({ status: 'completed', version: 7, completed_by: 'u2' }).verifyWorkOrder(CTX, 'w1', 1))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('maker-checker: whoever completed the work cannot also verify it', async () => {
    await expect(svc({ status: 'completed', version: 1, completed_by: 'u1' }).verifyWorkOrder(CTX, 'w1', 1))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('cannot cancel a work order that is not open', async () => {
    await expect(svc({ status: 'verified', version: 1 }).cancelWorkOrder(CTX, 'w1', 1))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('completion requires an If-Match version', async () => {
    await expect(svc({ status: 'open', version: 1 }).completeWorkOrder(CTX, 'w1', { notes: 'x' }, Number.NaN))
      .rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('MaintenanceService — schedule guards', () => {
  it('cannot schedule maintenance on a decommissioned asset', async () => {
    await expect(
      svc({ status: 'decommissioned' }).createSchedule(CTX, {
        assetId: 'a1', title: 'Quarterly', frequencyDays: 90, firstDue: '2026-01-01',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses when there is no active organization', async () => {
    await expect(svc({ status: 'active' }).listSchedules({ orgId: null, userId: 'u1' }, {}))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});
