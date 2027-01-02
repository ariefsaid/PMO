import { describe, expect, it } from 'vitest';
import type { PaymentRequestContext } from '@/src/lib/paymentRequests/contract';
import { applicableDocuments, emptyRequest, fieldsOf, firstMissing, invoiceTotal, isNewSupplier, NEW_SUPPLIER, OVERHEAD, valuesOfPurchase, type RequestValues } from './requestForm';

const required: PaymentRequestContext['required_documents'] = [
  { id: 'd1', kind: 'rental', name: 'Supplier invoice', min_amount: null, note: '', tax_document: false, sort: 1 },
  { id: 'd2', kind: 'rental', name: 'Tax invoice', min_amount: 5_000_000, note: '', tax_document: true, sort: 2 },
  { id: 'd3', kind: 'goods', name: 'Delivery note', min_amount: null, note: '', tax_document: false, sort: 1 },
];
const complete: RequestValues = {
  ...emptyRequest('IDR'), docKind: 'rental', project: 'p1', supplierId: 's1', budgetCategory: 'Equipment', description: 'Crane',
  invoiceNumber: 'A/1', invoiceDate: '2026-10-31', amount: '1000', taxTreatment: 'exclusive', taxAmount: '110',
};
const facts = { purchase: null, documents: [], filled: new Set<string>() };

describe('the rules of the request form', () => {
  it('REQ-02 adds the tax to an amount before tax, and not to an amount that has the tax inside', () => {
    expect(invoiceTotal({ ...complete, amount: '48000000', taxAmount: '5280000' })).toBe(53_280_000);
    expect(invoiceTotal({ ...complete, taxTreatment: 'inclusive' })).toBe(1000);
    expect(invoiceTotal({ ...complete, amount: '0.1', taxAmount: '0.2' })).toBe(0.3);
    expect(invoiceTotal({ ...complete, amount: '' })).toBeNull();
  });

  it('REQ-06 asks for the documents of the kind whose minimum amount is reached', () => {
    expect(applicableDocuments(required, { ...complete, amount: '4999999' }).map((d) => d.id)).toEqual(['d1']);
    expect(applicableDocuments(required, { ...complete, amount: '5000000' }).map((d) => d.id)).toEqual(['d1', 'd2']);
    expect(applicableDocuments(required, { ...complete, docKind: '' })).toEqual([]);
  });

  it('names the first missing field in the order of the form, and nothing when the request is complete', () => {
    expect(firstMissing(complete, facts)).toBeNull();
    expect(firstMissing({ ...emptyRequest('IDR') }, facts)).toEqual({ field: 'docKind' });
    for (const field of ['docKind', 'project', 'supplierId', 'budgetCategory', 'description', 'invoiceNumber', 'invoiceDate', 'amount', 'taxTreatment', 'taxAmount'] as const) {
      expect(firstMissing({ ...complete, [field]: '' }, facts), field).toEqual({ field });
    }
  });

  it('REQ-02 a document without a number needs its kind and its date', () => {
    const noNumber = { ...complete, noNumber: true, invoiceNumber: '' };
    expect(firstMissing(noNumber, facts)).toEqual({ field: 'noNumberKind' });
    expect(firstMissing({ ...noNumber, noNumberKind: 'Receipt' }, facts)).toBeNull();
    expect(firstMissing({ ...noNumber, noNumberKind: 'Receipt', invoiceDate: '' }, facts)).toEqual({ field: 'invoiceDate' });
  });

  it('REQ-08 names the document that has no file', () => {
    const documents = applicableDocuments(required, { ...complete, amount: '5000000' });
    expect(firstMissing(complete, { ...facts, documents, filled: new Set(['d1']) })).toEqual({ document: 'Tax invoice' });
    expect(firstMissing(complete, { ...facts, documents, filled: new Set(['d1', 'd2']) })).toBeNull();
  });

  it('REQ-09 an urgent or fast track request needs a reason', () => {
    expect(firstMissing({ ...complete, handling: 'urgent' }, facts)).toEqual({ field: 'handlingReason' });
    expect(firstMissing({ ...complete, handling: 'fast_track', handlingReason: ' ' }, facts)).toEqual({ field: 'handlingReason' });
    expect(firstMissing({ ...complete, handling: 'urgent', handlingReason: 'Stops' }, facts)).toBeNull();
  });

  it('REQ-02 a new supplier needs its name', () => {
    const values = { ...complete, supplierId: NEW_SUPPLIER };
    expect(isNewSupplier(values)).toBe(true);
    expect(firstMissing(values, facts)).toEqual({ field: 'newSupplierName' });
    expect(fieldsOf({ ...values, newSupplierName: ' CV Baru ' }, { purchase: null })).toMatchObject({ supplier_id: null, new_supplier_name: 'CV Baru' });
  });

  it('refuses an amount that is not above zero or has too many decimals, and a tax that is above an inclusive amount', () => {
    expect(firstMissing({ ...complete, amount: '0' }, facts)).toEqual({ field: 'amount' });
    expect(firstMissing({ ...complete, amount: '1.123' }, facts)).toEqual({ field: 'amount' });
    expect(firstMissing({ ...complete, taxTreatment: 'inclusive', taxAmount: '1000' }, facts)).toEqual({ field: 'taxAmount' });
    expect(firstMissing({ ...complete, taxAmount: '0' }, facts)).toBeNull();
  });

  it('REQ-03 a purchase fills in its facts, and the form asks only for what the purchase does not hold', () => {
    const purchase = {
      id: 'pr', code: 'P-1', title: 'Crane', status: 'Received' as const, project_id: null, project_name: null, supplier_id: 's9', supplier_name: 'CV', currency: 'USD',
      payment_channel_id: 'c1', budget_category: 'Equipment' as const, approved_total: null, billed_total: null,
    };
    const values = valuesOfPurchase(emptyRequest('IDR'), purchase);
    expect(values).toMatchObject({ project: OVERHEAD, supplierId: 's9', currency: 'USD', channelId: 'c1', budgetCategory: 'Equipment' });
    expect(firstMissing({ ...complete, ...values, docKind: 'rental' }, { ...facts, purchase })).toEqual({ field: 'description' });
    expect(fieldsOf(values, { purchase })).toMatchObject({ procurement_id: 'pr', project_id: null, supplier_id: 's9', currency: 'USD', payment_channel_id: 'c1' });
  });

  it('writes blank fields as null, so a draft can be saved at any moment', () => {
    expect(fieldsOf(emptyRequest('IDR'), { purchase: null })).toEqual({
      procurement_id: null, project_id: null, supplier_id: null, new_supplier_name: null, doc_kind: null, invoice_number: null, no_number_kind: null, invoice_date: null,
      amount: null, tax_treatment: null, tax_amount: null, currency: 'IDR', budget_category: null, payment_channel_id: null, description: null, wanted_payment_date: null,
      handling: 'normal', handling_reason: null,
    });
  });
});
