/**
 * ProcurementLedger component tests (AC-PR-LEDGER-010..018)
 *
 * Tests render behavior: filter chips, DataTable reuse, capture row gating,
 * empty/filtered-empty states. Uses RTL + the real DataTable (not mocked).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import { BahasaProvider } from '@/test/bahasa';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import enCommon from '@/public/locales/en/common.json';
import idCommon from '@/public/locales/id/common.json';
import enProcurement from '@/public/locales/en/procurement.json';
import idProcurement from '@/public/locales/id/procurement.json';
import { setPricesHidden } from '@/src/lib/priceReadPath';

// ---------------------------------------------------------------------------
// Stubs — vi.hoisted keeps mock factories before the import block
// ---------------------------------------------------------------------------

const authState = vi.hoisted(() => ({
  currentUser: { id: 'user-pm', org_id: 'org1', role: 'Project Manager' } as {
    id: string;
    org_id: string;
    role: string;
  } | null,
}));

const roleState = vi.hoisted(() => ({
  realRole: 'Project Manager' as string | null,
  effectiveRole: 'Project Manager' as string | null,
  canImpersonate: false,
  viewAs: vi.fn(),
}));

const mutState = vi.hoisted(() => ({
  createPurchaseRequest: { mutateAsync: vi.fn(), isPending: false },
  createRfq: { mutateAsync: vi.fn(), isPending: false },
  createPurchaseOrder: { mutateAsync: vi.fn(), isPending: false },
  createPayment: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: authState.currentUser }),
}));

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => roleState,
}));

vi.mock('@/src/hooks/useProcurementRecords', () => ({
  useProcurementRecordMutations: () => mutState,
}));

const poSettingsMock = vi.hoisted(() => ({
  data: { enabled: false, signatureBlocks: [], authorisedCollectors: [] },
}));

vi.mock('@/src/hooks/usePurchaseOrderSettings', () => ({
  usePurchaseOrderSettings: () => poSettingsMock,
}));

vi.mock('@/src/components/blocks/Toast', async (orig) => {
  const actual = await orig<typeof import('@/src/components/blocks/Toast')>();
  return { ...actual, useToast: () => ({ toast: vi.fn() }) };
});

// Stub useProcurementFiles — AttachButton in LedgerFileCell calls this hook.
// Returns a minimal shape; upload.mutate is no-op in tests.
vi.mock('@/src/hooks/useProcurementFiles', () => ({
  useProcurementFiles: vi.fn(() => ({
    list: { data: [], isPending: false, isError: false },
    upload: { mutate: vi.fn(), isPending: false },
    archive: { mutate: vi.fn(), isPending: false },
    download: vi.fn(async () => 'https://signed/url'),
    progress: null,
    uploadError: null,
    cancelUpload: vi.fn(),
    clearUploadError: vi.fn(),
  })),
}));

// Stub procurementFiles DAL — getSignedDownloadUrl used lazily by SingleFileButton.
// listProcurementFiles is no longer called on mount (that is the whole fix).
vi.mock('@/src/lib/db/procurementFiles', () => ({
  listProcurementFiles: vi.fn(async () => []),
  getSignedDownloadUrl: vi.fn(async (path: string) => `https://cdn.example.com/${path}`),
}));

// The ledger consumes useVendorWithholdingCoverage directly; the tests steer the query object
// here instead of injecting coverage props.
const coverageQuery = vi.hoisted(() => ({
  fn: vi.fn(),
  current: { data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn(async () => {}) },
}));
vi.mock('@/src/hooks/useVendorWithholdingSlips', async (orig) => {
  const actual = await orig<typeof import('@/src/hooks/useVendorWithholdingSlips')>();
  return { ...actual, useVendorWithholdingCoverage: coverageQuery.fn };
});

import { ProcurementLedger } from './ProcurementLedger';
import * as procurementFilesModule from '@/src/lib/db/procurementFiles';
import type { LedgerRow } from '../../src/lib/db/procurementLedger';
import type { ProcurementDetail } from '../../src/lib/db/procurementLifecycle';
import { formatCurrency } from '@/src/lib/format';

function makeDetail(overrides: Partial<ProcurementDetail> = {}): ProcurementDetail {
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

const SAMPLE_ROWS: LedgerRow[] = [
  {
    id: 'pay-1',
    date: '2026-05-14',
    type: 'Payment',
    systemNumber: 'PAY-2026-0033',
    externalRef: 'TT-9930021',
    amount: 478500,
    status: 'Cleared',
    statusVariant: 'won',
    fileHref: null,
    fileTitle: null,
    fileCount: 0,
    financial: true,
    recordId: 'pay-1',
    currency: 'USD',
    taxTreatment: null,
  },
  {
    id: 'vi-1',
    date: '2026-05-12',
    type: 'Invoice',
    systemNumber: 'VI-2026-0054',
    externalRef: 'INV-SF-2291',
    amount: 478500,
    status: 'Received',
    statusVariant: 'progress',
    fileHref: null,
    fileTitle: null,
    fileCount: 0,
    financial: true,
    recordId: 'vi-1',
    // OD-TAX-1 §2: 0196 makes this NOT NULL, so an Invoice fixture with a null basis would be a row
    // the database cannot produce — and the label under test would never render in this suite.
    currency: 'USD',
    taxTreatment: 'inclusive',
  },
  {
    id: 'gr-1',
    date: '2026-05-11',
    type: 'GR',
    systemNumber: 'GR-2026-0061',
    externalRef: 'DN-44120',
    amount: null,
    status: 'Complete',
    statusVariant: 'won',
    fileHref: 'org-1/proc-1/receipt/f1/gr.pdf',
    fileTitle: 'GR Document',
    fileCount: 1,
    financial: false,
    recordId: 'gr-1',
    currency: 'USD',
    taxTreatment: null,
  },
  {
    id: 'rfq-1',
    date: '2026-04-30',
    type: 'RFQ',
    systemNumber: 'RFQ-2026-0091',
    externalRef: null,
    amount: null,
    status: 'Closed',
    statusVariant: 'neutral',
    fileHref: null,
    fileTitle: null,
    fileCount: 0,
    financial: false,
    recordId: 'rfq-1',
    currency: 'USD',
    taxTreatment: null,
  },
];

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        {ui}
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function setCoverage(next: Partial<typeof coverageQuery.current>) {
  coverageQuery.current = { ...coverageQuery.current, ...next };
  coverageQuery.fn.mockImplementation(() => coverageQuery.current);
  return coverageQuery.current;
}

beforeEach(() => {
  setCoverage({ data: [], isLoading: false, isError: false });
  coverageQuery.current.refetch = vi.fn(async () => {});
});

const BASE_PROPS = {
  detail: makeDetail(),
  rows: SAMPLE_ROWS,
  procurementId: 'proc-1',
  uploadedById: 'user-pm' as string | null,
  canWrite: true,
  invoices: [] as Parameters<typeof ProcurementLedger>[0]['invoices'],
};

it('hides and restores the amount when price visibility changes while the ledger stays mounted', () => {
  act(() => setPricesHidden(false));
  const view = wrap(<ProcurementLedger {...BASE_PROPS} rows={[SAMPLE_ROWS[0]]} />);
  const table = screen.getByRole('table');
  const amountColumnIndex = Array.from(table.querySelectorAll('thead th')).findIndex((header) => header.getAttribute('data-col-key') === 'amount');
  const row = within(table).getByRole('row', { name: /PAY-2026-0033/ });
  const visibleAmount = row.children[amountColumnIndex]?.textContent;
  expect(amountColumnIndex).toBeGreaterThanOrEqual(0);
  expect(visibleAmount).toMatch(/478,500/);

  try {
    act(() => setPricesHidden(true));
    expect(within(table).queryByRole('columnheader', { name: /^Amount$/ })).not.toBeInTheDocument();
    expect(within(table).getByRole('row', { name: /PAY-2026-0033/ })).not.toHaveTextContent(/478,500/);
    act(() => setPricesHidden(false));
    expect(within(table).getByRole('columnheader', { name: /^Amount$/ })).toBeInTheDocument();
    expect(row.children[amountColumnIndex]?.textContent).toBe(visibleAmount);
  } finally {
    view.unmount();
    act(() => setPricesHidden(false));
  }
});

it('omits the wholly withheld amount column and keeps the document row', () => {
  act(() => setPricesHidden(true));
  try {
    wrap(<ProcurementLedger {...BASE_PROPS} rows={[SAMPLE_ROWS[0]]} />);
    const table = screen.getByRole('table');
    const row = within(table).getByRole('row', { name: /PAY-2026-0033/ });

    expect(within(table).queryByRole('columnheader', { name: /^Amount$/ })).not.toBeInTheDocument();
    expect(row).not.toHaveTextContent(/478,500/);
    expect(within(row).getByText('Cleared')).toBeInTheDocument();
    expect(screen.queryByText('Prices are hidden from requesters.')).not.toBeInTheDocument();
  } finally { act(() => setPricesHidden(false)); }
});

describe('PR-1 Bahasa rendered-copy contract', () => {
  it('renders translated filters, headers, record types, and capture action', () => {
    render(<BahasaProvider><MemoryRouter><QueryClientProvider client={new QueryClient()}><ProcurementLedger {...BASE_PROPS} detail={makeDetail({ status: 'Draft' })} rows={SAMPLE_ROWS} /></QueryClientProvider></MemoryRouter></BahasaProvider>);
    expect(screen.getByRole('group', { name: 'Filter catatan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Semua' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keuangan' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Tanggal' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Jenis' })).toBeInTheDocument();
    expect(screen.getAllByText('Pembayaran').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Catat Permintaan Pembelian/i })).toBeInTheDocument();
  });
});

describe('JOB-PU22 the receipt row shows its value', () => {
  const grRow = (over: Partial<LedgerRow>): LedgerRow => ({
    id: 'GR-gr-1', date: '2026-05-14', type: 'GR', systemNumber: 'GR-0001', externalRef: null, amount: null, status: 'Complete', statusVariant: 'won',
    fileHref: null, fileTitle: null, fileCount: 0, financial: false, recordId: 'gr-1', currency: 'IDR', ...over,
  } as LedgerRow);
  const renderRow = (row: LedgerRow) => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ProcurementLedger {...BASE_PROPS} detail={makeDetail({ status: 'Received' })} rows={[row]} /></QueryClientProvider></MemoryRouter>);

  it('a receipt with a value read from the order lines shows it and says where it came from', () => {
    renderRow(grRow({ valueFromLines: 45000000 }));
    expect(screen.getAllByTestId('receipt-value')[0]).toHaveTextContent(/45[.,]000[.,]000/);
    expect(screen.getAllByText('From the order lines').length).toBeGreaterThan(0);
  });
  it('a receipt whose value cannot be read says so, instead of a dash', () => {
    renderRow(grRow({ valueUnknown: true }));
    expect(screen.getAllByTestId('receipt-value-unknown')[0]).toHaveTextContent('Value not recorded for this receipt');
  });
});

describe('AC-PR-LEDGER-010: ProcurementLedger renders DataTable', () => {
  it('#961 open-case-scroll focuses the targeted vendor-bill row after route landing', async () => {
    const scrollIntoView = vi.fn();
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const targetedLedger = () => <MemoryRouter><QueryClientProvider client={client}><ProcurementLedger {...BASE_PROPS} targetInvoiceId="vi-1" /></QueryClientProvider></MemoryRouter>;
    const view = render(targetedLedger());
    try {
      const row = document.getElementById('invoice-vi-1');
      expect(row).toBeInTheDocument();
      await waitFor(() => expect(row).toHaveFocus());
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
      view.rerender(targetedLedger());
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    } finally {
      view.unmount();
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: originalScrollIntoView });
    }
  });

  it('focuses an invoice that mounts in a later phone-card batch', async () => {
    const frames = new Map<number, FrameRequestCallback>();
    let next = 0;
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn() })));
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { const id = ++next; frames.set(id, callback); return id; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    const scroll = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
    const laterInvoice = [...SAMPLE_ROWS.filter((row) => row.type !== 'Invoice'), SAMPLE_ROWS[1]];
    const view = wrap(<ProcurementLedger {...BASE_PROPS} rows={laterInvoice} targetInvoiceId="vi-1" />);
    try {
      expect(document.getElementById('invoice-vi-1')).toBeNull();
      for (let i = 0; frames.size && i < 30; i++) { const [id, callback] = [...frames.entries()][0]; frames.delete(id); act(() => callback(0)); }
      const row = document.getElementById('invoice-vi-1');
      expect(row).toBeInTheDocument();
      await waitFor(() => expect(row).toHaveFocus());
      expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    } finally {
      view.unmount(); vi.unstubAllGlobals();
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: original });
    }
  });

  it('AC-UXS-004 offers the existing vendor edit recovery instead of opening a slip form without a vendor', () => {
    const onSetVendor = vi.fn();
    setCoverage({ data: [{ invoice_id: 'vi-1', coverage_state: 'not-recorded', active_slip_id: null } as never] });
    wrap(<ProcurementLedger {...BASE_PROPS} detail={makeDetail({ status: 'Draft', vendor_id: null })} rows={[SAMPLE_ROWS[1]]} invoices={[{ id: 'vi-1', amount: 100, currency: 'USD' } as never]} canWriteWithholdingSlip vendorMissing onSetVendor={onSetVendor} />);
    expect(screen.getByText('Set a supplier on this procurement case before recording this slip.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record bukti potong' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set supplier' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Set supplier' }));
    expect(onSetVendor).toHaveBeenCalledTimes(1);
  });

  it('renders a table or card list with all rows', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} />);
    // All system numbers appear
    expect(screen.getByText('PAY-2026-0033')).toBeInTheDocument();
    expect(screen.getByText('VI-2026-0054')).toBeInTheDocument();
    expect(screen.getByText('GR-2026-0061')).toBeInTheDocument();
    expect(screen.getByText('RFQ-2026-0091')).toBeInTheDocument();
  });

  it('shows both system # and external ref (dual-ID)', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} />);
    expect(screen.getByText('TT-9930021')).toBeInTheDocument();
    expect(screen.getByText('INV-SF-2291')).toBeInTheDocument();
    expect(screen.getByText('DN-44120')).toBeInTheDocument();
  });
});

describe('AC-PR-LEDGER-011: filter chips', () => {
  beforeEach(() => {
    roleState.realRole = 'Project Manager';
    authState.currentUser = { id: 'user-pm', org_id: 'org1', role: 'Project Manager' };
  });

  it('All chip is active by default and shows all rows', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} />);
    const allChip = screen.getByRole('button', { name: /^All/i });
    expect(allChip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('PAY-2026-0033')).toBeInTheDocument();
    expect(screen.getByText('GR-2026-0061')).toBeInTheDocument();
  });

  it('Financial chip filters to financial rows only', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} />);
    const financialChip = screen.getByRole('button', { name: /Financial/i });
    fireEvent.click(financialChip);

    // Financial rows: Payment and Invoice
    expect(screen.getByText('PAY-2026-0033')).toBeInTheDocument();
    expect(screen.getByText('VI-2026-0054')).toBeInTheDocument();
    // Non-financial: GR and RFQ should not appear
    expect(screen.queryByText('GR-2026-0061')).toBeNull();
    expect(screen.queryByText('RFQ-2026-0091')).toBeNull();
  });

  it('Has file chip filters to rows with fileHref only', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} />);
    const hasFileChip = screen.getByRole('button', { name: /Has file/i });
    fireEvent.click(hasFileChip);

    // Only GR has a fileHref
    expect(screen.getByText('GR-2026-0061')).toBeInTheDocument();
    expect(screen.queryByText('PAY-2026-0033')).toBeNull();
    expect(screen.queryByText('VI-2026-0054')).toBeNull();
  });

  it('filter chips are keyboard-operable with aria-pressed', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} />);
    const chips = screen.getAllByRole('button', { name: /All|Financial|Has file/i });
    expect(chips.length).toBeGreaterThanOrEqual(3);
    chips.forEach((chip) => {
      expect(chip).toHaveAttribute('aria-pressed');
    });
  });
});

describe('AC-PR-LEDGER-012: empty state', () => {
  // D2 review (Important 5): the empty state says what to do for THIS status, not a generic "capture below".
  it.each([
    ['Draft', false, 'Record the first document below.'],
    ['Requested', true, 'Approve to start recording documents.'],
    ['Requested', false, 'Waiting for approval.'],
    ['Paid', false, 'Nothing was recorded for this purchase.'],
  ] as const)('shows the %s empty state for an approver=%s viewer', (status, canApprove, sub) => {
    wrap(<ProcurementLedger {...BASE_PROPS} detail={makeDetail({ status })} rows={[]} canApprove={canApprove} />);
    expect(screen.getByText('No documents yet')).toBeInTheDocument();
    expect(screen.getByText(sub)).toBeInTheDocument();
  });

  it('keeps the generic empty state for a status with no special wording', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} detail={makeDetail({ status: 'Ordered' })} rows={[]} />);
    expect(screen.getByText(/No records captured yet/i)).toBeInTheDocument();
  });

  it('shows filtered-empty state when filter yields no rows', () => {
    // Only RFQ row — not financial, no file
    const rfqOnly: LedgerRow[] = [SAMPLE_ROWS[3]];
    wrap(<ProcurementLedger {...BASE_PROPS} rows={rfqOnly} />);

    const financialChip = screen.getByRole('button', { name: /Financial/i });
    fireEvent.click(financialChip);

    expect(screen.getByText(/No Financial records/i)).toBeInTheDocument();
  });
});

describe('AC-PR-LEDGER-013: capture row gating', () => {
  it('capture row is rendered when canWrite=true', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} canWrite detail={makeDetail({ status: 'Draft' })} rows={[]} />);
    // The capture row / "+ Add record" affordance should appear
    expect(screen.getByTestId('ledger-capture-row')).toBeInTheDocument();
  });

  it('capture row is omitted when canWrite=false', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} canWrite={false} detail={makeDetail({ status: 'Draft' })} />);
    expect(screen.queryByTestId('ledger-capture-row')).toBeNull();
  });

  it('capture row is omitted when detail status is terminal (Paid)', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} canWrite detail={makeDetail({ status: 'Paid' })} />);
    expect(screen.queryByTestId('ledger-capture-row')).toBeNull();
  });
});

describe('AC-PR-LEDGER-014: ledger testid present', () => {
  it('wraps the ledger in a data-testid for targeting', () => {
    const { container } = wrap(<ProcurementLedger {...BASE_PROPS} />);
    expect(container.querySelector('[data-testid="procurement-ledger"]')).toBeInTheDocument();
  });
});

describe('AC-PR-LEDGER-018: file column — prop-driven, no fetch on mount', () => {
  it('AC-PR-LEDGER-018a: renders file title button for a row with fileTitle/fileHref set (no listProcurementFiles on mount)', () => {
    // listProcurementFiles should NOT be called — file presence comes from the bundle.
    const listProcurementFiles = vi.mocked(procurementFilesModule.listProcurementFiles);
    listProcurementFiles.mockClear();

    const rowWithFile: LedgerRow = {
      id: 'gr-1',
      date: '2026-05-11',
      type: 'GR',
      systemNumber: 'GR-2026-0061',
      externalRef: 'DN-44120',
      amount: null,
      status: 'Complete',
      statusVariant: 'won',
      fileHref: 'org-1/proc-1/receipt/f1/receipt.pdf',
      fileTitle: 'Delivery Note',
      fileCount: 1,
      financial: false,
      recordId: 'gr-1',
    currency: 'USD',
    taxTreatment: null,
    };

    wrap(<ProcurementLedger {...BASE_PROPS} rows={[rowWithFile]} />);

    // The file title text must appear in a button (lazy — no href/link until click).
    // getByRole('button') can't use text content when aria-label overrides; use getByText.
    const titleEl = screen.getByText('Delivery Note');
    expect(titleEl.closest('button')).toBeInTheDocument();
    // NO per-row list fetch on mount
    expect(listProcurementFiles).not.toHaveBeenCalled();
  });

  it('AC-PR-LEDGER-018b: renders upload affordance for canWrite=true rows with no file', () => {
    const rowNoFile: LedgerRow = {
      id: 'po-1',
      date: '2026-05-06',
      type: 'PO',
      systemNumber: 'PO-2026-0001',
      externalRef: null,
      amount: 50000,
      status: 'Issued',
      statusVariant: 'progress',
      fileHref: null,
      fileTitle: null,
      fileCount: 0,
      financial: true,
      recordId: 'po-1',
    currency: 'USD',
    taxTreatment: null,
    };

    wrap(<ProcurementLedger {...BASE_PROPS} canWrite rows={[rowNoFile]} />);
    // The "Attach" upload affordance should be present for a writer
    expect(screen.getByRole('button', { name: /attach/i })).toBeInTheDocument();
  });

  it('AC-PR-LEDGER-018c: no upload affordance for canWrite=false', () => {
    const rowNoFile: LedgerRow = {
      id: 'po-1',
      date: '2026-05-06',
      type: 'PO',
      systemNumber: 'PO-2026-0001',
      externalRef: null,
      amount: 50000,
      status: 'Issued',
      statusVariant: 'progress',
      fileHref: null,
      fileTitle: null,
      fileCount: 0,
      financial: true,
      recordId: 'po-1',
    currency: 'USD',
    taxTreatment: null,
    };

    wrap(<ProcurementLedger {...BASE_PROPS} canWrite={false} rows={[rowNoFile]} />);
    expect(screen.queryByRole('button', { name: /attach/i })).toBeNull();
    // reads "—" for no-file non-writer (may be multiple dashes for empty cols; at least one present)
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });

  it('AC-PR-LEDGER-018d: shows "N files" count button when fileCount > 1', () => {
    const rowMultiFile: LedgerRow = {
      id: 'vq-1',
      date: '2026-05-04',
      type: 'Quote',
      systemNumber: 'VQ-2026-0001',
      externalRef: null,
      amount: 478500,
      status: 'Selected',
      statusVariant: 'won',
      fileHref: 'org-1/proc-1/quotation/f1/q1.pdf',
      fileTitle: 'Main Quote',
      fileCount: 3,
      financial: true,
      recordId: 'vq-1',
    currency: 'USD',
    taxTreatment: null,
    };

    wrap(<ProcurementLedger {...BASE_PROPS} rows={[rowMultiFile]} />);
    expect(screen.getByRole('button', { name: /3 files/i })).toBeInTheDocument();
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// #548 / OD-TAX-1 §2 — the supplier invoice's total states its basis; nothing else claims one
// ─────────────────────────────────────────────────────────────────────────────────────────────
describe('#548 (OD-TAX-1): the ledger Amount column carries the row’s tax basis', () => {
  it('#548: the Invoice row reads "incl. tax" — 0196 makes the marker NOT NULL, so it always exists', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} />);
    const labels = screen.getAllByTestId('tax-basis');
    expect(labels).toHaveLength(1);
    expect(labels[0]).toHaveTextContent('incl. tax');
  });

  it('#548: an EXCLUSIVE invoice reads "excl. tax" — derived from the row, not a fixed string', () => {
    const rows = SAMPLE_ROWS.map((r) =>
      r.type === 'Invoice' ? { ...r, taxTreatment: 'exclusive' } : r,
    );
    wrap(<ProcurementLedger {...BASE_PROPS} rows={rows} />);
    expect(screen.getByTestId('tax-basis')).toHaveTextContent('excl. tax');
  });

  it('#548: a PAYMENT amount carries NO basis — `payments` has no treatment column to state one from', () => {
    // The honest reading of a null: this record states no basis, NOT "assume the org default".
    // Labelling it with the invoice's basis would put a claim on a figure nobody qualified.
    wrap(<ProcurementLedger {...BASE_PROPS} />);
    // Both the Payment and the Invoice render 478,500 — only ONE of them wears a basis, and the
    // one that does is the invoice (asserted above). Four rows, one label.
    expect(screen.getAllByText(/478,500/).length).toBeGreaterThan(1);
    expect(screen.getAllByTestId('tax-basis')).toHaveLength(1);
  });
});

describe('AC-EXT-002 (#769): the ledger shows each record\'s Group ref', () => {
  it('renders a "Group ref" column carrying the PR / PO / vendor-invoice external reference', () => {
    const rows = SAMPLE_ROWS.map((r) =>
      r.type === 'Invoice' ? { ...r, groupRef: 'PRO-0026100002' } : r,
    );
    wrap(<ProcurementLedger {...BASE_PROPS} rows={rows} />);
    expect(screen.getAllByText('Group ref').length).toBeGreaterThan(0);
    expect(screen.getAllByText('PRO-0026100002').length).toBeGreaterThan(0);
    // the record's own reference_number stays in its own column
    expect(screen.getAllByText('INV-SF-2291').length).toBeGreaterThan(0);
  });

  it('a record with no external reference never shows another record\'s value', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} />);
    expect(screen.queryByText('PRO-0026100002')).toBeNull();
  });
});

describe('AC-VWH-012: a supplier invoice with tax withheld shows VAT, tax withheld and net payable (#876)', () => {
  const withholdingRow: LedgerRow = {
    ...SAMPLE_ROWS[1], id: 'vi-876', systemNumber: 'VI-2026-0876', recordId: 'vi-876',
    amount: 1110000, currency: 'IDR', taxAmount: 110000, withheldAmount: 20000,
  };

  it('AC-VWH-012 the three figures are shown, each labelled, in the bill currency', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} rows={[withholdingRow]} />);
    const breakdown = screen.getAllByTestId('vi-withholding-breakdown')[0];
    expect(within(breakdown).getByText('VAT')).toBeInTheDocument();
    expect(within(breakdown).getByTestId('vi-withholding-vat').textContent).toBe(formatCurrency(110000, 'IDR'));
    expect(within(breakdown).getByText('Tax withheld (PPh)')).toBeInTheDocument();
    expect(within(breakdown).getByTestId('vi-withholding-withheld').textContent).toBe(formatCurrency(20000, 'IDR'));
    expect(within(breakdown).getByText('Net payable')).toBeInTheDocument();
    expect(within(breakdown).getByTestId('vi-withholding-net').textContent).toBe(formatCurrency(1090000, 'IDR'));
  });

  it('AC-VWH-012 a supplier invoice with nothing withheld renders no breakdown (unchanged)', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} rows={[{ ...SAMPLE_ROWS[1], taxAmount: 0, withheldAmount: 0 }]} />);
    expect(screen.queryByTestId('vi-withholding-breakdown')).toBeNull();
  });
});

describe('AC-VWH-026: a standalone tax-exclusive bill shows net payable = amount + VAT − withheld (#876 slice 2)', () => {
  it('AC-VWH-026 the breakdown adds the VAT back for a tax-exclusive amount', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} rows={[{
      ...SAMPLE_ROWS[1], id: 'vi-s2', recordId: 'vi-s2', amount: 1000000, currency: 'IDR',
      taxTreatment: 'exclusive', taxAmount: 110000, withheldAmount: 20000,
    }]} />);
    expect(screen.getAllByTestId('vi-withholding-net')[0].textContent).toBe(formatCurrency(1090000, 'IDR'));
  });
});

describe('AC-SEC-234: a role that reads no bills or payments is told so, never shown "no bill"', () => {
  const NON_MONEY_ROWS = SAMPLE_ROWS.filter((row) => row.type !== 'Invoice' && row.type !== 'Payment');
  const NOTE = 'Supplier invoices and payments are not shown for your role.';

  beforeEach(() => {
    roleState.realRole = 'Engineer';
    authState.currentUser = { id: 'user-eng', org_id: 'org1', role: 'Engineer' };
  });

  it.each(['Vendor Invoiced', 'Paid'] as const)('AC-SEC-234 an Engineer on their own request at %s sees that bills and payments are not shown', (status) => {
    wrap(<ProcurementLedger {...BASE_PROPS} canWrite={false} detail={makeDetail({ status })} rows={NON_MONEY_ROWS} />);
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it('AC-SEC-234 no note before a bill can exist (Ordered)', () => {
    wrap(<ProcurementLedger {...BASE_PROPS} canWrite={false} detail={makeDetail({ status: 'Ordered' })} rows={NON_MONEY_ROWS} />);
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it.each(['Admin', 'Executive', 'Project Manager', 'Finance'])('AC-SEC-234 %s sees no note — they read the bills', (role) => {
    roleState.realRole = role;
    wrap(<ProcurementLedger {...BASE_PROPS} detail={makeDetail({ status: 'Vendor Invoiced' })} />);
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it('AC-SEC-234 the note is translated', async () => {
    const i18n = createInstance();
    await i18n.init({
      lng: 'id', fallbackLng: 'en', defaultNS: 'common', fallbackNS: 'common',
      resources: { en: { common: enCommon, procurement: enProcurement }, id: { common: idCommon, procurement: idProcurement } },
      interpolation: { escapeValue: false }, initImmediate: false, react: { useSuspense: false },
    });
    render(<I18nextProvider i18n={i18n}><MemoryRouter><QueryClientProvider client={new QueryClient()}><ProcurementLedger {...BASE_PROPS} canWrite={false} detail={makeDetail({ status: 'Paid' })} rows={NON_MONEY_ROWS} /></QueryClientProvider></MemoryRouter></I18nextProvider>);
    expect(screen.getByText('Invoice supplier dan pembayaran tidak ditampilkan untuk peran Anda.')).toBeInTheDocument();
  });
});

describe('the ledger derives withholding coverage from the hook itself', () => {
  const invoiceProps = { invoices: [{ id: 'vi-1', amount: 100, currency: 'USD' } as never] };

  it('shows the coverage state from the query with no coverage props at all', () => {
    setCoverage({ data: [{ invoice_id: 'vi-1', coverage_state: 'not-recorded', active_slip_id: null } as never] });
    wrap(<ProcurementLedger {...BASE_PROPS} {...invoiceProps} rows={[SAMPLE_ROWS[1]]} />);
    expect(coverageQuery.fn).toHaveBeenCalledWith(['vi-1']);
    expect(screen.getByText('Not recorded')).toBeInTheDocument();
  });

  it('shows the loading state while the coverage query runs', () => {
    setCoverage({ isLoading: true });
    wrap(<ProcurementLedger {...BASE_PROPS} {...invoiceProps} rows={[SAMPLE_ROWS[1]]} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading bukti potong…');
  });

  it('offers an actual retry when the coverage query fails', async () => {
    const refetch = vi.fn(async () => {});
    setCoverage({ isError: true, refetch });
    wrap(<ProcurementLedger {...BASE_PROPS} {...invoiceProps} rows={[SAMPLE_ROWS[1]]} />);
    expect(screen.getByText('Bukti potong unavailable')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(1));
  });

  it('records a bukti potong for the invoiced row when permitted', async () => {
    const onRecordWithholdingSlip = vi.fn();
    setCoverage({ data: [{ invoice_id: 'vi-1', coverage_state: 'not-recorded', active_slip_id: null } as never] });
    wrap(<ProcurementLedger {...BASE_PROPS} {...invoiceProps} rows={[SAMPLE_ROWS[1]]} canWriteWithholdingSlip onRecordWithholdingSlip={onRecordWithholdingSlip} />);
    fireEvent.click(screen.getByRole('button', { name: 'Record bukti potong' }));
    await waitFor(() => expect(onRecordWithholdingSlip).toHaveBeenCalledWith(expect.objectContaining({ id: 'vi-1' })));
  });
});

describe('AC-POP-001 / AC-POP-002: purchase order print action in ledger', () => {
  const PO_ROW: LedgerRow = {
    id: 'po-1',
    date: '2026-05-01',
    type: 'PO',
    systemNumber: 'PO-2026-0010',
    externalRef: 'PO-EXT-01',
    amount: 500000,
    status: 'Issued',
    statusVariant: 'progress',
    fileHref: null,
    fileTitle: null,
    fileCount: 0,
    financial: true,
    recordId: 'po-rec-1',
    currency: 'IDR',
    taxTreatment: null,
  };

  it('AC-POP-002: when print setting is disabled, PO row has no print action in row menu', () => {
    poSettingsMock.data = { enabled: false, signatureBlocks: [], authorisedCollectors: [] };
    wrap(<ProcurementLedger {...BASE_PROPS} rows={[PO_ROW]} />);
    expect(screen.queryByRole('button', { name: /row actions/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/print purchase order/i)).not.toBeInTheDocument();
  });

  it('AC-POP-001: when print setting is enabled, PO row provides print purchase order action', async () => {
    poSettingsMock.data = { enabled: true, signatureBlocks: [], authorisedCollectors: [] };
    wrap(<ProcurementLedger {...BASE_PROPS} rows={[PO_ROW]} />);
    const trigger = screen.getByRole('button', { name: /row actions/i });
    expect(trigger).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(await screen.findByRole('menuitem', { name: /print purchase order/i })).toBeInTheDocument();
  });
});

describe('#2078 the ledger filter lives in the address', () => {
  const Search = () => <div data-testid="address">{useLocation().search}</div>;
  const at = (entry: string) => render(<MemoryRouter initialEntries={[entry]}><Search /><QueryClientProvider client={new QueryClient()}><ProcurementLedger {...BASE_PROPS} /></QueryClientProvider></MemoryRouter>);

  it('a link reopens the filter, All leaves the address, and an unknown value shows all', () => {
    const { unmount } = at('/?tab=records&records=has-file');
    expect(screen.getByText('GR-2026-0061')).toBeInTheDocument();
    expect(screen.queryByText('PAY-2026-0033')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByTestId('address')).toHaveTextContent(/^\?tab=records$/);
    fireEvent.click(screen.getByRole('button', { name: 'Financial' }));
    expect(screen.getByTestId('address')).toHaveTextContent('?tab=records&records=financial');
    unmount();
    at('/?records=nonsense');
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  });
});
