import { IDLE_PENDING_PUSH } from '@/src/lib/adapterSeam/pendingPush';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IncomingPaymentRow, SalesInvoiceRow } from '@/src/lib/db/revenue';
import { BahasaProvider } from '@/test/bahasa';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { receiptColumns } from '@/pages/incoming-payments/receiptColumns';
import { ReceiptRecord } from '@/pages/incoming-payments/ReceiptRecord';
import { OdooReceiptStatus } from '@/pages/incoming-payments/OdooReceiptStatus';
import { IncomingPaymentFormModal } from '@/pages/incoming-payments/IncomingPaymentFormModal';
import { SalesInvoiceFormModal } from '@/pages/sales-invoices/SalesInvoiceFormModal';
import { SalesInvoiceApprovalPreview } from '@/pages/approvals/SalesInvoiceApprovalRow';
import { buildInvoiceRowMenu } from '@/pages/sales-invoices/salesInvoiceRowMenu';
import { AgeingStrip } from '@/src/components/finance/AgeingStrip';

const h = vi.hoisted(() => ({
  // One array for every render, as the real hook's query data is: a fresh one reloads the customer picker mid-click.
  customerOptions: [{ value: 'cust-1', label: 'PT Pertamina Hulu Rokan (PHR)', sub: 'Client' }],
  invoices: [] as SalesInvoiceRow[],
  payments: [] as IncomingPaymentRow[],
  role: 'Finance' as 'Finance' | 'Project Manager',
}));

vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => ({ data: h.invoices, isPending: false, fetchStatus: 'idle', isError: false, refetch: vi.fn() }),
  useIncomingPayments: () => ({ data: h.payments, isPending: false, isError: false, refetch: vi.fn() }),
  useAssignInvoiceProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSalesInvoiceEvidence: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
  useRevenueMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    submitInvoice: { mutateAsync: vi.fn(), isPending: false },
    cancelInvoice: { mutateAsync: vi.fn(), isPending: false },
    setReceivedDate: { mutateAsync: vi.fn(), isPending: false },
    setEfaktur: { mutateAsync: vi.fn(), isPending: false },
    createPayment: { mutateAsync: vi.fn(), isPending: false },
    cancelPayment: { mutateAsync: vi.fn(), isPending: false },
    applyReceipt: { mutateAsync: vi.fn(), isPending: false },
    unapplyAllocation: { mutateAsync: vi.fn(), isPending: false },
    pendingPush: IDLE_PENDING_PUSH,
  }),
}));
vi.mock('@/src/hooks/useReceivablesPagePosition', () => ({
  useReceivablesPagePosition: () => ({
    position: {
      receivablesCount: 0,
      receivablesUnknownCount: 0,
      overdue: [],
      overdueTotals: {},
      overdueUnknownCount: 0,
      drafts: { canApprove: [], awaitingOther: [], all: [] },
      toSend: [],
      unappliedPayments: [],
      unappliedTotals: {},
      payables: [],
      payablesTotals: {},
      receivablesAgeing: {},
      receivablesNoDueDateCounts: {},
      receivablesRetentionHeld: {},
      payablesAgeing: {},
    },
    today: '2026-10-20',
    invoices: h.invoices,
    payments: h.payments,
    invoiceCount: h.invoices.length,
    paymentCount: h.payments.length,
    receivablesPending: false,
    receivablesError: false,
    cashPending: false,
    cashError: false,
    retryReceivables: vi.fn(),
    retryCash: vi.fn(),
  }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-fin', org_id: 'org-1' }, role: h.role }),
}));
vi.mock('@/src/auth/impersonation', async (orig) => {
  const actual = await orig<typeof import('@/src/auth/impersonation')>();
  return { ...actual, useEffectiveRole: () => ({ effectiveRole: h.role, realRole: h.role }) };
});
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => 'native' }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrency: () => 'IDR',
  useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }),
}));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ({ data: [], isError: false }) }));
vi.mock('@/src/hooks/useOdooPurchase', async (orig) => ({ ...(await orig<Record<string, unknown>>()), useOdooUnreachable: () => ({ unreachable: false, lastOkAt: null }) }));
vi.mock('@/src/hooks/useOdooRevenue', async (orig) => ({ ...(await orig<Record<string, unknown>>()), useOdooRevenueCommandsForInvoices: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-20', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useInvoiceProjectOptions: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn(async () => ({ data: [], error: null })) }),
  useClientCompanyOptions: () => ({ data: h.customerOptions, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => ({ data: [], isPending: false }) }));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useInvoicePdfDownload', () => ({ useInvoicePdfDownload: () => ({ download: vi.fn(), inFlightIds: new Set<string>() }) }));
vi.mock('@/src/hooks/useErpItemOptions', () => ({ useErpItemOptions: () => ({ connected: false, loadOptions: async () => [] }) }));
vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({ data: { revenue: true } }) }));
vi.mock('@/src/components/fx/FxEquivalent', () => ({ default: () => null }));
vi.mock('@/src/components/blocks/RecordActivity', () => ({ RecordActivity: () => null }));
vi.mock('@/pages/sales-invoices/SalesInvoiceEvidence', () => ({ SalesInvoiceEvidenceWithPayments: () => null }));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({ useWorkOrder: () => ({ data: null }) }));
vi.mock('@/src/components/finance/BillingBoardLink', () => ({ BillingBoardLink: () => null }));
vi.mock('@/src/components/finance/BillingPlanLink', () => ({ BillingPlanLink: () => null }));
vi.mock('@/src/components/shell/afterFirstDataContext', () => ({ useAfterFirstData: () => true }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ routeDomainWrite: vi.fn(() => 'pmo') }));

import ReceivablesPage from './ReceivablesPage';
import IncomingPayments from '@/pages/IncomingPayments';
import { financeTestI18n } from '@/test/financeI18nTestInstance';

const makeInvoice = (over: Partial<SalesInvoiceRow> = {}): SalesInvoiceRow => ({
  id: 'inv-1',
  org_id: 'org-1',
  project_id: null,
  erp_project: null,
  billing_kind: 'contract',
  customer_id: 'cust-1',
  customer_name: 'PT Pertamina Hulu Rokan (PHR)',
  si_number: 'INV-2611270002',
  pmo_number: null,
  pmo_native: true,
  reference_number: null,
  invoice_date: '2026-10-01',
  amount: 363_741_600,
  currency: 'IDR',
  tax_treatment: 'exclusive',
  tax_amount: 40_011_576,
  erp_outstanding_amount: 0,
  status: 'Paid',
  erp_docstatus: 1,
  erp_modified: null,
  erp_amended_from: null,
  erp_cancelled_at: null,
  created_at: '2026-10-01T00:00:00Z',
  author_user_id: 'u-other',
  author_user_ids: ['u-other'],
  erp_payment_terms_days: 30,
  erp_due_date: '2026-10-31',
  received_date: null,
  efaktur_number: null,
  efaktur_date: null,
  native_lines: null,
  ...over,
});

const makePayment = (over: Partial<IncomingPaymentRow> = {}): IncomingPaymentRow => ({
  id: 'ip-1',
  org_id: 'org-1',
  customer_id: 'cust-1',
  customer_name: 'PT Pertamina Hulu Rokan (PHR)',
  sales_invoice_id: 'inv-1',
  ip_number: null,
  pmo_number: 'RCV-2611270140',
  pmo_native: true,
  cancelled_at: null,
  reference_number: null,
  date: '2026-11-27',
  amount: 403_753_176,
  received_amount: 403_753_176,
  withheld_amount: 0,
  withholding_slip_number: null,
  currency: 'IDR',
  status: 'Paid',
  erp_docstatus: null,
  erp_modified: null,
  erp_amended_from: null,
  erp_cancelled_at: null,
  created_at: '2026-11-27T00:00:00Z',
  allocations: [{ id: 'al-1', sales_invoice_id: 'inv-1', amount: 403_753_176, cash_amount: 403_753_176, withheld_amount: 0, currency: 'IDR', reversed_at: null }],
  ...over,
} as IncomingPaymentRow);

const loadJson = (path: string) => JSON.parse(readFileSync(join(process.cwd(), 'public/locales', path), 'utf8')) as Record<string, unknown>;

const stubViewport = (desktop: boolean) => {
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    matches: desktop,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
};

beforeEach(() => {
  stubViewport(true);
  h.role = 'Finance';
  h.invoices = [makeInvoice()];
  h.payments = [makePayment()];
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('E12-REQ-06..09: Receivables Indonesian glossary and client-first payment row', () => {
  it('Indonesian locale catalogues match the approved glossary for lateness, age, balance, delivery, client, payment and Odoo', () => {
    const idFinance = loadJson('id/finance.json') as {
      area: Record<string, string>;
      receivables: Record<string, string>;
      receipts: Record<string, string>;
    };
    const idCommon = loadJson('id/common.json') as {
      financeCopy: Record<string, string>;
      dashboard: Record<string, string>;
      uxs06: Record<string, string>;
    };
    const idStatus = loadJson('id/status.json') as { age: Record<string, string> };
    const idDashboard = loadJson('id/dashboard.json') as {
      home: Record<string, string>;
      hub: { engineer: Record<string, string> };
    };

    // E12-REQ-06: Klien
    // One state, one name: the unpaid state is "Belum dibayar" everywhere, never capitalised mid-sentence.
    expect(idCommon.financeCopy.approveInvoiceBody).toContain('menjadi Belum dibayar');
    expect(idCommon.financeCopy.customer).toBe('Klien');
    // Leftover words the approved glossary replaces stay gone.
    const idProject = loadJson('id/project.json') as { projectDetail?: unknown; [key: string]: unknown };
    expect(JSON.stringify(idProject)).not.toMatch(/"Uang muka \{\{billed\}\}/);
    expect(JSON.stringify(loadJson('id/common.json'))).not.toContain('Pelanggan ERP ini');
    // A client invoice's open amount is "Saldo"; "Belum dibayar" is only the state name.
    expect((loadJson('id/commonPages.json') as { projectFinances: Record<string, string> }).projectFinances.outstanding).toBe('Saldo');
    expect(idCommon.dashboard.uxs36CustomerFilterLabel).toBe('Klien');
    expect(idFinance.receivables.client).toBe('Klien');
    expect(idFinance.receivables.customerFilterUnavailable).toBe('Klien tidak tersedia');

    // E12-REQ-07: Catat pembayaran + Pembayaran
    expect(idCommon.financeCopy.receivePayment).toBe('Catat pembayaran');
    expect(idFinance.area.paymentsList).toBe('Pembayaran');
    expect(idFinance.receivables.paymentCount).toBe('{{count}} pembayaran');
    expect(idFinance.receivables.invoiceCount).toBe('{{count}} invoice');
    expect(idFinance.receipts.incomingPaymentTitle).toBe('Pembayaran {{number}}');
    expect(idCommon.financeCopy.incomingPayments).toBe('Pembayaran');

    // E12-REQ-08: Balance, delivery, age, Odoo, lateness
    expect(idFinance.receivables.owed).toBe('Saldo klien');
    expect(idCommon.financeCopy.outstanding).toBe('Saldo');
    expect(idFinance.receivables.mobileInvoiceAmount).toBe('Jumlah belum termasuk PPN');
    expect(idFinance.receivables.delivery).toBe('Pengiriman');
    expect(idCommon.financeCopy.recordReceivedDate).toBe('Catat pengiriman');
    expect(idCommon.financeCopy.receivedDate).toBe('Pengiriman');
    expect(idFinance.area.ageingEmpty).toBe('Tidak ada saldo untuk dikelompokkan menurut umur');
    expect(idFinance.receivables.statusReceiptAwaitingOdoo).toBe('Pembayaran terkirim, menunggu Odoo');
    expect(idFinance.receipts.statusAwaitingOdoo).toBe('Pembayaran terkirim, menunggu Odoo');
    expect(idFinance.receivables.lateShort).toBe('Terlambat {{n}} hari');
    expect(idStatus.age.overdue_one).toBe('Terlambat {{n}} hari');
    expect(idStatus.age.late_one).toBe('Terlambat {{n}} hari');
    expect(idDashboard.home.daysOverdue_one).toBe('Terlambat {{count}} hari');
    expect(idDashboard.hub.engineer.daysLate_one).toBe('Terlambat {{count}} hari');
  });

  it('Receivables invoice tab uses Klien, Catat pembayaran, Pembayaran, Saldo klien, Saldo, Pengiriman and umur in Indonesian', () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BahasaProvider locale="id">
          <ImpersonationProvider realRole="Finance">
            <MemoryRouter initialEntries={['/finance/receivables']}>
              <ToastProvider>
                <ReceivablesPage />
              </ToastProvider>
            </MemoryRouter>
          </ImpersonationProvider>
        </BahasaProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('button', { name: 'Catat pembayaran' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Terima pembayaran' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Invoice · 1' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pembayaran · 1' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Pembayaran diterima/ })).toBeNull();
    expect(screen.getByText('Saldo klien')).toBeInTheDocument();
    expect(screen.queryByText('Piutang kepada Anda')).toBeNull();
    expect(screen.getByText('Saldo klien menurut umur')).toBeInTheDocument();
    expect(screen.getByText('Tidak ada saldo untuk dikelompokkan menurut umur')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Klien' })).toBeInTheDocument();
    // The invoice code has its own column and there is no extra sort control.
    expect(screen.getByRole('columnheader', { name: 'Invoice' })).toBeInTheDocument();
    expect(screen.queryByTestId('queue-sort-menu')).toBeNull();
    // Count and page size sit in the footer, not the toolbar.
    expect(screen.queryByText(/^Menampilkan \d+ dari \d+$/)).toBeNull();
    expect(screen.getByRole('combobox', { name: /Baris per halaman|Rows per page/ })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Pengiriman' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Saldo' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Belum dibayar' })).toBeNull();
  });

  it('E12-REQ-09 payment table shows client name first with muted payment code second line, Invoice column keeps code, and export keeps all columns', () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BahasaProvider locale="id">
          <ImpersonationProvider realRole="Finance">
            <MemoryRouter initialEntries={['/finance/receivables?view=payments']}>
              <ToastProvider>
                <IncomingPayments embedded />
              </ToastProvider>
            </MemoryRouter>
          </ImpersonationProvider>
        </BahasaProvider>
      </QueryClientProvider>,
    );

    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent?.trim()).filter(Boolean);
    expect(headers[0]).toBe('Klien');
    expect(headers[1]).toBe('Invoice');
    expect(headers).not.toContain('Pelanggan');
    expect(headers).not.toContain('No. Pembayaran');
    expect(headers).not.toContain('No. Invoice');

    const row = screen.getByText('PT Pertamina Hulu Rokan (PHR)').closest('tr')!;
    const cells = within(row).getAllByRole('cell');
    // Checkbox cell is index 0; first data cell (index 1) has client name first and muted code on second line.
    const firstDataCell = cells[1];
    expect(firstDataCell.textContent).toMatch(/PT Pertamina Hulu Rokan \(PHR\).*RCV-2611270140/);
    const codeEl = within(firstDataCell).getByText('RCV-2611270140');
    expect(codeEl.className).toMatch(/record-id/);
    expect(codeEl.className).toMatch(/text-muted-foreground/);

    // Second data cell keeps the invoice code.
    expect(cells[2]).toHaveTextContent('INV-2611270002');

    // Export keeps every column including separate payment code and client columns.
    const tId = financeTestI18n.getFixedT('id');
    const { exportColumns } = receiptColumns({
      t: tId,
      embedded: true,
      location: { pathname: '/finance/receivables', search: '?view=payments', hash: '', state: null, key: 'k' },
      invoiceNumberById: new Map([['inv-1', 'INV-2611270002']]),
    });
    const exportKeys = exportColumns.map((col) => col.key);
    expect(exportKeys).toEqual(expect.arrayContaining(['ip_number', 'sales_invoice_id', 'customer_id', 'status', 'amount', 'date']));
    expect(exportColumns.find((col) => col.key === 'ip_number')?.exportValue?.(makePayment())).toBe('RCV-2611270140');
    expect(exportColumns.find((col) => col.key === 'customer_id')?.exportValue?.(makePayment())).toBe('PT Pertamina Hulu Rokan (PHR)');
  });

  it('invoice/payment forms, approval preview, row menu, receipt record, Odoo pill and AgeingStrip use the Indonesian glossary', async () => {
    const tId = financeTestI18n.getFixedT('id');

    // Row menu delivery action reads Catat pengiriman (never Catat tanggal pengiriman)
    const menu = buildInvoiceRowMenu({
      t: tId,
      may: (() => true) as never,
      pdfDownload: { inFlightIds: new Set(), download: vi.fn() },
      native: true,
      odooOffline: false,
      canCancel: true,
      canRecordReceipt: true,
      canRecordEfaktur: false,
      canApproveDraft: () => false,
      openRecord: vi.fn(),
      setProjectTarget: vi.fn(),
      setReceiptTarget: vi.fn(),
      setEfakturTarget: vi.fn(),
      setCancelTarget: vi.fn(),
      setSubmitTarget: vi.fn(),
    })(makeInvoice({ status: 'Unpaid', erp_outstanding_amount: 100_000 }));
    expect(menu.map((item) => item.label)).toContain('Catat pengiriman');
    expect(menu.map((item) => item.label)).not.toContain('Catat tanggal pengiriman');

    // Payment form modal: title & submit button read Catat pembayaran, client picker reads Klien
    const paymentForm = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BahasaProvider locale="id">
          <IncomingPaymentFormModal
            pendingPush={IDLE_PENDING_PUSH}
            native
            onClose={vi.fn()}
            onCreate={vi.fn()}
          />
        </BahasaProvider>
      </QueryClientProvider>,
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Catat pembayaran' })).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: 'Klien' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('combobox', { name: 'Pelanggan' })).toBeNull();
    // #3849: a full-width row must not ask for a second column that the narrow panel has no room for.
    const spans = [...dialog.querySelectorAll('[class*="col-span"]')].map((element) => element.className);
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) expect(span).not.toMatch(/col-span-2/);
    paymentForm.unmount();

    // Invoice form modal: client picker reads Klien
    const invoiceForm = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BahasaProvider locale="id">
          <SalesInvoiceFormModal
            pendingPush={IDLE_PENDING_PUSH}
            native
            onClose={vi.fn()}
            onCreate={vi.fn()}
          />
        </BahasaProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('combobox', { name: 'Klien' })).toBeInTheDocument();
    invoiceForm.unmount();

    // Invoice approval preview reads Klien (never Pelanggan)
    const approval = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BahasaProvider locale="id">
          <MemoryRouter>
            <SalesInvoiceApprovalPreview inv={makeInvoice({ status: 'Draft' })} />
          </MemoryRouter>
        </BahasaProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Klien')).toBeInTheDocument();
    expect(screen.queryByText('Pelanggan')).toBeNull();
    approval.unmount();

    // Payment record header reads Pembayaran RCV-... and awaiting Odoo pill reads Pembayaran terkirim, menunggu Odoo
    const recordView = render(
      <BahasaProvider locale="id">
        <MemoryRouter>
          <ReceiptRecord receipt={makePayment()} allocations={[]} onBack={vi.fn()} />
        </MemoryRouter>
      </BahasaProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Pembayaran RCV-2611270140' })).toBeInTheDocument();
    recordView.unmount();

    const odooView = render(
      <BahasaProvider locale="id">
        <OdooReceiptStatus receipt={makePayment({ status: 'Scheduled', push_command_state: 'committing' })} />
      </BahasaProvider>,
    );
    expect(screen.getByText('Pembayaran terkirim, menunggu Odoo')).toBeInTheDocument();
    odooView.unmount();

    // AgeingStrip empty line uses umur (never usia)
    render(
      <BahasaProvider locale="id">
        <AgeingStrip kind="receivables" values={{}} />
      </BahasaProvider>,
    );
    expect(screen.getByText('Tidak ada saldo untuk dikelompokkan menurut umur')).toBeInTheDocument();
    expect(screen.queryByText(/usia/i)).toBeNull();
  });

  it('preserves English copy and restricted-role action gates (INV-1)', () => {
    const enView = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BahasaProvider locale="en">
          <ImpersonationProvider realRole="Finance">
            <MemoryRouter initialEntries={['/finance/receivables']}>
              <ToastProvider>
                <ReceivablesPage />
              </ToastProvider>
            </MemoryRouter>
          </ImpersonationProvider>
        </BahasaProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Client balance')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Receive payment' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Payments received · 1' })).toBeInTheDocument();
    enView.unmount();

    h.role = 'Project Manager';
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BahasaProvider locale="id">
          <ImpersonationProvider realRole="Project Manager">
            <MemoryRouter initialEntries={['/finance/receivables']}>
              <ToastProvider>
                <ReceivablesPage />
              </ToastProvider>
            </MemoryRouter>
          </ImpersonationProvider>
        </BahasaProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Saldo klien')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Catat pembayaran' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Invoice baru/i })).toBeNull();
  });
});
