import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { IncomingPaymentRow, SalesInvoiceRow } from '@/src/lib/db/revenue';
import { STATUS_MAP, statusLabel, statusTone, statusVariantOf } from './statusMap';
import { incomingPaymentStatusVariant, salesInvoiceStatusVariant } from './statusVariants';
import { BahasaProvider } from '@/test/bahasa';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n } from '@/test/financeI18nTestInstance';
import { salesInvoiceStatusLabel } from '@/pages/sales-invoices/salesInvoiceListModel';
import { createInvoiceStatus } from '@/pages/sales-invoices/salesInvoiceStatus';
import { salesInvoiceColumns } from '@/pages/sales-invoices/salesInvoiceColumns';
import { SalesInvoiceDetail } from '@/pages/sales-invoices/SalesInvoiceDetail';
import { invoiceTimelineSteps } from '@/pages/sales-invoices/invoiceTimeline';
import InvoiceStatusTimeline from '@/pages/sales-invoices/InvoiceStatusTimeline';
import {
  displayStatus,
  incomingPaymentStatusLabel,
  receiptColumns,
} from '@/pages/incoming-payments/receiptColumns';
import { ReceiptRecord } from '@/pages/incoming-payments/ReceiptRecord';
import { OdooReceiptStatus } from '@/pages/incoming-payments/OdooReceiptStatus';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';

const h = vi.hoisted(() => ({
  // One array for every render, as the real hook's query data is: a fresh one reloads the customer picker mid-click.
  customerOptions: [],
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
    pendingPush: { status: 'idle', lastError: null, lastPushAt: null },
  }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-fin', org_id: 'org-1' }, role: h.role }),
}));
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => 'native' }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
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
vi.mock('@/src/hooks/useInvoicePdfDownload', () => ({ useInvoicePdfDownload: () => ({ download: vi.fn(), inFlightIds: new Set<string>() }) }));
vi.mock('@/src/components/fx/FxEquivalent', () => ({ default: () => null }));
vi.mock('@/src/components/blocks/RecordActivity', () => ({ RecordActivity: () => null }));
vi.mock('@/pages/sales-invoices/SalesInvoiceEvidence', () => ({ SalesInvoiceEvidenceWithPayments: () => null }));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({ useWorkOrder: () => ({ data: null }) }));

import SalesInvoices from '@/pages/SalesInvoices';
import IncomingPayments from '@/pages/IncomingPayments';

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
  amount: 403_753_176,
  currency: 'IDR',
  tax_treatment: 'inclusive',
  tax_amount: 0,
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
  date: '2026-10-10',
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
  created_at: '2026-10-10T00:00:00Z',
  allocations: [],
  ...over,
} as IncomingPaymentRow);

const stubDesktop = () => {
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    matches: true,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
};

beforeEach(async () => {
  stubDesktop();
  h.role = 'Finance';
  h.invoices = [];
  h.payments = [];
  await financeTestI18n.changeLanguage('id');
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await financeTestI18n.changeLanguage('en');
});

describe('E12-REQ-01..05: invoice and payment states read STATUS_MAP', () => {
  it('STATUS_MAP holds the approved Indonesian names and tones for invoice and payment states', () => {
    const tId = financeTestI18n.getFixedT('id');
    expect(Object.keys(STATUS_MAP.salesInvoice)).toEqual([
      'Draft', 'Submitted', 'Unpaid', 'PartlyPaid', 'Overdue', 'Paid', 'Cancelled',
    ]);
    expect(statusLabel('salesInvoice', 'Draft', tId)).toBe('Draf');
    expect(statusLabel('salesInvoice', 'Submitted', tId)).toBe('Diajukan');
    expect(statusLabel('salesInvoice', 'Unpaid', tId)).toBe('Belum dibayar');
    expect(statusLabel('salesInvoice', 'PartlyPaid', tId)).toBe('Dibayar sebagian');
    expect(statusLabel('salesInvoice', 'Overdue', tId)).toBe('Terlambat');
    expect(statusLabel('salesInvoice', 'Paid', tId)).toBe('Lunas');
    expect(statusLabel('salesInvoice', 'Cancelled', tId)).toBe('Dibatalkan');

    expect(statusLabel('receipt', 'Scheduled', tId)).toBe('Diharapkan');
    expect(statusLabel('receipt', 'Paid', tId)).toBe('Diterima');
    expect(statusLabel('receipt', 'Received', tId)).toBe('Diterima');
    expect(statusLabel('receipt', 'Cancelled', tId)).toBe('Dibatalkan');

    // E12-REQ-04: paid/received green; overdue red; cancelled and ordinary states grey.
    expect(statusTone('salesInvoice', 'Paid')).toBe('done');
    expect(statusTone('salesInvoice', 'Overdue')).toBe('exception');
    for (const ordinary of ['Draft', 'Submitted', 'Unpaid', 'PartlyPaid', 'Cancelled'] as const) {
      expect(statusTone('salesInvoice', ordinary)).toBe('neutral');
      expect(salesInvoiceStatusVariant(ordinary)).toBe('neutral');
    }
    expect(salesInvoiceStatusVariant('Paid')).toBe('won');
    expect(salesInvoiceStatusVariant('Overdue')).toBe('lost');

    expect(statusTone('receipt', 'Paid')).toBe('done');
    expect(statusTone('receipt', 'Received')).toBe('done');
    expect(statusTone('receipt', 'Scheduled')).toBe('neutral');
    expect(statusTone('receipt', 'Cancelled')).toBe('neutral');
    expect(incomingPaymentStatusVariant('Paid')).toBe('won');
    expect(incomingPaymentStatusVariant('Received')).toBe('won');
    expect(incomingPaymentStatusVariant('Scheduled')).toBe('neutral');
    expect(incomingPaymentStatusVariant('Cancelled')).toBe('neutral');
  });

  it('tabs, filters, status derivation, timeline, and export read STATUS_MAP in Indonesian and English', () => {
    const tId = financeTestI18n.getFixedT('id');
    const tEn = financeTestI18n.getFixedT('en');

    // Invoice tabs / filters
    expect(salesInvoiceStatusLabel('Draft', tId)).toBe('Draf');
    expect(salesInvoiceStatusLabel('Submitted', tId)).toBe('Diajukan');
    expect(salesInvoiceStatusLabel('Unpaid', tId)).toBe('Belum dibayar');
    expect(salesInvoiceStatusLabel('PartlyPaid', tId)).toBe('Dibayar sebagian');
    expect(salesInvoiceStatusLabel('Paid', tId)).toBe('Lunas');
    expect(salesInvoiceStatusLabel('Cancelled', tId)).toBe('Dibatalkan');
    expect(salesInvoiceStatusLabel('Paid', tEn)).toBe('Paid');

    // Payment tabs / filters
    expect(incomingPaymentStatusLabel('Scheduled', tId)).toBe('Diharapkan');
    expect(incomingPaymentStatusLabel('Paid', tId)).toBe('Diterima');
    expect(incomingPaymentStatusLabel('Received', tId)).toBe('Diterima');
    expect(incomingPaymentStatusLabel('Cancelled', tId)).toBe('Dibatalkan');
    expect(incomingPaymentStatusLabel('Received', tEn)).toBe('Received');

    // Invoice status derivation (row pills + drawer)
    const deriveId = createInvoiceStatus({
      t: tId,
      canApproveDraft: () => false,
      receiptAwaitingOdooForInvoice: () => false,
      odoo: false,
      odooOffline: false,
      organizationToday: '2026-10-20',
      odooCommandsData: undefined,
    });

    const paid = makeInvoice({ status: 'Paid', erp_outstanding_amount: 0 });
    expect(deriveId(paid)).toMatchObject({ label: 'Lunas', variant: statusVariantOf('salesInvoice', 'Paid') });

    const cancelled = makeInvoice({ status: 'Cancelled', erp_outstanding_amount: 0 });
    expect(deriveId(cancelled)).toMatchObject({ label: 'Dibatalkan', variant: statusVariantOf('salesInvoice', 'Cancelled') });

    const unpaid = makeInvoice({ status: 'Unpaid', erp_outstanding_amount: 403_753_176, erp_due_date: '2026-10-31' });
    expect(deriveId(unpaid)).toMatchObject({ label: 'Belum dibayar', variant: statusVariantOf('salesInvoice', 'Unpaid') });

    const partlyPaidOnTime = makeInvoice({ status: 'Unpaid', erp_outstanding_amount: 200_000_000, erp_due_date: '2026-10-31' });
    expect(deriveId(partlyPaidOnTime)).toMatchObject({ label: 'Dibayar sebagian', variant: statusVariantOf('salesInvoice', 'PartlyPaid') });

    const overdue = makeInvoice({ status: 'Unpaid', erp_outstanding_amount: 403_753_176, erp_due_date: '2026-10-02' });
    expect(deriveId(overdue)).toMatchObject({ label: 'Terlambat 18 hari', variant: statusVariantOf('salesInvoice', 'Overdue') });

    // E12-REQ-05: part paid + late shows Dibayar sebagian with late age in red
    const partlyPaidLate = makeInvoice({ status: 'Unpaid', erp_outstanding_amount: 200_000_000, erp_due_date: '2026-10-02' });
    expect(deriveId(partlyPaidLate)).toMatchObject({
      label: 'Dibayar sebagian · Terlambat 18 hari',
      variant: statusVariantOf('salesInvoice', 'Overdue'),
    });

    // Export values read STATUS_MAP
    const { exportColumns: invExport } = salesInvoiceColumns({
      t: tId,
      all: [paid, cancelled, partlyPaidOnTime, overdue],
      embedded: true,
      native: true,
      location: { pathname: '/finance/receivables', search: '', hash: '', state: null, key: 'k' },
      orgCurrency: 'IDR',
      sharedTaxBasis: null,
      projectOptionsById: new Map(),
      projectsById: new Map(),
      profilesById: new Map(),
      invoiceStatus: deriveId,
    });
    const invStatusExport = invExport.find((col) => col.key === 'status')!;
    expect(invStatusExport.exportValue?.(paid)).toBe('Lunas');
    expect(invStatusExport.exportValue?.(cancelled)).toBe('Dibatalkan');
    expect(invStatusExport.exportValue?.(partlyPaidOnTime)).toBe('Dibayar sebagian');
    expect(invStatusExport.exportValue?.(overdue)).toBe('Terlambat');

    const { exportColumns: payExport } = receiptColumns({
      t: tId,
      embedded: true,
      location: { pathname: '/finance/receivables', search: '?view=payments', hash: '', state: null, key: 'k' },
      invoiceNumberById: new Map(),
    });
    const payStatusExport = payExport.find((col) => col.key === 'status')!;
    expect(payStatusExport.exportValue?.(makePayment({ status: 'Paid' }))).toBe('Diterima');
    expect(payStatusExport.exportValue?.(makePayment({ status: 'Scheduled', pmo_native: false }))).toBe('Diharapkan');
    expect(payStatusExport.exportValue?.(makePayment({ cancelled_at: '2026-10-12T00:00:00Z' }))).toBe('Dibatalkan');
    expect(displayStatus(makePayment({ cancelled_at: '2026-10-12T00:00:00Z' }))).toBe('Cancelled');

    // Invoice timeline paid step reads Lunas
    const steps = invoiceTimelineSteps(paid, tId);
    expect(steps?.[3]?.label).toBe('Lunas');
  });

  it('desktop receivables list renders Lunas (green), Dibatalkan (grey), Terlambat (red), and part-paid late (red) consistently', async () => {
    const user = userEvent.setup();
    h.invoices = [
      makeInvoice({ id: 'inv-paid', si_number: 'INV-PAID', status: 'Paid', erp_outstanding_amount: 0 }),
      makeInvoice({ id: 'inv-cancel', si_number: 'INV-CANCEL', status: 'Cancelled', erp_outstanding_amount: 0 }),
      makeInvoice({ id: 'inv-late', si_number: 'INV-LATE', status: 'Unpaid', erp_outstanding_amount: 403_753_176, erp_due_date: '2026-10-02' }),
      makeInvoice({ id: 'inv-part-late', si_number: 'INV-PART-LATE', status: 'Unpaid', erp_outstanding_amount: 200_000_000, erp_due_date: '2026-10-02' }),
    ];

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BahasaProvider locale="id">
          <ImpersonationProvider realRole="Finance">
            <MemoryRouter initialEntries={['/finance/receivables']}>
              <ToastProvider>
                <SalesInvoices embedded />
              </ToastProvider>
            </MemoryRouter>
          </ImpersonationProvider>
        </BahasaProvider>
      </QueryClientProvider>,
    );

    // Status tab reads Lunas (never Dibayar)
    expect(screen.getByRole('tab', { name: 'Lunas' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Dibayar' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Dibatalkan' })).toBeInTheDocument();

    // Paid row pill: green Lunas
    const paidRow = screen.getByText('INV-PAID').closest('tr')!;
    const paidPill = within(paidRow).getByText('Lunas').closest('[data-slot="badge"]')!;
    expect(paidPill.className).toMatch(/success/);

    // Cancelled row pill: grey Dibatalkan (never destructive/red)
    const cancelRow = screen.getByText('INV-CANCEL').closest('tr')!;
    const cancelPill = within(cancelRow).getByText('Dibatalkan').closest('[data-slot="badge"]')!;
    expect(cancelPill.className).not.toMatch(/destructive/);

    // Overdue row pill: red Terlambat 18 hari (never Telat 18 hr)
    const lateRow = screen.getByText('INV-LATE').closest('tr')!;
    const latePill = within(lateRow).getByText('Terlambat 18 hari').closest('[data-slot="badge"]')!;
    expect(latePill.className).toMatch(/destructive/);
    expect(within(lateRow).queryByText(/Telat/)).toBeNull();

    // Part-paid late row (E12-REQ-05): its own name in one pill, the late age in a red pill beside it
    const partLateRow = screen.getByText('INV-PART-LATE').closest('tr')!;
    expect(within(partLateRow).getByText('Dibayar sebagian').closest('[data-slot="badge"]')).toBeInTheDocument();
    const partLatePill = within(partLateRow).getByText('Terlambat 18 hari').closest('[data-slot="badge"]')!;
    expect(partLatePill.className).toMatch(/destructive/);

    // Open paid invoice drawer and verify drawer header pill reads Lunas (green)
    await user.click(screen.getByRole('button', { name: /INV-PAID/ }));
    const drawer = await screen.findByRole('dialog');
    const drawerPill = within(drawer).getAllByText('Lunas').map((el) => el.closest('[data-slot="badge"]')).find(Boolean)!;
    expect(drawerPill.className).toMatch(/success/);
  });

  it('invoice record header shows Lunas (green), Dibatalkan (grey), and part-paid late (red)', () => {
    const renderDetail = (inv: SalesInvoiceRow) => render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <FinanceI18nTestProvider>
          <MemoryRouter>
            <SalesInvoiceDetail
              viewTarget={inv}
              isPending={false}
              isError={false}
              data={[inv]}
              organizationToday="2026-10-20"
              onBack={vi.fn()}
              refetch={vi.fn()}
              recordPrimaryAction={null}
              invoiceDisplayLabel={() => inv.si_number ?? 'INV'}
              may={(() => false) as never}
              pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never}
              dialogs={null}
            />
          </MemoryRouter>
        </FinanceI18nTestProvider>
      </QueryClientProvider>,
    );

    const paidView = renderDetail(makeInvoice({ status: 'Paid', erp_outstanding_amount: 0 }));
    const paidHeader = screen.getByTestId('record-header');
    const paidBadge = within(paidHeader).getAllByText('Lunas').map((el) => el.closest('[data-slot="badge"]')).find(Boolean)!;
    expect(paidBadge.className).toMatch(/success/);
    expect(within(paidHeader).queryByText('Dibayar')).toBeNull();
    paidView.unmount();

    const cancelView = renderDetail(makeInvoice({ status: 'Cancelled', erp_outstanding_amount: 0 }));
    const cancelBadge = within(screen.getByTestId('record-header')).getByText('Dibatalkan').closest('[data-slot="badge"]')!;
    expect(cancelBadge.className).not.toMatch(/destructive/);
    cancelView.unmount();

    renderDetail(makeInvoice({ status: 'Unpaid', erp_outstanding_amount: 200_000_000, erp_due_date: '2026-10-02' }));
    const partLateBadge = within(screen.getByTestId('record-header')).getByText('Dibayar sebagian · Terlambat 18 hari').closest('[data-slot="badge"]')!;
    expect(partLateBadge.className).toMatch(/destructive/);
  });

  it('invoice status timeline displays Lunas for a paid invoice in Indonesian', () => {
    render(
      <BahasaProvider locale="id">
        <InvoiceStatusTimeline
          invoice={makeInvoice({ status: 'Paid', erp_outstanding_amount: 0 })}
          payments={[]}
          profiles={[]}
        />
      </BahasaProvider>,
    );
    expect(screen.getByText('Lunas')).toBeInTheDocument();
  });

  it('payment list, drawer, record header, and Odoo receipt status read STATUS_MAP.receipt with grey Cancelled and green Diterima', async () => {
    const user = userEvent.setup();
    const received = makePayment({ id: 'ip-ok', pmo_number: 'RCV-OK', status: 'Paid' });
    const cancelled = makePayment({ id: 'ip-cancel', pmo_number: 'RCV-CANCEL', status: 'Paid', cancelled_at: '2026-10-12T00:00:00Z' });
    h.payments = [received, cancelled];

    const listView = render(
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

    expect(screen.getByRole('tab', { name: 'Diterima' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Dibatalkan' })).toBeInTheDocument();

    const okRow = screen.getByText('RCV-OK').closest('tr')!;
    expect(within(okRow).getByText('Diterima').closest('[data-slot="badge"]')!.className).toMatch(/success/);

    const cancelRow = screen.getByText('RCV-CANCEL').closest('tr')!;
    expect(within(cancelRow).getByText('Dibatalkan').closest('[data-slot="badge"]')!.className).not.toMatch(/destructive/);

    await user.click(screen.getByRole('button', { name: /RCV-CANCEL/ }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('Dibatalkan').closest('[data-slot="badge"]')!.className).not.toMatch(/destructive/);
    listView.unmount();

    // ReceiptRecord header: grey Dibatalkan, green Diterima, grey Diharapkan
    const recordView = render(
      <BahasaProvider locale="id">
        <MemoryRouter>
          <ReceiptRecord receipt={cancelled} allocations={[]} onBack={vi.fn()} />
        </MemoryRouter>
      </BahasaProvider>,
    );
    expect(within(screen.getByTestId('record-header')).getByText('Dibatalkan').closest('[data-slot="badge"]')!.className).not.toMatch(/destructive/);
    recordView.unmount();

    // OdooReceiptStatus paid reads Diterima (not Lunas)
    render(
      <BahasaProvider locale="id">
        <OdooReceiptStatus receipt={makePayment({ status: 'Paid', push_command_state: 'confirmed' })} />
      </BahasaProvider>,
    );
    expect(screen.getByText('Diterima').closest('[data-slot="badge"]')!.className).toMatch(/success/);
    expect(screen.queryByText('Lunas')).toBeNull();
  });

  it('restricted role still reads the same state labels while create actions remain gated', () => {
    h.role = 'Project Manager';
    h.invoices = [makeInvoice({ id: 'inv-paid', si_number: 'INV-PAID', status: 'Paid', erp_outstanding_amount: 0 })];

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BahasaProvider locale="id">
          <ImpersonationProvider realRole="Project Manager">
            <MemoryRouter initialEntries={['/sales-invoices']}>
              <ToastProvider>
                <SalesInvoices />
              </ToastProvider>
            </MemoryRouter>
          </ImpersonationProvider>
        </BahasaProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('tab', { name: 'Lunas' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Invoice baru|New Invoice/i })).toBeNull();
  });
});
