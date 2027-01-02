import { readFileSync } from 'node:fs';
import { addBuilderFilter } from '@/pages/__tests__/projectFilterBuilder.helpers';
import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import paymentListsEn from '@/public/locales/en/paymentLists.json';
import type { FinancePosition } from '@/src/lib/finance/financePosition';

const state = vi.hoisted(() => ({
  role: 'Finance',
  position: null as FinancePosition | null,
  financePending: false,
  financeError: false,
  payablesPending: false,
  payablesError: false,
  orgDayPending: false,
  orgDayError: false,
  exportXlsx: vi.fn(),
  erpDocuments: [] as unknown[],
  refetchProcurements: vi.fn(),
  refetchErp: vi.fn(),
  retryOrgDay: vi.fn(),
  matchOn: false,
  holds: null as Map<string, string> | null,
  fastTrack: [] as Array<{ procurement_id: string; tax_confirmed: boolean }>,
}));

vi.mock('@/src/auth/usePermission', () => ({
  // The page's own gate: finance.view, which the role inventory denies to Engineer; billMatch.view backs the hold read.
  usePermission: () => (action: string, entity: string) => state.role !== 'Engineer' && (entity === 'finance' || entity === 'billMatch') && action === 'view'
    || state.role === 'Finance' && entity === 'paymentList' && action === 'create',
}));
// C11: the channel reads lost their no-provider fallback, so these url/state suites pin them off explicitly
// (the payables channel columns themselves are proven by PayablesPage.paymentChannel.test.tsx).
vi.mock('@/src/hooks/usePaymentChannels', () => ({
  usePaymentChannelsOn: () => ({ on: false }),
  usePaymentChannelNames: () => ({ data: undefined }),
}));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  useFastTrackBills: () => ({ data: state.fastTrack }), usePaymentListMutations: () => ({}), usePaymentLists: () => ({}), usePaymentList: () => ({}),
}));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: true }) }));
vi.mock('@/src/hooks/useThreeWayMatch', () => ({
  useThreeWayMatchOn: () => ({ on: state.matchOn }),
  usePayablesHoldStates: () => ({ data: state.holds }),
}));

vi.mock('@/src/hooks/useFinancePosition', () => ({
  useFinancePosition: () => ({ position: state.position, isPending: state.financePending, isError: state.financeError, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({
    data: state.position?.payables.map(({ procurement, ageDays, amount }) => ({
      ...procurement,
      procurement_invoices: procurement.procurement_invoices?.length === 0 && amount === null ? [] : [{
        invoice_date: ageDays === null ? null : new Date(Date.parse(`2026-07-19T00:00:00Z`) - ageDays * 86_400_000).toISOString().slice(0, 10),
        amount: amount === null ? null : (amount / 100),
        erp_outstanding_amount: amount === null ? null : (amount / 100),
        status: (procurement.procurement_invoices as Array<{ status?: string }> | undefined)?.[0]?.status ?? 'Received',
      }, ...(procurement.procurement_invoices ?? []).slice(1)],
    })) ?? [],
    isPending: false,
    isError: false,
    refetch: state.refetchProcurements,
  }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({
    day: state.orgDayPending || state.orgDayError ? null : '2026-07-19',
    isPending: state.orgDayPending,
    isError: state.orgDayError,
    retry: state.retryOrgDay,
  }),
}));
vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: () => ({ data: state.erpDocuments, isPending: state.payablesPending, isError: state.payablesError, refetch: state.refetchErp }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => ({
    data: [{
      id: 'project-1',
      name: 'North project',
      short_name: 'North',
      code: 'PRJ-10',
      pmo_project_number: null,
      pm: { full_name: 'Dana Wibowo' },
    }],
  }),
}));
vi.mock('@/src/components/export/useExport', () => ({
  useExport: () => ({ exportXlsx: state.exportXlsx, busy: false }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }),
}));

import PayablesPage from './PayablesPage';

function payablesFixture(): FinancePosition {
  return {
    receivablesCount: 0, receivablesUnknownCount: 0,
    overdue: [],
    overdueTotals: {},
    overdueUnknownCount: 0,
    drafts: { canApprove: [], awaitingOther: [], all: [] },
    toSend: [],
    unappliedPayments: [],
    unappliedTotals: {},
    payables: [{
      procurement: {
        id: 'procurement-1',
        title: 'Equipment inspection',
        code: 'PR-104',
        status: 'Vendor Invoiced',
        vendor_id: 'supplier-1',
        vendor: { name: 'Sinar Supplier' },
        total_value: 62_400_000,
        currency: 'IDR',
        vendor_invoiced_at: null,
        updated_at: '2026-07-19T00:00:00Z',
        procurement_invoices: [{ invoice_date: '2026-04-10', amount: 62_400_000, erp_outstanding_amount: 62_400_000 }],
        project_id: 'project-1',
        project: { name: 'North project', short_name: 'North', code: 'PRJ-10', pmo_project_number: null },
      } as FinancePosition['payables'][number]['procurement'],
      ageDays: 100,
      amount: 6_240_000_000,
    }],
    payablesTotals: { IDR: 6_240_000_000 },
    payablesUnknownCount: 0,
    receivablesAgeing: {},
    payablesAgeing: { IDR: { d0_30: 0, d31_60: 0, d61_90: 0, over90: 6_240_000_000 } },
  };
}

function Location() {
  const location = useLocation();
  return <output aria-label="Current path">{`${location.pathname}${location.search}`}</output>;
}

function renderPage(role = 'Finance', position: FinancePosition = payablesFixture(), initialEntry = '/finance/payables') {
  state.role = role;
  state.position = position;
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/finance/payables" element={<><PayablesPage /><Location /></>} />
        <Route path="/procurement/:id" element={<><p>PROCUREMENT RECORD</p><Location /></>} />
        <Route path="/companies/:id" element={<p>SUPPLIER RECORD</p>} />
        <Route path="/" element={<><p>DASHBOARD</p><Location /></>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeAll(() => i18next.addResourceBundle('en', 'paymentLists', paymentListsEn, true, true));
beforeEach(() => {
  state.position = payablesFixture();
  state.financePending = false;
  state.financeError = false;
  state.payablesPending = false;
  state.payablesError = false;
  state.orgDayPending = false;
  state.orgDayError = false;
  state.erpDocuments = [];
  state.fastTrack = [];
  state.matchOn = false;
  state.holds = null;
  state.exportXlsx.mockClear();
  state.refetchProcurements.mockClear();
  state.refetchErp.mockClear();
  state.retryOrgDay.mockClear();
});

afterEach(() => {
  cleanup();
  state.role = 'Finance';
});

describe('Payables page', () => {
  it('groups the queue by the next step and opens the purchase from its review button', async () => {
    renderPage();
    expect(screen.getByText('Needs you')).toBeInTheDocument();
    expect(screen.getByText('North · Dana Wibowo')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Review: Sinar Supplier' }));
    expect(screen.getByText('PROCUREMENT RECORD')).toBeInTheDocument();
  });
  it('B5: renders payable figures while an unrelated finance position read is pending', () => {
    state.financePending = true;
    renderPage();

    // The figure tile and the age card both draw the short amount now (#3849).
    expect(screen.getAllByText('IDR 62.4M').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('table', { name: 'Supplier invoices waiting to be paid' })).toBeInTheDocument();
  });

  it('B5: shows the payable error when a payable source fails without reporting zero', () => {
    state.payablesError = true;
    renderPage();

    expect(screen.getAllByRole('alert').some((alert) => alert.textContent?.includes('Supplier invoices could not be loaded.'))).toBe(true);
    expect(screen.queryByText(/IDR 62\.4M/)).not.toBeInTheDocument();
    expect(screen.queryByText(/IDR\s*0\b/)).not.toBeInTheDocument();
  });

  it('retries procurement and accounting-system reads from the payable error', async () => {
    state.payablesError = true;
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getAllByRole('button', { name: 'Retry' })[0]!);

    expect(state.refetchProcurements).toHaveBeenCalledTimes(1);
    expect(state.refetchErp).toHaveBeenCalledTimes(1);
  });

  it('B5: shows the balance and table while organization-day ageing is pending', () => {
    state.orgDayPending = true;
    renderPage();

    expect(screen.getByText('IDR 62.4M')).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Sinar Supplier/ })).toHaveTextContent('62,400,000');
    expect(within(screen.getByRole('region', { name: 'Invoice age, by days' })).getByTestId('liststate-loading')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('100 days')).not.toBeInTheDocument();
  });

  it('B5: shows an ageing error while balance and table figures remain available', () => {
    state.orgDayError = true;
    renderPage();

    expect(screen.getByText('IDR 62.4M')).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Sinar Supplier/ })).toHaveTextContent('62,400,000');
    expect(screen.getAllByRole('alert').some((alert) => alert.textContent?.includes('Balance ageings could not be loaded.'))).toBe(true);
    expect(screen.queryByText('100 days')).not.toBeInTheDocument();
  });

  it('retries organization-day age data from the ageing error', async () => {
    state.orgDayError = true;
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(state.retryOrgDay).toHaveBeenCalledTimes(1);
  });

  it('keeps an active overdue filter in a loading state until age data arrives', () => {
    state.orgDayPending = true;
    renderPage('Finance', payablesFixture(), '/finance/payables?overdue=true');

    expect(screen.getByRole('button', { name: 'Overdue only' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('payables-overdue-toggle')).toHaveTextContent(/^Overdue only$/);
    expect(within(screen.getByTestId('finance-payables-table-card')).getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByText('No supplier invoices over 90 days match the current filters.')).not.toBeInTheDocument();
  });

  it('shows an age-filter error with its own retry and lets the user clear the filter', async () => {
    state.orgDayError = true;
    const user = userEvent.setup();
    renderPage('Finance', payablesFixture(), '/finance/payables?overdue=true');

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent('Balance ageings could not be loaded.');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(state.retryOrgDay).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Overdue only' }));
    expect(screen.getByRole('row', { name: /Sinar Supplier/ })).toBeInTheDocument();
  });

  it('keeps an active overdue filter clearable while the payable read is pending or failed', async () => {
    const user = userEvent.setup();
    state.payablesPending = true;
    const pendingView = renderPage('Finance', payablesFixture(), '/finance/payables?overdue=true');

    await user.click(screen.getByRole('button', { name: 'Overdue only' }));
    expect(new URLSearchParams(screen.getByRole('status', { name: 'Current path' }).textContent?.split('?')[1] ?? '').has('overdue')).toBe(false);
    pendingView.unmount();

    state.payablesPending = false;
    state.payablesError = true;
    renderPage('Finance', payablesFixture(), '/finance/payables?overdue=true');
    await user.click(screen.getByRole('button', { name: 'Overdue only' }));
    expect(new URLSearchParams(screen.getByRole('status', { name: 'Current path' }).textContent?.split('?')[1] ?? '').has('overdue')).toBe(false);
  });

  it('filters to overdue rows from the outlined Overdue only toggle, which is pressed and names its count', async () => {
    const base = payablesFixture();
    const recent = {
      ...base.payables[0],
      procurement: { ...base.payables[0].procurement, id: 'procurement-2', title: 'Crane rental', code: 'PR-105', vendor: { name: 'Bumi Rental' }, vendor_id: 'supplier-2' },
      ageDays: 12,
      amount: 2_000_000,
    } as FinancePosition['payables'][number];
    const user = userEvent.setup();
    renderPage('Finance', { ...base, payables: [base.payables[0], recent] });

    const toolbar = screen.getByTestId('list-page-toolbar');
    const toggle = within(toolbar).getByRole('button', { name: 'Overdue only · 1' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('row', { name: /Bumi Rental/ })).toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('row', { name: /Sinar Supplier/ })).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /Bumi Rental/ })).not.toBeInTheDocument();
  });

  it('B5: shows its loading state while the linked purchase read is pending', () => {
    state.payablesPending = true;
    renderPage();

    expect(screen.getByRole('heading', { name: 'Payables', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search payables' })).toBeInTheDocument();
    expect(screen.getByTestId('list-page-summary')).toHaveTextContent(/To pay suppliers.*Loading/);
    expect(screen.getByText('100 days')).toBeInTheDocument();
    expect(screen.queryByText(/IDR\s*0\b/)).not.toBeInTheDocument();
  });

  it('keeps Export disabled while the payable read is pending or failed', async () => {
    const user = userEvent.setup();
    state.payablesPending = true;
    renderPage();
    await user.click(screen.getByRole('button', { name: /export & import/i }));
    expect(await screen.findByRole('button', { name: 'Export' })).toBeDisabled();

    cleanup();
    state.payablesPending = false;
    state.payablesError = true;
    renderPage();
    await user.click(screen.getByRole('button', { name: /export & import/i }));
    expect(await screen.findByRole('button', { name: 'Export' })).toBeDisabled();
  });

  it('does not surface unrelated receivable errors as a payables table error', () => {
    state.financeError = true;
    renderPage();

    expect(screen.getByRole('row', { name: /Sinar Supplier/ })).toBeInTheDocument();
  });

  it('shows the age and overdue count for every invoice over 90 days', () => {
    const base = payablesFixture();
    const next = {
      ...base.payables[0],
      procurement: { ...base.payables[0].procurement, id: 'procurement-next', title: 'Inspection follow-up', code: 'PR-105' },
      ageDays: 95,
    } as FinancePosition['payables'][number];
    renderPage('Finance', { ...base, payables: [next, base.payables[0]] });

    const lateAges = screen.getAllByTestId('payables-late-age');
    expect(lateAges).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Overdue only · 2' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Invoice age' })).toBeVisible();
    expect(lateAges.map((row) => row.textContent)).toEqual(['100 days overdue', '95 days overdue']);
  });

  it('keeps the 30- and 90-day rows below the overdue cutoff and marks day 91 late', () => {
    const base = payablesFixture();
    const rowAtAge = (ageDays: number, supplier: string): FinancePosition['payables'][number] => ({
      ...base.payables[0]!,
      procurement: {
        ...base.payables[0]!.procurement,
        id: `procurement-${ageDays}`,
        vendor: { name: supplier },
        vendor_id: `supplier-${ageDays}`,
      },
      ageDays,
    });
    renderPage('Finance', {
      ...base,
      payables: [rowAtAge(30, 'Supplier 30'), rowAtAge(90, 'Supplier 90'), rowAtAge(91, 'Supplier 91')],
    });

    const age30 = screen.getByRole('row', { name: /Supplier 30/ });
    const age90 = screen.getByRole('row', { name: /Supplier 90/ });
    const age91 = screen.getByRole('row', { name: /Supplier 91/ });
    expect(age30).toHaveTextContent('30 days');
    expect(age90).toHaveTextContent('90 days');
    expect(age30).not.toHaveTextContent(/overdue/i);
    expect(age90).not.toHaveTextContent(/overdue/i);
    expect(age91).toHaveTextContent('91 days overdue');
    expect(screen.getByRole('button', { name: 'Overdue only · 1' })).toBeInTheDocument();
  });

  it('names the over-90 row late in words, not only in colour', () => {
    const base = payablesFixture();
    const warnRow = {
      ...base.payables[0],
      procurement: { ...base.payables[0].procurement, id: 'procurement-2', title: 'Crane rental', code: 'PR-105', vendor: { name: 'Bumi Rental' }, vendor_id: 'supplier-2' },
      ageDays: 40,
      amount: 2_000_000,
    } as FinancePosition['payables'][number];
    renderPage('Finance', { ...base, payables: [base.payables[0], warnRow] });

    const lateRow = screen.getByRole('row', { name: /Sinar Supplier/ });
    expect(lateRow).toHaveTextContent('100 days');
    expect(lateRow.textContent).toMatch(/100 days overdue/);

    // A 40-day invoice is amber, not overdue: the word is not painted on it.
    expect(screen.getByRole('row', { name: /Bumi Rental/ }).textContent).not.toMatch(/overdue/i);
  });

  it('AC-1405-PAY-001: shows one shared to-pay total, ageing and supplier/project context', () => {
    renderPage();

    expect(screen.getByRole('heading', { name: 'Payables', level: 1 })).toBeInTheDocument();
    expect(screen.getAllByText(/62,400,000/).length).toBeGreaterThan(0);
    expect(screen.getByText('Sinar Supplier')).toBeInTheDocument();
    expect(screen.getByText('PR-104')).toBeInTheDocument();
    expect(screen.getByText('North · Dana Wibowo')).toBeInTheDocument();
    expect(screen.getAllByText(/100 days/)).toHaveLength(2);
    expect(screen.getByText('Oldest invoice age')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Invoice age, by days/ })).toBeInTheDocument();
    expect(screen.queryByText(/Paid this month/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\.00\b/)).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Procurement' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Procurement title \+ code/ })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Invoice age' })).toBeInTheDocument();
    expect(screen.queryByText(/19 Jul/)).not.toBeInTheDocument();
    expect(screen.queryByText('—')).not.toBeInTheDocument();
    expect(screen.queryByText('How it is calculated')).not.toBeInTheDocument();
    // One help control for the page; no per-figure "?".
    expect(screen.queryAllByRole('button', { name: 'How this figure is calculated' })).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: /About Payables/ })).toHaveLength(1);
  });

  it('opens the page help with the invoice-age basis and tile definition', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: 'About Payables' }));
    expect(screen.getByText('Invoice age is counted from the supplier invoice date.')).toBeInTheDocument();
    expect(screen.getByText(/Unpaid supplier invoice balances/)).toBeInTheDocument();
  });

  it('F11: the to-pay figure is short with its exact amount kept, while the table total stays full', () => {
    renderPage();
    const figures = screen.getByRole('region', { name: 'Payables figures' });
    expect(within(figures).getByText('IDR 62.4M').getAttribute('title')).toMatch(/^IDR\s62,400,000$/);
    expect(within(screen.getByRole('table', { name: 'Supplier invoices waiting to be paid' })).getAllByText(/62,400,000/).length).toBeGreaterThan(0);
  });

  it('AC-1405-PAY-004: keeps search in the list toolbar, export in its menu, and the table in its own card', () => {
    renderPage();

    const tableCard = screen.getByTestId('finance-payables-table-card');
    expect(within(screen.getByTestId('list-page-toolbar')).getByRole('searchbox', { name: 'Search payables' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /export & import/i })).toBeInTheDocument();
    expect(tableCard).toContainElement(screen.getByRole('table', { name: 'Supplier invoices waiting to be paid' }));
    expect(tableCard).not.toContainElement(screen.getByRole('region', { name: 'Payables figures' }));
  });

  it('AC-1405-PAY-002: row activation opens procurement and selection exports only the selected rows', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('link', { name: /Open supplier invoice for Sinar Supplier/ }));
    expect(screen.getByRole('status', { name: 'Current path' })).toHaveTextContent('/procurement/procurement-1');
    cleanup();
    renderPage();
    await user.click(screen.getByRole('checkbox', { name: /Select supplier invoice/ }));
    await user.click(screen.getByRole('button', { name: 'Export selected' }));
    expect(state.exportXlsx).toHaveBeenCalledTimes(1);
    expect(state.exportXlsx.mock.calls[0][0]).toHaveLength(1);
  });

  it('selects every visible row for Export selected', async () => {
    const base = payablesFixture();
    const second = {
      ...base.payables[0],
      procurement: { ...base.payables[0].procurement, id: 'procurement-2', title: 'Crane rental', code: 'PR-105', vendor: { name: 'Bumi Rental' }, vendor_id: 'supplier-2' },
      ageDays: 75,
      amount: 2_000_000,
    } as FinancePosition['payables'][number];
    const user = userEvent.setup();
    renderPage('Finance', { ...base, payables: [base.payables[0], second] });

    await user.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    await user.click(screen.getByRole('button', { name: 'Export selected' }));

    expect(state.exportXlsx).toHaveBeenCalledTimes(1);
    expect(state.exportXlsx.mock.calls[0][0]).toHaveLength(2);
  });

  it('puts the selection in place of the search and the filters, with its number and its total', async () => {
    const user = userEvent.setup();
    renderPage('Finance');
    expect(screen.getByRole('searchbox', { name: 'Search payables' })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    const bar = screen.getByRole('group', { name: 'Selected purchases' });
    expect(bar).toHaveTextContent(/^1 selected · IDR/);
    expect(screen.queryByRole('searchbox', { name: 'Search payables' })).not.toBeInTheDocument();
    expect(screen.getByText('Only unpaid bills go on the list.')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    expect(screen.getByRole('searchbox', { name: 'Search payables' })).toBeInTheDocument();
  });

  it('exports every visible payable row from Export', async () => {
    const base = payablesFixture();
    const second = {
      ...base.payables[0],
      procurement: { ...base.payables[0].procurement, id: 'procurement-2', title: 'Crane rental', code: 'PR-105', vendor: { name: 'Bumi Rental' }, vendor_id: 'supplier-2' },
      ageDays: 12,
      amount: 2_000_000,
    } as FinancePosition['payables'][number];
    const user = userEvent.setup();
    renderPage('Finance', { ...base, payables: [base.payables[0], second] });

    await user.click(screen.getByRole('button', { name: /export & import/i }));
    await user.click(await screen.findByRole('button', { name: 'Export' }));

    expect(state.exportXlsx).toHaveBeenCalledTimes(1);
    expect(state.exportXlsx.mock.calls[0][0]).toHaveLength(2);
    expect(state.exportXlsx.mock.calls[0][0].map((row: FinancePosition['payables'][number]) => row.procurement.vendor?.name)).toEqual(['Sinar Supplier', 'Bumi Rental']);
  });

  it('opens the supplier from a row action menu', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Row actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Open supplier' }));

    expect(screen.getByText('SUPPLIER RECORD')).toBeInTheDocument();
  });

  it('opens procurement from a row action menu', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Row actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Open procurement' }));

    expect(screen.getByRole('status', { name: 'Current path' })).toHaveTextContent('/procurement/procurement-1');
  });

  it('AC-1405-PAY-003: Executive has read and export access without money actions', async () => {
    renderPage('Executive');

    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    expect(await screen.findByRole('button', { name: 'Export' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Record payment|Edit|Cancel|Pay supplier/i })).not.toBeInTheDocument();
  });

  it('sends a role without finance view back to the dashboard from the access-denied page', async () => {
    const user = userEvent.setup();
    renderPage('Engineer');

    expect(screen.queryByTestId('finance-payables-table-card')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to Dashboard' }));
    expect(screen.getByText('DASHBOARD')).toBeInTheDocument();
  });

  it('uses the supplier invoice empty state when no procurement is awaiting payment (ported from PayablesList)', () => {
    renderPage('Finance', { ...payablesFixture(), payables: [], payablesTotals: {}, payablesAgeing: {} });

    expect(screen.getByText('No supplier invoices waiting to be paid.')).toBeInTheDocument();
    expect(screen.getByText('To pay suppliers').parentElement?.parentElement).toHaveTextContent(/IDR\s*0/);
    expect(screen.queryByRole('link', { name: /Open supplier invoice for/ })).not.toBeInTheDocument();
  });

  it('SEC-RS-2 / C4: an unknown supplier balance is left out of its row and the total, counted, and explained once', () => {
    const base = payablesFixture();
    const unknownRow = {
      ...base.payables[0],
      procurement: { ...base.payables[0].procurement, id: 'procurement-2', title: 'Crane hire', code: 'PR-105', vendor: { name: 'Bumi Rental' }, vendor_id: 'supplier-2' },
      ageDays: 12,
      amount: null,
    } as FinancePosition['payables'][number];
    renderPage('Finance', { ...base, payables: [base.payables[0], unknownRow], payablesUnknownCount: 1 });

    const row = screen.getByRole('row', { name: /Bumi Rental/ });
    expect(row).not.toHaveTextContent(/IDR\s?0\b|Rp\s?0\b/);
    expect(row).not.toHaveTextContent('—');
    expect(screen.getAllByText(/1 invoice has no amount and is left out of the total/)).toHaveLength(1);
    expect(within(screen.getByRole('region', { name: /Invoice age, by days/ })).getByTestId('ageing-bucket-IDR-d0_30')).toHaveTextContent('1 balance unknown');
  });

  it('counts only known suppliers and names invoices with an unknown supplier', () => {
    const base = payablesFixture();
    const unknownSupplier = {
      ...base.payables[0],
      procurement: { ...base.payables[0].procurement, id: 'procurement-unknown-vendor', vendor: null, vendor_id: null },
      ageDays: null,
    } as FinancePosition['payables'][number];
    renderPage('Finance', { ...base, payables: [unknownSupplier] });

    const figures = screen.getByRole('region', { name: 'Payables figures' });
    expect(within(figures).getByText('1 invoice, supplier not recorded')).toBeInTheDocument();
    expect(within(figures).queryByText(/0 suppliers?/)).not.toBeInTheDocument();
  });

  it('L12(a): a supplier invoice kept in the accounting system shows the amount the procurement record shows', () => {
    const base = payablesFixture();
    const erpRow = {
      ...base.payables[0],
      procurement: { ...base.payables[0].procurement, id: 'procurement-erp', title: 'Inverter replacement, block B', code: 'RS1404-001', vendor: { name: 'SunVolt Modules' }, vendor_id: 'supplier-3', currency: 'USD', purchase_requests: [], purchase_orders: [], procurement_invoices: [], payments: [] },
      ageDays: 27,
      amount: null,
    } as FinancePosition['payables'][number];
    state.erpDocuments = [{ id: 'doc-1', doctype: 'Purchase Invoice', name: 'ACC-PINV-1', procurementId: 'procurement-erp', grandTotal: 62_000, outstanding: 62_000, currency: 'USD' }];
    renderPage('Finance', { ...base, payables: [base.payables[0], erpRow], payablesUnknownCount: 1 });

    expect(within(screen.getByRole('row', { name: /SunVolt Modules/ })).getByText('$62,000')).toBeInTheDocument();
    expect(screen.queryByText(/balances? unknown/)).not.toBeInTheDocument();
    expect(screen.getByTestId('list-page-summary')).toHaveTextContent('$62,000');
  });

  it('#2191: linked invoices in another currency than the purchase show, total and export under their own currency', async () => {
    const base = payablesFixture();
    const row = {
      ...base.payables[0],
      procurement: { ...base.payables[0].procurement, id: 'procurement-erp', title: 'Inverter replacement', code: 'PR-105', vendor: { name: 'Second Supplier' }, vendor_id: 'supplier-3', currency: 'IDR', procurement_invoices: [], payments: [] },
      ageDays: 27,
      amount: null,
    } as FinancePosition['payables'][number];
    state.erpDocuments = [
      { id: 'doc-1', doctype: 'Purchase Invoice', name: 'PINV-1', procurementId: 'procurement-erp', grandTotal: 62_000, outstanding: 62_000, currency: 'USD' },
      { id: 'doc-2', doctype: 'Purchase Invoice', name: 'PINV-2', procurementId: 'procurement-erp', grandTotal: 500_000, outstanding: 500_000, currency: 'IDR' },
    ];
    renderPage('Finance', { ...base, payables: [base.payables[0], row], payablesUnknownCount: 1 });

    const cells = within(screen.getByRole('row', { name: /Second Supplier/ }));
    expect(cells.getByText('$62,000')).toBeInTheDocument();
    expect(cells.getByText(/500,000/)).toBeInTheDocument();
    expect(cells.queryByText(/562,000/)).not.toBeInTheDocument();
    expect(screen.getByTestId('list-page-summary')).toHaveTextContent('$62,000');
    expect(screen.queryByText(/balances? unknown/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: 'Export' }));
    const [rows, columns] = state.exportXlsx.mock.calls[0] as [Array<{ procurement: { id: string } }>, Array<{ key: string; exportValue: (value: unknown) => unknown }>];
    const amount = columns.find((column) => column.key === 'amount')!;
    expect(amount.exportValue(rows.find((entry) => entry.procurement.id === 'procurement-erp'))).toBe('IDR 500000; USD 62000');
    expect(amount.exportValue(rows.find((entry) => entry.procurement.id === 'procurement-1'))).toBe(62_400_000);
  });

  it('L12(b): ageing places each invoice by its real age; an old invoice with an unknown balance is counted over 90 days, not in 0–30', () => {
    const base = payablesFixture();
    const old = { ...base.payables[0], procurement: { ...base.payables[0].procurement, id: 'procurement-old', vendor: { name: 'Old Supplier' } }, ageDays: 101, amount: null } as FinancePosition['payables'][number];
    const recent = { ...base.payables[0], ageDays: 15 };
    renderPage('Finance', {
      ...base,
      payables: [old, recent],
      payablesUnknownCount: 1,
      payablesAgeing: { IDR: { d0_30: 6_240_000_000, d31_60: 0, d61_90: 0, over90: 0 } },
    });

    const ageing = screen.getByRole('region', { name: /Invoice age, by days/ });
    expect(within(ageing).getByTestId('ageing-bucket-IDR-over90')).toHaveTextContent('1 balance unknown');
    expect(within(ageing).getByTestId('ageing-bucket-IDR-over90')).not.toHaveTextContent(/IDR\s?0\b/);
    expect(within(ageing).getByTestId('ageing-bucket-IDR-d0_30')).not.toHaveTextContent(/unknown/);
    expect(screen.getByRole('region', { name: 'Payables figures' })).toHaveTextContent('101 days');
  });
});

// plain-words C20-3a: the procurement line names what the payable is for. A record id fragment is
// not a procurement reference a person can act on, so the fallback is the supplier's name.
describe('Payables procurement reference (plain-words C20-3a)', () => {
  const UUID = '3f9a1b2c-4d5e-4f60-8a7b-9c0d1e2f3a4b';

  it('C20-3a: a payable with no procurement code shows its supplier name, never a record-id fragment', async () => {
    const user = userEvent.setup();
    const base = payablesFixture();
    const codeLess = {
      ...base.payables[0],
      procurement: {
        ...base.payables[0].procurement,
        id: UUID,
        code: null,
        vendor: { name: 'Bumi Rental' },
      },
    } as FinancePosition['payables'][number];
    renderPage('Finance', { ...base, payables: [codeLess] });

    const row = screen.getByRole('row', { name: /Bumi Rental/ });
    expect(row).not.toHaveTextContent('3f9a1b2c');

    await user.click(screen.getByRole('button', { name: /export & import/i }));
    await user.click(await screen.findByRole('button', { name: 'Export' }));
    const columns = state.exportXlsx.mock.calls[0][1] as Array<{ key: string; exportValue?: (row: unknown) => unknown }>;
    const procurementColumn = columns.find((column) => column.key === 'procurement')!;
    expect(procurementColumn.exportValue!(codeLess)).toBe('Equipment inspection · Bumi Rental');
  });

  it('C20-3a: with neither a code nor a supplier the procurement line shows the empty marker', () => {
    const base = payablesFixture();
    const bare = {
      ...base.payables[0],
      procurement: { ...base.payables[0].procurement, id: UUID, code: null, vendor: null, vendor_id: null },
    } as FinancePosition['payables'][number];
    renderPage('Finance', { ...base, payables: [bare] });

    const row = screen.getByRole('row', { name: /Equipment inspection/ });
    expect(row).not.toHaveTextContent('3f9a1b2c');
    expect(within(row).getAllByText('—').length).toBeGreaterThan(0);
  });
});

describe('#3232 payables bill status — column and filter', () => {
  const rowWith = (base: FinancePosition, id: string, supplier: string, invoices?: Array<Record<string, unknown>>): FinancePosition => {
    const row = {
      ...base.payables[0],
      procurement: {
        ...base.payables[0].procurement,
        id,
        vendor: { name: supplier },
        vendor_id: `supplier-${id}`,
        ...(invoices ? { procurement_invoices: invoices } : {}),
      },
      ageDays: 40,
      amount: 2_000_000,
    } as FinancePosition['payables'][number];
    return { ...base, payables: [row] };
  };

  beforeEach(() => {
    state.matchOn = true;
  });

  it('the status column names held, scheduled and awaiting payment', () => {
    const base = payablesFixture();
    state.holds = new Map([['p-held', 'INV-7']]);
    renderPage('Finance', {
      ...base,
      payables: [
        ...rowWith(base, 'p-held', 'Bumi Rental').payables,
        ...rowWith(base, 'p-sched', 'Cahaya Works', [{ invoice_date: '2026-06-10', amount: 2_000_000, erp_outstanding_amount: 2_000_000, status: 'Scheduled' }]).payables,
        ...rowWith(base, 'p-await', 'Sinar Supplier').payables,
      ],
    });

    expect(screen.getByRole('row', { name: /Bumi Rental/ })).toHaveTextContent('Held');
    expect(screen.getByRole('row', { name: /Bumi Rental/ })).toHaveTextContent('INV-7 is held by the match');
    expect(screen.getByRole('row', { name: /Cahaya Works/ })).toHaveTextContent('Scheduled');
    expect(screen.getByRole('row', { name: /Sinar Supplier/ })).toHaveTextContent('Awaiting payment');
  });

  it('says Ditahan and Supplier in Indonesian', () => {
    const { hub } = JSON.parse(readFileSync('public/locales/id/financeHub.json', 'utf8'));
    expect([hub.fix.payables.status.held, hub.supplier]).toEqual(['Ditahan', 'Supplier']);
  });

  it('says that the other bills of a held purchase wait too', () => {
    state.holds = new Map([['p-held', 'INV-7']]);
    const bill = { invoice_date: '2026-06-10', amount: 2_000_000, erp_outstanding_amount: null, status: null };
    renderPage('Finance', rowWith(payablesFixture(), 'p-held', 'Bumi Rental', [bill, bill]));
    expect(screen.getByRole('row', { name: /Bumi Rental/ })).toHaveTextContent('INV-7 is on hold. The other bills of this purchase are blocked');
  });

  it('counts the bills of a purchase that has more than one', () => {
    const bill = { invoice_date: '2026-06-10', amount: 2_000_000, erp_outstanding_amount: null, status: null };
    const base = payablesFixture();
    renderPage('Finance', { ...base, payables: [...rowWith(base, 'p-two', 'Bumi Rental', [bill, bill]).payables, ...rowWith(base, 'p-one', 'Sinar Supplier', [bill]).payables] });
    expect(screen.getByRole('row', { name: /Bumi Rental/ })).toHaveTextContent('2 bills');
    expect(screen.getByRole('row', { name: /Sinar Supplier/ })).not.toHaveTextContent('1 bill');
  });

  it('marks the amount of a fast track purchase as an estimate until its tax is confirmed', () => {
    state.fastTrack = [{ procurement_id: 'p-fast', tax_confirmed: false }, { procurement_id: 'p-done', tax_confirmed: true }];
    const base = payablesFixture();
    renderPage('Finance', { ...base, payables: [...rowWith(base, 'p-fast', 'Bumi Rental').payables, ...rowWith(base, 'p-done', 'Sinar Supplier').payables] });
    expect(screen.getByRole('row', { name: /Bumi Rental/ })).toHaveTextContent('Estimated, tax not confirmed');
    expect(screen.getByRole('row', { name: /Sinar Supplier/ })).not.toHaveTextContent('Estimated');
  });

  it('filters to one status from the Status chip, which owns its value in the URL', async () => {
    const user = userEvent.setup();
    const base = payablesFixture();
    state.holds = new Map([['p-held', 'INV-7']]);
    renderPage('Finance', {
      ...base,
      payables: [...rowWith(base, 'p-held', 'Bumi Rental').payables, ...rowWith(base, 'p-await', 'Sinar Supplier').payables],
    });

    await addBuilderFilter(user, 'Status', { value: 'Held' });

    expect(screen.getByRole('row', { name: /Bumi Rental/ })).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /Sinar Supplier/ })).not.toBeInTheDocument();
    expect(new URLSearchParams(screen.getByRole('status', { name: 'Current path' }).textContent?.split('?')[1] ?? '').get('status')).toBe('held');
  });

  it('reads no hold while the match is off, so no row reads held', () => {
    state.matchOn = false;
    state.holds = null;
    renderPage('Finance', rowWith(payablesFixture(), 'p-held', 'Bumi Rental'));

    expect(screen.getByRole('row', { name: /Bumi Rental/ })).toHaveTextContent('Awaiting payment');
  });

  it('an empty status filter names the absent thing, not the search', async () => {
    const user = userEvent.setup();
    state.holds = new Map([['procurement-1', 'INV-7']]);
    renderPage('Finance');

    await addBuilderFilter(user, 'Status', { value: 'Scheduled' });

    expect(screen.getByText('No supplier invoices match this status.')).toBeInTheDocument();
  });
});
