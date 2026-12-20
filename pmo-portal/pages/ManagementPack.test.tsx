import React from 'react';
import { MemoryRouter } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ManagementPack } from '@/src/lib/reports/managementPack';

const state = vi.hoisted(() => ({ pack: null as ManagementPack | null, deliveryArgs: [] as string[][], progressModalLoaded: false }));

vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: null }) }));
vi.mock('@/src/hooks/useManagementPack', () => ({
  useManagementPack: () => ({ data: state.pack, isPending: false, isError: false, error: null, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({ useProjectsDelivery: (ids: string[]) => { state.deliveryArgs.push(ids); return { data: {} }; } }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportTable: vi.fn(), busy: false }) }));
vi.mock('@/src/components/reports/RecordProgressModal', () => { state.progressModalLoaded = true; return { RecordProgressModal: () => null }; });

import ManagementPackPage from './ManagementPack';
import { useManagementPackEarned } from '@/src/hooks/useManagementPackEarned';

const month = '2026-10-01';
const report = (): ManagementPack => ({
  from: month,
  to: month,
  timezone: 'UTC',
  months: [month],
  rows: [{
    key: 'project|USD|contract', kind: 'contract', projectId: null, projectName: null, projectNumber: null,
    clientName: null, projectManagerId: null, projectStatus: null, currency: 'USD', contractNet: 100_000,
    holdsContract: true, contractValueMissing: false, latestProgress: null,
    months: [{ month, planned: 10_000, recognised: 10_000, invoiced: 10_000, invoiceCount: 0, recognisedToDate: 10_000,
      invoicedToDate: 10_000, invoiceCountToDate: 0, unbilled: 0, remainingWork: null, leftToBill: null, basis: 'invoiced' }],
  }],
  totals: [{ currency: 'USD', months: [{ month, planned: 10_000, recognised: 10_000, invoiced: 10_000, invoiceCount: 0,
    recognisedToDate: 10_000, invoicedToDate: 10_000, invoiceCountToDate: 0, unbilled: 0, remainingWork: null, leftToBill: null, leftToBillNoValue: 0 }] }],
  undatedInvoiceCount: 0,
  invoiceCounts: new Map(),
});

beforeEach(() => { state.pack = report(); state.deliveryArgs = []; });

const renderPage = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter><ManagementPackPage /></MemoryRouter>
    </QueryClientProvider>,
  );
};

describe('Management pack money display (#1260, #1437)', () => {
  it('heads the reports page above the card that holds the project table', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'Project' });
    expect(state.progressModalLoaded).toBe(false);
    // Reports is a dashboard page: its title sits on the page, the table sits in its own card.
    expect(screen.getByTestId('list-page-header').closest('[data-slot="card"]')).toBeNull();
    expect(screen.getByTestId('management-pack-table-card')).toContainElement(table);
  });
  it('leaves the earned-and-billed reads to their section below the table (read when it comes near or the browser is idle)', () => {
    vi.mocked(useManagementPackEarned).mockClear();
    state.pack = null;
    renderPage();
    expect(useManagementPackEarned).not.toHaveBeenCalled();
  });

  it('#2109 reads no delivery until the Record progress modal opens', () => {
    const pack = report();
    state.pack = { ...pack, rows: pack.rows.map((row) => ({ ...row, projectId: 'p1', projectName: 'Alpha' })) };
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ManagementPackPage /></MemoryRouter></QueryClientProvider>);
    expect(state.deliveryArgs.length).toBeGreaterThan(0);
    expect(state.deliveryArgs.every((ids) => ids.length === 0)).toBe(true);
  });

  it('AC-MONEY-DISPLAY: keeps unknown backlog separate from known zero unbilled and links to invoice review in Why', async () => {
    renderPage();

    const figures = screen.getByRole('region', { name: 'Report figures' });
    // Unknown is not a value: the backlog tile is hidden and one page line says why, with its fix link.
    expect(within(figures).queryByText('Left to bill')).not.toBeInTheDocument();
    const hiddenLine = screen.getByTestId('figures-hidden');
    expect(hiddenLine).toHaveTextContent('2 figures hidden · Why');
    expect(within(figures).queryByRole('status')).not.toBeInTheDocument();
    // The known zero is in USD; no home-currency amount was supplied.
    expect(within(figures).getAllByText('USD 0', { exact: true }).length).toBeGreaterThan(0);
    expect(within(figures).queryByText('IDR 0', { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument();

    await userEvent.click(within(hiddenLine).getByRole('button', { name: 'Why' }));
    expect(await screen.findByText('Left to bill excludes unreconciled foreign-currency invoices; their amounts are unknown.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review invoices' })).toHaveAttribute('href', '/finance/receivables');
  });

  it('reports missing progress and undated-invoice figures in the shared Why line', async () => {
    state.pack = { ...report(), undatedInvoiceCount: 2 };
    renderPage();

    const line = await screen.findByTestId('figures-hidden');
    expect(line).toHaveTextContent('Why');
    expect(line).not.toHaveTextContent('Without progress assessments, earned revenue follows invoiced revenue.');
    await userEvent.click(within(line).getByRole('button', { name: 'Why' }));
    expect(await screen.findByText('Without progress assessments, earned revenue follows invoiced revenue.')).toBeInTheDocument();
    expect(screen.getByText('2 undated invoices are excluded')).toBeInTheDocument();
  });

  it('AC-2201-02: an invoice with no amount hides the billed figures it falls in and says why, never showing zero', async () => {
    state.pack = { ...report(), unpricedInvoices: [{ currency: 'USD', month, invoiceCount: 1 }], unpricedInvoiceCount: 1 };
    renderPage();

    const figures = await screen.findByLabelText('Report figures');
    expect(within(figures).queryByText('Invoiced in period')).not.toBeInTheDocument();
    expect(within(figures).queryByText('Invoiced to date')).not.toBeInTheDocument();
    expect(within(figures).getByText('Opening invoiced')).toBeInTheDocument();
    const line = await screen.findByTestId('figures-hidden');
    await userEvent.click(within(line).getByRole('button', { name: 'Why' }));
    const reasons = (await screen.findAllByRole('listitem')).map((item) => item.textContent);
    expect(reasons).toContain('An invoice in this period has no amount yet.');
    expect(reasons).not.toContain('a foreign-currency invoice needs reconciliation');
  });

  it('AC-2201-02: a home-currency invoice with no amount hides the period tile even when another currency has a series', async () => {
    state.pack = { ...report(), unpricedInvoices: [{ currency: 'IDR', month, invoiceCount: 1 }], unpricedInvoiceCount: 1 };
    renderPage();

    const figures = await screen.findByLabelText('Report figures');
    expect(within(figures).queryByText('Invoiced in period')).not.toBeInTheDocument();
    expect(within(figures).queryByText('Invoiced to date')).not.toBeInTheDocument();
    expect(within(figures).getByText('Opening invoiced')).toBeInTheDocument();
  });

  it('AC-2201-01: billed work on a project the pack does not list counts in the invoiced-to-date tile', async () => {
    state.pack = { ...report(), billedHistory: [{ currency: 'EUR', net: 50_000, invoiceCount: 1 }] };
    renderPage();

    const figures = await screen.findByLabelText('Report figures');
    expect(within(figures).getByText('Invoiced to date')).toBeInTheDocument();
    expect(figures).toHaveTextContent(/EUR\s?500/);
  });

  it('AC-2201-02: a month with an invoice that has no amount reads unavailable in the monthly and per-currency totals, never a partial sum', async () => {
    state.pack = { ...report(), unpricedInvoices: [{ currency: 'USD', month, invoiceCount: 1 }], unpricedInvoiceCount: 1 };
    renderPage();

    const projectTable = await screen.findByRole('table', { name: 'Project' });
    const totalRow = within(projectTable).getByText('Total · USD').closest('tr')!;
    expect(totalRow).toHaveTextContent('An invoice in this period has no amount yet.');
    await userEvent.click(screen.getByRole('button', { name: /Show monthly totals/ }));
    const monthly = await screen.findByRole('table', { name: 'Monthly totals' });
    const monthRow = within(monthly).getAllByRole('row').find((row) => row.textContent?.includes('USD') && !row.querySelector('th'))!;
    expect(monthRow).toHaveTextContent('An invoice in this period has no amount yet.');
  });
});
