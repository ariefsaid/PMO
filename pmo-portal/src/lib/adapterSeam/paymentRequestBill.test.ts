import { describe, expect, it } from 'vitest';
import {
  isPaymentRequestBill, oneBillLine, parsePaymentRequestBill, paymentRequestBillCommand, paymentRequestBillForTier,
  requestBillTotals, type PaymentRequestBillFacts,
} from './paymentRequestBill';

const ID = '32680000-0000-4000-8000-000000001001';
const PURCHASE = '32680000-0000-4000-8000-000000000c01';
const facts: PaymentRequestBillFacts = {
  request_id: ID, procurement_id: PURCHASE, amount: 100, tax_treatment: 'exclusive', tax_amount: 11, withheld_type: 'pph23', withheld_amount: 2,
  invoice_number: 'INV-1', invoice_date: '2026-12-01', currency: 'IDR', description: 'First half of the pumps',
};

describe('the command of a payment request bill', () => {
  it('carries the net amount, the taxes and the invoice facts of the request', () => {
    expect(paymentRequestBillCommand(facts)).toEqual({
      erp_doc_kind: 'purchase-invoice', paymentRequestId: ID, procurementId: PURCHASE, amount: 100, currency: 'IDR',
      taxAmounts: { vatAmount: 11, withheldAmount: 2, pphType: 'pph23' },
      invoiceNumber: 'INV-1', invoiceDate: '2026-12-01', description: 'First half of the pumps',
    });
  });
  it('takes the VAT out of an amount that includes it, exactly in cents', () => {
    const c = paymentRequestBillCommand({ ...facts, amount: 0.3, tax_treatment: 'inclusive', tax_amount: 0.1, withheld_amount: 0, withheld_type: null });
    expect(c.amount).toBe(0.2);
    expect(c.taxAmounts).toEqual({ vatAmount: 0.1, withheldAmount: 0, pphType: null });
  });
  it('carries the tax ids only when they are chosen', () => {
    expect(paymentRequestBillCommand(facts, ['7', '9']).taxAmounts.taxIds).toEqual(['7', '9']);
    expect('taxIds' in paymentRequestBillCommand(facts).taxAmounts).toBe(false);
  });
  it('carries the expense account only when the facts name one', () => {
    expect(paymentRequestBillCommand({ ...facts, expense_account: 'Materials - SC' }).expenseAccount).toBe('Materials - SC');
    expect('expenseAccount' in paymentRequestBillCommand({ ...facts, expense_account: null })).toBe(false);
  });
  it.each([
    ['an expense account without a name', { expense_account: ' ' }], ['a line on an account without a text', { expense_account: 'Materials - SC', description: null }],
    ['no purchase', { procurement_id: null }], ['an amount of zero', { amount: 0 }], ['a negative amount', { amount: -1 }], ['an amount that is not a number', { amount: Number.NaN }],
    ['three decimals', { amount: 1.005 }], ['a tax that takes the whole amount', { tax_treatment: 'inclusive', tax_amount: 100 }], ['a negative tax', { tax_amount: -1 }],
    ['a withheld tax above the net amount', { withheld_amount: 101 }], ['a withheld tax without its type', { withheld_type: null }], ['an unknown type', { withheld_type: 'pph21' }],
    ['an unknown tax treatment', { tax_treatment: 'none' }], ['no currency', { currency: '' }], ['a request id that is not a uuid', { request_id: 'x' }],
  ])('refuses %s', (_why, change) => {
    expect(() => paymentRequestBillCommand({ ...facts, ...change } as PaymentRequestBillFacts)).toThrow(/payment request bill/);
  });
});

describe('parsePaymentRequestBill', () => {
  it('reads back what the builder wrote and refuses a damaged record', () => {
    const record: Record<string, unknown> & { taxAmounts: object } = { ...paymentRequestBillCommand(facts) };
    expect(parsePaymentRequestBill(record)).toEqual(record);
    expect(() => parsePaymentRequestBill({ ...record, amount: '100' })).toThrow(/payment request bill/);
    expect(() => parsePaymentRequestBill({ ...record, taxAmounts: undefined })).toThrow(/payment request bill/);
    expect(() => parsePaymentRequestBill({ ...record, taxAmounts: { ...record.taxAmounts, taxIds: 'x' } })).toThrow(/payment request bill/);
  });
  it('a record is a request bill as soon as it names a request, however badly', () => {
    expect(isPaymentRequestBill({ paymentRequestId: 5 })).toBe(true);
    expect(isPaymentRequestBill({ paymentRequestId: null })).toBe(false);
    expect(isPaymentRequestBill({})).toBe(false);
  });
});

describe('the fields each ERP reads', () => {
  it('ERPNext takes the VAT and the withheld tax as amounts', () => {
    expect(paymentRequestBillForTier(paymentRequestBillCommand(facts, ['7']), 'erpnext')).toMatchObject({
      referenceNumber: 'INV-1', vatAmount: 11, withheldAmount: 2, pphType: 'pph23' });
    expect('taxIds' in paymentRequestBillForTier(paymentRequestBillCommand(facts, ['7']), 'erpnext')).toBe(false);
  });
  it('Odoo takes tax ids and none of the amount fields', () => {
    const r = paymentRequestBillForTier(paymentRequestBillCommand(facts, ['7', '9']), 'odoo');
    expect(r).toMatchObject({ referenceNumber: 'INV-1', taxIds: ['7', '9'] });
    for (const f of ['vatAmount', 'withheldAmount', 'pphType', 'taxTemplate']) expect(f in r).toBe(false);
  });
  it('Odoo gets an explicit empty choice when the request has no tax', () => {
    const r = paymentRequestBillForTier(paymentRequestBillCommand({ ...facts, tax_amount: 0, withheld_amount: 0, withheld_type: null }), 'odoo');
    expect(r.taxIds).toEqual([]);
  });
});

describe('one line for the net amount', () => {
  const two = [{ item_code: 'A', qty: 2, rate: 300, link: 'l1' }, { item_code: 'B', qty: 1, rate: 400, link: 'l2' }];
  it('several lines become one line of quantity 1 without the order link', () => {
    expect(oneBillLine(two, 100, 'qty', ['link'])).toEqual({ item_code: 'A', qty: 1, rate: 100 });
  });
  it('the only line keeps its quantity, rate and order link when it is worth the net amount', () => {
    expect(oneBillLine([two[0]], 600, 'qty', ['link'])).toEqual(two[0]);
    expect(oneBillLine([two[0]], 300, 'qty', ['link'])).toEqual({ item_code: 'A', qty: 1, rate: 300 });
  });
  it('refuses a purchase without a line', () => {
    expect(() => oneBillLine([], 100, 'qty', [])).toThrow(/payment request bill/);
  });
});

it('the total of the ERP document is net plus VAT minus the withheld tax', () => {
  expect(requestBillTotals(paymentRequestBillCommand(facts))).toEqual({ net: '100.00', total: '109.00' });
});
