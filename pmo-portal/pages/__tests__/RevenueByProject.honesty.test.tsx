import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { buildManagementPack, type PackRow } from '@/src/lib/reports/managementPack';
import type { ManagementPackFacts } from '@/src/lib/db/managementPack';

/**
 * Regression guard for the live Reports surface that replaced Revenue by Project.
 * These checks keep its honest-money, per-currency and tax-basis behavior tied to the
 * component users now open; client receivables remain in the Receivables workspace.
 */
const h = vi.hoisted(() => ({
  query: { data: undefined as unknown, isPending: false, isError: false, error: null as unknown, refetch: vi.fn() },
  exportTable: vi.fn(),
  invoiceCountRows: [] as Array<Record<string, unknown>>,
  orgCurrency: { currency: 'IDR', isResolved: true, isError: false },
  capturedColumns: [] as Array<{ key: string; exportValue?: (row: PackRow) => unknown }>,
}));

vi.mock('@/src/components/templates/table/DataTable', async (orig) => {
  const actual = await orig<typeof import('@/src/components/templates/table/DataTable')>();
  return {
    ...actual,
    DataTable: (props: React.ComponentProps<typeof actual.DataTable>) => {
      h.capturedColumns = props.columns as Array<{ key: string; exportValue?: (row: unknown) => unknown }>;
      return <actual.DataTable {...props} />;
    },
  };
});

vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-fin', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useManagementPack', () => ({
  useManagementPack: () => h.query,
  useRecordProjectProgress: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({ useProjectsDelivery: () => ({ data: {} }) }));
// 3019: the pack carries manager names and invoice counts; neither whole list is read by the page.
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => { throw new Error('useProjects must not be called'); } }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useRevenuePerProject: () => { throw new Error('useRevenuePerProject must not be called'); },
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => h.orgCurrency }));
vi.mock('@/src/components/export/useExport', () => ({
  useExport: () => ({ exportTable: h.exportTable, exportXlsx: vi.fn(), busy: false }),
}));
vi.mock('@/src/components/reports/BoardPackAction', () => ({ BoardPackAction: () => null }));
vi.mock('@/src/components/reports/RecordProgressModal', () => ({ RecordProgressModal: () => null }));

import ManagementPack from '../ManagementPack';
import { BahasaProvider } from '../../test/bahasa';

const project = (id: string, name: string, currency: string, contract_net: number) => ({
  id, name, pmo_project_number: null, code: null, status: 'Ongoing Project', on_hand: true, currency, contract_net,
  start_date: null, end_date: null, project_manager_id: null, client_name: null,
});

const facts: ManagementPackFacts = {
  from: '2026-03-01', to: '2026-04-01', timezone: 'Asia/Jakarta', org_currency: 'IDR', undated_invoice_count: 0,
  projects: [project('p1', 'Alpha', 'IDR', 90_000_000), project('p2', 'Beta', 'USD', 20_000)],
  invoiced: [
    { project_id: 'p1', currency: 'IDR', month: '2026-04-01', net: 62_400_000, invoice_count: 1 },
    { project_id: 'p1', currency: 'USD', month: '2026-04-01', net: 1_250, invoice_count: 1 },
  ],
  invoiced_before: [],
  progress: [],
};

/** The pack with its invoice counts; `undefined` rows is a server that carries none. */
const packWith = (rows: Array<Record<string, unknown>> | undefined) => buildManagementPack({
  ...facts,
  ...(rows ? { invoice_counts: rows.map((r) => ({ project_id: r.project_id as string | null, currency: r.currency as string, invoice_count: r.invoice_count as number })) } : {}),
});

const renderPage = () => render(<MemoryRouter><ToastProvider><ManagementPack /></ToastProvider></MemoryRouter>);

beforeEach(() => {
  h.exportTable.mockReset();
  h.invoiceCountRows = [
    { project_id: 'p1', currency: 'IDR', invoice_count: 1 },
    { project_id: 'p1', currency: 'USD', invoice_count: 1 },
  ];
  h.query = { data: packWith(h.invoiceCountRows), isPending: false, isError: false, error: null, refetch: vi.fn() };
  h.orgCurrency = { currency: 'IDR', isResolved: true, isError: false };
});

describe('live Reports money honesty (adapted from RevenueByProject)', () => {
  it('shows an error without fabricated zero money when the report query fails', () => {
    h.query = { data: undefined, isPending: false, isError: true, error: new Error('network'), refetch: vi.fn() };
    renderPage();

    expect(screen.getByText("Reports could not be loaded.")).toBeInTheDocument();
    expect(screen.queryAllByTestId(/^pack-cell-/)).toHaveLength(0);
    expect(screen.queryByText(/\$0(?:\.00)?/)).not.toBeInTheDocument();
  });

  it('keeps project totals in their own currencies and states the report uses net amounts', () => {
    renderPage();

    const alphaRows = screen.getAllByRole('row').filter((row) => within(row).queryByText('Alpha'));
    expect(alphaRows).toHaveLength(2);
    expect(within(alphaRows[0]).getByTestId('pack-cell-invoicedToDate')).toHaveTextContent(/IDR\s?62,400,000/);
    expect(within(alphaRows[1]).getByTestId('pack-cell-invoicedToDate')).toHaveTextContent(/\$1,250/);
    // The page subtitle states the tax basis once for every figure on the page.
    expect(screen.getByText('excl. tax')).toBeVisible();
    expect(screen.queryByText(/\$63,401,250/)).not.toBeInTheDocument();
  });

  it('keeps unpaid client balances out of the Reports table and export', async () => {
    renderPage();

    expect(screen.queryByRole('columnheader', { name: /Unpaid by client/i })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Unpaid by client|Open AR/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Export' }));
    const [table] = h.exportTable.mock.calls[0];
    expect(table.header).not.toContain('Unpaid by client · incl. tax');
    expect(table.header).not.toContain('Unpaid by client');
  });

  it('AC-1540-01: shows no invoice count while the pack is still loading, never a false zero', () => {
    h.query = { data: undefined, isPending: true, isError: false, error: null, refetch: vi.fn() };
    renderPage();
    expect(screen.queryAllByTestId('pack-cell-invoices')).toHaveLength(0);
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('AC-1540-02: shows unavailable when the pack carries no invoice counts, offers retry, and recovers on success', async () => {
    const packRefetch = vi.fn();
    // A pack that carries no invoice counts (an older server)
    h.query = { data: packWith(undefined), isPending: false, isError: false, error: null, refetch: packRefetch };
    const { rerender } = renderPage();

    // Counts and totals explicitly say unavailable
    const invoiceCells = screen.getAllByTestId('pack-cell-invoices');
    expect(invoiceCells.length).toBeGreaterThan(0);
    for (const cell of invoiceCells) {
      expect(cell).toHaveTextContent('Unavailable');
    }
    const totalsRow = screen.getAllByRole('row').find((r) => within(r).queryByText(/Total · IDR/));
    expect(totalsRow).toBeDefined();
    expect(within(totalsRow!).getByText('Unavailable')).toBeInTheDocument();

    // Other columns remain intact
    const alphaRows = screen.getAllByRole('row').filter((row) => within(row).queryByText('Alpha'));
    expect(within(alphaRows[0]).getByTestId('pack-cell-invoicedToDate')).toHaveTextContent(/IDR\s?62,400,000/);

    // Accessible inline message and scoped retry button; no raw error message
    expect(screen.getByRole('status', { name: /unavailable/i })).toBeInTheDocument();
    expect(screen.queryByText(/network failed/i)).not.toBeInTheDocument();
    const retryBtn = screen.getByRole('button', { name: 'Retry invoice counts' });
    expect(retryBtn).toBeInTheDocument();

    // Clicking retry reads the pack again: the counts come with it
    await userEvent.setup().click(retryBtn);
    expect(packRefetch).toHaveBeenCalledTimes(1);

    // Failed retry: still no counts
    rerender(<MemoryRouter><ToastProvider><ManagementPack /></ToastProvider></MemoryRouter>);
    expect(screen.getAllByTestId('pack-cell-invoices')[0]).toHaveTextContent('Unavailable');
    expect(screen.getByRole('button', { name: 'Retry invoice counts' })).toBeInTheDocument();

    // Recovery: simulate success on rerender
    // p1 has entries for IDR and USD; p2 has NO revenueRow so it represents an absent successful bucket
    h.query = {
      data: packWith([
        { project_id: 'p1', currency: 'IDR', invoice_count: 5 },
        { project_id: 'p1', currency: 'USD', invoice_count: 2 },
      ]),
      isPending: false,
      isError: false,
      error: null,
      refetch: packRefetch,
    };
    rerender(<MemoryRouter><ToastProvider><ManagementPack /></ToastProvider></MemoryRouter>);

    // Scoped retry notice is gone
    expect(screen.queryByRole('button', { name: 'Retry invoice counts' })).not.toBeInTheDocument();
    expect(screen.queryByRole('status', { name: /unavailable/i })).not.toBeInTheDocument();

    // Correct per-project/currency values and true zero for absent bucket (Beta / p2)
    const updatedAlpha = screen.getAllByRole('row').filter((row) => within(row).queryByText('Alpha'));
    expect(within(updatedAlpha[0]).getByTestId('pack-cell-invoices')).toHaveTextContent('5');
    expect(within(updatedAlpha[1]).getByTestId('pack-cell-invoices')).toHaveTextContent('2');

    const betaRow = screen.getAllByRole('row').find((row) => within(row).queryByText('Beta'));
    expect(betaRow).toBeDefined();
    // Beta row has absent bucket in successful result -> true zero!
    expect(within(betaRow!).getByTestId('pack-cell-invoices')).toHaveTextContent('0');
  });

  it('AC-1540-03: toolbar and row-menu exports omit invoice count with and without counts in the pack; exportValue returns blank for unknown', async () => {
    const user = userEvent.setup();

    // 1. A pack without invoice counts
    h.query = { data: packWith(undefined), isPending: false, isError: false, error: null, refetch: vi.fn() };
    const { unmount: unmountError } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect(h.exportTable).toHaveBeenCalledTimes(1);
    const [toolbarTableError] = h.exportTable.mock.calls[0];
    expect(toolbarTableError.header).not.toContain('Invoices');
    expect(toolbarTableError.header).not.toContain('Invoice count');
    h.exportTable.mockClear();

    const alphaActionsError = screen.getAllByRole('button', { name: /Actions for Alpha/i });
    await user.click(alphaActionsError[0]);
    await user.click(screen.getByRole('menuitem', { name: 'Export current line' }));
    expect(h.exportTable).toHaveBeenCalledTimes(1);
    const [rowTableError] = h.exportTable.mock.calls[0];
    expect(rowTableError.header).not.toContain('Invoices');
    h.exportTable.mockClear();
    unmountError();

    // 2. A pack with invoice counts
    h.query = { data: packWith(h.invoiceCountRows), isPending: false, isError: false, error: null, refetch: vi.fn() };
    const { unmount: unmountSuccess } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect(h.exportTable).toHaveBeenCalledTimes(1);
    const [toolbarTableSuccess] = h.exportTable.mock.calls[0];
    expect(toolbarTableSuccess.header).not.toContain('Invoices');
    h.exportTable.mockClear();

    const alphaActionsSuccess = screen.getAllByRole('button', { name: /Actions for Alpha/i });
    await user.click(alphaActionsSuccess[0]);
    await user.click(screen.getByRole('menuitem', { name: 'Export current line' }));
    expect(h.exportTable).toHaveBeenCalledTimes(1);
    const [rowTableSuccess] = h.exportTable.mock.calls[0];
    expect(rowTableSuccess.header).not.toContain('Invoices');
    h.exportTable.mockClear();
    unmountSuccess();

    // 3. Exercised via captured column props
    const sampleRow: PackRow = {
      key: 'p1|IDR',
      kind: 'contract',
      projectId: 'p1',
      projectName: 'Alpha',
      projectNumber: null,
      clientName: null,
      projectManagerId: null,
      projectStatus: 'Ongoing Project',
      currency: 'IDR',
      contractNet: null,
      holdsContract: false,
      contractValueMissing: false,
      latestProgress: null,
      months: [],
    };
    const unmatchedRow: PackRow = {
      ...sampleRow,
      key: 'p-unknown|IDR',
      projectId: 'p-unknown',
    };

    h.query = { data: packWith(h.invoiceCountRows), isPending: false, isError: false, error: null, refetch: vi.fn() };
    const { unmount: unmountColSuccess } = renderPage();
    const invoiceColSuccess = h.capturedColumns.find((c) => c.key === 'invoiceCount');
    expect(invoiceColSuccess).toBeDefined();
    expect(invoiceColSuccess?.exportValue?.(sampleRow)).toBe(1);
    expect(invoiceColSuccess?.exportValue?.(unmatchedRow)).toBe(0);
    unmountColSuccess();

    // In error state, exportValue returns ''
    h.query = { data: packWith(undefined), isPending: false, isError: false, error: null, refetch: vi.fn() };
    const { unmount: unmountColErr } = renderPage();
    const invoiceColError = h.capturedColumns.find((c) => c.key === 'invoiceCount');
    expect(invoiceColError?.exportValue?.(sampleRow)).toBe('');
    unmountColErr();

  });

  it('AC-1540-04: a failed pack read and a pack without counts each retry the pack read; no raw network errors shown', async () => {
    const reportRefetch = vi.fn();
    const user = userEvent.setup();

    // Scenario A: Report read fails independently
    h.query = { data: undefined, isPending: false, isError: true, error: new Error('net::ERR_TIMED_OUT'), refetch: reportRefetch };
    const { unmount: unmountA } = renderPage();

    expect(screen.getByText("Reports could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText(/net::ERR_TIMED_OUT/)).not.toBeInTheDocument();
    expect(screen.queryAllByTestId(/^pack-cell-/)).toHaveLength(0);

    const reportRetry = screen.getAllByRole('button', { name: 'Retry' }).at(-1)!;
    await user.click(reportRetry);
    expect(reportRefetch).toHaveBeenCalledTimes(1);
    unmountA();

    // Scenario B: the pack carries no invoice counts
    h.query = { data: packWith(undefined), isPending: false, isError: false, error: null, refetch: reportRefetch };
    reportRefetch.mockClear();
    const { unmount: unmountB } = renderPage();

    // Pack data and report-only flow stay intact
    expect(screen.queryByText('Reports could not be loaded.')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('pack-cell-contract').length).toBeGreaterThan(0);

    // The invoice retry button reads the pack again
    const invoiceRetry = screen.getByRole('button', { name: 'Retry invoice counts' });
    await user.click(invoiceRetry);
    expect(reportRefetch).toHaveBeenCalledTimes(1);
    unmountB();
  });

  it('AC-1540-05: verifies Bahasa translations for the unavailable and retry states', async () => {
    const packRefetch = vi.fn();
    const user = userEvent.setup();

    // A pack without invoice counts, in Bahasa
    h.query = { data: packWith(undefined), isPending: false, isError: false, error: null, refetch: packRefetch };

    render(
      <BahasaProvider>
        <MemoryRouter>
          <ToastProvider>
            <ManagementPack />
          </ToastProvider>
        </MemoryRouter>
      </BahasaProvider>,
    );

    // Count cells and total show "Jumlah invoice tidak tersedia"
    const cells = screen.getAllByTestId('pack-cell-invoices');
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      expect(cell).toHaveTextContent('Jumlah invoice tidak tersedia');
    }
    const totalsRow = screen.getAllByRole('row').find((r) => within(r).queryByText(/Total · IDR/));
    expect(totalsRow).toBeDefined();
    expect(within(totalsRow!).getByText('Jumlah invoice tidak tersedia')).toBeInTheDocument();

    // Inline status and retry button in Bahasa
    expect(screen.getByRole('status', { name: 'Jumlah invoice tidak tersedia' })).toBeInTheDocument();
    const retryBtn = screen.getByRole('button', { name: 'Coba lagi jumlah invoice' });
    expect(retryBtn).toBeInTheDocument();
    await user.click(retryBtn);
    expect(packRefetch).toHaveBeenCalledTimes(1);

  });
});
