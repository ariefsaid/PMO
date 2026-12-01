import { describe, expect, it } from 'vitest';
import { hasPayableBill, invoicedById, purchaseHasValue } from './purchaseValue';

const EMPTY = { items: [], purchase_requests: [], purchase_orders: [], invoices: [], payments: [], quotations: [] };

describe('purchaseHasValue', () => {
  it('a purchase with nothing on it has no value', () => {
    expect(purchaseHasValue(EMPTY)).toBe(false);
    expect(purchaseHasValue({ items: [] })).toBe(false);
  });
  it('a server total gives it a value even when the items are not loaded', () => {
    expect(purchaseHasValue({ ...EMPTY, total_value: 50000 })).toBe(true);
    expect(purchaseHasValue({ ...EMPTY, total_value: 0 })).toBe(false);
  });
  it('a line item gives it a value', () => {
    expect(purchaseHasValue({ ...EMPTY, items: [{}] })).toBe(true);
  });
  it.each(['purchase_requests', 'purchase_orders', 'invoices', 'payments'] as const)('a %s record with an amount gives it a value', (key) => {
    expect(purchaseHasValue({ ...EMPTY, [key]: [{ amount: 120 }] })).toBe(true);
  });
  it('a quotation total gives it a value', () => {
    expect(purchaseHasValue({ ...EMPTY, quotations: [{ total_amount: 50 }] })).toBe(true);
  });
  it('records with a zero or missing amount do not', () => {
    expect(purchaseHasValue({ ...EMPTY, invoices: [{ amount: 0 }, { amount: null }, {}] })).toBe(false);
  });
});

describe('hasPayableBill', () => {
  it('AC-PAR-016 a payable bill is a live one with an amount, as the payment step requires', () => {
    expect(hasPayableBill([{ amount: 450000 }])).toBe(true);
    expect(hasPayableBill([{ amount: null }])).toBe(false);
    expect(hasPayableBill([{ amount: 450000, voided_at: '2026-11-30' }])).toBe(false);
    expect(hasPayableBill([{ amount: 450000, erp_docstatus: 2 }])).toBe(false);
    expect(hasPayableBill([{ amount: 450000, erp_cancelled_at: '2026-11-30' }])).toBe(false);
    expect(hasPayableBill([{ amount: null }, { amount: 0 }])).toBe(true);
    expect(hasPayableBill(undefined)).toBe(false);
  });
});

describe('invoicedById', () => {
  it('AC-PAR-013 the person who marked the purchase invoiced (recording its bill does it too) is the bill recorder the payment refuses', () => {
    expect(invoicedById([{ to_status: 'Received', actor_id: 'a' }, { to_status: 'Vendor Invoiced', actor_id: 'pa' }])).toBe('pa');
    expect(invoicedById([{ to_status: 'Received', actor_id: 'a' }])).toBeNull();
    expect(invoicedById(undefined)).toBeNull();
  });
});
