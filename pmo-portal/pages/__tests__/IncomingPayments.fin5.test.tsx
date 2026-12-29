import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { IncomingPaymentRow, SalesInvoiceRow } from '@/src/lib/db/revenue';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';

const h = vi.hoisted(() => ({
  // One array for every render, as the real hook's query data is: a fresh one reloads the customer picker mid-click.
  customerOptions: [{ value: 'cust-1', label: 'Acme Energy', sub: 'Client' }],
  createPaymentMutate: vi.fn(async (_input: unknown): Promise<{ id: string }> => ({ id: 'ip-new' })),
  payments: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  invoices: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  route: 'pmo' as 'pmo' | 'external',
  role: 'Finance' as 'Finance' | 'Project Manager',
  toast: vi.fn(),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useIncomingPayments: () => h.payments,
  useSalesInvoices: () => h.invoices,
  // The record page reads one receipt and its invoices' numbers; these answer from the same fixtures as the lists.
  useIncomingPayment: (id: string) => ({ data: (h.payments.data as { id: string }[]).find((p) => p.id === id) ?? null, isPending: h.payments.isPending, isError: h.payments.isError, refetch: h.payments.refetch }),
  useSalesInvoiceNumbers: (ids: string[]) => new Map((h.invoices.data as { id: string; si_number: string | null; pmo_number?: string | null }[]).filter((i) => ids.includes(i.id)).map((i) => [i.id, i.si_number ?? i.pmo_number ?? null])),
  useRevenueMutations: () => ({
    createPayment: { mutateAsync: h.createPaymentMutate, isPending: false },
    cancelPayment: { mutateAsync: vi.fn(), isPending: false },
    pendingPush: { status: 'idle', lastError: null, lastPushAt: null },
  }),
}));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useClientCompanyOptions: () => ({ data: h.customerOptions }),
  useInvoiceProjectOptions: () => ({ data: [] }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, entity: string) => {
  if (action === 'create' && entity === 'incomingPayment') return h.role === 'Finance';
  return true;
} }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-fin', org_id: 'org-1' }, role: h.role }) }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ routeDomainWrite: vi.fn(() => 'pmo') }));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ({
  data: h.route === 'external' ? [{ id: 'o-1', orgId: 'org-1', externalTier: 'erpnext', domain: 'revenue' }] : [],
  isError: false,
}) }));
vi.mock('@/src/components/blocks/Toast', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/src/components/blocks/Toast')>();
  return { ...real, useToast: () => ({ toast: h.toast }) };
});

import IncomingPayments from '../IncomingPayments';
import { receiptColumns } from '../incoming-payments/receiptColumns';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n } from '@/test/financeI18nTestInstance';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

const openInvoice = {
  id: 'si-1', customer_id: 'cust-1', si_number: null, pmo_number: 'INV-2610070001', pmo_native: true,
  status: 'Unpaid', erp_outstanding_amount: 610_000, currency: 'IDR',
} as unknown as SalesInvoiceRow;

async function pickInvoice(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getAllByRole('button', { name: /Receive payment/i })[0]);
  await user.click(screen.getByRole('combobox', { name: 'Customer' }));
  await user.click(await screen.findByRole('option', { name: /Acme Energy/ }));
  await user.click(screen.getByRole('combobox', { name: /Sales Invoice/ }));
  await user.click(await screen.findByRole('option', { name: /INV-2610070001/ }));
}

// A native receipt's applications are its live allocations (#1415), not the ERP's allocation_details.
const alloc = (amount: number) => ({ id: `al-${amount}`, sales_invoice_id: 'si-1', amount, cash_amount: amount, withheld_amount: 0, currency: 'IDR', reversed_at: null });
const receipt = (over: Partial<IncomingPaymentRow> = {}): IncomingPaymentRow => ({
  id: 'ip-1', org_id: 'org-1', customer_id: 'cust-1', customer_name: 'Acme Energy', sales_invoice_id: 'si-1',
  ip_number: null, pmo_number: 'RCV-2610070001', pmo_native: true, cancelled_at: null, reference_number: null,
  date: '2026-10-07', amount: 500_000, received_amount: 500_000, withheld_amount: 0, withholding_slip_number: null,
  currency: 'IDR', status: 'Paid', erp_docstatus: null, erp_modified: null, erp_amended_from: null,
  erp_cancelled_at: null, created_at: '2026-10-07T00:00:00Z', ...over,
}) as IncomingPaymentRow;

const renderPage = (url = '/incoming-payments') => render(
  <FinanceI18nTestProvider>
    <ImpersonationProvider realRole="Finance">
      <MemoryRouter initialEntries={[url]}>
        <ToastProvider>
          <Routes>
            <Route path="/incoming-payments" element={<IncomingPayments />} />
            <Route path="/incoming-payments/:receiptId" element={<IncomingPayments />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>
  </FinanceI18nTestProvider>,
);

afterEach(() => resetActiveLocale());

beforeEach(async () => {
  h.role = 'Finance';
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
  h.createPaymentMutate.mockReset();
  h.createPaymentMutate.mockResolvedValue({ id: 'ip-new' });
  h.payments.data = [];
  h.payments.isError = false;
  h.invoices.data = [];
  h.invoices.isPending = false;
  h.invoices.isError = false;
  h.invoices.refetch.mockReset();
  h.route = 'pmo';
  h.toast.mockClear();
  await financeTestI18n.changeLanguage('en');
});


const columnHeaders = () => screen.getAllByRole('columnheader').map((th) => th.textContent?.trim()).filter((name) => name && name !== 'Actions');

describe('FIN-S5: receipts list', () => {
  it('C1: a failed invoice-number read has its own retry while the create link still opens', async () => {
    h.payments.data = [receipt()];
    h.invoices.data = undefined as unknown as unknown[];
    h.invoices.isError = true;
    h.invoices.isPending = false;
    const user = userEvent.setup();
    renderPage('/incoming-payments?create=1&invoice=si-1');

    const errorTitle = await screen.findByText('Invoice numbers could not be loaded.');
    const error = errorTitle.closest('[role="alert"]') as HTMLElement | null;
    expect(error).not.toBeNull();
    expect(await screen.findByRole('dialog', { name: 'Receive payment' })).toBeInTheDocument();
    h.invoices.refetch.mockClear();
    await user.click(within(error!).getByRole('button', { name: 'Retry' }));
    expect(h.invoices.refetch).toHaveBeenCalledTimes(1);
  });

  it('filters ERP receipts by their displayed cancellation status', async () => {
    h.route = 'external';
    h.payments.data = [receipt({ id: 'cancelled', pmo_native: false, pmo_number: null, ip_number: 'ERP-CANCELLED', status: 'Scheduled', erp_cancelled_at: '2026-10-07' }), receipt({ id: 'live', pmo_native: false, pmo_number: null, ip_number: 'ERP-LIVE', status: 'Scheduled' })];
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('tab', { name: 'Expected' }));
    expect(screen.getByText('ERP-LIVE')).toBeInTheDocument();
    expect(screen.queryByText('ERP-CANCELLED')).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Cancelled' }));
    expect(screen.getByText('ERP-CANCELLED')).toBeInTheDocument();
    expect(screen.queryByText('ERP-LIVE')).not.toBeInTheDocument();
  });

  it('exports the same cancellation status shown in the receipt list', () => {
    const { exportColumns } = receiptColumns({
      t: financeTestI18n.t,
      embedded: false,
      location: { pathname: '/incoming-payments', search: '', hash: '', state: null, key: 'test' },
      invoiceNumberById: new Map(),
    });
    const status = exportColumns.find((column) => column.key === 'status');
    expect(status?.exportValue?.(receipt({ status: 'Scheduled', pmo_native: false, erp_cancelled_at: '2026-10-07' }))).toBe('Cancelled');
    expect(status?.exportValue?.(receipt({ status: 'Scheduled', pmo_native: false }))).toBe('Expected');
    expect(status?.exportValue?.(receipt())).toBe('Received');
  });

  it('shows client-first columns and keeps payment number, cash received, tax withheld, not-yet-applied and slip in the download', () => {
    h.payments.data = [receipt({ withheld_amount: 5_000, withholding_slip_number: 'SLIP-9' })];
    renderPage();
    const cols = columnHeaders();
    expect(cols.length).toBeLessThanOrEqual(7);
    for (const gone of ['Payment #', 'Cash received', 'Tax withheld', 'Not yet applied', 'Withholding slip']) expect(cols).not.toContain(gone);
    expect(cols[0]).toBe('Client');
    expect(cols).toEqual(expect.arrayContaining(['Client', 'Invoice', 'Status', 'Amount', 'Date']));
    expect(screen.queryByText('SLIP-9')).not.toBeInTheDocument();
    const { exportColumns } = receiptColumns({
      t: financeTestI18n.t,
      embedded: false,
      location: { pathname: '/incoming-payments', search: '', hash: '', state: null, key: 'test' },
      invoiceNumberById: new Map(),
    });
    expect(exportColumns.map((column) => column.key)).toContain('ip_number');
  });
});

describe('FIN-S5: receipt record', () => {
  const open = () => renderPage('/incoming-payments/ip-1');

  it('shows only the receipt total when cash equals it and nothing is withheld or unapplied', () => {
    h.payments.data = [receipt({ allocations: [alloc(500_000)] } as Partial<IncomingPaymentRow>)];
    open();
    expect(screen.getByText('Payment total')).toBeInTheDocument();
    for (const gone of ['Cash received', 'Tax withheld', 'Not yet applied']) expect(screen.queryByText(gone)).not.toBeInTheDocument();
    expect(screen.queryByText(/Some figures weren/)).not.toBeInTheDocument();
  });

  it('adds cash received, tax withheld and the slip beside it when they differ or are non-zero', () => {
    h.payments.data = [receipt({
      received_amount: 450_000, withheld_amount: 50_000, withholding_slip_number: 'SLIP-9',
      allocations: [alloc(500_000)],
    } as Partial<IncomingPaymentRow>)];
    open();
    expect(screen.getByText('Cash received')).toBeInTheDocument();
    expect(within(screen.getByTestId('receipt-withheld')).getByText(/50,000/)).toBeInTheDocument();
    expect(within(screen.getByTestId('receipt-withheld')).getByText('SLIP-9')).toBeInTheDocument();
    expect(screen.queryByText('Not yet applied')).not.toBeInTheDocument();
  });

  it('shows each unreported figure in the header and drops the unapplied paragraph', () => {
    h.payments.data = [receipt({ received_amount: null, withheld_amount: null, allocation_details: [] } as Partial<IncomingPaymentRow>)];
    open();
    const header = screen.getByTestId('record-header');
    for (const label of ['Cash received', 'Tax withheld', 'Not yet applied']) {
      const fact = within(header).getByText(label).parentElement!;
      expect(within(fact).getByText('Not reported')).toBeInTheDocument();
    }
    expect(within(header).getAllByText('Not reported')).toHaveLength(3);
    expect(screen.queryByText(/^Not reported:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/is not yet applied to an invoice/)).not.toBeInTheDocument();
  });

  it('shows not-yet-applied cash as a fact, with no extra sentence below', () => {
    h.payments.data = [receipt({ allocations: [alloc(400_000)] } as Partial<IncomingPaymentRow>)];
    open();
    expect(within(screen.getByTestId('receipt-unapplied')).getByText(/100,000/)).toBeInTheDocument();
    expect(screen.queryByText(/is not yet applied to an invoice/)).not.toBeInTheDocument();
  });
});

describe('FIN-S5: native receive form', () => {
  it('gives Amount settled one outstanding sentence', async () => {
    h.invoices.data = [openInvoice];
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByText(/includes cash received and any tax withheld/)).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Starts at the .*610,000.* outstanding/)).toBeInTheDocument();
  });
});
