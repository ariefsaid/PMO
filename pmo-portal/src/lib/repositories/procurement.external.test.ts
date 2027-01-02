import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * AC-ENA-001 — the byte-for-byte regression net (Slice 1, EARLY per the plan's binding ordering).
 *
 * With an empty/cold ownership map (the state of every non-flipped org — every client that does NOT
 * employ ERPNext, FR-ENA-004), every procurement/company write on `repositories.procurement.*` /
 * `repositories.company.*` must keep hitting the EXISTING direct DAL (RPC/insert/update) — never
 * `dispatchDomainCommand` — and produce byte-for-byte the same returned row / thrown `.code` as
 * pre-P2. This is the single owning test for AC-ENA-001; it MUST land before any repository routing
 * wiring touches the procurement/companies path (plan §2 point 7 — the P1 C1 discipline).
 */

vi.mock('@/src/lib/db/procurementRecords', () => ({
  createPurchaseRequest: vi.fn(),
  createRfq: vi.fn(),
  createPurchaseOrder: vi.fn(),
  createPayment: vi.fn(),
}));
vi.mock('@/src/lib/db/procurementLifecycle', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/db/procurementLifecycle')>();
  return {
    ...actual,
    getProcurementDetail: vi.fn(),
    transitionProcurement: vi.fn(),
    createQuotation: vi.fn(),
    createReceipt: vi.fn(),
    createInvoice: vi.fn(),
    setProcurementInvoiceEfaktur: vi.fn(),
    isPreCutoverProcurement: vi.fn(),
  };
});
vi.mock('@/src/lib/db/companies', () => ({
  createCompany: vi.fn(),
  updateCompany: vi.fn(),
  listClientCompanies: vi.fn(),
  listCompanies: vi.fn(),
  getCompany: vi.fn(),
  archiveCompany: vi.fn(),
  deleteCompany: vi.fn(),
}));

import * as dispatchClient from '@/src/lib/adapterSeam/dispatchClient';
import { clearOwnershipCache, setTaskOwnership } from '@/src/lib/adapterSeam/ownershipCache';
import { repositories } from '@/src/lib/repositories';
import {
  createPurchaseRequest,
  createRfq,
  createPurchaseOrder,
  createPayment,
} from '@/src/lib/db/procurementRecords';
import {
  transitionProcurement,
  createQuotation,
  createReceipt,
  createInvoice,
  setProcurementInvoiceEfaktur,
  isPreCutoverProcurement,
  getProcurementDetail,
  ProcurementError,
} from '@/src/lib/db/procurementLifecycle';
import { createCompany, updateCompany } from '@/src/lib/db/companies';
import { AppError } from '@/src/lib/appError';
import type { PaymentRequestInvoiceInput } from '@/src/lib/repositories/procurement';

// The single spy target for every "must never dispatch externally" assertion below. On a cold
// ownership map every write in this file must leave this spy uncalled (AC-ENA-001).
// `as never` — `dispatchDomainCommand` is not yet an export of `dispatchClient.ts` (task 1.11 adds
// it); spying on a genuinely-absent property is exactly what makes this test RED until then.
let dispatchSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  clearOwnershipCache();
  dispatchSpy = vi.spyOn(dispatchClient as never, 'dispatchDomainCommand' as never);
});

describe('AC-EFK-005 DD-EFK-1 vendor setter remains PMO-direct for externally owned procurement', () => {
  it('calls the guarded PMO DAL setter and never dispatches e-Faktur facts', async () => {
    vi.mocked(setProcurementInvoiceEfaktur).mockResolvedValue(undefined);
    const result = await repositories.procurement.setEfaktur('vi-efaktur', {
      efakturNumber: null, efakturDate: '2026-10-01',
    });
    expect(result).toBeUndefined();
    expect(setProcurementInvoiceEfaktur).toHaveBeenCalledWith('vi-efaktur', null, '2026-10-01');
    expect(dispatchSpy).not.toHaveBeenCalled();
  });
});

describe('AC-ENA-001 cold ownership map — procurement writes stay on the direct DAL', () => {
  it('AC-ENA-001 createPurchaseRequest calls the existing RPC and never dispatches', async () => {
    const row = { id: 'pr-1', reference_number: 'PR-0001' };
    vi.mocked(createPurchaseRequest).mockResolvedValue(row as never);
    const result = await repositories.procurement.createPurchaseRequest('proc-1', 'PR-0001', 'Draft', '2026-07-11', 100);
    expect(createPurchaseRequest).toHaveBeenCalledWith('proc-1', 'PR-0001', 'Draft', '2026-07-11', 100);
    expect(result).toBe(row);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('AC-ENA-001 createRfq calls the existing RPC and never dispatches', async () => {
    const row = { id: 'rfq-1' };
    vi.mocked(createRfq).mockResolvedValue(row as never);
    const result = await repositories.procurement.createRfq('proc-1', 'RFQ-0001', 'Draft', '2026-07-11', 100);
    expect(createRfq).toHaveBeenCalledWith('proc-1', 'RFQ-0001', 'Draft', '2026-07-11', 100);
    expect(result).toBe(row);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('AC-ENA-001 createPurchaseOrder calls the existing RPC and never dispatches', async () => {
    const row = { id: 'po-1' };
    vi.mocked(createPurchaseOrder).mockResolvedValue(row as never);
    const result = await repositories.procurement.createPurchaseOrder('proc-1', 'PO-0001', 'Draft', '2026-07-11', 100);
    expect(createPurchaseOrder).toHaveBeenCalledWith('proc-1', 'PO-0001', 'Draft', '2026-07-11', 100);
    expect(result).toBe(row);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('AC-ENA-001 createPayment calls the existing RPC and never dispatches', async () => {
    const row = { id: 'pay-1' };
    vi.mocked(createPayment).mockResolvedValue(row as never);
    const result = await repositories.procurement.createPayment('proc-1', 'inv-1', 'PAY-0001', 'Draft', '2026-07-11', 100);
    expect(createPayment).toHaveBeenCalledWith('proc-1', 'inv-1', 'PAY-0001', 'Draft', '2026-07-11', 100);
    expect(result).toBe(row);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('AC-ENA-001 createQuotation calls the existing RPC and never dispatches', async () => {
    const row = { id: 'quo-1' };
    vi.mocked(createQuotation).mockResolvedValue(row as never);
    const result = await repositories.procurement.createQuotation('proc-1', 'vendor-1', 100, '2026-07-11');
    expect(createQuotation).toHaveBeenCalledWith('proc-1', 'vendor-1', 100, '2026-07-11');
    expect(result).toBe(row);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('AC-ENA-001 createReceipt calls the existing RPC and never dispatches', async () => {
    const row = { id: 'gr-1' };
    vi.mocked(createReceipt).mockResolvedValue(row as never);
    const result = await repositories.procurement.createReceipt('proc-1', 'Complete', '2026-07-11');
    expect(createReceipt).toHaveBeenCalledWith('proc-1', 'Complete', '2026-07-11');
    expect(result).toBe(row);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('AC-ENA-001 createInvoice calls the existing RPC and never dispatches', async () => {
    const row = { id: 'inv-1' };
    vi.mocked(createInvoice).mockResolvedValue(row as never);
    const result = await repositories.procurement.createInvoice({
      procurementId: 'proc-1', status: 'Received', invoiceDate: '2026-07-11',
      taxTreatment: 'inclusive', taxAmount: 1100,
    });
    expect(createInvoice).toHaveBeenCalledWith({
      procurementId: 'proc-1', status: 'Received', invoiceDate: '2026-07-11',
      taxTreatment: 'inclusive', taxAmount: 1100,
    });
    expect(result).toBe(row);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('AC-ENA-001 transitionProcurement calls the existing RPC and never dispatches', async () => {
    vi.mocked(transitionProcurement).mockResolvedValue(undefined);
    await repositories.procurement.transition('proc-1', 'Approved', 'looks good');
    expect(transitionProcurement).toHaveBeenCalledWith('proc-1', 'Approved', 'looks good');
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('AC-ENA-001 a thrown DAL error keeps its exact pre-P2 shape (AppError, code preserved)', async () => {
    vi.mocked(transitionProcurement).mockRejectedValue(new ProcurementError('illegal transition', 'P0001'));
    await expect(repositories.procurement.transition('proc-1', 'Approved')).rejects.toBeInstanceOf(AppError);
    await expect(repositories.procurement.transition('proc-1', 'Approved')).rejects.toMatchObject({ code: 'P0001' });
    expect(dispatchSpy).not.toHaveBeenCalled();
  });
});

describe('AC-ENA-001 cold ownership map — company writes stay on the direct DAL', () => {
  it('AC-ENA-001 company.create calls the existing insert and never dispatches', async () => {
    const row = { id: 'co-1', name: 'Acme', type: 'Vendor' };
    vi.mocked(createCompany).mockResolvedValue(row as never);
    const result = await repositories.company.create({ name: 'Acme', type: 'Vendor' });
    expect(createCompany).toHaveBeenCalledWith({ name: 'Acme', type: 'Vendor' });
    expect(result).toBe(row);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('AC-ENA-001 company.update calls the existing update and never dispatches', async () => {
    vi.mocked(updateCompany).mockResolvedValue(undefined);
    await repositories.company.update('co-1', { name: 'Acme Renamed', type: 'Vendor' });
    expect(updateCompany).toHaveBeenCalledWith('co-1', { name: 'Acme Renamed', type: 'Vendor' }, undefined);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('AC-ENA-001 a thrown DAL error on company.create keeps its exact pre-P2 shape (AppError, code preserved)', async () => {
    vi.mocked(createCompany).mockRejectedValue(new AppError('denied', '42501'));
    await expect(repositories.company.create({ name: 'Acme', type: 'Vendor' })).rejects.toBeInstanceOf(AppError);
    await expect(repositories.company.create({ name: 'Acme', type: 'Vendor' })).rejects.toMatchObject({ code: '42501' });
    expect(dispatchSpy).not.toHaveBeenCalled();
  });
});

/**
 * Task 4.8 — a FLIPPED ownership map ('procurement'/'companies' -> 'erpnext') routes the record
 * creates to `dispatchDomainCommand`, each carrying its `erp_doc_kind` + a minted `idempotencyKey`
 * (never a bare DAL call). Non-flipped stays byte-for-byte (proven above) — this is the OTHER half of
 * the routing guard task 1.10 already shipped.
 */
describe('task 4.8 — flipped ownership map — procurement/company record creates route to dispatchDomainCommand', () => {
  beforeEach(() => {
    setTaskOwnership([
      { domain: 'procurement', externalTier: 'erpnext' },
      { domain: 'companies', externalTier: 'erpnext' },
    ]);
  });

  it('createPurchaseRequest dispatches externally with erp_doc_kind + a minted idempotencyKey', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'MAT-REQ-2026-00001', canonical: { id: 'pmo-1', pr_number: 'MAT-REQ-2026-00001' } });
    await repositories.procurement.createPurchaseRequest('proc-1', 'PR-0001', 'Draft', '2026-07-11', 100);
    expect(createPurchaseRequest).not.toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledWith(
      'procurement',
      'create',
      expect.objectContaining({ procurementId: 'proc-1', erp_doc_kind: 'purchase-request' }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    );
  });

  it('createRfq dispatches externally with erp_doc_kind rfq', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'PUR-RFQ-2026-00001', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createRfq('proc-1', 'RFQ-0001', 'Draft', '2026-07-11', 100);
    expect(createRfq).not.toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledWith('procurement', 'create', expect.objectContaining({ erp_doc_kind: 'rfq' }), expect.any(Object));
  });

  it('AC-EXT-002 createPurchaseOrder / createPurchaseRequest on a flipped org never put the external reference in the dispatched record', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'PUR-ORD-2026-00001', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createPurchaseOrder('proc-1', 'PO-0001', 'Draft', '2026-07-11', 100, undefined, 'GROUP-REF-1');
    await repositories.procurement.createPurchaseRequest('proc-1', 'PR-0001', 'Draft', '2026-07-11', 100, undefined, 'GROUP-REF-1');
    expect(dispatchSpy).toHaveBeenCalledTimes(2);
    for (const call of dispatchSpy.mock.calls) {
      expect(JSON.stringify(call[2])).not.toMatch(/GROUP-REF-1|external_?ref/i);
    }
  });

  it('createPurchaseOrder dispatches externally with erp_doc_kind purchase-order', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'PUR-ORD-2026-00001', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createPurchaseOrder('proc-1', 'PO-0001', 'Draft', '2026-07-11', 100);
    expect(createPurchaseOrder).not.toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledWith('procurement', 'create', expect.objectContaining({ erp_doc_kind: 'purchase-order' }), expect.any(Object));
  });

  it('AC-OPP-015 on an Odoo-owned org the order comes back with Odoo\'s total AND the entered figure; neither replaces the other', async () => {
    setTaskOwnership([{ domain: 'procurement', externalTier: 'odoo' }]);
    dispatchSpy.mockResolvedValue({
      externalRecordId: '41',
      canonical: { id: 'pmo-1', po_number: 'P00041', amount: '111.00', pmo_amount: '100.00', erp_docstatus: 1 },
    });
    const row = await repositories.procurement.createPurchaseOrder('proc-1', 'PO-0001', 'Draft', '2026-07-11', 100);
    expect(row).toMatchObject({ po_number: 'P00041', amount: '111.00', pmo_amount: '100.00' });
    expect(dispatchSpy).toHaveBeenCalledWith('procurement', 'create', expect.objectContaining({ erp_doc_kind: 'purchase-order', amount: 100 }), expect.any(Object));
    expect(createPurchaseOrder).not.toHaveBeenCalled();
  });

  it('AC-OPP-030 on an Odoo-owned org the receipt comes back with the quantities Odoo booked AND the entered ones, and the received status Odoo derives', async () => {
    setTaskOwnership([{ domain: 'procurement', externalTier: 'odoo' }]);
    const booked = [{ lineId: 11, productId: 55, quantity: 6 }];
    dispatchSpy.mockResolvedValue({
      externalRecordId: '77',
      canonical: { id: 'pmo-gr-1', gr_number: 'WH/IN/00077', erp_docstatus: 1, odoo_receipt_status: 'Partial', odoo_booked: booked, odoo_entered: booked },
    });
    const row = await repositories.procurement.createReceipt('proc-1', 'Complete', '2026-07-11');
    expect(row).toMatchObject({ gr_number: 'WH/IN/00077', odoo_receipt_status: 'Partial', odoo_booked: booked, odoo_entered: booked });
    expect(dispatchSpy).toHaveBeenCalledWith('procurement', 'create', expect.objectContaining({ erp_doc_kind: 'goods-receipt' }), expect.any(Object));
    expect(createReceipt).not.toHaveBeenCalled();
  });

  it('AC-OPP-030 the quantities a user entered travel with the receipt; none entered sends no lines (every open quantity)', async () => {
    setTaskOwnership([{ domain: 'procurement', externalTier: 'odoo' }]);
    dispatchSpy.mockResolvedValue({ externalRecordId: '77', canonical: { id: 'pmo-gr-1' } });
    await repositories.procurement.createReceipt('proc-1', 'Partial', '2026-07-11', undefined, undefined, [{ itemRef: 'Pump', quantity: 6 }]);
    expect(dispatchSpy.mock.calls.at(-1)?.[2]).toMatchObject({ erp_doc_kind: 'goods-receipt', receiptLines: [{ itemRef: 'Pump', quantity: 6 }] });
    await repositories.procurement.createReceipt('proc-1', 'Complete', '2026-07-11');
    expect(dispatchSpy.mock.calls.at(-1)?.[2]).not.toHaveProperty('receiptLines');
  });

  it('createPayment dispatches externally with erp_doc_kind payment', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'ACC-PAY-2026-00001', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createPayment('proc-1', 'inv-1', 'PAY-0001', 'Draft', '2026-07-11', 100);
    expect(createPayment).not.toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledWith('procurement', 'create', expect.objectContaining({ erp_doc_kind: 'payment' }), expect.any(Object));
  });

  it('AC-VPAY-005 createPayment dispatches EXACTLY the #910 wire record — paid_amount, no amount/status/referenceNumber — under the caller\'s intent', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'ACC-PAY-2026-00001', canonical: { id: 'pmo-1' } });
    // DD-VPAY-1: the form's `amount` becomes the wire `paid_amount`; `referenceNumber`/`status` are
    // dropped (the ERP docstatus is the only status truth, DD-VPAY-8; the reference stays PMO-side,
    // OQ-VPAY-4). The BLOCK-2 `intent` is the command identity: same id + idempotencyKey on retry.
    const intent = { id: 'intent-id-1', idempotencyKey: 'intent-key-1' } as never;
    await repositories.procurement.createPayment('proc-1', 'inv-1', 'PAY-0001', 'Draft', '2026-10-08', 1090000, intent);
    expect(createPayment).not.toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    const [domain, operation, record, dispatchedIntent] = dispatchSpy.mock.calls[0] as [string, string, Record<string, unknown>, unknown];
    expect(domain).toBe('procurement');
    expect(operation).toBe('create');
    expect(record).toEqual({
      id: 'intent-id-1', // dispatchCreate's identity merge — the caller's intent, never a fresh one
      procurementId: 'proc-1',
      invoiceId: 'inv-1',
      paid_amount: 1090000,
      date: '2026-10-08',
      erp_doc_kind: 'payment',
    });
    expect('amount' in record).toBe(false);
    expect('status' in record).toBe(false);
    expect('referenceNumber' in record).toBe(false);
    expect(dispatchedIntent).toEqual({ idempotencyKey: 'intent-key-1' });
  });

  it('AC-VPAY-005 the NATIVE createPayment route keeps today\'s DAL argument list byte-for-byte', async () => {
    // Cold map again for THIS case: the non-flipped org must be untouched by the #910 remap.
    setTaskOwnership([]);
    clearOwnershipCache();
    vi.mocked(createPayment).mockResolvedValue({ id: 'pay-1' } as never);
    await repositories.procurement.createPayment('proc-1', 'inv-1', 'PAY-0001', 'Draft', '2026-07-11', 100);
    expect(createPayment).toHaveBeenCalledWith('proc-1', 'inv-1', 'PAY-0001', 'Draft', '2026-07-11', 100);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('createQuotation dispatches externally with erp_doc_kind quotation', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'PUR-SQTN-2026-00001', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createQuotation('proc-1', 'vendor-1', 100, '2026-07-11');
    expect(createQuotation).not.toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledWith('procurement', 'create', expect.objectContaining({ erp_doc_kind: 'quotation' }), expect.any(Object));
  });

  it('createReceipt dispatches externally with erp_doc_kind goods-receipt', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'MAT-PRE-2026-00001', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createReceipt('proc-1', 'Complete', '2026-07-11');
    expect(createReceipt).not.toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledWith('procurement', 'create', expect.objectContaining({ erp_doc_kind: 'goods-receipt' }), expect.any(Object));
  });

  it('createInvoice dispatches externally with erp_doc_kind purchase-invoice', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'ACC-PINV-2026-00002', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createInvoice({
      procurementId: 'proc-1', status: 'Received', invoiceDate: '2026-07-11',
      taxTreatment: 'inclusive', taxAmount: 1100,
    });
    expect(createInvoice).not.toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledWith('procurement', 'create', expect.objectContaining({ erp_doc_kind: 'purchase-invoice' }), expect.any(Object));
    // ⛔ #505 — the outbound command carries NO tax facts, and this assertion is the guard that
    // keeps it that way. It previously asserted the OPPOSITE, with a comment claiming the facts
    // "must ride on the outbound command, or the flipped-org path records an amount with no
    // marker". Nothing consumed them: `piToBody` sends `{supplier, items}` only, so a user stating
    // *exclusive / 11,000* got back a row saying *inclusive / 0* — internally consistent,
    // confidently wrong, unrecoverable. On a flipped org the ERP computes the tax and owns the
    // answer; `upsertInvoiceMirror` writes 'inclusive' as a fact about the grand_total it set.
    //
    // This is also what stops `ERP_AUTHORED_TAX` (the placeholder the form sends on this path,
    // because CreateInvoiceInput makes the fields required) from silently becoming a real value:
    // wire the forwarding back in and this test goes red.
    const record = dispatchSpy.mock.calls[0][2] as Record<string, unknown>;
    expect(record).not.toHaveProperty('taxTreatment');
    expect(record).not.toHaveProperty('taxAmount');
    expect(record).not.toHaveProperty('taxRate');
    expect(record).not.toHaveProperty('taxTemplate');
  });

  it('AC-520-8 forwards the chosen ERPNext purchase tax template — and still no other tax fact', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'SYNTHETIC-PI-520', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createInvoice({
      procurementId: 'proc-1', status: 'Received', invoiceDate: '2026-10-06',
      taxTreatment: 'inclusive', taxAmount: 0, taxTemplate: 'Synthetic Input VAT',
    });
    const record = dispatchSpy.mock.calls[0][2] as Record<string, unknown>;
    expect(record.taxTemplate).toBe('Synthetic Input VAT');
    expect(record).not.toHaveProperty('taxTreatment');
    expect(record).not.toHaveProperty('taxAmount');
    expect(record).not.toHaveProperty('taxes');
  });

  it('AC-VWH-032 forwards the entered VAT and PPh as amounts — never the native tax facts, never rows', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'SYNTHETIC-PI-876', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createInvoice({
      procurementId: 'proc-1', status: 'Received', invoiceDate: '2026-10-07',
      taxTreatment: 'inclusive', taxAmount: 0, withheldAmount: 5, withheldPphType: 'pph4_2',
      erpTaxAmounts: { vatAmount: 110000, withheldAmount: 20000, pphType: 'pph23' },
    });
    const record = dispatchSpy.mock.calls[0][2] as Record<string, unknown>;
    expect(record).toMatchObject({ vatAmount: 110000, withheldAmount: 20000, pphType: 'pph23', erp_doc_kind: 'purchase-invoice' });
    expect(record).not.toHaveProperty('taxAmount');
    expect(record).not.toHaveProperty('taxTemplate');
    expect(record).not.toHaveProperty('taxes');
    expect(record).not.toHaveProperty('erpTaxAmounts');
    expect(record).not.toHaveProperty('withheldPphType');
  });

  it('AC-OPP-081 forwards the taxes the user picked from the Odoo directory as taxIds, and nothing else about tax', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'SYNTHETIC-BILL-1', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createInvoice({
      procurementId: 'proc-1', status: 'Received', invoiceDate: '2026-11-03',
      taxTreatment: 'inclusive', taxAmount: 0, taxIds: ['7', '12'],
    });
    const record = dispatchSpy.mock.calls[0][2] as Record<string, unknown>;
    expect(record).toMatchObject({ taxIds: ['7', '12'], erp_doc_kind: 'purchase-invoice' });
    expect(record).not.toHaveProperty('taxAmount');
    expect(record).not.toHaveProperty('taxTreatment');
  });

  it('AC-OPP-081 no pick sends no taxIds, so the organisation default applies', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'SYNTHETIC-BILL-2', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createInvoice({ procurementId: 'proc-1', status: 'Received', invoiceDate: '2026-11-03', taxTreatment: 'inclusive', taxAmount: 0 });
    expect(dispatchSpy.mock.calls[0][2] as Record<string, unknown>).not.toHaveProperty('taxIds');
  });

  it('AC-OPP-081 a payment forwards the journal the user chose, and omits it when none was chosen', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'SYNTHETIC-PAY-1', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createPayment('proc-1', 'inv-1', null, null, '2026-11-03', 100, undefined, '9');
    expect(dispatchSpy.mock.calls[0][2]).toMatchObject({ journalId: '9', erp_doc_kind: 'payment', invoiceId: 'inv-1' });
    await repositories.procurement.createPayment('proc-1', 'inv-1', null, null, '2026-11-03', 100);
    expect(dispatchSpy.mock.calls[1][2] as Record<string, unknown>).not.toHaveProperty('journalId');
  });

  it('forwards the supplied supplier invoice reference and date to external dispatch (#764)', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'SYNTHETIC-PI-001', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createInvoice({
      procurementId: 'proc-1', status: 'Received', invoiceDate: '2026-09-20',
      referenceNumber: 'VENDOR-INV-001', taxTreatment: 'inclusive', taxAmount: 0,
    });
    expect(dispatchSpy).toHaveBeenCalledWith('procurement', 'create', expect.objectContaining({
      referenceNumber: 'VENDOR-INV-001', invoiceDate: '2026-09-20', erp_doc_kind: 'purchase-invoice',
    }), expect.any(Object));
    expect(createInvoice).not.toHaveBeenCalled();
  });

  it('company.create dispatches externally with erp_doc_kind supplier', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'Supplier:Acme', canonical: { id: 'pmo-1', name: 'Acme', type: 'Vendor' } });
    await repositories.company.create({ name: 'Acme', type: 'Vendor' });
    expect(createCompany).not.toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledWith('companies', 'create', expect.objectContaining({ erp_doc_kind: 'supplier' }), expect.any(Object));
  });

  it('company.update dispatches externally with erp_doc_kind supplier', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'Supplier:Acme', canonical: { id: 'co-1' } });
    await repositories.company.update('co-1', { name: 'Acme Renamed', type: 'Vendor' });
    expect(updateCompany).not.toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledWith('companies', 'update', expect.objectContaining({ erp_doc_kind: 'supplier' }), expect.any(Object));
  });
});

/**
 * Task 4.9 (the "finding-3 path fix") — `procurement.transition` (the PMO CASE-AGGREGATE status
 * transition, `transitionProcurement`'s `(id, to, notes)` DAL signature) is NOT a per-doctype ERP
 * command — `to` is a PMO `ProcurementStatus` (e.g. 'Approved'), which the erpnext adapter has no
 * concept of. Per FR-ENA-101/073, the case aggregate's status is ALWAYS PMO-derived, so this write
 * MUST stay on the direct DAL path even when `procurement` is externally-owned — never routed through
 * `dispatchDomainCommand`. (This was mis-routed by an earlier task's `routeDomainWrite('procurement')`
 * guard on `transition`; task 4.9 asserts the fix.)
 */
describe('task 4.9 — transition_procurement stays on the PMO DAL path even when procurement is flipped', () => {
  it('procurement.transition calls the existing RPC and never dispatches, even under a flipped ownership map', async () => {
    setTaskOwnership([{ domain: 'procurement', externalTier: 'erpnext' }]);
    vi.mocked(transitionProcurement).mockResolvedValue(undefined);
    await repositories.procurement.transition('proc-1', 'Approved', 'looks good');
    expect(transitionProcurement).toHaveBeenCalledWith('proc-1', 'Approved', 'looks good');
    expect(dispatchSpy).not.toHaveBeenCalled();
  });
});

// Slice 5, task 5.6 (finding-3 path fix): a FLIPPED org's PO/GR creates route to
// dispatchDomainCommand, never the direct DAL — the mirror of task.external.test.ts's "loaded cache"
// describe block. Appended (not editing the AC-ENA-001 blocks above) — the cold-map assertions above
// stay byte-for-byte and untouched.
describe('AC-ENA-052 loaded cache asserting procurement→erpnext — PO/GR creates route externally', () => {
  beforeEach(() => {
    setTaskOwnership([{ domain: 'procurement', externalTier: 'erpnext' }]);
  });
  afterEach(() => {
    clearOwnershipCache();
  });

  it('AC-ENA-052 createPurchaseOrder routes to dispatchDomainCommand with erp_doc_kind + a minted idempotencyKey', async () => {
    dispatchSpy.mockResolvedValueOnce({ externalRecordId: 'PUR-ORD-2026-00001', canonical: { id: 'po-1', po_number: 'PUR-ORD-2026-00001' } });
    const result = await repositories.procurement.createPurchaseOrder('proc-1', 'PO-0001', 'Draft', '2026-07-11', 100);
    expect(createPurchaseOrder).not.toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    const [domain, operation, record, options] = dispatchSpy.mock.calls[0] as unknown as [string, string, Record<string, unknown>, { idempotencyKey?: string }];
    expect(domain).toBe('procurement');
    expect(operation).toBe('create');
    expect(record.erp_doc_kind).toBe('purchase-order');
    expect(record.procurementId).toBe('proc-1');
    expect(typeof options?.idempotencyKey).toBe('string');
    expect(options!.idempotencyKey!.length).toBeGreaterThan(0);
    expect(result).toMatchObject({ id: 'po-1', po_number: 'PUR-ORD-2026-00001' });
  });

  it('AC-ENA-052 createReceipt routes to dispatchDomainCommand with erp_doc_kind=goods-receipt + a minted idempotencyKey', async () => {
    dispatchSpy.mockResolvedValueOnce({ externalRecordId: 'MAT-PRE-2026-00001', canonical: { id: 'gr-1', gr_number: 'MAT-PRE-2026-00001' } });
    const result = await repositories.procurement.createReceipt('proc-1', 'Complete', '2026-07-11');
    expect(createReceipt).not.toHaveBeenCalled();
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    const [domain, operation, record, options] = dispatchSpy.mock.calls[0] as unknown as [string, string, Record<string, unknown>, { idempotencyKey?: string }];
    expect(domain).toBe('procurement');
    expect(operation).toBe('create');
    expect(record.erp_doc_kind).toBe('goods-receipt');
    expect(record.procurementId).toBe('proc-1');
    expect(typeof options?.idempotencyKey).toBe('string');
    expect(result).toMatchObject({ id: 'gr-1', gr_number: 'MAT-PRE-2026-00001' });
  });
});

describe('task 3.8 (finding-3 path fix) — a flipped org routes company writes to dispatchDomainCommand with the type-derived erp_doc_kind', () => {
  beforeEach(() => {
    setTaskOwnership([{ domain: 'companies', externalTier: 'erpnext' }]);
  });

  it('a Vendor create dispatches with erp_doc_kind="supplier" and never calls the direct DAL', async () => {
    const canonical = { id: 'co-1', name: 'Acme', type: 'Vendor' };
    dispatchSpy.mockResolvedValue({ externalRecordId: 'Supplier:Acme', canonical });
    const result = await repositories.company.create({ name: 'Acme', type: 'Vendor' });
    expect(dispatchSpy).toHaveBeenCalledWith(
      'companies',
      'create',
      expect.objectContaining({ name: 'Acme', type: 'Vendor', erp_doc_kind: 'supplier' }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    );
    expect(createCompany).not.toHaveBeenCalled();
    expect(result).toEqual(canonical);
  });

  it('a Client create dispatches with erp_doc_kind="customer"', async () => {
    const canonical = { id: 'co-2', name: 'Acme Buyer', type: 'Client' };
    dispatchSpy.mockResolvedValue({ externalRecordId: 'Customer:Acme Buyer', canonical });
    await repositories.company.create({ name: 'Acme Buyer', type: 'Client' });
    expect(dispatchSpy).toHaveBeenCalledWith(
      'companies',
      'create',
      expect.objectContaining({ erp_doc_kind: 'customer' }),
      expect.anything(),
    );
    expect(createCompany).not.toHaveBeenCalled();
  });

  it('a Vendor update dispatches with erp_doc_kind="supplier"', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'Supplier:Acme', canonical: { id: 'co-1', name: 'Acme Renamed', type: 'Vendor' } });
    await repositories.company.update('co-1', { name: 'Acme Renamed', type: 'Vendor' });
    expect(dispatchSpy).toHaveBeenCalledWith(
      'companies',
      'update',
      expect.objectContaining({ id: 'co-1', erp_doc_kind: 'supplier' }),
      expect.anything(),
    );
    expect(updateCompany).not.toHaveBeenCalled();
  });

  it('an Internal-type company is NEVER dispatched (FR-ENA-090/091 — Internal is never ERP-flipped), even on a flipped org', async () => {
    const row = { id: 'co-3', name: 'PMO Internal', type: 'Internal' };
    vi.mocked(createCompany).mockResolvedValue(row as never);
    const result = await repositories.company.create({ name: 'PMO Internal', type: 'Internal' });
    expect(createCompany).toHaveBeenCalledWith({ name: 'PMO Internal', type: 'Internal' });
    expect(result).toBe(row);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });
});

// ECA-4 (#1601, OQ-ECA-1 "finish in PMO only"): once procurement is employed the repository sends every receipt, bill and
// payment to dispatch, and the native RPCs refuse. A purchase ordered before the ERP connection has no ERP order to
// attach them to, so those three go through PMO. The server decides (`pre_cutover_procurement`); a check that cannot
// answer leaves the write on dispatch, whose own gate refuses.
describe('AC-ECA-020 a receipt, bill or payment on a pre-cut-over purchase is recorded through PMO, never dispatched', () => {
  const invoiceInput = { procurementId: 'proc-1', status: 'Received' as const, invoiceDate: '2026-07-11', taxTreatment: 'exclusive' as const, taxAmount: 0 };
  beforeEach(() => {
    setTaskOwnership([{ domain: 'procurement', externalTier: 'erpnext' }]);
  });
  afterEach(() => {
    clearOwnershipCache();
  });

  it('with the purchase pre-cut-over, createReceipt / createInvoice / createPayment call the DAL and never dispatch', async () => {
    vi.mocked(isPreCutoverProcurement).mockResolvedValue(true);
    vi.mocked(createReceipt).mockResolvedValue({ id: 'gr-1' } as never);
    vi.mocked(createInvoice).mockResolvedValue({ id: 'vi-1' } as never);
    vi.mocked(createPayment).mockResolvedValue({ id: 'pay-1' } as never);
    await repositories.procurement.createReceipt('proc-1', 'Complete', '2026-07-11');
    await repositories.procurement.createInvoice(invoiceInput);
    await repositories.procurement.createPayment('proc-1', 'vi-1', null, 'Scheduled', '2026-07-11', 100);
    expect(isPreCutoverProcurement).toHaveBeenCalledWith('proc-1');
    expect(createReceipt).toHaveBeenCalledWith('proc-1', 'Complete', '2026-07-11');
    expect(createInvoice).toHaveBeenCalledWith(invoiceInput);
    expect(createPayment).toHaveBeenCalledWith('proc-1', 'vi-1', null, 'Scheduled', '2026-07-11', 100);
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('with the purchase ordered after the connection, all three still dispatch', async () => {
    vi.mocked(isPreCutoverProcurement).mockResolvedValue(false);
    dispatchSpy.mockResolvedValue({ externalRecordId: 'X-1', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createReceipt('proc-1', 'Complete', '2026-07-11');
    await repositories.procurement.createInvoice(invoiceInput);
    await repositories.procurement.createPayment('proc-1', 'vi-1', null, 'Scheduled', '2026-07-11', 100);
    expect(dispatchSpy).toHaveBeenCalledTimes(3);
    expect(createReceipt).not.toHaveBeenCalled();
    expect(createInvoice).not.toHaveBeenCalled();
    expect(createPayment).not.toHaveBeenCalled();
  });

  it('a payment asks about the bill it pays, so a bill the ERP holds is dispatched', async () => {
    vi.mocked(isPreCutoverProcurement).mockResolvedValue(false);
    dispatchSpy.mockResolvedValue({ externalRecordId: 'X-1', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createPayment('proc-1', 'vi-erp', null, 'Scheduled', '2026-07-11', 100);
    expect(isPreCutoverProcurement).toHaveBeenCalledWith('proc-1', 'vi-erp');
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
  });

  it('a pre-cutover answer from dispatch (the client check was stale) falls through to PMO, so the write is recorded or refused there, never lost', async () => {
    vi.mocked(isPreCutoverProcurement).mockResolvedValue(false);
    dispatchSpy.mockRejectedValue(new AppError('not sent', 'pre-cutover'));
    vi.mocked(createReceipt).mockResolvedValue({ id: 'gr-1' } as never);
    vi.mocked(createInvoice).mockResolvedValue({ id: 'vi-1' } as never);
    vi.mocked(createPayment).mockResolvedValue({ id: 'pay-1' } as never);
    await expect(repositories.procurement.createReceipt('proc-1', 'Complete', '2026-07-11')).resolves.toEqual({ id: 'gr-1' });
    await expect(repositories.procurement.createInvoice(invoiceInput)).resolves.toEqual({ id: 'vi-1' });
    await expect(repositories.procurement.createPayment('proc-1', 'vi-1', null, 'Scheduled', '2026-07-11', 100)).resolves.toEqual({ id: 'pay-1' });
    expect(createReceipt).toHaveBeenCalledWith('proc-1', 'Complete', '2026-07-11');
    expect(createInvoice).toHaveBeenCalledWith(invoiceInput);
    expect(createPayment).toHaveBeenCalledWith('proc-1', 'vi-1', null, 'Scheduled', '2026-07-11', 100);
  });

  it('a native refusal after that fall-through reaches the user as an error', async () => {
    vi.mocked(isPreCutoverProcurement).mockResolvedValue(false);
    dispatchSpy.mockRejectedValue(new AppError('not sent', 'pre-cutover'));
    vi.mocked(createReceipt).mockRejectedValue(new ProcurementError('procurement is externally-owned', 'forbidden'));
    await expect(repositories.procurement.createReceipt('proc-1', 'Complete', '2026-07-11')).rejects.toThrow('externally-owned');
  });

  it('any other dispatch failure is not swallowed', async () => {
    vi.mocked(isPreCutoverProcurement).mockResolvedValue(false);
    dispatchSpy.mockRejectedValue(new AppError('unreachable', 'external-unreachable'));
    await expect(repositories.procurement.createReceipt('proc-1', 'Complete', '2026-07-11')).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(createReceipt).not.toHaveBeenCalled();
  });

  it('a check that fails leaves the write on dispatch (the server gate there is the authority)', async () => {
    vi.mocked(isPreCutoverProcurement).mockRejectedValue(new Error('network'));
    dispatchSpy.mockResolvedValue({ externalRecordId: 'X-1', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createReceipt('proc-1', 'Complete', '2026-07-11');
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    expect(createReceipt).not.toHaveBeenCalled();
  });

  it('the purchase order and earlier steps never ask', async () => {
    dispatchSpy.mockResolvedValue({ externalRecordId: 'X-1', canonical: { id: 'pmo-1' } });
    await repositories.procurement.createPurchaseOrder('proc-1', 'PO-1', 'Draft', '2026-07-11', 100);
    expect(isPreCutoverProcurement).not.toHaveBeenCalled();
  });

  it('on a PMO-owned org the check is never made (byte-for-byte)', async () => {
    clearOwnershipCache();
    vi.mocked(createReceipt).mockResolvedValue({ id: 'gr-1' } as never);
    await repositories.procurement.createReceipt('proc-1', 'Complete', '2026-07-11');
    expect(isPreCutoverProcurement).not.toHaveBeenCalled();
  });

  it('the detail carries pre_cutover for an employing org, and is untouched otherwise', async () => {
    vi.mocked(getProcurementDetail).mockResolvedValue({ id: 'proc-1' } as never);
    vi.mocked(isPreCutoverProcurement).mockResolvedValue(true);
    expect(await repositories.procurement.get('proc-1')).toEqual({ id: 'proc-1', pre_cutover: true });
    clearOwnershipCache();
    vi.mocked(isPreCutoverProcurement).mockClear();
    expect(await repositories.procurement.get('proc-1')).toEqual({ id: 'proc-1' });
    expect(isPreCutoverProcurement).not.toHaveBeenCalled();
  });

  it('#2107: the pre-cutover check starts before the detail read settles', async () => {
    let releaseDetail: (v: never) => void = () => undefined;
    vi.mocked(getProcurementDetail).mockReturnValue(new Promise((r) => { releaseDetail = r as never; }));
    vi.mocked(isPreCutoverProcurement).mockResolvedValue(false);
    const pending = repositories.procurement.get('proc-1');
    await vi.waitFor(() => expect(getProcurementDetail).toHaveBeenCalledWith('proc-1'));
    expect(isPreCutoverProcurement).toHaveBeenCalledWith('proc-1');
    releaseDetail({ id: 'proc-1' } as never);
    expect(await pending).toEqual({ id: 'proc-1', pre_cutover: false });
  });
});

describe('the ERP bill of a payment request', () => {
  const REQUEST = '32680000-0000-4000-8000-000000001001';
  const PURCHASE = '32680000-0000-4000-8000-000000000c01';
  const intent = { id: REQUEST, idempotencyKey: REQUEST };
  const input: PaymentRequestInvoiceInput = {
    procurementId: PURCHASE, paymentRequestId: REQUEST, status: 'Received', invoiceDate: '2026-12-01', referenceNumber: 'INV-1', amount: 111,
    taxTreatment: 'inclusive', taxAmount: 11, withheldAmount: 2, withheldPphType: 'pph23', currency: 'IDR', description: 'First half',
  };
  const sent = {
    id: REQUEST, erp_doc_kind: 'purchase-invoice', paymentRequestId: REQUEST, procurementId: PURCHASE, amount: 100, currency: 'IDR',
    taxAmounts: { vatAmount: 11, withheldAmount: 2, pphType: 'pph23' }, invoiceNumber: 'INV-1', invoiceDate: '2026-12-01', description: 'First half',
  };

  it('sends the net amount, the taxes and the invoice facts; the request id is the record id and the key', async () => {
    dispatchSpy.mockResolvedValue({ canonical: { id: REQUEST } } as never);
    await expect(repositories.procurement.createInvoice(input, intent)).resolves.toEqual({ id: REQUEST });
    expect(dispatchSpy.mock.calls).toEqual([['procurement', 'create', sent, { idempotencyKey: REQUEST }]]);
  });
  it('a retry sends the same command', async () => {
    dispatchSpy.mockRejectedValueOnce(new AppError('no answer', 'external-unreachable')).mockResolvedValue({ canonical: { id: REQUEST } } as never);
    await expect(repositories.procurement.createInvoice(input, intent)).rejects.toMatchObject({ code: 'external-unreachable' });
    await repositories.procurement.createInvoice(input, intent);
    expect(dispatchSpy.mock.calls[1]).toEqual(dispatchSpy.mock.calls[0]);
  });
  it('carries the tax ids chosen for Odoo', async () => {
    dispatchSpy.mockResolvedValue({ canonical: { id: REQUEST } } as never);
    await repositories.procurement.createInvoice({ ...input, taxIds: ['7'] } as PaymentRequestInvoiceInput, intent);
    expect(dispatchSpy.mock.calls[0][2]).toMatchObject({ taxAmounts: { taxIds: ['7'] } });
  });
  it('is never recorded as a PMO bill, also when the ownership is not known or the ERP says the purchase is older than the connection', async () => {
    vi.mocked(isPreCutoverProcurement).mockResolvedValue(true as never);
    dispatchSpy.mockRejectedValue(new AppError('older', 'pre-cutover'));
    await expect(repositories.procurement.createInvoice(input, intent)).rejects.toMatchObject({ code: 'pre-cutover' });
    expect(createInvoice).not.toHaveBeenCalled();
  });
  it.each([['another key', { id: REQUEST, idempotencyKey: PURCHASE }], ['another record id', { id: PURCHASE, idempotencyKey: REQUEST }], ['no intent', undefined]])(
    'is refused before it is sent with %s', async (_why, wrong) => {
      await expect(repositories.procurement.createInvoice(input, wrong)).rejects.toMatchObject({ code: 'commit-rejected' });
      expect(dispatchSpy).not.toHaveBeenCalled();
    });
});
