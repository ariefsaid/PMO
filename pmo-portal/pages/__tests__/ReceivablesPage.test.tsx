import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n } from '@/test/financeI18nTestInstance';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import type { FinancePosition } from '@/src/lib/finance/financePosition';
import type { IncomingPaymentRow, SalesInvoiceRow } from '@/src/lib/db/revenue';
import { breadcrumbForPath, railParentForPath } from '@/src/components/shell/routeMatch';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';
const listMounts = vi.hoisted(() => vi.fn());

const h = vi.hoisted(() => ({
  role: 'Finance' as 'Finance' | 'Executive',
  invoices: [] as unknown[],
  payments: [] as unknown[],
  financePending: false,
  financeError: false,
  receivablesPending: false,
  receivablesError: false,
  cashPending: false,
  cashError: false,
  invoiceError: false,
  paymentError: false,
  position: {
    receivablesCount: 0, receivablesUnknownCount: 0, overdue: [], overdueTotals: {}, overdueUnknownCount: 0,
    drafts: { canApprove: [], awaitingOther: [], all: [] }, toSend: [],
    unappliedPayments: [], unappliedTotals: {}, payables: [], payablesTotals: {}, payablesUnknownCount: 0,
    receivablesAgeing: { IDR: { notDue: 0, noDueDate: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 } },
    receivablesNoDueDateCounts: {},
    payablesAgeing: {},
  } as FinancePosition,
}));

vi.mock('@/src/hooks/useFinancePosition', () => ({
  useFinancePosition: () => ({ position: h.position, today: '2026-10-27', isPending: h.financePending, isError: h.financeError, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => ({ data: h.invoices, isPending: h.receivablesPending, isError: h.invoiceError, refetch: vi.fn() }),
  useIncomingPayments: () => ({ data: h.payments, isPending: h.cashPending, isError: h.paymentError, refetch: vi.fn() }),
}));
vi.mock('@/src/lib/finance/financePosition', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/finance/financePosition')>();
  return { ...actual, buildFinancePosition: () => h.position };
});
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrency: () => 'IDR',
  useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }),
}));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string) => h.role !== 'Executive' || action === 'view',
}));
vi.mock('@/pages/SalesInvoices', () => ({ default: () => { listMounts(); return <div data-testid="invoice-list" />; } }));
vi.mock('@/pages/IncomingPayments', () => ({ default: () => null }));

import ReceivablesPage from '../finance/ReceivablesPage';

const invoice = (over: Partial<SalesInvoiceRow> = {}): SalesInvoiceRow => ({
  id: 'invoice-1', org_id: 'org-1', project_id: 'project-1', erp_project: null, billing_kind: 'contract',
  customer_id: 'client-1', customer_name: 'Northwind', si_number: 'SI-1', reference_number: null,
  invoice_date: '2026-10-22', amount: 100, currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 0,
  erp_outstanding_amount: 100, status: 'Unpaid', erp_docstatus: 1, erp_modified: null,
  erp_amended_from: null, erp_cancelled_at: null, created_at: '2026-10-22T00:00:00Z',
  author_user_id: 'author-1', author_user_ids: ['author-1'], erp_payment_terms_days: 14,
  erp_due_date: null, received_date: null, efaktur_number: null, efaktur_date: null, ...over,
});

const payment = (over: Partial<IncomingPaymentRow> = {}): IncomingPaymentRow => ({
  id: 'payment-1', org_id: 'org-1', customer_id: 'client-1', customer_name: 'Northwind',
  sales_invoice_id: null, ip_number: 'IP-1', reference_number: null, date: '2026-10-05',
  amount: 150, currency: 'IDR', received_amount: 100, withheld_amount: 50,
  withholding_slip_number: null, allocation_details: [], status: 'Paid', erp_docstatus: 1,
  erp_modified: null, erp_amended_from: null, erp_cancelled_at: null, created_at: '2026-10-05T00:00:00Z',
  ...over,
});

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderPage(initialEntry = '/finance/receivables') {
  return render(
    <FinanceI18nTestProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes><Route path="/finance/receivables/:section?" element={<ReceivablesPage />} /></Routes>
        <LocationProbe />
      </MemoryRouter>
    </FinanceI18nTestProvider>,
  );
}

beforeEach(async () => {
  listMounts.mockClear();
  h.role = 'Finance';
  h.financePending = false;
  h.financeError = false;
  h.receivablesPending = false;
  h.receivablesError = false;
  h.cashPending = false;
  h.cashError = false;
  h.invoiceError = false;
  h.paymentError = false;
  h.invoices = [invoice(), invoice({ id: 'invoice-2', si_number: 'SI-2', invoice_date: '2026-10-01', erp_payment_terms_days: 14 })];
  h.payments = [
    payment(),
    payment({ id: 'payment-previous', date: '2026-09-05', amount: 40, received_amount: 40, withheld_amount: 0 }),
    payment({ id: 'payment-cancelled', date: '2026-10-06', amount: 999, received_amount: 999, cancelled_at: '2026-10-07T00:00:00Z' }),
    payment({ id: 'payment-scheduled', date: '2026-10-12', amount: 500, received_amount: 500, status: 'Scheduled' }),
  ];
  h.position = {
    receivablesCount: 2, receivablesUnknownCount: 0,
    overdue: [{ invoice: invoice({ id: 'overdue', erp_outstanding_amount: 10 }), daysOverdue: 5, outstanding: 1000 }],
    overdueTotals: { IDR: 1000 }, overdueUnknownCount: 0,
    drafts: { canApprove: [], awaitingOther: [], all: [] }, toSend: [], unappliedPayments: [], unappliedTotals: {},
    payables: [], payablesTotals: {}, payablesUnknownCount: 0,
    receivablesAgeing: { IDR: { notDue: 8000, noDueDate: 0, d1_30: 1000, d31_60: 0, d61_90: 0, over90: 1000 } },
    receivablesNoDueDateCounts: {},
    payablesAgeing: {},
  };
  await financeTestI18n.changeLanguage('en');
});

it('mounts the invoice list as soon as the invoices arrive, without waiting for the page to settle (#3757)', () => {
  const client = new QueryClient();
  const wrap = () => <QueryClientProvider client={client}><FinanceI18nTestProvider><MemoryRouter initialEntries={['/finance/receivables']}><AfterFirstDataContext.Provider value={false}><ReceivablesPage /></AfterFirstDataContext.Provider></MemoryRouter></FinanceI18nTestProvider></QueryClientProvider>;
  h.receivablesPending = true;
  const view = render(wrap());
  expect(listMounts).not.toHaveBeenCalled();
  h.receivablesPending = false;
  view.rerender(wrap());
  expect(listMounts).toHaveBeenCalled();
});

it('shows the list with its own loading rows at once on a later opening in the app', () => {
  h.receivablesPending = true;
  renderPage();
  expect(listMounts).toHaveBeenCalled();
});

// A figure tile: its label sits in the head row, the tile root is the head's parent.
const tile = (label: string) => screen.getByText(label).closest('[data-kpi-tile]') as HTMLElement;

describe('Receivables page', () => {
  it('T8 renders inside the list page template with one header and the actions in it', () => {
    renderPage();
    const headers = screen.getAllByTestId('list-page-header');
    expect(headers).toHaveLength(1);
    expect(headers[0]).toHaveTextContent('Receivables');
    expect(within(headers[0]).getByTestId('receivables-header-new-invoice')).toBeInTheDocument();
    // The page body sits on the same gutter as its title band: no extra inset of its own.
    expect(screen.getByRole('region', { name: 'Receivables figures' }).closest('.p-3')).toBeNull();
  });

  it('B6: keeps invoice figures visible while the payment read is pending', () => {
    h.financePending = true;
    h.cashPending = true;

    renderPage();

    expect(tile('Client balance')).toHaveTextContent(/IDR\s*100/);
    expect(within(tile('Received this month')).getByTestId('kpi-skeleton')).toBeInTheDocument();
  });

  it('AC-RET-005 owed includes the retention still held, which is shown as its own figure and kept out of the ages (#2625)', async () => {
    h.position = { ...h.position, receivablesRetentionHeld: { IDR: 5000 } };
    renderPage();
    expect(tile('Client balance')).toHaveTextContent(/IDR\s*150/);
    expect(screen.getByTestId('receivables-retention-held')).toHaveTextContent(/Retention held, not due until released: IDR\s*50/);
    await financeTestI18n.changeLanguage('id');
    expect(await screen.findByTestId('receivables-retention-held')).toHaveTextContent(/Retensi ditahan, belum jatuh tempo sampai dilepas/);
  });

  it('AC-RET-005 no retention held shows no retention line', () => {
    renderPage();
    expect(screen.queryByTestId('receivables-retention-held')).not.toBeInTheDocument();
  });

  it('B6: keeps cash visible while the invoice read is pending', () => {
    h.financePending = true;
    h.receivablesPending = true;

    renderPage();

    expect(tile('Received this month')).toHaveTextContent(/IDR\s*100/);
    expect(within(tile('Client balance')).getByTestId('kpi-skeleton')).toBeInTheDocument();
  });

  it('B6: payment failures leave invoice figures visible and do not show a zero cash figure', () => {
    h.financeError = true;
    h.paymentError = true;
    h.cashError = true;
    h.payments = [];

    renderPage();

    expect(tile('Client balance')).toHaveTextContent(/IDR\s*100/);
    expect(within(tile('Received this month')).queryAllByText(/IDR\s*0\b/)).toHaveLength(0);
    expect(screen.getByRole('alert')).toHaveTextContent('Finance activity could not be loaded.');
  });

  it('B6: invoice failures leave cash visible and do not show a stale owed figure', () => {
    h.financeError = true;
    h.invoiceError = true;
    h.receivablesError = true;

    renderPage();

    expect(within(tile('Client balance')).queryAllByText(/IDR\s*100\b/)).toHaveLength(0);
    expect(tile('Received this month')).toHaveTextContent(/IDR\s*100/);
    expect(screen.getByRole('alert')).toHaveTextContent('Finance activity could not be loaded.');
  });

  it('R2-P1b #4 explains that an unknown invoice balance was not reported', () => {
    h.invoices = [invoice({ erp_outstanding_amount: null })];
    h.position = {
      ...h.position,
      receivablesAgeing: {},
      receivablesUnknownCount: 1,
      overdueTotals: {},
      overdueUnknownCount: 1,
      overdue: [{ invoice: invoice({ erp_outstanding_amount: null }), daysOverdue: 119, outstanding: null }],
    };

    renderPage();

    const ageing = screen.getByRole('region', { name: /Client balances by age/ });
    const over90 = within(ageing).getByTestId('ageing-bucket-IDR-over90');
    expect(over90).toHaveTextContent('1 balance unknown');
    expect(over90).not.toHaveTextContent(/IDR\s?0\b/);
    expect(ageing).not.toHaveTextContent('No balances');
  });

  it('F7: an overdue receivable with an unknown balance is counted in its age bucket, never shown as zero', () => {
    const unknownInvoice = invoice({ id: 'unknown-overdue', erp_outstanding_amount: null });
    h.invoices = [unknownInvoice];
    h.position = {
      ...h.position,
      receivablesCount: 1,
      receivablesUnknownCount: 1,
      overdueUnknownCount: 1,
      overdue: [{ invoice: unknownInvoice, daysOverdue: 119, outstanding: null }],
      receivablesAgeing: { IDR: { notDue: 0, noDueDate: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 } },
    };

    renderPage();

    const ageing = screen.getByRole('region', { name: /Client balances by age/ });
    const over90 = within(ageing).getByTestId('ageing-bucket-IDR-over90');
    expect(over90).toHaveTextContent('1 balance unknown');
    expect(over90).not.toHaveTextContent(/IDR\s?0\b/);
  });

  it('F8: a known receivable without a due date has its own counted bucket and stays in owed total', () => {
    h.invoices = [invoice({ id: 'no-due-date', invoice_date: null, erp_payment_terms_days: null, erp_outstanding_amount: 100 })];
    h.position = {
      ...h.position,
      receivablesCount: 1,
      receivablesAgeing: { IDR: { notDue: 0, noDueDate: 10_000, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 } },
      receivablesNoDueDateCounts: { IDR: 1 },
    };

    renderPage();

    const ageing = screen.getByRole('region', { name: /Client balances by age/ });
    const noDueDate = within(ageing).getByTestId('ageing-bucket-IDR-noDueDate');
    expect(noDueDate).toHaveTextContent('No due date');
    expect(noDueDate).toHaveTextContent('1 invoice');
    expect(noDueDate.querySelector('.tabular-nums')).toHaveTextContent(/IDR\s?100\b/);
    expect(within(ageing).getByTestId('ageing-bucket-IDR-notDue')).toHaveTextContent(/IDR\s?0\b/);
    expect(tile('Client balance')).toHaveTextContent(/IDR\s?100/);
  });

  it('F4 identifies unknown due-soon balances without inventing zero', () => {
    h.invoices = [invoice({ erp_outstanding_amount: null })];
    renderPage();
    expect(screen.queryByText('Due in next 30 days')).not.toBeInTheDocument();
    expect(screen.getByTestId('figures-hidden')).toHaveTextContent('1 balance unknown');
  });

  it('shows zero for an empty due window and no payments this month', () => {
    h.invoices = [];
    h.payments = [];
    h.position = { ...h.position, receivablesCount: 0, receivablesAgeing: {}, overdue: [], overdueTotals: {} };
    renderPage();
    for (const label of ['Client balance', 'Overdue', 'Due in next 30 days', 'Received this month']) {
      expect(tile(label)).toHaveTextContent(/IDR\s*0/);
    }
  });

  it('hides unknown owed and overdue figures, with the overdue count in its age bucket', () => {
    h.invoices = [invoice({ erp_outstanding_amount: null })];
    h.position = { ...h.position, receivablesAgeing: {}, receivablesUnknownCount: 1, overdueTotals: {}, overdueUnknownCount: 1,
      overdue: [{ invoice: invoice({ erp_outstanding_amount: null }), daysOverdue: 5, outstanding: null }] };
    renderPage();
    expect(screen.queryByText('Client balance')).not.toBeInTheDocument();
    expect(screen.queryByText('Overdue')).not.toBeInTheDocument();
    expect(screen.getByTestId('figures-hidden')).toHaveTextContent('3 figures hidden: 1 balance unknown');
    const ageing = screen.getByRole('region', { name: /Client balances by age/ });
    expect(within(ageing).getByTestId('ageing-bucket-IDR-d1_30')).toHaveTextContent('1 balance unknown');
    // One line, not two: the bucket carries the count, so the chart's own preamble stays off.
    expect(within(ageing).getAllByText('1 balance unknown')).toHaveLength(1);
    // The overdue filter in the list is the one way in; no second "N overdue" line sits above it.
    expect(screen.queryByTestId('receivables-overdue-row')).toBeNull();
    expect(screen.queryByText(/Show all \d+ overdue/)).toBeNull();
  });

  it('uses the shared ageing and overdue totals; counts stay out of the money tiles', () => {
    renderPage();
    expect(tile('Client balance')).toHaveTextContent(/IDR\s*100/);
    expect(tile('Client balance')).toHaveTextContent('tax included');
    expect(tile('Client balance')).not.toHaveTextContent(/invoices?\b/);
    expect(tile('Overdue')).toHaveTextContent(/^Overdue.*IDR/);
    expect(tile('Overdue')).toHaveTextContent('10% of owed');
    expect(screen.queryByTestId('receivables-overdue-row')).toBeNull();
    // One currency needs no name above the bar; its amounts already carry it.
    const ageing = screen.getByRole('region', { name: /Client balances by age/ });
    expect(within(ageing).queryByText('IDR')).toBeNull();
  });

  it('shows whole-unit money for upcoming invoices and puts another currency on its own second line', () => {
    h.invoices = [
      invoice({ erp_outstanding_amount: 1250, amount: 1250 }),
      invoice({ id: 'invoice-usd', si_number: 'SI-USD', currency: 'USD', erp_outstanding_amount: 75, amount: 75 }),
    ];
    h.position = {
      ...h.position,
      receivablesAgeing: {
        IDR: { notDue: 90000, noDueDate: 0, d1_30: 10000, d31_60: 0, d61_90: 0, over90: 0 },
        USD: { notDue: 7500, noDueDate: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 },
      },
      overdueTotals: { IDR: 10000, USD: 5000 },
      overdue: [{ invoice: invoice({ id: 'late-idr' }), daysOverdue: 12, outstanding: 10000 }],
    };

    renderPage();

    expect(tile('Client balance')).toHaveTextContent(/IDR\s*1,000/);
    const owedOtherCurrency = within(tile('Client balance')).getByText(/^USD/);
    expect(owedOtherCurrency).toHaveClass('block');
    expect(owedOtherCurrency).not.toHaveTextContent('+');
    expect(tile('Due in next 30 days')).toHaveTextContent(/IDR\s*1,250/);
    expect(tile('Due in next 30 days')).toHaveTextContent(/next due/);
    const dueOtherCurrency = within(tile('Due in next 30 days')).getByText(/^USD/);
    expect(dueOtherCurrency).toHaveClass('block');
    expect(dueOtherCurrency).not.toHaveTextContent('+');
    expect(tile('Overdue')).toHaveTextContent('10% of owed');
    // A mixed-currency chart keeps the name above each bar, because the bars are told apart by it.
    const ageing = screen.getByRole('region', { name: /Client balances by age/ });
    expect(within(ageing).getByText('IDR')).toBeInTheDocument();
    expect(within(ageing).getByText('USD')).toBeInTheDocument();
  });

  it('F5 withholds unknown receipt amounts and comparisons while preserving known zero', () => {
    h.payments = [payment(), payment({ id: 'previous', date: '2026-09-05', received_amount: null })];
    const view = renderPage();
    expect(tile('Received this month')).toHaveTextContent(/IDR\s*100/);
    expect(tile('Received this month')).not.toHaveTextContent(/vs last month/);
    view.unmount();
    h.payments = [payment({ received_amount: null })];
    renderPage();
    expect(screen.queryByText('Received this month')).not.toBeInTheDocument();
    expect(screen.getByTestId('figures-hidden')).toHaveTextContent(/receipt.*unknown/i);
  });

  it('compares actual received cash month over month and excludes cancelled or scheduled rows', () => {
    renderPage();
    const cash = tile('Received this month');
    expect(cash).toHaveTextContent(/IDR\s*100/);
    // The value already holds this month's amount: the caption names only the change.
    const comparison = within(cash).getByText(/vs last month/);
    expect(comparison).toHaveTextContent('+IDR 60 vs last month');
    expect(comparison).not.toHaveTextContent('(');
    expect(cash).not.toHaveTextContent(/999/);
  });

  it('compares a foreign-currency receipt with the same currency in the prior month', () => {
    h.payments = [
      payment({ currency: 'USD', received_amount: 100 }),
      payment({ id: 'payment-previous', date: '2026-09-05', currency: 'USD', received_amount: 40 }),
    ];
    renderPage();
    expect(tile('Received this month')).toHaveTextContent(/\+\$60 vs last month/);
  });

  it.each([
    ['this month has a receipt', () => [payment()]],
    ['this month is empty too', () => []],
    ['this month has receipts in two currencies', () => [payment(), payment({ id: 'payment-usd', currency: 'USD' })]],
    ['last month holds only cancelled and scheduled payments', () => [
      payment(),
      payment({ id: 'previous-cancelled', date: '2026-09-05', cancelled_at: '2026-09-06T00:00:00Z' }),
      payment({ id: 'previous-scheduled', date: '2026-09-07', status: 'Scheduled' }),
    ]],
  ])('#2603 says nothing was received last month when %s', (_case, payments) => {
    h.payments = payments();
    renderPage();
    const cash = tile('Received this month');
    expect(within(cash).getByText('nothing received last month')).toBeInTheDocument();
    expect(cash).not.toHaveTextContent(/vs last month/);
  });

  it('#2603 says nothing was received last month in Indonesian', async () => {
    await financeTestI18n.changeLanguage('id');
    h.payments = [payment()];
    renderPage();
    expect(within(tile('Diterima bulan ini')).getByText('bulan lalu tidak ada')).toBeInTheDocument();
  });

  it.each([
    ['came in another currency', { currency: 'USD' }],
    ['has an unknown amount', { received_amount: null }],
  ])('#2603 does not say nothing was received when last month\'s receipt %s', (_case, over) => {
    h.payments = [payment(), payment({ id: 'payment-previous', date: '2026-09-05', ...over })];
    renderPage();
    expect(tile('Received this month')).not.toHaveTextContent(/nothing received/);
  });

  it('#2603 does not say nothing was received while payments load', () => {
    h.payments = [];
    h.cashPending = true;
    renderPage();
    expect(screen.queryByText('nothing received last month')).not.toBeInTheDocument();
  });

  it('shows a minus sign when received cash is below last month', () => {
    h.payments = [
      payment({ received_amount: 40 }),
      payment({ id: 'payment-previous', date: '2026-09-05', amount: 100, received_amount: 100, withheld_amount: 0 }),
    ];
    renderPage();

    expect(tile('Received this month')).toHaveTextContent(/−IDR\s*60 vs last month/);
  });

  it('O8: an unchanged month carries no sign', () => {
    h.payments = [payment(), payment({ id: 'payment-previous', date: '2026-09-05', amount: 100, received_amount: 100, withheld_amount: 0 })];
    renderPage();
    const delta = within(tile('Received this month')).getByText(/vs last month/);
    expect(delta).not.toHaveTextContent('+');
    expect(delta).not.toHaveTextContent('−');
  });

  it('F11: figure tiles show short amounts with the exact amount kept for screen readers', () => {
    h.position = { ...h.position, receivablesAgeing: { IDR: { notDue: 6_240_000_000, noDueDate: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 } } };
    renderPage();
    const strip = screen.getByRole('region', { name: 'Receivables figures' });
    const short = within(strip).getByText('IDR 62.4M');
    expect(short.getAttribute('title')).toMatch(/^IDR\s62,400,000$/);
    expect(within(strip).getByText(/^IDR\s62,400,000$/)).toHaveClass('sr-only');
  });

  it('offers Receive payment from both the invoices and the payments view', () => {
    renderPage();
    expect(screen.getByRole('button', { name: 'Receive payment' })).toBeInTheDocument();
  });

  it('keeps the invoices and payments view in the URL', async () => {
    const user = userEvent.setup();
    renderPage('/finance/receivables?view=payments&todo=unapplied');
    expect(screen.getByRole('link', { name: /Payments received · 4/ })).toHaveAttribute('aria-current', 'page');
    await user.click(screen.getByRole('link', { name: /Invoices · 2/ }));
    expect(screen.getByTestId('location')).toHaveTextContent('/finance/receivables/invoices?todo=unapplied');
  });

  it('places the two linked receivables sections above the figures', () => {
    renderPage('/finance/receivables?status=Unpaid');
    const nav = screen.getByRole('navigation', { name: 'Receivables list' });
    expect(within(nav).getByRole('link', { name: /Invoices · 2/ })).toHaveAttribute('href', '/finance/receivables/invoices?status=Unpaid');
    expect(within(nav).getByRole('link', { name: /Payments received · 4/ })).toHaveAttribute('href', '/finance/receivables/payments?status=Unpaid');
    expect(nav.compareDocumentPosition(screen.getByRole('region', { name: 'Receivables figures' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens the payments section directly by its route', () => {
    renderPage('/finance/receivables/payments?status=Paid');
    expect(screen.getByRole('link', { name: /Payments received · 4/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('location')).toHaveTextContent('/finance/receivables/payments?status=Paid');
  });

  it('keeps both receivables section routes in the finance shell', () => {
    for (const path of ['/finance/receivables/invoices', '/finance/receivables/payments']) {
      expect(railParentForPath(path)).toBe('/finance/receivables');
      expect(breadcrumbForPath(path).map((part) => part.label)).toEqual(['Finance', 'Receivables']);
    }
  });

  it('B4: keeps New invoice and Receive payment in the same header on both tabs', async () => {
    const user = userEvent.setup();
    const invoices = renderPage();
    const newInvoice = screen.getByRole('button', { name: /New invoice/i });
    const receivePayment = screen.getByRole('button', { name: 'Receive payment' });
    const headerActions = screen.getByTestId('receivables-header-new-invoice').parentElement!;
    expect(headerActions).toContainElement(newInvoice);
    expect(headerActions).toContainElement(receivePayment);
    await user.click(newInvoice);
    expect(screen.getByTestId('location')).toHaveTextContent('create=1');

    invoices.unmount();
    renderPage('/finance/receivables?view=payments');
    const paymentHeaderActions = screen.getByTestId('receivables-header-new-invoice').parentElement!;
    expect(paymentHeaderActions).toContainElement(screen.getByRole('button', { name: /New invoice/i }));
    expect(paymentHeaderActions).toContainElement(screen.getByRole('button', { name: 'Receive payment' }));
  });

  it('#2480 keeps the list, and the new invoice form in it, when the list removes `create` before its rows arrive', async () => {
    h.receivablesPending = true;
    render(
      <FinanceI18nTestProvider><AfterFirstDataContext.Provider value={false}>
        <MemoryRouter initialEntries={['/finance/receivables/invoices?create=1']}>
          <Routes><Route path="/finance/receivables/:section?" element={<ReceivablesPage />} /></Routes>
          <Link to="/finance/receivables/invoices">form opened</Link>
        </MemoryRouter>
      </AfterFirstDataContext.Provider></FinanceI18nTestProvider>,
    );
    const list = screen.getByTestId('invoice-list');
    await userEvent.click(screen.getByRole('link', { name: 'form opened' }));
    expect(screen.getByTestId('invoice-list')).toBe(list);
  });

  it('hides New invoice for an Executive', () => {
    h.role = 'Executive';
    renderPage();
    expect(screen.queryByRole('button', { name: /New invoice/i })).not.toBeInTheDocument();
  });
});

describe('#3541 first content', () => {
  const marker = () => document.querySelector('[data-first-content]')?.getAttribute('data-first-content');
  it.each([
    ['slow invoices', '/finance/receivables', { receivablesPending: true }, 'pending'],
    ['empty invoices', '/finance/receivables', { invoices: [] }, 'ready'],
    ['failed invoices', '/finance/receivables', { receivablesError: true }, undefined],
    ['slow payments behind the invoices view', '/finance/receivables', { cashPending: true }, 'ready'],
    ['slow payments', '/finance/receivables/payments', { cashPending: true }, 'pending'],
    ['failed payments', '/finance/receivables/payments', { paymentError: true }, undefined],
  ])('%s', (_name, path, state, expected) => {
    Object.assign(h, state, 'receivablesError' in state ? { invoiceError: true } : {});
    renderPage(path);
    expect(marker()).toBe(expected);
  });
});
