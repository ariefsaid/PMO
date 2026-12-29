import { describe, it, expect } from 'vitest';
import {
  invoiceGross,
  invoiceNet,
  invoiceNumber,
  isPartlyPaid,
  nativeInvoiceSummary,
  nativeLineName,
  overpaidBy,
  paidToDate,
  previewInvoiceDraft,
  receiptNumber,
} from './nativeInvoice';

const unpaid = { pmo_native: true, status: 'Unpaid' as const, amount: 1_000_000, tax_amount: 110_000, tax_treatment: 'exclusive', erp_outstanding_amount: 610_000 };

describe('nativeInvoice display rules (#784)', () => {
  it('AC-1048-01 derives net and gross consistently for inclusive and exclusive invoices', () => {
    const inclusive = { amount: 1_110_000, tax_amount: 110_000, tax_treatment: 'inclusive' };
    expect(invoiceNet(inclusive)).toBe(1_000_000);
    expect(invoiceNet(inclusive)! + inclusive.tax_amount).toBe(invoiceGross(inclusive));
    expect(invoiceNet({ amount: 1_000_000, tax_amount: 110_000, tax_treatment: 'exclusive' })).toBe(1_000_000);
    expect(invoiceNet({ amount: null, tax_amount: 0, tax_treatment: 'exclusive' })).toBeNull();
    expect(invoiceNet({ amount: 1_110_000.01, tax_amount: 110_000.006, tax_treatment: 'inclusive' })).toBe(1_000_000);
  });
  it('AC-NAR-003 an exclusive invoice owes its amount plus tax; an inclusive one owes its amount', () => {
    expect(invoiceGross(unpaid)).toBe(1_110_000);
    expect(invoiceGross({ amount: 1_110_000, tax_amount: 110_000, tax_treatment: 'inclusive' })).toBe(1_110_000);
    expect(invoiceGross({ amount: null, tax_amount: 0, tax_treatment: 'exclusive' })).toBeNull();
  });
  it.each([
    ['exclusive', 1_000_000, 110_000, 1_110_000],
    ['exclusive', 1_000_000, 0, 1_000_000],
    ['exclusive', 0, 0, 0],
    ['exclusive', -500_000, -55_000, -555_000],
    ['exclusive', 0.1, 0.2, 0.3],
    ['exclusive', 63_400_000_000.55, 6_974_000_000.06, 70_374_000_000.61],
    ['inclusive', 1_110_000, 110_000, 1_110_000],
    ['inclusive', 0, 0, 0],
    ['inclusive', -555_000, -55_000, -555_000],
    ['inclusive', 100.005, 9.91, 100.005],
  ])('#3256 a valid %s invoice of %d with tax %d keeps its gross of %d', (tax_treatment, amount, tax_amount, gross) => {
    expect(invoiceGross({ amount, tax_amount, tax_treatment })).toBe(gross);
  });
  it('#3256 an invoice whose gross is not a finite number has no gross', () => {
    // A row read without its tax columns: the types promise them, the response did not carry them.
    expect(invoiceGross({ amount: 1_000_000 } as Parameters<typeof invoiceGross>[0])).toBeNull();
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(invoiceGross({ amount: 1_000_000, tax_amount: bad, tax_treatment: 'exclusive' })).toBeNull();
      expect(invoiceGross({ amount: bad, tax_amount: 0, tax_treatment: 'exclusive' })).toBeNull();
      expect(invoiceGross({ amount: bad, tax_amount: 0, tax_treatment: 'inclusive' })).toBeNull();
    }
  });
  it('AC-NAR-003 a PMO or ERP invoice with part of its gross settled is Partly paid', () => {
    expect(isPartlyPaid(unpaid)).toBe(true);
    expect(isPartlyPaid({ ...unpaid, pmo_native: false, status: 'Submitted' })).toBe(true);
  });
  it('AC-NAR-003 nothing settled, fully settled, Paid, or an ineligible status is never Partly paid', () => {
    expect(isPartlyPaid({ ...unpaid, erp_outstanding_amount: 1_110_000 })).toBe(false);
    expect(isPartlyPaid({ ...unpaid, erp_outstanding_amount: 0 })).toBe(false);
    expect(isPartlyPaid({ ...unpaid, status: 'Paid' })).toBe(false);
    expect(isPartlyPaid({ ...unpaid, status: 'Draft' })).toBe(false);
    expect(isPartlyPaid({ ...unpaid, erp_outstanding_amount: null })).toBe(false);
  });
  it('AC-NAR-003 (DD-NAR-17) a PMO invoice paid beyond its gross reads the excess; otherwise nothing', () => {
    expect(overpaidBy({ pmo_native: true, overpaid_amount: 90_000 })).toBe(90_000);
    expect(overpaidBy({ pmo_native: true, overpaid_amount: 0 })).toBeNull();
    expect(overpaidBy({ pmo_native: true, overpaid_amount: null })).toBeNull();
    expect(overpaidBy({ pmo_native: true })).toBeNull();
    expect(overpaidBy({ pmo_native: false, overpaid_amount: 90_000 })).toBeNull();
  });
  it('AC-NAR-002 the number read is the ERP number, else the PMO number', () => {
    expect(invoiceNumber({ si_number: 'ACC-SINV-1', pmo_number: null })).toBe('ACC-SINV-1');
    expect(invoiceNumber({ si_number: null, pmo_number: 'INV-2610070001' })).toBe('INV-2610070001');
    expect(invoiceNumber({ si_number: null })).toBeNull();
    expect(receiptNumber({ ip_number: null, pmo_number: 'RCV-2610070001' })).toBe('RCV-2610070001');
    expect(receiptNumber({ ip_number: 'ACC-PAY-1', pmo_number: null })).toBe('ACC-PAY-1');
  });
  it('AC-NAR-002 a PMO invoice is summarised by its first line and how many more', () => {
    const line = { item_code: 'SVC', description: 'Site survey', qty: 1, rate: 1, amount: 1 };
    expect(nativeInvoiceSummary({ native_lines: [line] })).toBe('Site survey');
    expect(nativeInvoiceSummary({ native_lines: [line, { ...line, description: null }] })).toBe('Site survey +1');
    expect(nativeInvoiceSummary({ native_lines: [{ ...line, description: null }] })).toBe('SVC');
    expect(nativeInvoiceSummary({ native_lines: null })).toBeNull();
  });
  it('AC-NAR-003 (I-4) a PMO invoice reads what has been paid, so gross − paid = outstanding reconciles by eye', () => {
    expect(paidToDate(unpaid)).toBe(500_000);
    expect(paidToDate({ ...unpaid, status: 'Paid', erp_outstanding_amount: 0 })).toBe(1_110_000);
    // DD-NAR-17: an overpaid invoice has paid its gross plus the excess.
    expect(paidToDate({ ...unpaid, status: 'Paid', erp_outstanding_amount: 0, overpaid_amount: 90_000 })).toBe(1_200_000);
    expect(paidToDate({ ...unpaid, erp_outstanding_amount: 1_110_000 })).toBe(0);
  });
  it('AC-NAR-003 (I-4) a Draft, a Cancelled, an ERP or an unreported invoice has no paid-to-date', () => {
    expect(paidToDate({ ...unpaid, status: 'Draft', erp_outstanding_amount: null })).toBeNull();
    expect(paidToDate({ ...unpaid, status: 'Cancelled', erp_outstanding_amount: 0 })).toBeNull();
    expect(paidToDate({ ...unpaid, pmo_native: false })).toBeNull();
    expect(paidToDate({ ...unpaid, erp_outstanding_amount: null })).toBeNull();
  });
});

describe('invoice draft review (S16)', () => {
  it('AC-S16-001 previews per-line rounded cents with the stored reduced tax base', () => {
    expect(previewInvoiceDraft(
      [{ qty: 2, rate: 100 }, { qty: 1, rate: 50 }],
      { treatment: 'exclusive', rate: 12, fraction: { numerator: 11, denominator: 12 } },
    )).toEqual({ subtotal: 250, tax: 27.5, total: 277.5, reason: null });

    expect(previewInvoiceDraft(
      [{ qty: 0.125, rate: 0.12 }, { qty: 0.5, rate: 0.01 }, { qty: 0.5, rate: 0.01 }],
      { treatment: 'exclusive', rate: 0, fraction: { numerator: 1, denominator: 1 } },
    )).toEqual({ subtotal: 0.04, tax: 0, total: 0.04, reason: null });

    expect(previewInvoiceDraft(
      [{ qty: 1, rate: 1110 }],
      { treatment: 'inclusive', rate: 12, fraction: { numerator: 11, denominator: 12 } },
    )).toEqual({ subtotal: 1000, tax: 110, total: 1110, reason: null });
  });

  it('AC-S16-002 keeps invalid lines and unavailable tax distinct from a known zero tax', () => {
    expect(previewInvoiceDraft(
      [{ qty: 1, rate: Number.NaN }],
      { treatment: 'exclusive', rate: 0, fraction: { numerator: 1, denominator: 1 } },
    )).toEqual({ subtotal: null, tax: null, total: null, reason: 'invalid-lines' });
    expect(previewInvoiceDraft(
      [{ qty: 0.0001, rate: 100 }],
      { treatment: 'exclusive', rate: 0, fraction: { numerator: 1, denominator: 1 } },
    )).toEqual({ subtotal: null, tax: null, total: null, reason: 'invalid-lines' });
    expect(previewInvoiceDraft(
      [{ qty: Number.POSITIVE_INFINITY, rate: 100 }],
      { treatment: 'exclusive', rate: 0, fraction: { numerator: 1, denominator: 1 } },
    )).toEqual({ subtotal: null, tax: null, total: null, reason: 'invalid-lines' });

    expect(previewInvoiceDraft([{ qty: 2, rate: 100 }], null)).toEqual({
      subtotal: 200, tax: null, total: null, reason: 'tax-unavailable',
    });

    expect(previewInvoiceDraft(
      [{ qty: 2, rate: 100 }],
      { treatment: 'exclusive', rate: 0, fraction: { numerator: 1, denominator: 1 } },
    )).toEqual({ subtotal: 200, tax: 0, total: 200, reason: null });

    expect(previewInvoiceDraft(
      [{ qty: 2, rate: 100 }],
      { treatment: 'exclusive', rate: 12, fraction: { numerator: 0, denominator: 12 } },
    )).toEqual({ subtotal: 200, tax: null, total: null, reason: 'tax-unavailable' });
  });
});

describe('nativeLineName (#2465)', () => {
  const t = (key: string, fallback: string) => `[${key}] ${fallback}`;
  it('AC-NAR-041 names a claim\'s down-payment lines by role, in the viewer\'s language, not by the native item code', () => {
    expect(nativeLineName({ role: 'down_payment', description: 'Down payment', item_code: null }, t)).toBe('[finance:financeCopy.nativeLineDownPayment] Down payment');
    expect(nativeLineName({ role: 'down_payment_recovery', description: 'Down payment recovery', item_code: 'DOWN-PAYMENT' }, t))
      .toBe('[finance:financeCopy.nativeLineDownPaymentRecovery] Down payment recovery');
  });
  it('AC-NAR-041 any other line keeps its own description, then its item code', () => {
    expect(nativeLineName({ description: 'Route survey', item_code: 'SURVEY' }, t)).toBe('Route survey');
    expect(nativeLineName({ description: null, item_code: 'SURVEY' }, t)).toBe('SURVEY');
    expect(nativeLineName({ description: null, item_code: null }, t)).toBeNull();
  });
});
