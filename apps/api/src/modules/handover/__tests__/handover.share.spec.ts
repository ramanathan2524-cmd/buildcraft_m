import { describe, it, expect } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { HandoverService } from '../handover.service';
import { DbService } from '../../../db/db.service';
import { publicBranding } from '../../branding/branding.util';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * The booted-app e2e drives the full share-link flow against a real database
 * (incl. the SECURITY DEFINER resolver). These unit tests pin the token-flow
 * guards and the safe public projection with no database.
 */
function fakeDb(rowsFor: (sql: string) => Record<string, unknown>[]) {
  const client = { query: async (sql: string) => ({ rows: rowsFor(sql) }) };
  return {
    query: async (sql: string) => rowsFor(sql), // DbService.query → rows[]
    withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client),
    withSettings: async <T>(_s: unknown, fn: (c: typeof client) => Promise<T>) => fn(client),
  } as unknown as DbService;
}

describe('HandoverService — share links & public sign-off', () => {
  it('rejecting without a reason fails before any token lookup', async () => {
    const svc = new HandoverService(fakeDb(() => { throw new Error('should not touch db'); }));
    await expect(svc.publicSignoff('tok', 'reject', { name: 'Jo' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('an unknown/expired token resolves to nothing → 404', async () => {
    const svc = new HandoverService(fakeDb((sql) => (sql.includes('resolve_handover_token') ? [] : [])));
    await expect(svc.publicView('tok')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('only an issued package can be shared', async () => {
    const svc = new HandoverService(fakeDb((sql) => (sql.includes('for update') ? [{ id: 'p1', status: 'draft', version: 1 }] : [])));
    await expect(svc.createShareLink(CTX, 'p1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a non-issued package cannot be signed off via a link', async () => {
    const svc = new HandoverService(fakeDb((sql) => {
      if (sql.includes('resolve_handover_token')) return [{ org_id: 'o1', package_id: 'p1' }];
      if (sql.includes('for update')) return [{ status: 'accepted' }];
      return [];
    }));
    await expect(svc.publicSignoff('tok', 'accept', { name: 'Jo' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('the public view exposes only safe fields (no created_by / issued_by / token)', async () => {
    const svc = new HandoverService(fakeDb((sql) => {
      if (sql.includes('resolve_handover_token')) return [{ org_id: 'o1', package_id: 'p1' }];
      if (sql.includes('from handover_packages where id')) {
        return [{
          code: 'HO-001', title: 'O&M', description: 'desc', status: 'accepted',
          issued_at: 'I', accepted_at: 'A', rejection_reason: null, signed_by_name: 'Jane Client', version: 3,
          // internal fields that must NOT leak:
          created_by: 'SECRET-USER', issued_by: 'SECRET-USER', share_token_hash: 'SECRET-HASH',
        }];
      }
      if (sql.includes('from handover_items')) return [{ item_type: 'note', title: 'Keys', notes: null }];
      return [];
    }));
    const view = await svc.publicView('tok');
    expect(view).toEqual({
      code: 'HO-001', title: 'O&M', description: 'desc', status: 'accepted',
      issuedAt: 'I', acceptedAt: 'A', rejectionReason: null, signedByName: 'Jane Client',
      items: [{ itemType: 'note', title: 'Keys', notes: null }], version: 3,
      branding: publicBranding(null), // default branding (no org_branding row in the fake db)
    });
    const keys = Object.keys(view);
    expect(keys).not.toContain('created_by');
    expect(keys).not.toContain('issued_by');
    expect(keys).not.toContain('share_token_hash');
  });
});
