import { describe, it, expect } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { EquipmentService } from '../equipment.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * Equipment moves through a state machine; the booted-app e2e drives the whole
 * cycle against a real database. These unit tests pin the transition guards with
 * no database (fakeDb returns the one equipment row for the status lookup).
 */
const svc = (row: Record<string, unknown>) =>
  new EquipmentService(fakeDb([{ status: 'available', version: 1, ...row }]) as unknown as DbService);

describe('EquipmentService — status guards', () => {
  it('cannot release an item that is not assigned', async () => {
    await expect(svc({ status: 'available' }).release(CTX, 'e1', 1)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('cannot return from maintenance an item that is available', async () => {
    await expect(svc({ status: 'available' }).fromMaintenance(CTX, 'e1', 1)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a stale version is a conflict', async () => {
    await expect(svc({ status: 'available', version: 7 }).assign(CTX, 'e1', { projectId: 'p1' }, 1)).rejects.toBeInstanceOf(ConflictException);
  });
});
