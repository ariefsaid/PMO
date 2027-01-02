import { describe, expect, it } from 'vitest';
import { purchaseActions, purchaseStateAllows } from './purchasePayState';

const OFF = { request_before_order: false, approval_before_order: false, approval_before_payment: false, receipt_before_invoice: false };
const ready = { status: 'Received', approved: true, hasRequest: true, hasReceipt: true };

describe('the purchase state rule', () => {
  it('REQ-01 needs no organisation rules for a received purchase', () => expect(purchaseStateAllows(ready, undefined)).toBe('yes'));
  it.each(['Rejected', 'Cancelled', 'Requested', 'Draft'])('never opens for a %s purchase', (status) => expect(purchaseStateAllows({ ...ready, status }, OFF)).toBe('no'));
  it('follows the receipt rule of the organisation', () => {
    const ordered = { ...ready, status: 'Ordered', hasReceipt: false };
    expect(purchaseStateAllows(ordered, undefined)).toBe('unknown');
    expect(purchaseStateAllows(ordered, { ...OFF, receipt_before_invoice: true })).toBe('no');
    expect(purchaseStateAllows(ordered, OFF)).toBe('yes');
  });
  it('follows the approval and the purchase request rules', () => {
    expect(purchaseStateAllows({ ...ready, approved: false }, { ...OFF, approval_before_order: true })).toBe('no');
    expect(purchaseStateAllows({ ...ready, hasRequest: false }, { ...OFF, request_before_order: true })).toBe('no');
  });
});

describe('who starts what on a purchase', () => {
  it('a requester gets the request as the filled action', () => expect(purchaseActions({ mayAsk: true, recordsInvoice: false, main: undefined })).toEqual({ filled: 'request', first: null }));
  it('a Project Administrator keeps the direct invoice in the menu', () => expect(purchaseActions({ mayAsk: true, recordsInvoice: false, main: 'Vendor Invoiced' })).toEqual({ filled: 'request', first: 'step' }));
  it('Finance keeps the direct invoice as the filled action', () => expect(purchaseActions({ mayAsk: true, recordsInvoice: true, main: 'Vendor Invoiced' })).toEqual({ filled: 'step', first: 'request' }));
  it('another next step stays the filled action', () => expect(purchaseActions({ mayAsk: true, recordsInvoice: false, main: 'Received' })).toEqual({ filled: 'step', first: 'request' }));
  it('without the right to ask nothing changes', () => {
    expect(purchaseActions({ mayAsk: false, recordsInvoice: false, main: 'Received' })).toEqual({ filled: 'step', first: null });
    expect(purchaseActions({ mayAsk: false, recordsInvoice: false, main: undefined })).toEqual({ filled: 'none', first: null });
  });
});
