import { describe, it, expect } from 'vitest';
import { kindConfig, STATUS_OPTIONS, GROUP_REF_KINDS, localizedRecordKindLabel, statusOptionLabel } from './recordCaptureConfig';
import { VI_FIELD_TEST_IDS } from './vendorInvoiceTestIds';

const t = ((_k: string, fb: string) => fb) as never;

describe('recordCaptureConfig', () => {
  it('GR keeps its bespoke ids, no amount, default Complete', () => {
    const c = kindConfig('goods_receipt', t);
    expect(c).toMatchObject({ formTestId: 'form-create-gr', showAmount: false, defaultStatus: 'Complete', saveTestId: 'btn-save-gr' });
  });
  it('VI single-sources its field ids and never offers Paid', () => {
    const c = kindConfig('vendor_invoice', t);
    expect(c.refTestId).toBe(VI_FIELD_TEST_IDS.ref);
    expect(STATUS_OPTIONS.vendor_invoice).not.toContain('Paid');
  });
  it('generic kinds derive ids from the kind; only payment links an invoice', () => {
    expect(kindConfig('purchase_order', t)).toMatchObject({ formTestId: 'form-capture-purchase_order', defaultStatus: 'Draft', showInvoiceFk: false });
    expect(kindConfig('payment', t)).toMatchObject({ showInvoiceFk: true, defaultStatus: 'Pending', saveLabel: 'Save Payment' });
  });
  it('#3864 a payment names its reference a bank reference; the other generic kinds keep "External ref"', () => {
    expect(kindConfig('payment', t)).toMatchObject({ refLabel: 'Bank reference', refPlaceholder: 'e.g. transfer number 20261229-0457' });
    expect(kindConfig('purchase_order', t)).toMatchObject({ refLabel: 'External ref', refPlaceholder: 'e.g. SUPPLIER-PO-001' });
    expect(kindConfig('rfq', t)).toMatchObject({ refLabel: 'External ref' });
  });
  it('group-ref kinds and labels', () => {
    expect([...GROUP_REF_KINDS].sort()).toEqual(['purchase_order', 'purchase_request', 'vendor_invoice']);
    expect(localizedRecordKindLabel('vendor_invoice', t)).toBe('Supplier Invoice');
    expect(statusOptionLabel('Scheduled', t)).toBe('Scheduled');
    expect(statusOptionLabel('Unknown', t)).toBe('Unknown');
  });
});
