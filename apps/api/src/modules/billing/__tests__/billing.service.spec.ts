import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { BillingService } from '../billing.service';
import { DbService } from '../../../db/db.service';
import { fakeDb } from '../../../common/guards/__tests__/helpers';

const CTX = { orgId: 'org1', userId: 'u1' };

/**
 * Maker-checker is enforced in the service layer for BOTH vendor invoices and
 * payments (a creator holding the approve permission must still not approve or
 * reject their own record). The booted-app e2e covers the permission, lifecycle,
 * and over-payment paths; these unit tests pin the self-approval guard with no DB.
 */
const invoiceOwnedBy = (userId: string) =>
  fakeDb([{ id: 'i1', created_by: userId, status: 'submitted', version: 1, amount: '100.0000', tax_amount: '0.0000' }]) as unknown as DbService;
const paymentOwnedBy = (userId: string) =>
  fakeDb([{ id: 'p1', created_by: userId, status: 'submitted', version: 1, amount: '50.0000', invoice_id: 'i1' }]) as unknown as DbService;

describe('BillingService — maker-checker', () => {
  it('the invoice creator cannot approve their own invoice', async () => {
    await expect(new BillingService(invoiceOwnedBy('u1')).approveInvoice(CTX, 'i1', 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the invoice creator cannot reject their own invoice', async () => {
    await expect(new BillingService(invoiceOwnedBy('u1')).rejectInvoice(CTX, 'i1', {}, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the payment creator cannot approve their own payment', async () => {
    await expect(new BillingService(paymentOwnedBy('u1')).approvePayment(CTX, 'p1', 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the payment creator cannot reject their own payment', async () => {
    await expect(new BillingService(paymentOwnedBy('u1')).rejectPayment(CTX, 'p1', {}, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
