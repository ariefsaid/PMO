import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// vi.hoisted mock setup — same builder pattern as budgets.test.ts
// ---------------------------------------------------------------------------

const { mockRpc, mockFrom, mockSelect, mockEq, mockSingle } =
  vi.hoisted(() => {
    const mockRpc = vi.fn();
    const mockFrom = vi.fn();
    const mockSelect = vi.fn();
    const mockEq = vi.fn();
    const mockSingle = vi.fn();
    return { mockRpc, mockFrom, mockSelect, mockEq, mockSingle };
  });

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: { from: mockFrom, rpc: mockRpc },
}));

import {
  isLegalTransition,
  canCancel,
  transitionProcurement,
  getProcurementDetail,
  createReceipt,
  createInvoice,
  captureVendorInvoice,
  billCovers,
  saveBillCover,
  removeBillCover,
  fuelItemIds,
  createQuotation,
  setProcurementInvoiceEfaktur,
  isPreCutoverProcurement,
  ProcurementError,
} from './procurementLifecycle';
import { setHidePricesActive, setPricesHidden } from '@/src/lib/priceReadPath';

// ---------------------------------------------------------------------------
// Builder helpers (mirrors budgets.test.ts)
// ---------------------------------------------------------------------------

function makeRpcBuilder(resolved: { data: unknown; error: unknown }) {
  const builder = {
    then: (resolve: (v: typeof resolved) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(resolved).then(resolve, reject),
  };
  mockRpc.mockReturnValue(builder);
  return builder;
}

function makeFromBuilder(resolved: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  builder.select = mockSelect.mockReturnValue(builder);
  builder.eq = mockEq.mockReturnValue(builder);
  builder.single = mockSingle.mockReturnValue(builder);
  builder.then = (resolve: (v: typeof resolved) => void, reject?: (e: unknown) => void) =>
    Promise.resolve(resolved).then(resolve, reject);
  mockFrom.mockReturnValue(builder);
  return builder;
}

beforeEach(() => {
  setHidePricesActive(false);
  setPricesHidden(false);
  mockRpc.mockReset();
  mockFrom.mockReset();
  mockSelect.mockReset();
  mockEq.mockReset();
  mockSingle.mockReset();
});

// ---------------------------------------------------------------------------
// B1/B2 — Transition map (AC-800)
// ---------------------------------------------------------------------------

describe('isLegalTransition', () => {
  it('AC-800: transition map accepts legal pairs, rejects illegal jumps and terminal exits (FR-PROC-001)', () => {
    // Legal transitions
    expect(isLegalTransition('Draft', 'Requested')).toBe(true);
    expect(isLegalTransition('Requested', 'Approved')).toBe(true);
    expect(isLegalTransition('Requested', 'Rejected')).toBe(true);
    expect(isLegalTransition('Rejected', 'Draft')).toBe(true);

    // Illegal jump — skips many stages
    expect(isLegalTransition('Draft', 'Paid')).toBe(false);

    // Terminal — Paid has no outgoing transitions
    expect(isLegalTransition('Paid', 'Requested')).toBe(false);
    expect(isLegalTransition('Paid', 'Draft')).toBe(false);
    expect(isLegalTransition('Cancelled', 'Draft')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// B3 — Skippable optional stages (AC-801)
// ---------------------------------------------------------------------------

describe('isLegalTransition — skippable stages', () => {
  it('AC-801: Approved→Ordered (skip sourcing), Approved→Vendor Quoted, Quote Selected→Ordered are legal (FR-PROC-002)', () => {
    expect(isLegalTransition('Approved', 'Ordered')).toBe(true);       // skip sourcing
    expect(isLegalTransition('Approved', 'Vendor Quoted')).toBe(true); // full sourcing path start
    expect(isLegalTransition('Quote Selected', 'Ordered')).toBe(true); // end of sourcing path
  });
});

// ---------------------------------------------------------------------------
// B4 — Cancel boundary (AC-802)
// ---------------------------------------------------------------------------

describe('canCancel', () => {
  it('AC-802: requester may cancel at Requested, not at Ordered; Paid/Cancelled never cancellable (FR-PROC-002/009, OD-PROC-B)', () => {
    // Requester can cancel early (Draft/Requested)
    expect(canCancel('Engineer', true, 'Requested')).toBe(true);
    expect(canCancel('Engineer', true, 'Draft')).toBe(true);

    // Requester CANNOT cancel at late stage (Ordered)
    expect(canCancel('Engineer', true, 'Ordered')).toBe(false);

    // PM (non-requester) can cancel at late stage
    expect(canCancel('Project Manager', false, 'Ordered')).toBe(true);

    // Nobody can cancel terminal states
    expect(canCancel('Project Manager', false, 'Paid')).toBe(false);
    expect(canCancel('Project Manager', false, 'Cancelled')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// B5 — Ref-number format (AC-803) lives at pgTAP now: the minter
// next_procurement_doc_number (0006) is the enforcement authority —
// supabase/tests/procurement_doc_number_format.test.sql (#1710 re-home).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// B6 — DAL RPC error surfacing (AC-806)
// ---------------------------------------------------------------------------

describe('transitionProcurement', () => {
  it('AC-806: transitionProcurement surfaces the RPC 42501/P0001 error (does not swallow) (FR-PROC-003/004)', async () => {
    makeRpcBuilder({ data: null, error: { message: 'not authorized', code: '42501' } });
    await expect(transitionProcurement('proc-id', 'Approved')).rejects.toThrow('not authorized');
  });

  it('AC-806: preserves the Postgres error.code on the thrown error (P0001 illegal-stage)', async () => {
    makeRpcBuilder({
      data: null,
      error: { message: 'illegal transition', code: 'P0001' },
    });
    await expect(transitionProcurement('proc-id', 'Approved')).rejects.toMatchObject({
      message: 'illegal transition',
      code: 'P0001',
    });
  });

  it('AC-806: preserves the 42501 not-permitted (SoD) error.code on the thrown error', async () => {
    makeRpcBuilder({
      data: null,
      error: { message: 'permission denied', code: '42501' },
    });
    const err = await transitionProcurement('proc-id', 'Paid').catch((e) => e);
    expect(err).toBeInstanceOf(ProcurementError);
    expect((err as ProcurementError).code).toBe('42501');
    // the verbatim RPC message is preserved as the secondary detail
    expect((err as ProcurementError).message).toBe('permission denied');
  });

  it('calls rpc with correct param names: p_id, p_to, p_notes (FR-PROC-003)', async () => {
    makeRpcBuilder({ data: null, error: null });
    await transitionProcurement('proc-id', 'Requested', 'some notes');
    expect(mockRpc).toHaveBeenCalledWith('transition_procurement', {
      p_id: 'proc-id',
      p_to: 'Requested',
      p_notes: 'some notes',
    });
  });

  it('omits p_notes when notes are omitted (FR-PROC-003)', async () => {
    makeRpcBuilder({ data: null, error: null });
    await transitionProcurement('proc-id', 'Requested');
    // Regenerated RPC arg types encode optional args as omit-not-null (types regen, P2 assembly).
    expect(mockRpc).toHaveBeenCalledWith('transition_procurement', {
      p_id: 'proc-id',
      p_to: 'Requested',
    });
  });

  it('does not send org_id to the RPC (FR-PROC-004)', async () => {
    makeRpcBuilder({ data: null, error: null });
    await transitionProcurement('proc-id', 'Approved');
    expect(JSON.stringify(mockRpc.mock.calls)).not.toContain('org_id');
  });
});

// ---------------------------------------------------------------------------
// B7 — getProcurementDetail + create* DAL fns (supports AC-816)
// ---------------------------------------------------------------------------

describe('getProcurementDetail', () => {
  beforeEach(() => { mockRpc.mockResolvedValue({ data: {}, error: null }); });
  it('AC-816 (DAL): selects procurement with all related joins for the given id', async () => {
    const detailRow = {
      id: 'proc-1',
      title: 'Test Proc',
      status: 'Draft',
      project: { name: 'Test Project', code: 'PRJ-001' },
      vendor: { name: 'ACME Corp' },
      requested_by: { full_name: 'Alice' },
      approved_by: null,
      items: [],
      quotations: [],
      receipts: [],
      invoices: [],
    };
    makeFromBuilder({ data: detailRow, error: null });

    const result = await getProcurementDetail('proc-1');

    expect(mockFrom).toHaveBeenCalledWith('procurements');
    // items:procurement_items(*) added for the editable line-items table (CRUD slice).
    // N8 (AC-IXD-PROC-W5-2): the DecisionSupportPanel sources committed spend via
    // useProjectCommittedSpend (the honest Σ-PO basis), so the project join stays name/code.
    // Slice 6.1: DETAIL_SELECT now includes the four new record-type embeds + statusEvents.
    // The assertion captures the full shape; partial match via toContain ensures additive
    // extensions to DETAIL_SELECT stay test-visible without re-enumerating every join.
    // The four ERP-canonical record types now include embedded file presence sub-selects
    // (title, file_path, archived_at) — Slice 2 fix: zero per-row fetch on mount.
    expect(mockSelect).toHaveBeenCalledWith(
      expect.stringContaining('purchase_requests:purchase_requests('),
    );
    expect(mockSelect).toHaveBeenCalledWith(
      expect.stringContaining('purchase_request_files('),
    );
    expect(mockSelect).toHaveBeenCalledWith(
      expect.stringContaining('rfqs:rfqs('),
    );
    expect(mockSelect).toHaveBeenCalledWith(
      expect.stringContaining('purchase_orders:purchase_orders('),
    );
    expect(mockSelect).toHaveBeenCalledWith(
      expect.stringContaining('payments:payments('),
    );
    // The page takes the Project Manager from this embed (#2107); without it a real manager would lose their actions.
    expect(mockSelect).toHaveBeenCalledWith(
      expect.stringContaining('project:projects(name,short_name,code,pmo_project_number,project_manager_id,status)'),
    );
    // statusEvents embed now includes the actor profile join for name resolution (AC-PR-PROG-012)
    expect(mockSelect).toHaveBeenCalledWith(
      expect.stringContaining('statusEvents:procurement_status_events(*, actor:profiles!'),
    );
    // Also assert the core legacy joins are still present (NFR-PR-PERF-002 one embed)
    expect(mockSelect).toHaveBeenCalledWith(
      expect.stringContaining('items:procurement_items(*)'),
    );
    expect(mockSelect).toHaveBeenCalledWith(
      expect.stringContaining('receipts:procurement_receipts('),
    );
    expect(mockEq).toHaveBeenCalledWith('id', 'proc-1');
    expect(mockSingle).toHaveBeenCalled();
    expect(result).toMatchObject({ id: 'proc-1', title: 'Test Proc' });
  });

  it('#2789: a requester with hidden prices does not select quotation price rows', async () => {
    setHidePricesActive(true);
    setPricesHidden(true);
    makeFromBuilder({ data: { id: 'proc-1', title: 'Test Proc', status: 'Draft' }, error: null });

    const result = await getProcurementDetail('proc-1');

    expect(mockFrom).toHaveBeenCalledWith('procurements_masked');
    expect(mockSelect.mock.calls[0]?.[0]).not.toContain('quotations:procurement_quotations');
    expect(result.quotations).toEqual([]);
  });

  it('AC-HPG-P2 waits for the caller answer before selecting quotation rows', async () => {
    setHidePricesActive(null);
    setPricesHidden(true, false);
    makeFromBuilder({ data: { id: 'proc-1', title: 'Test Proc', status: 'Draft' }, error: null });
    const pending = getProcurementDetail('proc-1');
    await Promise.resolve();
    expect(mockFrom).not.toHaveBeenCalled();
    setHidePricesActive(true);
    await Promise.resolve();
    expect(mockFrom).not.toHaveBeenCalled();
    setPricesHidden(false);
    await pending;
    expect(mockSelect.mock.calls[0]?.[0]).toContain('quotations:procurement_quotations');
    expect(mockFrom).toHaveBeenCalledWith('procurements_masked');
  });

  it('AC-SEC-220 (DAL): a procurement awaiting payment carries the server payment ceiling', async () => {
    makeFromBuilder({ data: { id: 'proc-1', status: 'Vendor Invoiced', invoices: [] }, error: null });
    makeRpcBuilder({ data: [{ ok: false, reason: 'vendor bill exceeds approved amount', billed_net: 1200, approved_amount: 1000 }], error: null });
    const result = await getProcurementDetail('proc-1');
    expect(mockRpc).toHaveBeenCalledWith('procurement_payment_within_ceiling', { p_procurement_id: 'proc-1' });
    expect(result.paymentCeiling).toEqual({ ok: false, reason: 'vendor bill exceeds approved amount', billedNet: 1200, approvedAmount: 1000 });
  });

  it('AC-816 (DAL): throws on PostgREST error', async () => {
    makeFromBuilder({ data: null, error: { message: 'not found' } });
    await expect(getProcurementDetail('bad-id')).rejects.toThrow('not found');
  });

  it('AC-816 (DAL): sends no org_id — RLS scopes via auth_org_id()', async () => {
    makeFromBuilder({ data: { id: 'proc-1' }, error: null });
    await getProcurementDetail('proc-1');
    expect(JSON.stringify(mockEq.mock.calls)).not.toContain('org_id');
  });
});

describe('createReceipt', () => {
  it('AC-816 (DAL): createReceipt calls rpc("create_procurement_receipt", {p_procurement_id, p_status, p_receipt_date}) and returns the row', async () => {
    const receiptRow = {
      id: 'receipt-1',
      procurement_id: 'proc-1',
      status: 'Partial',
      gr_number: 'GR-2606040001',
      receipt_date: '2026-06-04',
      org_id: 'org-1',
      created_at: '2026-06-04T00:00:00Z',
    };
    makeRpcBuilder({ data: receiptRow, error: null });

    const result = await createReceipt('proc-1', 'Partial', '2026-06-04');

    expect(mockRpc).toHaveBeenCalledWith('create_procurement_receipt', {
      p_procurement_id: 'proc-1',
      p_status: 'Partial',
      p_receipt_date: '2026-06-04',
      // Optional args omitted (omit-when-undefined; RPC defaults are null).
    });
    expect(result).toMatchObject({ id: 'receipt-1', gr_number: 'GR-2606040001' });
  });

  it('AC-816 (DAL): createReceipt throws on RPC error', async () => {
    makeRpcBuilder({ data: null, error: { message: 'rpc error' } });
    await expect(createReceipt('proc-1', 'Partial', '2026-06-04')).rejects.toThrow('rpc error');
  });
});

describe('createInvoice', () => {
  it('AC-816 (DAL): createInvoice calls rpc("create_procurement_invoice", {p_procurement_id, p_status, p_invoice_date}) and returns the row', async () => {
    const invoiceRow = {
      id: 'invoice-1',
      procurement_id: 'proc-1',
      status: 'Received',
      vi_number: 'VI-2606040001',
      invoice_date: '2026-06-04',
      org_id: 'org-1',
      created_at: '2026-06-04T00:00:00Z',
    };
    makeRpcBuilder({ data: invoiceRow, error: null });

    const result = await createInvoice({
      procurementId: 'proc-1',
      status: 'Received',
      invoiceDate: '2026-06-04',
      taxTreatment: 'exclusive',
      taxAmount: 0,
    });

    expect(mockRpc).toHaveBeenCalledWith('create_procurement_invoice', {
      p_procurement_id: 'proc-1',
      p_status: 'Received',
      p_invoice_date: '2026-06-04',
      // #505: the two REQUIRED tax params always travel — no `?? undefined`, so the RPC's P0001
      // gate is never the thing that discovers a missing treatment.
      p_tax_treatment: 'exclusive',
      p_tax_amount: 0,
      // Optional args omitted (omit-when-undefined; RPC defaults are null).
    });
    expect(result).toMatchObject({ id: 'invoice-1', vi_number: 'VI-2606040001' });
  });

  // #505 (0196): tax_amount is NOT NULL with no default and 0 is a LEGITIMATE value ("no tax"), so
  // it must reach the RPC as 0 — never be dropped by a falsy check into the P0001 gate.
  it('#505 (DAL): createInvoice sends taxAmount 0 as 0, and forwards taxRate/taxTemplate when given', async () => {
    makeRpcBuilder({ data: { id: 'invoice-2' }, error: null });

    await createInvoice({
      procurementId: 'proc-1',
      status: 'Scheduled',
      invoiceDate: '2026-06-04',
      referenceNumber: 'INV-9',
      amount: 111000,
      taxTreatment: 'inclusive',
      taxAmount: 11000,
      taxRate: 11,
      taxTemplate: 'Indonesia PPN 11% - RIS',
    });
    expect(mockRpc).toHaveBeenCalledWith('create_procurement_invoice', {
      p_procurement_id: 'proc-1',
      p_status: 'Scheduled',
      p_invoice_date: '2026-06-04',
      p_reference_number: 'INV-9',
      p_amount: 111000,
      p_tax_treatment: 'inclusive',
      p_tax_amount: 11000,
      p_tax_rate: 11,
      p_tax_template: 'Indonesia PPN 11% - RIS',
    });

    mockRpc.mockClear();
    makeRpcBuilder({ data: { id: 'invoice-3' }, error: null });
    await createInvoice({
      procurementId: 'proc-1',
      status: 'Received',
      invoiceDate: '2026-06-04',
      taxTreatment: 'exclusive',
      taxAmount: 0,
    });
    const args = mockRpc.mock.calls[0][1] as Record<string, unknown>;
    expect(args.p_tax_amount).toBe(0);
    expect('p_tax_amount' in args).toBe(true);
  });

  it('AC-816 (DAL): createInvoice throws on RPC error', async () => {
    makeRpcBuilder({ data: null, error: { message: 'invoice error' } });
    await expect(
      createInvoice({
        procurementId: 'proc-1',
        status: 'Received',
        invoiceDate: '2026-06-04',
        taxTreatment: 'inclusive',
        taxAmount: 0,
      }),
    ).rejects.toThrow('invoice error');
  });

  it('AC-VWH-032 (DAL): createInvoice forwards a stated withholding and its PPh type (OQ-VWH-6); none and ERP amounts never reach the RPC', async () => {
    makeRpcBuilder({ data: { id: 'invoice-4' }, error: null });
    await createInvoice({ procurementId: 'proc-1', status: 'Received', invoiceDate: '2026-10-07', amount: 1000000,
      taxTreatment: 'exclusive', taxAmount: 110000, withheldAmount: 20000, withheldPphType: 'pph23' });
    expect(mockRpc.mock.calls[0][1]).toMatchObject({ p_withheld_amount: 20000, p_withheld_pph_type: 'pph23' });

    mockRpc.mockClear();
    makeRpcBuilder({ data: { id: 'invoice-5' }, error: null });
    await createInvoice({ procurementId: 'proc-1', status: 'Received', invoiceDate: '2026-10-07', amount: 1000000,
      taxTreatment: 'exclusive', taxAmount: 110000, erpTaxAmounts: { vatAmount: 1, withheldAmount: 1, pphType: 'pph23' } });
    const args = mockRpc.mock.calls[0][1] as Record<string, unknown>;
    expect('p_withheld_amount' in args).toBe(false);
    expect('p_withheld_pph_type' in args).toBe(false);
    expect(Object.keys(args).some((key) => /vat|pph|erp/i.test(key))).toBe(false);
  });
});

// #505: captureVendorInvoice is the SECOND path that creates a supplier invoice (the atomic
// transition+create RPC). It carries the same four tax params or it would be the hole the migration
// closes on the create path and leaves open here.
describe('captureVendorInvoice', () => {
  it('#505 (DAL): captureVendorInvoice forwards the tax params to rpc("capture_vendor_invoice")', async () => {
    makeRpcBuilder({ data: { id: 'invoice-vi-1' }, error: null });

    const result = await captureVendorInvoice({
      procurementId: 'proc-1',
      status: 'Received',
      invoiceDate: '2026-06-04',
      referenceNumber: 'INV-9',
      amount: 950,
      notes: 'captured',
      taxTreatment: 'inclusive',
      taxAmount: 94.14,
    });

    expect(mockRpc).toHaveBeenCalledWith('capture_vendor_invoice', {
      p_procurement_id: 'proc-1',
      p_status: 'Received',
      p_invoice_date: '2026-06-04',
      p_reference_number: 'INV-9',
      p_amount: 950,
      p_notes: 'captured',
      p_tax_treatment: 'inclusive',
      p_tax_amount: 94.14,
    });
    expect(result).toMatchObject({ id: 'invoice-vi-1' });
  });

  it('AC-VWH-032 (DAL): captureVendorInvoice forwards a stated withholding and its PPh type', async () => {
    makeRpcBuilder({ data: { id: 'invoice-vi-2' }, error: null });
    await captureVendorInvoice({ procurementId: 'proc-1', status: 'Received', invoiceDate: '2026-10-07', amount: 2000000,
      taxTreatment: 'exclusive', taxAmount: 220000, withheldAmount: 40000, withheldPphType: 'pph4_2' });
    expect(mockRpc.mock.calls[0][1]).toMatchObject({ p_withheld_amount: 40000, p_withheld_pph_type: 'pph4_2' });
  });
});

describe('AC-EFK-005 procurement e-Faktur DAL', () => {
  it('calls the PMO setter with only the bill id, nullable number, and nullable date', async () => {
    makeRpcBuilder({ data: null, error: null });
    await setProcurementInvoiceEfaktur('vendor-bill-1', null, '2026-10-01');
    expect(mockRpc).toHaveBeenCalledWith('set_procurement_invoice_efaktur', {
      p_invoice_id: 'vendor-bill-1', p_efaktur_number: null, p_efaktur_date: '2026-10-01',
    });
  });
  it('AC-EFK-005 keeps the refusal DETAIL on the thrown error so the dialog can name the refusal', async () => {
    makeRpcBuilder({ data: null, error: { message: 'cannot record e-Faktur facts on a cancelled vendor bill', code: '23514', details: 'efaktur-cancelled' } });
    const err = await setProcurementInvoiceEfaktur('vendor-bill-1', '010-01', '2026-10-01').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProcurementError);
    expect(err).toMatchObject({ code: '23514', details: 'efaktur-cancelled' });
  });
});

describe('createQuotation', () => {
  it('AC-816 (DAL): createQuotation calls rpc("create_procurement_quotation", correct args) and returns the row', async () => {
    const quotationRow = {
      id: 'quote-1',
      procurement_id: 'proc-1',
      vendor_id: 'vendor-1',
      total_amount: 50000,
      received_date: '2026-06-04',
      vq_number: 'VQ-2606040001',
      is_selected: false,
      reference: null,
      org_id: 'org-1',
      created_at: '2026-06-04T00:00:00Z',
    };
    makeRpcBuilder({ data: quotationRow, error: null });

    const result = await createQuotation('proc-1', 'vendor-1', 50000, '2026-06-04');

    expect(mockRpc).toHaveBeenCalledWith('create_procurement_quotation', {
      p_procurement_id: 'proc-1',
      p_vendor_id: 'vendor-1',
      p_total_amount: 50000,
      p_received_date: '2026-06-04',
      // Optional args omitted (omit-when-undefined; RPC defaults are null).
    });
    expect(result).toMatchObject({ id: 'quote-1', vq_number: 'VQ-2606040001' });
  });

  it('AC-816 (DAL): createQuotation throws on RPC error', async () => {
    makeRpcBuilder({ data: null, error: { message: 'quotation error' } });
    await expect(createQuotation('proc-1', 'vendor-1', 50000, '2026-06-04')).rejects.toThrow('quotation error');
  });
});

describe('isPreCutoverProcurement (FR-ECA-030)', () => {
  beforeEach(() => mockRpc.mockReset());

  it.each([[true, true], [false, false], [null, false]])('asks the server, never sends org_id, and reads %s as %s', async (answer, expected) => {
    makeRpcBuilder({ data: answer, error: null });
    await expect(isPreCutoverProcurement('proc-1')).resolves.toBe(expected);
    expect(mockRpc).toHaveBeenCalledWith('pre_cutover_procurement', { p_procurement_id: 'proc-1' });
  });

  it('throws the server error so the caller can fall back to the dispatch gate', async () => {
    makeRpcBuilder({ data: null, error: { message: 'boom', code: '42501' } });
    await expect(isPreCutoverProcurement('proc-1')).rejects.toMatchObject({ code: '42501' });
  });
});

describe('the days that a bill covers (daily profit, REQ-26)', () => {
  const row = { id: 'c1', groupKey: 'machines_monthly', assetId: 'a1', coverFrom: '2026-10-01', coverTo: '2026-10-31', check: false };

  it('reads the days of one bill', async () => {
    makeRpcBuilder({ data: [row, { ...row, id: 'c2', groupKey: 'fuel', assetId: null }, { ...row, id: 'k1', check: true }], error: null });
    await expect(billCovers('i1')).resolves.toEqual([row, { ...row, id: 'c2', groupKey: 'fuel', assetId: null }, { ...row, id: 'k1', check: true }]);
    expect(mockRpc).toHaveBeenCalledWith('get_dp_bill_covers', { p_invoice: 'i1' });
  });

  it('fails on a row that it cannot read, and never shows it as no days', async () => {
    makeRpcBuilder({ data: [{ ...row, groupKey: 'other' }], error: null });
    await expect(billCovers('i1')).rejects.toBeInstanceOf(ProcurementError);
  });

  it('sends the days without an organisation, and keeps the refusal code', async () => {
    makeRpcBuilder({ data: { id: null }, error: null });
    await saveBillCover({ invoiceId: 'i1', id: null, groupKey: 'fuel', assetId: null, coverFrom: '2026-10-01', coverTo: '2026-10-31' });
    expect(mockRpc).toHaveBeenCalledWith('save_dp_bill_cover', { p: { invoice_id: 'i1', id: null, group_key: 'fuel', asset_id: null, cover_from: '2026-10-01', cover_to: '2026-10-31' } });
    await saveBillCover({ invoiceId: 'i1', id: 'c1', assetId: 'a1', coverFrom: '2026-10-01', coverTo: '2026-10-31' });
    expect(mockRpc).toHaveBeenLastCalledWith('save_dp_bill_cover', { p: { invoice_id: 'i1', id: 'c1', asset_id: 'a1', cover_from: '2026-10-01', cover_to: '2026-10-31' } });
    makeRpcBuilder({ data: null, error: { message: 'DP_ROLE: no right', code: '42501' } });
    await expect(removeBillCover('c1')).rejects.toMatchObject({ code: '42501', message: 'DP_ROLE: no right' });
  });

  it('reads the fuel items from the set-up of the daily profit', async () => {
    makeRpcBuilder({ data: { settings: { fuelItemIds: ['d1'] } }, error: null });
    await expect(fuelItemIds()).resolves.toEqual(['d1']);
  });
});
