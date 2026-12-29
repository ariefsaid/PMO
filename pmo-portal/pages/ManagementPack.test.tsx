import React from 'react';
import { MemoryRouter } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ManagementPack } from '@/src/lib/reports/managementPack';

const state = vi.hoisted(() => ({ pack: null as ManagementPack | null, deliveryArgs: [] as string[][], refetch: vi.fn(), progressModalLoaded: false, isError: false }));

vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: null }) }));
vi.mock('@/src/hooks/useManagementPack', () => ({
  useManagementPack: () => ({ data: state.pack, isPending: false, isError: state.isError, error: null, refetch: state.refetch }),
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
      otherToDate: 0, invoicedToDate: 10_000, invoiceCountToDate: 0, unbilled: 0, remainingWork: null, leftToBill: null, basis: 'invoiced' }],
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
  it('a failed read keeps the six figures in place, each with Retry and no number', async () => {
    state.pack = null;
    state.isError = true;
    try {
      renderPage();
      const figures = screen.getByRole('region', { name: 'Report figures' });
      expect(within(figures).getAllByText('Could not be loaded')).toHaveLength(6);
      expect(figures.textContent).not.toMatch(/\d|—/);
      await userEvent.click(within(figures).getAllByRole('button', { name: 'Retry' })[0]);
      expect(state.refetch).toHaveBeenCalled();
    } finally {
      state.isError = false;
    }
  });

  it('the table heading has the same 16 px side padding as the filters above it', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: /Projects as at/ })).toHaveClass('px-4');
  });

  it('on a phone the figures sit under the title, before the table', () => {
    renderPage();
    const figures = screen.getByRole('region', { name: 'Report figures' });
    expect(figures.parentElement).not.toHaveClass('max-sm:order-1');
    expect(screen.getByTestId('management-pack-table-card').parentElement).not.toHaveClass('max-sm:order-first');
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

  it('AC-MONEY-DISPLAY: keeps unknown backlog separate from known zero unbilled and links to invoice review', async () => {
    renderPage();

    const figures = screen.getByRole('region', { name: 'Report figures' });
    // Unknown stays on its tile as a dash, and one page line explains it with a fix link.
    expect(screen.getByTestId('pack-figure-leftToBill')).toHaveTextContent('—');
    const hiddenLine = screen.getByTestId('figures-hidden');
    expect(hiddenLine).toHaveTextContent('1 figure unknown: Left to bill');
    // The known zero is in USD; no home-currency amount was supplied.
    expect(within(figures).getAllByText('USD 0', { exact: true }).length).toBeGreaterThan(0);
    expect(within(figures).queryByText('IDR 0', { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument();

    expect(hiddenLine).toHaveTextContent('A foreign-currency invoice needs reconciliation before this amount can be known.');
    expect(within(hiddenLine).getByRole('link', { name: 'Review invoices' })).toHaveAttribute('href', '/finance/receivables');
  });

  it('shows the invoiced basis and reports undated invoices', async () => {
    state.pack = { ...report(), undatedInvoiceCount: 2 };
    renderPage();

    const line = await screen.findByTestId('figures-hidden');
    expect(screen.getByTestId('pack-figure-earnedToDate')).toHaveTextContent('Follows invoiced amount');
    expect(line).toHaveTextContent('2 undated invoices are not included');
  });

  it('AC-2201-02: an invoice with no amount shows unknown billed figures and says why, never showing zero', async () => {
    state.pack = { ...report(), unpricedInvoices: [{ currency: 'USD', month, invoiceCount: 1 }], unpricedInvoiceCount: 1 };
    renderPage();

    const figures = await screen.findByLabelText('Report figures');
    expect(screen.getByTestId('pack-figure-billedWorkInPeriod')).toHaveTextContent('—');
    expect(screen.getByTestId('pack-figure-invoicedToDate')).toHaveTextContent('—');
    expect(within(figures).getByText('Opening invoiced')).toBeInTheDocument();
    const line = await screen.findByTestId('figures-hidden');
    expect(line).toHaveTextContent('An invoice in this period has no amount yet.');
  });

  it('AC-2201-02: a home-currency invoice with no amount leaves billed figures unknown even when another currency has a series', async () => {
    state.pack = { ...report(), unpricedInvoices: [{ currency: 'IDR', month, invoiceCount: 1 }], unpricedInvoiceCount: 1 };
    renderPage();

    const figures = await screen.findByLabelText('Report figures');
    expect(screen.getByTestId('pack-figure-billedWorkInPeriod')).toHaveTextContent('—');
    expect(screen.getByTestId('pack-figure-invoicedToDate')).toHaveTextContent('—');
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

  it('#3876 the row of a project whose invoice has no amount yet reads unknown with the reason, and the next project keeps its figure', async () => {
    const pack = report();
    state.pack = { ...pack, rows: [
      { ...pack.rows[0]!, key: 'p1|USD|contract', projectId: 'p1', projectName: 'Alpha', unpricedMonths: [month] },
      { ...pack.rows[0]!, key: 'p2|USD|contract', projectId: 'p2', projectName: 'Beta' },
    ] };
    renderPage();

    const projectTable = await screen.findByRole('table', { name: 'Project' });
    const cell = (name: string) => within(within(projectTable).getByText(name).closest('tr')!).getByTestId('pack-cell-invoicedToDate');
    expect(cell('Alpha')).toHaveTextContent('— An invoice in this period has no amount yet.');
    expect(cell('Beta')).toHaveTextContent('$100');
    expect(cell('Beta')).not.toHaveTextContent('—');
  });
});
