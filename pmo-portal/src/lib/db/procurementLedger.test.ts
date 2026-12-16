/**
 * Unit tests for buildLedgerRows (AC-PR-LEDGER-001..009)
 *
 * Pure function — no mocks needed. Covers:
 *   - Chronological order (newest-first, descending by business date)
 *   - All 7 record types contribute rows
 *   - Empty record types omit rows (de-dup contract)
 *   - Multiple records per phase all appear
 *   - PO-less case: Payment row with no PO row
 *   - financial flag correctness (PR / Quote / PO / Invoice / Payment = true; RFQ / GR = false)
 *   - business-date extraction per type (date vs receipt_date vs invoice_date vs received_date)
 *   - dual-ID fields (systemNumber + externalRef)
 */
import { describe, it, expect } from 'vitest';
import { buildLedgerRows } from './procurementLedger';
import { withholdingFigures } from '../vendorWithholding';
import type { ProcurementDetail } from './procurementLifecycle';
import type { Tables } from '@/src/lib/supabase/database.types';

// ---------------------------------------------------------------------------
// Minimal ProcurementDetail factory — only the ledger-relevant fields.
// Uses `unknown` cast for test fixtures since we supply only the fields the
// pure function actually reads (the DB row type has more required columns that
// are not relevant to ledger behaviour).
// ---------------------------------------------------------------------------

function makeDetail(overrides: Record<string, unknown> = {}): ProcurementDetail {
  return {
    id: 'proc-1',
    org_id: 'org-1',
    title: 'Test Procurement',
    status: 'Paid',
    code: 'PROC-001',
    created_at: '2026-01-01T00:00:00Z',
    total_value: 100000,
    pr_number: null,
    vq_number: null,
    po_number: null,
    project_id: null,
    vendor_id: null,
    requested_by_id: null,
    approved_by_id: null,
    approval_notes: null,
    rejection_notes: null,
    project: null,
    vendor: null,
    requested_by: null,
    approved_by: null,
    items: [],
    quotations: [],
    receipts: [],
    invoices: [],
    purchase_requests: [],
    rfqs: [],
    purchase_orders: [],
    payments: [],
    statusEvents: [],
    ...overrides,
  } as unknown as ProcurementDetail;
}

// Typed helpers for each record collection (only fields buildLedgerRows actually reads)
type PRRow = Pick<Tables<'purchase_requests'>, 'id' | 'org_id' | 'procurement_id' | 'pr_number' | 'reference_number' | 'status' | 'date' | 'amount' | 'created_at'>;
type RfqRow = Pick<Tables<'rfqs'>, 'id' | 'org_id' | 'procurement_id' | 'rfq_number' | 'reference_number' | 'status' | 'date' | 'amount' | 'created_at'>;
type QuotRow = Pick<Tables<'procurement_quotations'>, 'id' | 'org_id' | 'procurement_id' | 'vq_number' | 'vendor_id' | 'total_amount' | 'received_date' | 'is_selected' | 'reference'>;
type PORow = Pick<Tables<'purchase_orders'>, 'id' | 'org_id' | 'procurement_id' | 'po_number' | 'reference_number' | 'status' | 'date' | 'amount' | 'created_at'>;
type GRRow = Pick<Tables<'procurement_receipts'>, 'id' | 'org_id' | 'procurement_id' | 'gr_number' | 'status' | 'receipt_date' | 'created_at' | 'po_id' | 'reference_number'>;
type VIRow = Pick<Tables<'procurement_invoices'>, 'id' | 'org_id' | 'procurement_id' | 'vi_number' | 'status' | 'invoice_date' | 'created_at' | 'po_id' | 'reference_number' | 'amount'> & Partial<Pick<Tables<'procurement_invoices'>, 'efaktur_number' | 'efaktur_date' | 'erp_docstatus' | 'erp_cancelled_at'>>;
type PayRow = Pick<Tables<'payments'>, 'id' | 'org_id' | 'procurement_id' | 'pay_number' | 'reference_number' | 'status' | 'date' | 'amount' | 'invoice_id' | 'created_at'>;

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-001: empty detail → empty ledger
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-001: empty detail produces empty ledger', () => {
  it('returns [] when all record arrays are empty', () => {
    const rows = buildLedgerRows(makeDetail());
    expect(rows).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-002: all 7 record types produce ledger rows
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-002: all 7 record types each produce a row', () => {
  it('produces one row per non-empty record type', () => {
    const pr: PRRow = {
      id: 'pr-1', org_id: 'org-1', procurement_id: 'proc-1',
      pr_number: 'PR-2026-0001', reference_number: 'EXT-PR-1',
      status: 'Approved', date: '2026-04-28', amount: 486000, created_at: '2026-04-28T08:00:00Z',
    };
    const rfq: RfqRow = {
      id: 'rfq-1', org_id: 'org-1', procurement_id: 'proc-1',
      rfq_number: 'RFQ-2026-0001', reference_number: 'RFQ/EXT/001',
      status: 'Closed', date: '2026-04-30', amount: null, created_at: '2026-04-30T08:00:00Z',
    };
    const vq: QuotRow = {
      id: 'vq-1', org_id: 'org-1', procurement_id: 'proc-1',
      vq_number: 'VQ-2026-0001', vendor_id: 'v-1',
      total_amount: 478500, received_date: '2026-05-04', is_selected: true, reference: null,
    };
    const po: PORow = {
      id: 'po-1', org_id: 'org-1', procurement_id: 'proc-1',
      po_number: 'PO-2026-0001', reference_number: 'PO/EXT/001',
      status: 'Issued', date: '2026-05-06', amount: 478500, created_at: '2026-05-06T08:00:00Z',
    };
    const gr: GRRow = {
      id: 'gr-1', org_id: 'org-1', procurement_id: 'proc-1',
      gr_number: 'GR-2026-0001', status: 'Complete',
      receipt_date: '2026-05-11', created_at: '2026-05-11T08:00:00Z', po_id: null,
      reference_number: null,
    };
    const vi: VIRow = {
      id: 'vi-1', org_id: 'org-1', procurement_id: 'proc-1',
      vi_number: 'VI-2026-0001', status: 'Received',
      invoice_date: '2026-05-12', created_at: '2026-05-12T08:00:00Z', po_id: null,
      reference_number: null, amount: null,
    };
    const pay: PayRow = {
      id: 'pay-1', org_id: 'org-1', procurement_id: 'proc-1',
      pay_number: 'PAY-2026-0001', reference_number: 'TT-001',
      status: 'Cleared', date: '2026-05-14', amount: 478500,
      invoice_id: 'vi-1', created_at: '2026-05-14T08:00:00Z',
    };

    const detail = makeDetail({
      purchase_requests: [pr],
      rfqs: [rfq],
      quotations: [vq],
      purchase_orders: [po],
      receipts: [gr],
      invoices: [vi],
      payments: [pay],
    });

    const rows = buildLedgerRows(detail);
    expect(rows).toHaveLength(7);

    const types = rows.map((r) => r.type);
    expect(types).toContain('PR');
    expect(types).toContain('RFQ');
    expect(types).toContain('Quote');
    expect(types).toContain('PO');
    expect(types).toContain('GR');
    expect(types).toContain('Invoice');
    expect(types).toContain('Payment');
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-003: chronological order — newest first
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-003: rows sorted newest-first', () => {
  it('orders rows descending by business date', () => {
    const pr: PRRow = {
      id: 'pr-1', org_id: 'org-1', procurement_id: 'proc-1',
      pr_number: 'PR-001', reference_number: null,
      status: 'Approved', date: '2026-04-28', amount: 100000, created_at: '2026-04-28T08:00:00Z',
    };
    const pay: PayRow = {
      id: 'pay-1', org_id: 'org-1', procurement_id: 'proc-1',
      pay_number: 'PAY-001', reference_number: 'TT-001',
      status: 'Cleared', date: '2026-05-14', amount: 90000,
      invoice_id: null, created_at: '2026-05-14T08:00:00Z',
    };

    const detail = makeDetail({ purchase_requests: [pr], payments: [pay] });
    const rows = buildLedgerRows(detail);
    expect(rows).toHaveLength(2);
    // Newest first: Payment (May 14) before PR (Apr 28)
    expect(rows[0].type).toBe('Payment');
    expect(rows[1].type).toBe('PR');
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-004: empty types omit rows (the de-dup contract)
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-004: empty record types omit rows', () => {
  it('only PO rows appear when other types are empty', () => {
    const po: PORow = {
      id: 'po-1', org_id: 'org-1', procurement_id: 'proc-1',
      po_number: 'PO-001', reference_number: 'EXT-PO-1',
      status: 'Issued', date: '2026-05-06', amount: 50000, created_at: '2026-05-06T08:00:00Z',
    };

    const detail = makeDetail({ purchase_orders: [po] });
    const rows = buildLedgerRows(detail);
    expect(rows).toHaveLength(1);
    expect(rows[0].type).toBe('PO');
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-005: multiple records per phase all appear
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-005: multiple records per phase all appear', () => {
  it('two GRs each produce their own row', () => {
    const gr1: GRRow = {
      id: 'gr-1', org_id: 'org-1', procurement_id: 'proc-1',
      gr_number: 'GR-001', status: 'Partial',
      receipt_date: '2026-05-11', created_at: '2026-05-11T08:00:00Z', po_id: null,
      reference_number: null,
    };
    const gr2: GRRow = {
      id: 'gr-2', org_id: 'org-1', procurement_id: 'proc-1',
      gr_number: 'GR-002', status: 'Complete',
      receipt_date: '2026-05-15', created_at: '2026-05-15T08:00:00Z', po_id: null,
      reference_number: null,
    };

    const detail = makeDetail({ receipts: [gr1, gr2] });
    const rows = buildLedgerRows(detail);
    expect(rows).toHaveLength(2);
    const systemNos = rows.map((r) => r.systemNumber);
    expect(systemNos).toContain('GR-001');
    expect(systemNos).toContain('GR-002');
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-006: PO-less case — Payment row exists with no PO row
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-006: PO-less case', () => {
  it('Payment row appears without a PO row in the ledger', () => {
    const vi: VIRow = {
      id: 'vi-1', org_id: 'org-1', procurement_id: 'proc-1',
      vi_number: 'VI-001', status: 'Received',
      invoice_date: '2026-05-12', created_at: '2026-05-12T08:00:00Z', po_id: null,
      reference_number: null, amount: null,
    };
    const pay: PayRow = {
      id: 'pay-1', org_id: 'org-1', procurement_id: 'proc-1',
      pay_number: 'PAY-001', reference_number: null,
      status: 'Cleared', date: '2026-05-14', amount: 90000,
      invoice_id: 'vi-1', created_at: '2026-05-14T08:00:00Z',
    };

    const detail = makeDetail({ invoices: [vi], payments: [pay] });
    const rows = buildLedgerRows(detail);
    const types = rows.map((r) => r.type);
    expect(types).toContain('Payment');
    expect(types).not.toContain('PO');
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-007: financial flag correctness
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-007: financial flag', () => {
  it('PR, Quote, PO, Invoice, Payment are financial=true; RFQ and GR are false', () => {
    const pr: PRRow = {
      id: 'pr-1', org_id: 'org-1', procurement_id: 'proc-1',
      pr_number: 'PR-001', reference_number: null,
      status: 'Approved', date: '2026-04-28', amount: 100000, created_at: '2026-04-28T08:00:00Z',
    };
    const rfq: RfqRow = {
      id: 'rfq-1', org_id: 'org-1', procurement_id: 'proc-1',
      rfq_number: 'RFQ-001', reference_number: null,
      status: 'Closed', date: '2026-04-30', amount: null, created_at: '2026-04-30T08:00:00Z',
    };
    const vq: QuotRow = {
      id: 'vq-1', org_id: 'org-1', procurement_id: 'proc-1',
      vq_number: 'VQ-001', vendor_id: 'v-1',
      total_amount: 90000, received_date: '2026-05-04', is_selected: true, reference: null,
    };
    const po: PORow = {
      id: 'po-1', org_id: 'org-1', procurement_id: 'proc-1',
      po_number: 'PO-001', reference_number: null,
      status: 'Issued', date: '2026-05-06', amount: 90000, created_at: '2026-05-06T08:00:00Z',
    };
    const gr: GRRow = {
      id: 'gr-1', org_id: 'org-1', procurement_id: 'proc-1',
      gr_number: 'GR-001', status: 'Complete',
      receipt_date: '2026-05-11', created_at: '2026-05-11T08:00:00Z', po_id: null,
      reference_number: null,
    };
    const vi: VIRow = {
      id: 'vi-1', org_id: 'org-1', procurement_id: 'proc-1',
      vi_number: 'VI-001', status: 'Received',
      invoice_date: '2026-05-12', created_at: '2026-05-12T08:00:00Z', po_id: null,
      reference_number: null, amount: null,
    };
    const pay: PayRow = {
      id: 'pay-1', org_id: 'org-1', procurement_id: 'proc-1',
      pay_number: 'PAY-001', reference_number: null,
      status: 'Cleared', date: '2026-05-14', amount: 90000,
      invoice_id: 'vi-1', created_at: '2026-05-14T08:00:00Z',
    };

    const detail = makeDetail({
      purchase_requests: [pr],
      rfqs: [rfq],
      quotations: [vq],
      purchase_orders: [po],
      receipts: [gr],
      invoices: [vi],
      payments: [pay],
    });

    const rows = buildLedgerRows(detail);
    const byType = Object.fromEntries(rows.map((r) => [r.type, r.financial]));

    expect(byType['PR']).toBe(true);
    expect(byType['RFQ']).toBe(false);
    expect(byType['Quote']).toBe(true);
    expect(byType['PO']).toBe(true);
    expect(byType['GR']).toBe(false);
    expect(byType['Invoice']).toBe(true);
    expect(byType['Payment']).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-008: business-date extraction per type
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-008: business date uses type-specific date field', () => {
  it('GR uses receipt_date, Invoice uses invoice_date, Quote uses received_date', () => {
    const gr: GRRow = {
      id: 'gr-1', org_id: 'org-1', procurement_id: 'proc-1',
      gr_number: 'GR-001', status: 'Complete',
      receipt_date: '2026-05-11', created_at: '2026-05-11T08:00:00Z', po_id: null,
      reference_number: null,
    };
    const vi: VIRow = {
      id: 'vi-1', org_id: 'org-1', procurement_id: 'proc-1',
      vi_number: 'VI-001', status: 'Received',
      invoice_date: '2026-05-12', created_at: '2026-05-12T08:00:00Z', po_id: null,
      reference_number: null, amount: null,
    };
    const vq: QuotRow = {
      id: 'vq-1', org_id: 'org-1', procurement_id: 'proc-1',
      vq_number: 'VQ-001', vendor_id: 'v-1',
      total_amount: 50000, received_date: '2026-05-04', is_selected: false, reference: null,
    };

    const detail = makeDetail({ receipts: [gr], invoices: [vi], quotations: [vq] });
    const rows = buildLedgerRows(detail);
    const grRow = rows.find((r) => r.type === 'GR');
    const viRow = rows.find((r) => r.type === 'Invoice');
    const vqRow = rows.find((r) => r.type === 'Quote');

    expect(grRow?.date).toBe('2026-05-11');
    expect(viRow?.date).toBe('2026-05-12');
    expect(vqRow?.date).toBe('2026-05-04');
  });

  it('falls back to created_at when business date is null (GR case)', () => {
    const gr: GRRow = {
      id: 'gr-1', org_id: 'org-1', procurement_id: 'proc-1',
      gr_number: 'GR-001', status: 'Complete',
      receipt_date: null, created_at: '2026-05-11T08:00:00Z', po_id: null,
      reference_number: null,
    };

    const detail = makeDetail({ receipts: [gr] });
    const rows = buildLedgerRows(detail);
    expect(rows[0].date).toBe('2026-05-11T08:00:00Z');
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-009: dual-ID fields
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-009: dual-ID fields in each row', () => {
  it('systemNumber and externalRef are both present on a PO row', () => {
    const po: PORow = {
      id: 'po-1', org_id: 'org-1', procurement_id: 'proc-1',
      po_number: 'PO-2026-0077', reference_number: 'PO/MER/0077',
      status: 'Issued', date: '2026-05-06', amount: 478500, created_at: '2026-05-06T08:00:00Z',
    };

    const detail = makeDetail({ purchase_orders: [po] });
    const rows = buildLedgerRows(detail);
    expect(rows[0].systemNumber).toBe('PO-2026-0077');
    expect(rows[0].externalRef).toBe('PO/MER/0077');
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-015: Quote externalRef populates from procurement_quotations.reference
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-015: Quote externalRef + amount from procurement_quotations', () => {
  it('populates externalRef from vq.reference and amount from vq.total_amount', () => {
    const vq: QuotRow = {
      id: 'vq-1', org_id: 'org-1', procurement_id: 'proc-1',
      vq_number: 'VQ-2026-0001', vendor_id: 'v-1',
      reference: 'VENDOR-QUOTE-007',
      total_amount: 478500, received_date: '2026-05-04', is_selected: true,
    };

    const detail = makeDetail({ quotations: [vq] });
    const rows = buildLedgerRows(detail);
    const quoteRow = rows.find((r) => r.type === 'Quote');
    expect(quoteRow?.externalRef).toBe('VENDOR-QUOTE-007');
    expect(quoteRow?.amount).toBe(478500);
  });

  it('externalRef is null when vq.reference is null', () => {
    const vq: QuotRow = {
      id: 'vq-1', org_id: 'org-1', procurement_id: 'proc-1',
      vq_number: 'VQ-2026-0001', vendor_id: 'v-1',
      total_amount: 478500, received_date: '2026-05-04', is_selected: false, reference: null,
    };

    const detail = makeDetail({ quotations: [vq] });
    const rows = buildLedgerRows(detail);
    const quoteRow = rows.find((r) => r.type === 'Quote');
    expect(quoteRow?.externalRef).toBeNull();
  });
});

describe('JOB-PU22 a receipt shows its value, read from the order lines', () => {
  const gr = (id: string, status: 'Partial' | 'Complete'): GRRow => ({
    id, org_id: 'org-1', procurement_id: 'proc-1', gr_number: `GR-${id}`, status,
    receipt_date: '2026-05-11', created_at: '2026-05-11T08:00:00Z', po_id: null, reference_number: null,
  });
  const items = [{ id: 'i1', name: 'Cable', quantity: 100, rate: 250000 }, { id: 'i2', name: 'Pipe', quantity: 10, rate: 2000000 }];

  it('a single full receipt carries the order-line total (Rp 45 million), and no stored amount', () => {
    const row = buildLedgerRows(makeDetail({ items, receipts: [gr('1', 'Complete')] })).find((r) => r.type === 'GR');
    expect(row?.valueFromLines).toBe(45000000);
    expect(row?.amount).toBeNull();
    expect(row?.valueUnknown).toBeUndefined();
  });
  it('a partial receipt does not claim the whole order\'s value', () => {
    const row = buildLedgerRows(makeDetail({ items, receipts: [gr('1', 'Partial')] })).find((r) => r.type === 'GR');
    expect(row?.valueFromLines).toBeUndefined();
    expect(row?.valueUnknown).toBe(true);
  });
  it('with several receipts none claims the whole value', () => {
    const rows = buildLedgerRows(makeDetail({ items, receipts: [gr('1', 'Complete'), gr('2', 'Complete')] })).filter((r) => r.type === 'GR');
    expect(rows.every((r) => r.valueFromLines === undefined && r.valueUnknown === true)).toBe(true);
  });
  it('an order line with no price leaves the value unknown rather than a partial sum', () => {
    const row = buildLedgerRows(makeDetail({ items: [...items, { id: 'i3', name: 'Tape', quantity: 1, rate: null }], receipts: [gr('1', 'Complete')] })).find((r) => r.type === 'GR');
    expect(row?.valueFromLines).toBeUndefined();
    expect(row?.valueUnknown).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-016: GR externalRef populates from procurement_receipts.reference_number
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-016: GR externalRef from procurement_receipts.reference_number', () => {
  it('populates externalRef from gr.reference_number; amount stays null (non-financial)', () => {
    const gr: GRRow & { reference_number?: string | null } = {
      id: 'gr-1', org_id: 'org-1', procurement_id: 'proc-1',
      gr_number: 'GR-2026-0001', status: 'Complete',
      receipt_date: '2026-05-11', created_at: '2026-05-11T08:00:00Z', po_id: null,
      reference_number: 'DN-44120',
    };

    const detail = makeDetail({ receipts: [gr] });
    const rows = buildLedgerRows(detail);
    const grRow = rows.find((r) => r.type === 'GR');
    expect(grRow?.externalRef).toBe('DN-44120');
    expect(grRow?.amount).toBeNull();
  });

  it('externalRef is null when gr.reference_number is null', () => {
    const gr: GRRow = {
      id: 'gr-1', org_id: 'org-1', procurement_id: 'proc-1',
      gr_number: 'GR-2026-0001', status: 'Complete',
      receipt_date: '2026-05-11', created_at: '2026-05-11T08:00:00Z', po_id: null,
      reference_number: null,
    };

    const detail = makeDetail({ receipts: [gr] });
    const rows = buildLedgerRows(detail);
    const grRow = rows.find((r) => r.type === 'GR');
    expect(grRow?.externalRef).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-019: fileTitle + fileCount populated from bundle file arrays
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-019: fileTitle and fileCount from embedded file arrays', () => {
  it('sets fileTitle from the first file title and fileCount=1 for a GR with one file', () => {
    const gr = {
      id: 'gr-1', org_id: 'org-1', procurement_id: 'proc-1',
      gr_number: 'GR-001', status: 'Complete',
      receipt_date: '2026-05-11', created_at: '2026-05-11T08:00:00Z', po_id: null,
      reference_number: null,
      // Embedded files (the bundle embed, non-archived)
      files: [{ title: 'Delivery Note', file_path: 'org-1/proc-1/receipt/f1/dn.pdf', archived_at: null }],
    };

    const detail = makeDetail({ receipts: [gr as unknown] });
    const rows = buildLedgerRows(detail);
    const grRow = rows.find((r) => r.type === 'GR');
    expect(grRow?.fileTitle).toBe('Delivery Note');
    expect(grRow?.fileCount).toBe(1);
    expect(grRow?.fileHref).toBe('org-1/proc-1/receipt/f1/dn.pdf');
  });

  it('counts a SharePoint-backed attachment and carries the reference the viewer needs', () => {
    const web = 'https://tenant.sharepoint.com/sites/x/DN.pdf';
    const gr = {
      id: 'gr-1', org_id: 'org-1', procurement_id: 'proc-1',
      gr_number: 'GR-001', status: 'Complete',
      receipt_date: '2026-05-11', created_at: '2026-05-11T08:00:00Z', po_id: null,
      reference_number: null,
      files: [
        { id: 'f9', title: null, file_path: null, source: 'onedrive', ms_web_url: web, ms_item_name: 'DN.pdf', archived_at: null },
        { id: 'f8', title: 'Old', file_path: 'org-1/proc-1/receipt/f8/old.pdf', archived_at: null },
        { id: 'f7', title: 'Gone', file_path: null, source: 'onedrive', ms_web_url: web, ms_item_name: 'Gone.pdf', archived_at: '2026-05-12T00:00:00Z' },
      ],
    };
    const grRow = buildLedgerRows(makeDetail({ receipts: [gr as unknown] })).find((r) => r.type === 'GR');
    expect(grRow?.fileCount).toBe(2);
    expect(grRow?.fileHref).toBe(web);
    expect(grRow?.fileTitle).toBe('DN.pdf');
    expect(grRow?.fileRef).toEqual({ id: 'f9', source: 'onedrive', ms_web_url: web, ms_item_name: 'DN.pdf' });
  });

  it('sets fileCount=2 when a record has two non-archived files', () => {
    const po = {
      id: 'po-1', org_id: 'org-1', procurement_id: 'proc-1',
      po_number: 'PO-001', reference_number: null,
      status: 'Issued', date: '2026-05-06', amount: 50000, created_at: '2026-05-06T08:00:00Z',
      files: [
        { title: 'Signed PO', file_path: 'org-1/proc-1/purchase_order/f1/po.pdf', archived_at: null },
        { title: 'Amendment', file_path: 'org-1/proc-1/purchase_order/f2/amend.pdf', archived_at: null },
      ],
    };

    const detail = makeDetail({ purchase_orders: [po as unknown] });
    const rows = buildLedgerRows(detail);
    const poRow = rows.find((r) => r.type === 'PO');
    expect(poRow?.fileCount).toBe(2);
    expect(poRow?.fileTitle).toBe('Signed PO');
  });

  it('sets fileTitle=null and fileCount=0 when no files are embedded', () => {
    const pr = {
      id: 'pr-1', org_id: 'org-1', procurement_id: 'proc-1',
      pr_number: 'PR-001', reference_number: null,
      status: 'Approved', date: '2026-04-28', amount: 100000, created_at: '2026-04-28T08:00:00Z',
    };

    const detail = makeDetail({ purchase_requests: [pr as unknown] });
    const rows = buildLedgerRows(detail);
    const prRow = rows.find((r) => r.type === 'PR');
    expect(prRow?.fileTitle).toBeNull();
    expect(prRow?.fileCount).toBe(0);
    expect(prRow?.fileHref).toBeNull();
  });

  it('falls back fileTitle to file_path basename when title is null', () => {
    const rfq = {
      id: 'rfq-1', org_id: 'org-1', procurement_id: 'proc-1',
      rfq_number: 'RFQ-001', reference_number: null,
      status: 'Closed', date: '2026-04-30', amount: null, created_at: '2026-04-30T08:00:00Z',
      files: [{ title: null, file_path: 'org-1/proc-1/rfq/f1/rfq-scan.pdf', archived_at: null }],
    };

    const detail = makeDetail({ rfqs: [rfq as unknown] });
    const rows = buildLedgerRows(detail);
    const rfqRow = rows.find((r) => r.type === 'RFQ');
    expect(rfqRow?.fileTitle).toBe('rfq-scan.pdf');
    expect(rfqRow?.fileCount).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-017: VI externalRef + amount from procurement_invoices
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-017: VI externalRef + amount from procurement_invoices', () => {
  it('populates externalRef + amount from vi.reference_number / vi.amount', () => {
    const vi: VIRow = {
      id: 'vi-1', org_id: 'org-1', procurement_id: 'proc-1',
      vi_number: 'VI-2026-0001', status: 'Received',
      invoice_date: '2026-05-12', created_at: '2026-05-12T08:00:00Z', po_id: null,
      reference_number: 'INV-SF-2291',
      amount: 478500,
    };

    const detail = makeDetail({ invoices: [vi] });
    const rows = buildLedgerRows(detail);
    const viRow = rows.find((r) => r.type === 'Invoice');
    expect(viRow?.externalRef).toBe('INV-SF-2291');
    expect(viRow?.amount).toBe(478500);
  });

  it('both null when vi.reference_number and vi.amount are null', () => {
    const vi: VIRow = {
      id: 'vi-1', org_id: 'org-1', procurement_id: 'proc-1',
      vi_number: 'VI-2026-0001', status: 'Received',
      invoice_date: '2026-05-12', created_at: '2026-05-12T08:00:00Z', po_id: null,
      reference_number: null, amount: null,
    };

    const detail = makeDetail({ invoices: [vi] });
    const rows = buildLedgerRows(detail);
    const viRow = rows.find((r) => r.type === 'Invoice');
    expect(viRow?.externalRef).toBeNull();
    expect(viRow?.amount).toBeNull();
  });
});

describe('AC-EFK-005 vendor e-Faktur ledger projection', () => {
  it('projects e-Faktur values only from supplier invoice rows and leaves other record types empty', () => {
    const vi: VIRow = {
      id: 'vi-efaktur', org_id: 'org-1', procurement_id: 'proc-1', vi_number: 'VI-001', status: 'Paid',
      invoice_date: '2026-10-01', created_at: '2026-10-01T00:00:00Z', po_id: null,
      reference_number: null, amount: 100, efaktur_number: '010.001-26.12345678', efaktur_date: '2026-10-01',
      erp_docstatus: 1, erp_cancelled_at: null,
    };
    const pr: PRRow = {
      id: 'pr-no-efaktur', org_id: 'org-1', procurement_id: 'proc-1', pr_number: 'PR-1',
      reference_number: null, status: 'Approved', date: '2026-10-01', amount: 100, created_at: '2026-10-01T00:00:00Z',
    };
    const rows = buildLedgerRows(makeDetail({ invoices: [vi], purchase_requests: [pr] }));
    expect(rows.find((row) => row.type === 'Invoice')).toMatchObject({
      efakturNumber: '010.001-26.12345678', efakturDate: '2026-10-01', efakturLocked: false,
    });
    const prRow = rows.find((row) => row.type === 'PR');
    expect(prRow).toMatchObject({ efakturNumber: null, efakturDate: null });
    expect(prRow).not.toHaveProperty('efakturLocked');
  });

  it('locks e-Faktur editing on a cancelled supplier invoice (docstatus 2 or a cancel stamp)', () => {
    const base: VIRow = {
      id: 'vi-docstatus', org_id: 'org-1', procurement_id: 'proc-1', vi_number: 'VI-002', status: 'Paid',
      invoice_date: '2026-10-01', created_at: '2026-10-01T00:00:00Z', po_id: null,
      reference_number: null, amount: 100, efaktur_number: null, efaktur_date: null,
      erp_docstatus: 2, erp_cancelled_at: null,
    };
    const stamped: VIRow = { ...base, id: 'vi-stamped', vi_number: 'VI-003', erp_docstatus: 1, erp_cancelled_at: '2026-10-02T00:00:00Z' };
    const rows = buildLedgerRows(makeDetail({ invoices: [base, stamped] }));
    expect(rows.find((row) => row.recordId === 'vi-docstatus')?.efakturLocked).toBe(true);
    expect(rows.find((row) => row.recordId === 'vi-stamped')?.efakturLocked).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// AC-PR-LEDGER-020: same-day sort stability (CQ #4 — mixed date/timestamp keys)
// ---------------------------------------------------------------------------

describe('AC-PR-LEDGER-020: same-day records with mixed date/timestamp keys sort stably', () => {
  it('date-only and same-day timestamp records both appear; timestamp sorts before date-only (newest-first tiebreak)', () => {
    // GR has receipt_date = "2026-05-11" (date-only); Invoice has invoice_date = "2026-05-11T08:00:00Z"
    // Before the fix, the date-only "2026-05-11" would always sort BEFORE "2026-05-11T08:00:00Z"
    // in descending order, regardless of business intent, because "T" > end-of-string.
    // After the fix, both are day-equal → tiebreak by full string descending → timestamp first.
    const gr: Pick<Tables<'procurement_receipts'>, 'id' | 'org_id' | 'procurement_id' | 'gr_number' | 'status' | 'receipt_date' | 'created_at' | 'po_id' | 'reference_number'> = {
      id: 'gr-1', org_id: 'org-1', procurement_id: 'proc-1',
      gr_number: 'GR-001', status: 'Complete',
      receipt_date: '2026-05-11',
      created_at: '2026-05-11T06:00:00Z', po_id: null, reference_number: null,
    };
    const vi: Pick<Tables<'procurement_invoices'>, 'id' | 'org_id' | 'procurement_id' | 'vi_number' | 'status' | 'invoice_date' | 'created_at' | 'po_id' | 'reference_number' | 'amount'> = {
      id: 'vi-1', org_id: 'org-1', procurement_id: 'proc-1',
      vi_number: 'VI-001', status: 'Received',
      invoice_date: '2026-05-11T08:00:00Z',
      created_at: '2026-05-11T08:00:00Z', po_id: null, reference_number: null, amount: null,
    };

    const detail = makeDetail({ receipts: [gr], invoices: [vi] });
    const rows = buildLedgerRows(detail);

    // Both records on the same business day — both must appear
    expect(rows).toHaveLength(2);
    const types = rows.map((r) => r.type);
    expect(types).toContain('GR');
    expect(types).toContain('Invoice');

    // Timestamp ("...T08:00:00Z") > date-only ("2026-05-11") alphabetically
    // → in descending order (newest-first), Invoice (timestamp) should sort first
    expect(rows[0].type).toBe('Invoice');
    expect(rows[1].type).toBe('GR');
  });

  it('two different-day records still sort correctly after normalization', () => {
    const pr: Pick<Tables<'purchase_requests'>, 'id' | 'org_id' | 'procurement_id' | 'pr_number' | 'reference_number' | 'status' | 'date' | 'amount' | 'created_at'> = {
      id: 'pr-1', org_id: 'org-1', procurement_id: 'proc-1',
      pr_number: 'PR-001', reference_number: null,
      status: 'Approved', date: '2026-04-28', amount: 100000, created_at: '2026-04-28T08:00:00Z',
    };
    const pay: Pick<Tables<'payments'>, 'id' | 'org_id' | 'procurement_id' | 'pay_number' | 'reference_number' | 'status' | 'date' | 'amount' | 'invoice_id' | 'created_at'> = {
      id: 'pay-1', org_id: 'org-1', procurement_id: 'proc-1',
      pay_number: 'PAY-001', reference_number: null,
      status: 'Cleared', date: '2026-05-14T12:00:00Z', amount: 100000,
      invoice_id: null, created_at: '2026-05-14T12:00:00Z',
    };

    const detail = makeDetail({ purchase_requests: [pr], payments: [pay] });
    const rows = buildLedgerRows(detail);
    // Newest first: Payment (May 14) before PR (Apr 28)
    expect(rows[0].type).toBe('Payment');
    expect(rows[1].type).toBe('PR');
  });
});

// ---------------------------------------------------------------------------
// FR-L10N-020 (OD-CR-5): every ledger row carries the SOURCE RECORD's currency
// ---------------------------------------------------------------------------

describe('FR-L10N-020: LedgerRow.currency — each source record stamps its own currency', () => {
  it('PR / Quote / PO / Invoice / Payment rows carry their own record currency (IDR document)', () => {
    const pr: PRRow & { currency: string } = {
      id: 'pr-1', org_id: 'org-1', procurement_id: 'proc-1',
      pr_number: 'PR-001', reference_number: null,
      status: 'Approved', date: '2026-04-28', amount: 100000, created_at: '2026-04-28T08:00:00Z',
      currency: 'IDR',
    };
    const vq: QuotRow & { currency: string } = {
      id: 'vq-1', org_id: 'org-1', procurement_id: 'proc-1',
      vq_number: 'VQ-001', vendor_id: 'v-1',
      total_amount: 98000, received_date: '2026-05-04', is_selected: true, reference: null,
      currency: 'EUR',
    };
    const po: PORow & { currency: string } = {
      id: 'po-1', org_id: 'org-1', procurement_id: 'proc-1',
      po_number: 'PO-001', reference_number: null,
      status: 'Issued', date: '2026-05-06', amount: 98000, created_at: '2026-05-06T08:00:00Z',
      currency: 'EUR',
    };
    const vi: VIRow & { currency: string } = {
      id: 'vi-1', org_id: 'org-1', procurement_id: 'proc-1',
      vi_number: 'VI-001', status: 'Received',
      invoice_date: '2026-05-12', created_at: '2026-05-12T08:00:00Z', po_id: null,
      reference_number: null, amount: 98000,
      currency: 'EUR',
    };
    const pay: PayRow & { currency: string } = {
      id: 'pay-1', org_id: 'org-1', procurement_id: 'proc-1',
      pay_number: 'PAY-001', reference_number: null,
      status: 'Cleared', date: '2026-05-14', amount: 98000,
      invoice_id: null, created_at: '2026-05-14T08:00:00Z',
      currency: 'EUR',
    };
    const rows = buildLedgerRows(makeDetail({
      purchase_requests: [pr], quotations: [vq], purchase_orders: [po], invoices: [vi], payments: [pay],
    }));
    const byType = Object.fromEntries(rows.map((r) => [r.type, r]));
    // per-record honest — even when they differ from each other
    expect(byType.PR.currency).toBe('IDR');
    expect(byType.Quote.currency).toBe('EUR');
    expect(byType.PO.currency).toBe('EUR');
    expect(byType.Invoice.currency).toBe('EUR');
    expect(byType.Payment.currency).toBe('EUR');
  });

  it('GR rows take the parent procurement\'s currency — procurement_receipts carries none (not a 0187 money table)', () => {
    const gr: GRRow = {
      id: 'gr-1', org_id: 'org-1', procurement_id: 'proc-1',
      gr_number: 'GR-001', status: 'Complete',
      receipt_date: '2026-05-11', created_at: '2026-05-11T08:00:00Z', po_id: null,
      reference_number: null,
    };
    const rows = buildLedgerRows(makeDetail({ receipts: [gr], currency: 'IDR' }));
    expect(rows).toHaveLength(1);
    expect(rows[0].currency).toBe('IDR');
  });
});

describe('AC-VWH-011: a supplier invoice row carries its VAT and tax withheld (#876)', () => {
  it('AC-VWH-011 the Invoice row carries tax_amount and withheld_amount; a bill with nothing withheld shows no breakdown', () => {
    const vi = {
      id: 'vi-876', org_id: 'org-1', procurement_id: 'proc-1', vi_number: 'VI-2026-0876', status: 'Received',
      invoice_date: '2026-10-07', created_at: '2026-10-07T08:00:00Z', po_id: null, reference_number: 'INV-876',
      amount: 1110000, currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 110000, withheld_amount: 20000,
    };
    const [row] = buildLedgerRows(makeDetail({ invoices: [vi] }));
    expect(row).toMatchObject({ type: 'Invoice', amount: 1110000, taxAmount: 110000, withheldAmount: 20000, currency: 'IDR' });
    // withheld_amount is NOT NULL (0266): a bill with nothing withheld comes back as 0, never absent.
    const [plain] = buildLedgerRows(makeDetail({ invoices: [{ ...vi, amount: 111000, tax_amount: 11000, withheld_amount: 0 }] }));
    expect(plain).toMatchObject({ amount: 111000, taxAmount: 11000, withheldAmount: 0 });
    expect(withholdingFigures(plain.amount, plain.taxAmount, plain.withheldAmount, plain.taxTreatment)).toBeNull();
  });
});

describe('#1671 vendor bill void — ledger projection', () => {
  const live = {
    id: 'vi-live', org_id: 'org-1', procurement_id: 'proc-1', vi_number: 'VI-010', status: 'Received',
    invoice_date: '2026-11-01', created_at: '2026-11-01T00:00:00Z', po_id: 'po-1', reference_number: null, amount: 100,
    external_ref: null, erp_docstatus: null, erp_cancelled_at: null, voided_at: null, voided_by: null, void_reason: null,
  };

  it('AC-SCV-008 a live PMO-native bill on a subcontract purchase is voidable; ERP, cancelled or non-subcontract bills are not', () => {
    const rows = buildLedgerRows(makeDetail({
      is_subcontract: true,
      invoices: [
        live,
        { ...live, id: 'vi-erp', vi_number: 'VI-011', erp_docstatus: 1 },
        { ...live, id: 'vi-ext', vi_number: 'VI-012', external_ref: 'EXT-1' },
        { ...live, id: 'vi-cancelled', vi_number: 'VI-013', erp_cancelled_at: '2026-11-02T00:00:00Z' },
        { ...live, id: 'vi-nopo', vi_number: 'VI-014', po_id: null },
      ],
    }));
    const voidable = (id: string) => rows.find((r) => r.recordId === id)?.voidable;
    expect(voidable('vi-live')).toBe(true);
    expect(voidable('vi-erp')).toBe(false);
    expect(voidable('vi-ext')).toBe(false);
    expect(voidable('vi-cancelled')).toBe(false);
    expect(voidable('vi-nopo')).toBe(false);
    const plain = buildLedgerRows(makeDetail({ is_subcontract: false, invoices: [live] }));
    expect(plain[0].voidable).toBe(false);
  });

  it('AC-SCV-008 each bill row names the order it was captured against, so a void refreshes that order', () => {
    const rows = buildLedgerRows(makeDetail({
      is_subcontract: true,
      invoices: [live, { ...live, id: 'vi-second', vi_number: 'VI-015', po_id: 'po-2' }],
    }));
    expect(rows.find((r) => r.recordId === 'vi-live')?.poId).toBe('po-1');
    expect(rows.find((r) => r.recordId === 'vi-second')?.poId).toBe('po-2');
  });

  it('AC-SCV-008 a voided bill carries the reason, when, and who voided it, and is not voidable again', () => {
    const rows = buildLedgerRows(makeDetail({
      is_subcontract: true,
      invoices: [{
        ...live, voided_at: '2026-11-03T04:05:06Z', voided_by: 'u-2', void_reason: 'typed 12 instead of 2',
        erp_cancelled_at: '2026-11-03T04:05:06Z', voider: { full_name: 'Finance Two' },
      }],
    }));
    expect(rows[0]).toMatchObject({
      voidable: false,
      voided: { at: '2026-11-03T04:05:06Z', reason: 'typed 12 instead of 2', byName: 'Finance Two' },
    });
  });

  it('AC-SCV-008 only invoice rows carry void facts', () => {
    const pr = {
      id: 'pr-1', org_id: 'org-1', procurement_id: 'proc-1', pr_number: 'PR-1', reference_number: null,
      status: 'Approved', date: '2026-10-01', amount: 100, created_at: '2026-10-01T00:00:00Z',
    };
    const rows = buildLedgerRows(makeDetail({ is_subcontract: true, purchase_requests: [pr] }));
    expect(rows[0]).not.toHaveProperty('voidable');
    expect(rows[0]).not.toHaveProperty('voided');
  });
});

describe('the payment row names the supplier bill it was recorded against (stored link only)', () => {
  const bill = (id: string, vi: string, ref: string | null, amount: number) => ({
    id, org_id: 'org-1', procurement_id: 'proc-1', vi_number: vi, status: 'Scheduled', invoice_date: '2026-05-10', created_at: '2026-05-10T08:00:00Z', po_id: null, reference_number: ref, amount,
  }) as unknown as VIRow;
  const pay = (invoiceId: string | null, amount = 300000) => ({
    id: 'pay-1', org_id: 'org-1', procurement_id: 'proc-1', pay_number: 'PAY-001', reference_number: null, status: 'Scheduled', date: '2026-05-14', amount, invoice_id: invoiceId, created_at: '2026-05-14T08:00:00Z',
  }) as PayRow;
  const paymentOf = (detail: ProcurementDetail) => buildLedgerRows(detail).find((r) => r.type === 'Payment')!;

  it('names the chosen bill by its VI number and supplier reference, and keeps the payment\'s own number and amount', () => {
    const row = paymentOf(makeDetail({ invoices: [bill('vi-a', 'VI-1', 'INV-A', 450000), bill('vi-b', 'VI-2', 'INV-B', 450000)], payments: [pay('vi-b')] }));
    expect(row.paidBill).toEqual({ kind: 'named', label: 'VI-2 · INV-B' });
    expect(row.systemNumber).toBe('PAY-001');
    expect(row.amount).toBe(300000);
  });

  it('does not guess a link from the amount: two bills of the same amount, the stored one is named', () => {
    const row = paymentOf(makeDetail({ invoices: [bill('vi-a', 'VI-1', 'INV-A', 300000), bill('vi-b', 'VI-2', 'INV-B', 300000)], payments: [pay('vi-a', 300000)] }));
    expect(row.paidBill).toEqual({ kind: 'named', label: 'VI-1 · INV-A' });
  });

  it('a payment with no stored bill link reads as no link, not as unavailable', () => {
    const row = paymentOf(makeDetail({ invoices: [bill('vi-a', 'VI-1', 'INV-A', 450000)], payments: [pay(null)] }));
    expect(row.paidBill).toEqual({ kind: 'none' });
  });

  it('a stored link whose bill cannot be shown here reads as unavailable and never shows the raw id', () => {
    const row = paymentOf(makeDetail({ invoices: [bill('vi-a', 'VI-1', 'INV-A', 450000)], payments: [pay('vi-from-another-purchase')] }));
    expect(row.paidBill).toEqual({ kind: 'unavailable' });
    expect(JSON.stringify(row.paidBill)).not.toContain('vi-from-another-purchase');
  });
});
