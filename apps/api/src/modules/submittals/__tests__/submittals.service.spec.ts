import { describe, it, expect } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { SubmittalsService } from '../submittals.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * Submittal review is maker-checker: whoever submitted a revision (even holding
 * submittal:review) must not review it. The booted-app e2e covers the lifecycle,
 * dispositions, ball-in-court and cross-tenant isolation; these unit tests pin
 * the review guards with no database.
 */
const revision = (fields: Record<string, unknown>) =>
  fakeDb([{ id: 'r1', submittal_id: 's1', version: 1, ...fields }]) as unknown as DbService;

describe('SubmittalsService — review guards', () => {
  it('the submitter cannot review their own revision', async () => {
    const db = revision({ status: 'submitted', submitted_by: 'u1' });
    await expect(new SubmittalsService(db).reviewRevision(CTX, 'r1', { disposition: 'approved' }, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('only a submitted revision can be reviewed', async () => {
    const db = revision({ status: 'draft', submitted_by: 'u2' });
    await expect(new SubmittalsService(db).reviewRevision(CTX, 'r1', { disposition: 'approved' }, 1)).rejects.toBeInstanceOf(BadRequestException);
  });
});
