/**
 * Budget forecast (the Forecast view of the project Budget tab). Re-created after the #1402
 * restructure deleted the previous file: every behaviour it pinned that the new component still
 * offers is asserted here against the shipped component; the push-state behaviours moved with the
 * notice to `project-detail/budget/BudgetErpNotice.test.tsx`.
 *
 * Only the repository seam is mocked; the money rows use the RPC's real shapes.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { BudgetProjectionCellRow } from '@/src/lib/repositories/budgetProjection';
import type { BudgetProjectFiscalCalendar } from '@/src/lib/budget/budgetProjectFiscalCalendar';
import { buildBudgetProjectionCsv } from '@/src/lib/budget/budgetProjectionExport';
import enProjectTabs from '../public/locales/en/projectTabs.json';
import idProjectTabs from '../public/locales/id/projectTabs.json';

const { fetchMock, comparisonMock, upsertEtcMock, yearsMock, calendarMock, pmoCalendarMock, phasingMock, summaryMock, distributionMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  comparisonMock: vi.fn(),
  upsertEtcMock: vi.fn(),
  yearsMock: vi.fn(),
  calendarMock: vi.fn(),
  pmoCalendarMock: vi.fn(),
  phasingMock: vi.fn(),
  summaryMock: vi.fn(),
  distributionMock: vi.fn(),
}));

vi.mock('@/src/lib/repositories/budgetProjection', () => ({
  fetchBudgetProjection: fetchMock,
  fetchBudgetComparison: comparisonMock,
  upsertBudgetProjectionEtc: upsertEtcMock,
  listBudgetFiscalYears: yearsMock,
  fetchProjectFiscalCalendar: calendarMock,
  fetchPmoFiscalCalendar: pmoCalendarMock,
  fetchActiveBudgetCategoryPhasing: phasingMock,
  fetchFirstSpendingYear: summaryMock,
}));
vi.mock('@/src/hooks/useBudget', () => ({ useBudgetDistribution: distributionMock }));

import BudgetProjection from './BudgetProjection';
import type { BudgetProjectionExport } from '@/src/lib/budget/budgetProjectionExport';
import { useForecastEditor } from './budget-projection/useForecastEditor';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n } from '@/test/financeI18nTestInstance';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { formatDay } from '@/src/lib/format';

const EN_LOCALE = { locale: 'en', numberLocale: 'en-US', timezone: 'UTC' };
const ID_LOCALE = { locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' };
// A Jul–Jun client: the fiscal year is the NAME the client declared, never a calendar year.
const ERP_FISCAL_YEAR = '2025-2026';
const PRIOR_ERP_FISCAL_YEAR = '2024-2025';
const READ_AT = '2026-03-04T09:00:00.000Z';

const ROW: BudgetProjectionCellRow = {
  category: 'Labor',
  pmoBudgetAmount: 100000,
  actualsToDate: 40000,
  actualsAsOf: READ_AT,
  pmoEtc: 35000,
  projectedFinalCost: 75000,
  projectedVariance: 25000,
  // get_budget_projection returns utilization as a FRACTION: (actuals + ETC) / budget (0290).
  projectedUtilization: 0.75,
  attributionKnown: true,
};

const phasing = (years: Record<string, string[]>, unphased: Record<string, true> = {}) => ({ years, unphased });
const TWO_YEAR_PROJECT = { projectStartDate: '2025-07-01', projectEndDate: '2027-02-28' };
const setTwoYearCurrentCalendar = (names: [string, string] = ['FY-A', 'FY-B']) => {
  calendarMock.mockResolvedValue({
    status: 'resolved', project: { start: TWO_YEAR_PROJECT.projectStartDate, end: TWO_YEAR_PROJECT.projectEndDate },
    years: [
      { name: names[0], start: '2025-04-01', end: '2026-03-31' },
      { name: names[1], start: '2026-04-01', end: '2027-03-31' },
    ],
  });
};

type ForecastRenderOptions = { committedByCategory?: Record<string, number | null>; ledgerBasis?: 'erp' | 'pmo' | null; canEdit?: boolean; budgetCurrency?: string; onExport?: (payload: BudgetProjectionExport) => void; orgId?: string; projectId?: string; budgetVersionId?: string; budgetMode?: string; approvedBudgetYears?: string[]; projectStartDate?: string; projectEndDate?: string | null };
const forecastTree = (options: Required<ForecastRenderOptions>, queryClient: QueryClient, address = '/', extra: React.ReactNode = null) => (
  <FinanceI18nTestProvider>
    <MemoryRouter initialEntries={[address]}>
      {extra}
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <BudgetProjection
            projectId={options.projectId}
            budgetVersionId={options.budgetVersionId}
            orgId={options.orgId}
            projectStartDate={options.projectStartDate}
            projectEndDate={options.projectEndDate}
            budgetMode={options.budgetMode}
            approvedBudgetYears={options.approvedBudgetYears}
            currency="USD"
            budgetCurrency={options.budgetCurrency}
            canEdit={options.canEdit}
            committedByCategory={options.committedByCategory}
            canReadCommitments
            ledgerBasis={options.ledgerBasis}
            onAdjustInDraft={vi.fn()}
            onExport={options.onExport}
          />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>
  </FinanceI18nTestProvider>
);
const renderForecast = (input: ForecastRenderOptions = {}, address = '/', extra: React.ReactNode = null) => {
  const options: Required<ForecastRenderOptions> = {
    committedByCategory: input.committedByCategory ?? {},
    ledgerBasis: input.ledgerBasis ?? null,
    canEdit: input.canEdit ?? true,
    budgetCurrency: input.budgetCurrency ?? 'USD',
    onExport: input.onExport ?? vi.fn<(payload: BudgetProjectionExport) => void>(),
    orgId: input.orgId ?? 'org-1',
    projectId: input.projectId ?? 'proj-1',
    budgetVersionId: input.budgetVersionId ?? 'version-1',
    budgetMode: input.budgetMode ?? 'per_year',
    approvedBudgetYears: input.approvedBudgetYears ?? [],
    projectStartDate: input.projectStartDate ?? '2025-04-01',
    projectEndDate: input.projectEndDate === undefined ? '2026-03-31' : input.projectEndDate,
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = render(forecastTree(options, queryClient, address, extra));
  return {
    ...view,
    queryClient,
    rerenderForecast: (next: ForecastRenderOptions) => view.rerender(forecastTree({ ...options, ...next }, queryClient, address, extra)),
  };
};

const rowFor = async (category: string) => (await screen.findByRole('row', { name: new RegExp(category) }));

beforeEach(async () => {
  fetchMock.mockReset();
  comparisonMock.mockReset();
  upsertEtcMock.mockReset();
  yearsMock.mockReset();
  calendarMock.mockReset();
  phasingMock.mockReset();
  summaryMock.mockReset();
  summaryMock.mockResolvedValue(ERP_FISCAL_YEAR);
  distributionMock.mockReset();
  distributionMock.mockReturnValue({ data: null, isSuccess: true, isPending: false, isError: false, refetch: vi.fn() });
  yearsMock.mockResolvedValue([
    { fiscalYear: ERP_FISCAL_YEAR, hasActiveBudget: true },
  ]);
  calendarMock.mockResolvedValue({
    status: 'resolved', project: { start: '2025-04-01', end: '2026-03-31' },
    years: [{ name: ERP_FISCAL_YEAR, start: '2025-04-01', end: '2026-03-31' }],
  });
  // No PMO calendar unless a test sets one (#2329): the organization has not set its fiscal year.
  pmoCalendarMock.mockReset();
  pmoCalendarMock.mockImplementation(async () => ({ status: 'unresolved', project: { start: null, end: null } }));
  fetchMock.mockResolvedValue([ROW]);
  comparisonMock.mockImplementation(async (projectId: string, fiscalYear: string | null) => {
    const readProjection = fetchMock.getMockImplementation();
    const projections = readProjection ? await readProjection(projectId, fiscalYear ?? '') : [ROW];
    return (projections as BudgetProjectionCellRow[]).map((row) => ({
      category: row.category,
      budgetTotal: row.pmoBudgetAmount,
      recorded: row.actualsToDate,
      recordedAsOf: row.actualsAsOf,
      mapped: row.actualsToDate !== null,
      hasLedger: row.actualsAsOf !== null,
      remaining: row.pmoBudgetAmount === null || row.actualsToDate === null ? null : row.pmoBudgetAmount - row.actualsToDate,
      percentUsed: row.pmoBudgetAmount === null || row.pmoBudgetAmount === 0 || row.actualsToDate === null ? null : row.actualsToDate / row.pmoBudgetAmount,
    }));
  });
  phasingMock.mockResolvedValue(phasing({ Labor: [ERP_FISCAL_YEAR] }));
  upsertEtcMock.mockResolvedValue(undefined);
  setActiveLocale(EN_LOCALE);
  await financeTestI18n.changeLanguage('en');
});
afterEach(() => resetActiveLocale());

describe('BudgetProjection — the forward view (AC-BUD-050/051)', () => {
  it('#2108 the phasing read starts with the calendar read, not after it', async () => {
    calendarMock.mockImplementation(() => new Promise(() => {}));
    renderForecast();
    await waitFor(() => expect(phasingMock).toHaveBeenCalledTimes(1));
  });

  it('renders the category row: budget, recorded spending, projected final and remaining', async () => {
    renderForecast();
    const row = within(await rowFor('Labor'));
    expect(row.getByText('$100,000')).toBeInTheDocument();
    expect(row.getByText('$40,000')).toBeInTheDocument();
    expect(row.getByText('$75,000')).toBeInTheDocument();
    expect(row.getByText('$25,000')).toBeInTheDocument();
    expect(row.getByText('Watch')).toBeInTheDocument();
    expect(row.getByRole('progressbar', { name: /forecast utilization/i })).toHaveAttribute('aria-valuenow', '75');
  });

  it('keeps forecast inputs available and refuses comparisons across currency bases', async () => {
    const onExport = vi.fn<(payload: BudgetProjectionExport) => void>();
    renderForecast({ budgetCurrency: 'GBP', onExport });
    const row = within(await rowFor('Labor'));
    expect(row.getByText('£100,000')).toBeInTheDocument();
    expect(row.getByText('$40,000')).toBeInTheDocument();
    expect(row.getByText('$75,000')).toBeInTheDocument();
    expect(row.queryByText('$25,000')).not.toBeInTheDocument();
    expect(row.getByText('Unavailable')).toBeInTheDocument();
    expect(row.queryByRole('progressbar')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(onExport).toHaveBeenCalledWith({
      scope: { kind: 'year', year: ERP_FISCAL_YEAR },
      rows: [expect.objectContaining({ projectedVariance: null, projectedUtilization: null })],
    });
    await userEvent.click(screen.getByRole('row', { name: /Labor/ }));
    const drawer = screen.getByRole('dialog', { name: 'Labor' });
    expect(within(drawer).getByText('£100,000')).toBeInTheDocument();
    expect(within(drawer).queryByText('$25,000')).not.toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit cost to finish' }));
    const input = screen.getByRole('textbox', { name: 'Cost to finish for Labor' });
    await userEvent.clear(input);
    await userEvent.type(input, '45000');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(upsertEtcMock).toHaveBeenCalledWith('proj-1', ERP_FISCAL_YEAR, 'Labor', 45000));
  });

  it('exports the same currency-safe all-years CSV from the table and category drawer', async () => {
    const user = userEvent.setup();
    setTwoYearCurrentCalendar();
    yearsMock.mockResolvedValue([
      { fiscalYear: 'FY-A', hasActiveBudget: true },
      { fiscalYear: 'FY-B', hasActiveBudget: false },
    ]);
    comparisonMock.mockResolvedValue([{
      category: 'Labor', budgetTotal: 100, recorded: 40, recordedAsOf: READ_AT,
      mapped: true, hasLedger: true, remaining: 60, percentUsed: 0.4,
    }]);
    const csv: string[] = [];
    const onExport = vi.fn((payload: BudgetProjectionExport) => {
      csv.push(buildBudgetProjectionCsv(payload, {
        budgetCurrency: 'GBP', projectCurrency: 'USD', categoryLabel: (category) => category,
      }));
    });

    renderForecast({ ...TWO_YEAR_PROJECT, budgetCurrency: 'GBP', onExport });
    await rowFor('Labor');
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect(csv[0]).toContain('"Approved total (GBP)","Budget source","Recorded to date (USD)"');
    expect(csv[0]).toContain('"Remaining (Unavailable across currencies)","% recorded (Unavailable across currencies)"');
    expect(csv[0]).toContain('"All years (project to date)","","Labor","100","Active budget version","40","ERP ledger","2026-03-04T09:00:00.000Z","",""');
    expect(csv[0]).not.toContain('"60"');

    await user.click(screen.getByRole('button', { name: 'Open Labor budget comparison' }));
    const drawer = screen.getByRole('dialog', { name: 'Labor' });
    await user.click(within(drawer).getByRole('button', { name: 'Export' }));
    expect(csv).toHaveLength(2);
    expect(csv[1]).toContain('"All years (project to date)","","Labor","100","Active budget version","40","ERP ledger","2026-03-04T09:00:00.000Z","",""');
    expect(csv[1]).not.toContain('"60"');
  });

  it('does not export cached comparison rows hidden by a failed refetch', async () => {
    const user = userEvent.setup();
    setTwoYearCurrentCalendar();
    yearsMock.mockResolvedValue([
      { fiscalYear: 'FY-A', hasActiveBudget: true },
      { fiscalYear: 'FY-B', hasActiveBudget: false },
    ]);
    const priorRows = [{
      category: 'Labor' as const, budgetTotal: 100, recorded: 40, recordedAsOf: READ_AT,
      mapped: true, hasLedger: true, remaining: 60, percentUsed: 0.4,
    }];
    comparisonMock.mockResolvedValue(priorRows);
    const onExport = vi.fn<(payload: BudgetProjectionExport) => void>();
    const view = renderForecast({ ...TWO_YEAR_PROJECT, onExport });
    await rowFor('Labor');
    await user.click(screen.getByRole('button', { name: 'Open Labor budget comparison' }));
    expect(screen.getByRole('dialog', { name: 'Labor' })).toBeInTheDocument();

    const key = view.queryClient.getQueryCache().getAll().find((query) =>
      query.queryKey[0] === 'budget-comparison' && query.queryKey.includes(JSON.stringify({ kind: 'all' })))!.queryKey;
    comparisonMock.mockRejectedValueOnce(new Error('offline'));
    await act(async () => { await view.queryClient.invalidateQueries({ queryKey: key, exact: true }); });

    expect(await screen.findByText('Forecast could not be loaded.')).toBeInTheDocument();
    expect(view.queryClient.getQueryData(key)).toEqual(priorRows);
    expect(screen.queryByRole('dialog', { name: 'Labor' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
    expect(onExport).not.toHaveBeenCalled();
  });

  it('Forecast Retry refetches the failed comparison read, not the separate calendar read', async () => {
    calendarMock.mockRejectedValue(new Error('calendar offline'));
    comparisonMock.mockRejectedValue(new Error('comparison offline'));
    renderForecast();

    expect(await screen.findByText('Forecast could not be loaded.')).toBeInTheDocument();
    const retries = within(screen.getByTestId('budget-forecast-view')).getAllByRole('button', { name: 'Retry' });
    const calendarCalls = calendarMock.mock.calls.length;
    const yearsCalls = yearsMock.mock.calls.length;
    const projectionCalls = fetchMock.mock.calls.length;
    const comparisonCalls = comparisonMock.mock.calls.length;

    await userEvent.click(retries[retries.length - 1]);

    await waitFor(() => expect(comparisonMock).toHaveBeenCalledTimes(comparisonCalls + 1));
    expect(calendarMock).toHaveBeenCalledTimes(calendarCalls);
    expect(yearsMock).toHaveBeenCalledTimes(yearsCalls);
    expect(fetchMock).toHaveBeenCalledTimes(projectionCalls);
  });

  it('AC-015 reloads comparison money when the active version or organisation changes', async () => {
    setTwoYearCurrentCalendar();
    yearsMock.mockResolvedValue([
      { fiscalYear: 'FY-A', hasActiveBudget: true },
      { fiscalYear: 'FY-B', hasActiveBudget: false },
    ]);
    comparisonMock
      .mockResolvedValueOnce([{ category: 'Labor', budgetTotal: 100, recorded: 10, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 90, percentUsed: 0.1 }])
      .mockResolvedValueOnce([{ category: 'Labor', budgetTotal: 200, recorded: 10, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 190, percentUsed: 0.05 }])
      .mockResolvedValueOnce([{ category: 'Labor', budgetTotal: 300, recorded: 10, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 290, percentUsed: 0.03 }]);
    const view = renderForecast({ ...TWO_YEAR_PROJECT, budgetVersionId: 'active-one' });
    expect(await rowFor('Labor')).toHaveTextContent('$100');

    view.rerenderForecast({ budgetVersionId: 'active-two' });
    await waitFor(() => expect(screen.getByRole('row', { name: /Labor/ })).toHaveTextContent('$200'));

    view.rerenderForecast({ orgId: 'org-two' });
    await waitFor(() => expect(screen.getByRole('row', { name: /Labor/ })).toHaveTextContent('$300'));
    expect(comparisonMock).toHaveBeenCalledTimes(3);
    expect(comparisonMock).toHaveBeenCalledTimes(3);
  });

  it('H-4 uses the client-listed fiscal year instead of the calendar year', async () => {
    renderForecast();
    await rowFor('Labor');
    expect(fetchMock).toHaveBeenCalledWith('proj-1', ERP_FISCAL_YEAR);
    expect(fetchMock).not.toHaveBeenCalledWith('proj-1', String(new Date().getFullYear()));
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'year', year: ERP_FISCAL_YEAR }));
  });

  it('AC-013 defaults a multi-year project to All years and loads comparison without a successful push', async () => {
    setTwoYearCurrentCalendar(['FY-2027', 'FY-2028']);
    yearsMock.mockResolvedValue([
      { fiscalYear: 'FY-2028', hasActiveBudget: false },
      { fiscalYear: 'FY-2027', hasActiveBudget: true },
    ]);
    comparisonMock.mockResolvedValue([{
      category: 'Labor', budgetTotal: 125000, recorded: 40000, recordedAsOf: READ_AT,
      mapped: true, hasLedger: true, remaining: 85000, percentUsed: 0.32,
    }]);
    renderForecast(TWO_YEAR_PROJECT);
    expect(await rowFor('Labor')).toHaveTextContent('$125,000');
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'all' }));
    expect(screen.getByRole('columnheader', { name: /Recorded spending as a share/ })).toBeInTheDocument();
    expect(screen.getByText('% recorded', { selector: 'dt' }).parentElement).toHaveTextContent('32%');
    expect(screen.queryByRole('columnheader', { name: 'Cost to finish' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Forecast final' })).not.toBeInTheDocument();
    expect(comparisonMock).toHaveBeenCalledWith('proj-1', null);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('AC-013 defaults from two resolved current years even when the second year has no observed ledger or push row', async () => {
    yearsMock.mockResolvedValue([]);
    calendarMock.mockResolvedValue({
      status: 'resolved', project: { start: '2025-07-01', end: '2027-02-28' },
      years: [
        { name: 'FY-client-one', start: '2025-04-01', end: '2026-03-31' },
        { name: 'FY-client-two', start: '2026-04-01', end: '2027-03-31' },
      ],
    });
    comparisonMock.mockResolvedValue([{ category: 'Labor', budgetTotal: 100, recorded: 20, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 80, percentUsed: 0.2 }]);
    renderForecast({ projectStartDate: '2025-07-01', projectEndDate: '2027-02-28' });
    await rowFor('Labor');
    const select = screen.getByRole('combobox', { name: 'Fiscal year' });
    expect(select).toHaveValue(JSON.stringify({ kind: 'all' }));
    expect(screen.getByRole('option', { name: 'FY-client-one · current' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'FY-client-two · current' })).toBeInTheDocument();
    expect(calendarMock).toHaveBeenCalledWith('proj-1');
  });

  it('AC-013 retains old approved years as historical when project dates move and defaults to the new current year', async () => {
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-approved-old', hasActiveBudget: true }]);
    calendarMock
      .mockResolvedValueOnce({ status: 'resolved', project: { start: '2025-04-01', end: '2026-03-31' }, years: [{ name: 'FY-current-old', start: '2025-04-01', end: '2026-03-31' }] })
      .mockResolvedValueOnce({ status: 'resolved', project: { start: '2026-04-01', end: '2027-03-31' }, years: [{ name: 'FY-current-new', start: '2026-04-01', end: '2027-03-31' }] });
    comparisonMock.mockResolvedValue([{ category: 'Labor', budgetTotal: 100, recorded: 20, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 80, percentUsed: 0.2 }]);
    const view = renderForecast();
    await rowFor('Labor');
    const select = screen.getByRole('combobox', { name: 'Fiscal year' });
    expect(select).toHaveValue(JSON.stringify({ kind: 'year', year: 'FY-current-old' }));
    expect(screen.getByRole('option', { name: 'FY-approved-old · approved / historical' })).toBeInTheDocument();

    view.rerenderForecast({ projectStartDate: '2026-04-01', projectEndDate: '2027-03-31' });
    await waitFor(() => expect(select).toHaveValue(JSON.stringify({ kind: 'year', year: 'FY-current-new' })));
    expect(screen.getByRole('option', { name: 'FY-approved-old · approved / historical' })).toBeInTheDocument();
    expect(calendarMock).toHaveBeenCalledTimes(2);
    expect(calendarMock).toHaveBeenNthCalledWith(2, 'proj-1');
  });

  it('does not keep a cached current-year default while its calendar read is refreshing', async () => {
    setTwoYearCurrentCalendar();
    yearsMock.mockResolvedValue([]);
    comparisonMock.mockResolvedValue([{ category: 'Labor', budgetTotal: 100, recorded: 20, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 80, percentUsed: 0.2 }]);
    const view = renderForecast(TWO_YEAR_PROJECT);
    await rowFor('Labor');
    const select = screen.getByRole('combobox', { name: 'Fiscal year' });
    expect(select).toHaveValue(JSON.stringify({ kind: 'all' }));

    let finishCalendarRead!: (value: BudgetProjectFiscalCalendar) => void;
    calendarMock.mockImplementationOnce(() => new Promise((resolve) => { finishCalendarRead = resolve; }));
    const calendarKey = view.queryClient.getQueryCache().getAll().find((query) => query.queryKey[0] === 'budget-project-calendar')!.queryKey;
    void view.queryClient.invalidateQueries({ queryKey: calendarKey, exact: true });
    await waitFor(() => expect(calendarMock).toHaveBeenCalledTimes(2));

    expect(select).toHaveValue('unresolved');
    expect(screen.queryByRole('row', { name: /Labor/ })).not.toBeInTheDocument();
    await act(async () => finishCalendarRead({
      status: 'resolved', project: { start: TWO_YEAR_PROJECT.projectStartDate, end: TWO_YEAR_PROJECT.projectEndDate },
      years: [
        { name: 'FY-A', start: '2025-04-01', end: '2026-03-31' },
        { name: 'FY-B', start: '2026-04-01', end: '2027-03-31' },
      ],
    }));
    expect(await rowFor('Labor')).toBeInTheDocument();
  });

  it('leaves a mismatched server date basis unresolved and refetches before defaulting the scope', async () => {
    yearsMock.mockResolvedValue([]);
    calendarMock
      .mockResolvedValueOnce({ status: 'resolved', project: { start: '2024-04-01', end: '2025-03-31' }, years: [{ name: 'FY-stale', start: '2024-04-01', end: '2025-03-31' }] })
      .mockResolvedValueOnce({ status: 'resolved', project: { start: '2025-04-01', end: '2026-03-31' }, years: [{ name: 'FY-current', start: '2025-04-01', end: '2026-03-31' }] });
    comparisonMock.mockResolvedValue([{ category: 'Labor', budgetTotal: 100, recorded: 20, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 80, percentUsed: 0.2 }]);
    renderForecast();
    await rowFor('Labor');
    expect(calendarMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'year', year: 'FY-current' }));
    expect(screen.queryByRole('option', { name: 'FY-stale · current' })).not.toBeInTheDocument();
  });

  it('a calendar basis that still mismatches after the one refetch falls back to observed years with the notice, never an endless load', async () => {
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-approved', hasActiveBudget: true }]);
    calendarMock.mockResolvedValue({ status: 'resolved', project: { start: '2024-04-01', end: '2025-03-31' }, years: [{ name: 'FY-stale', start: '2024-04-01', end: '2025-03-31' }] });
    renderForecast();
    await rowFor('Labor');
    expect(calendarMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'year', year: 'FY-approved' }));
    expect(screen.getByText('Current fiscal calendar could not be resolved.')).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'FY-stale · current' })).not.toBeInTheDocument();
  });

  // Deliberate behaviour change (#1472 S7): a client with no ERP is the floor, so an unresolved,
  // unavailable or missing calendar no longer blocks Forecast; it defaults from the budget's own years.
  it('with an unresolved calendar, defaults from observed years, still says so, and never claims a current year', async () => {
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-saved-only', hasActiveBudget: true }]);
    calendarMock.mockResolvedValue({ status: 'unresolved', project: { start: '2025-04-01', end: '2026-03-31' } });
    comparisonMock.mockResolvedValue([{ category: 'Labor', budgetTotal: 100, recorded: 20, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 80, percentUsed: 0.2 }]);
    renderForecast();
    await rowFor('Labor');
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'year', year: 'FY-saved-only' }));
    expect(screen.getByText('Current fiscal calendar could not be resolved.')).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /· current$/ })).not.toBeInTheDocument();
  });

  it.each([
    ['no ERP binding', { status: 'binding-unavailable', project: { start: '2025-04-01', end: '2026-03-31' } }],
    ['an ERP outage', { status: 'unavailable', project: { start: '2025-04-01', end: '2026-03-31' } }],
  ])('with %s, Forecast opens on the approved year and reads the projection', async (_name, calendar) => {
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-approved', hasActiveBudget: true }]);
    calendarMock.mockResolvedValue(calendar);
    renderForecast();
    await rowFor('Labor');
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'year', year: 'FY-approved' }));
    expect(fetchMock).toHaveBeenCalledWith('proj-1', 'FY-approved');
  });

  it('with the calendar read failing, Forecast still opens from observed years', async () => {
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-approved', hasActiveBudget: true }]);
    calendarMock.mockRejectedValue(new Error('functions unreachable'));
    renderForecast();
    await rowFor('Labor');
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'year', year: 'FY-approved' }));
  });

  it('with an unusable calendar and several observed years, opens on All years', async () => {
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-a', hasActiveBudget: true }, { fiscalYear: 'FY-b', hasActiveBudget: false }]);
    calendarMock.mockResolvedValue({ status: 'binding-unavailable', project: { start: null, end: null } });
    comparisonMock.mockResolvedValue([{ category: 'Labor', budgetTotal: 100, recorded: 20, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 80, percentUsed: 0.2 }]);
    renderForecast();
    await rowFor('Labor');
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'all' }));
    expect(comparisonMock).toHaveBeenCalledWith('proj-1', null);
  });

  it('labels Active-version and saved line years as approved while leaving ledger-only years unmarked', async () => {
    setTwoYearCurrentCalendar(['FY-on-record', 'FY-current-two']);
    yearsMock.mockResolvedValue([
      { fiscalYear: 'FY-on-record', hasActiveBudget: true },
      { fiscalYear: 'FY-ledger-only', hasActiveBudget: false },
    ]);
    renderForecast({ ...TWO_YEAR_PROJECT, approvedBudgetYears: ['FY-line-unpushed'] });
    const select = await screen.findByRole('combobox', { name: 'Fiscal year' });
    await screen.findByRole('option', { name: 'FY-on-record · current · approved budget' });
    expect(screen.getByRole('option', { name: 'FY-line-unpushed · approved / historical' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'FY-ledger-only · observed / historical' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'FY-ledger-only · current · approved budget' })).not.toBeInTheDocument();
    expect(select).toHaveValue(JSON.stringify({ kind: 'all' }));
  });

  it('keeps unresolved fiscal years distinct from the explicit All years scope', async () => {
    let resolveYears!: (years: { fiscalYear: string; hasActiveBudget: boolean }[]) => void;
    yearsMock.mockReturnValue(new Promise((resolve) => { resolveYears = resolve; }));
    comparisonMock.mockResolvedValue([{ category: 'Labor', budgetTotal: 100, recorded: 40, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 60, percentUsed: 0.4 }]);
    renderForecast();
    const select = screen.getByRole('combobox', { name: 'Fiscal year' });
    expect(select).toHaveValue('unresolved');
    expect(screen.getByRole('option', { name: 'Loading fiscal years' })).toBeDisabled();
    expect(comparisonMock).not.toHaveBeenCalled();

    await act(async () => resolveYears([{ fiscalYear: ERP_FISCAL_YEAR, hasActiveBudget: true }]));
    await rowFor('Labor');
    expect(select).toHaveValue(JSON.stringify({ kind: 'year', year: ERP_FISCAL_YEAR }));
    expect(comparisonMock).toHaveBeenCalledWith('proj-1', ERP_FISCAL_YEAR);
  });

  it('merges current calendar, approved distribution, and observed years without dropping an approved zero year', async () => {
    distributionMock.mockReturnValue({
      data: {
        basis: { years: [
          { name: 'FY-calendar-a', start: '2028-01-01', end: '2028-12-31' },
          { name: 'FY-calendar-b', start: '2029-01-01', end: '2029-12-31' },
        ] },
        rows: [{ fiscal_year: 'FY-approved-zero', ordinal: 0, category: 'Labor', amount: '0.00', method: 'by_days', is_override: false }],
      },
      isSuccess: true, isPending: false, isError: false, refetch: vi.fn(),
    });
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-observed', hasActiveBudget: false }]);
    comparisonMock.mockResolvedValue([]);
    renderForecast({ budgetMode: 'whole_project' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'all' }));
    await screen.findByText('No approved budget or recorded spending is available yet');
    const values = Array.from((screen.getByRole('combobox', { name: 'Fiscal year' }) as HTMLSelectElement).options).map((option) => option.textContent);
    expect(values).toEqual([
      'All years (project to date)',
      '2025-2026 · current',
      'FY-approved-zero · approved / historical',
      'FY-observed · observed / historical',
    ]);
    expect(distributionMock).toHaveBeenCalledWith('proj-1', 'version-1');
  });

  it('preserves an explicit year when the observed year list refetches', async () => {
    yearsMock.mockResolvedValue([
      { fiscalYear: 'FY-A', hasActiveBudget: true },
      { fiscalYear: 'FY-B', hasActiveBudget: false },
    ]);
    comparisonMock.mockResolvedValue([{ category: 'Labor', budgetTotal: 10, recorded: 2, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 8, percentUsed: 0.2 }]);
    const view = renderForecast();
    await rowFor('Labor');
    const select = screen.getByRole('combobox', { name: 'Fiscal year' });
    await userEvent.selectOptions(select, JSON.stringify({ kind: 'year', year: 'FY-A' }));
    view.queryClient.setQueryData(['budget-fiscal-years', 'org-1', 'proj-1', 'version-1'], [
      { fiscalYear: 'FY-C', hasActiveBudget: false },
      { fiscalYear: 'FY-A', hasActiveBudget: true },
      { fiscalYear: 'FY-B', hasActiveBudget: false },
    ]);
    await waitFor(() => expect(select).toHaveValue(JSON.stringify({ kind: 'year', year: 'FY-A' })));
  });

  it('uses the saved distribution to explain a whole-project category budgeted in another year', async () => {
    yearsMock.mockResolvedValue([
      { fiscalYear: 'FY-A', hasActiveBudget: true },
      { fiscalYear: 'FY-B', hasActiveBudget: true },
    ]);
    distributionMock.mockReturnValue({
      data: {
        method: 'by_days', inputs: {}, categoryOverrides: {},
        basis: { projectStart: '2026-01-01', projectEnd: '2027-12-31', years: [
          { name: 'FY-A', start: '2026-01-01', end: '2026-12-31' },
          { name: 'FY-B', start: '2027-01-01', end: '2027-12-31' },
        ] },
        rows: [
          { category: 'Labor', fiscal_year: 'FY-A', ordinal: 0, amount: '50.00', method: 'by_days', is_override: false },
          { category: 'Labor', fiscal_year: 'FY-B', ordinal: 1, amount: '50.00', method: 'by_days', is_override: false },
        ],
      }, isSuccess: true, isPending: false, isError: false, refetch: vi.fn(),
    });
    comparisonMock.mockImplementation(async (_projectId: string, fiscalYear: string | null) => fiscalYear === 'FY-A'
      ? [{ category: 'Labor', budgetTotal: null, recorded: 10, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: null, percentUsed: null }]
      : [{ category: 'Labor', budgetTotal: 100, recorded: 10, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 90, percentUsed: 0.1 }]);
    renderForecast({ budgetMode: 'whole_project' });
    await rowFor('Labor');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: 'FY-A' }));
    expect(await screen.findByText('Labor: Budgeted in another fiscal year: FY-B')).toBeInTheDocument();
  });

  it('AC-015 keeps annual unknown attributions null in rows, totals, and CSV while retaining a proven no-line overrun', async () => {
    const user = userEvent.setup();
    yearsMock.mockResolvedValue([
      { fiscalYear: 'FY-A', hasActiveBudget: true },
      { fiscalYear: 'FY-B', hasActiveBudget: true },
      { fiscalYear: 'FY-C', hasActiveBudget: false },
    ]);
    const annualRows: BudgetProjectionCellRow[] = [
      { ...ROW, category: 'Labor', pmoBudgetAmount: null, actualsToDate: 12000, actualsAsOf: READ_AT, pmoEtc: 0, projectedFinalCost: 12000, projectedVariance: null, projectedUtilization: null },
      { ...ROW, category: 'Equipment', pmoBudgetAmount: null, actualsToDate: 7000, actualsAsOf: READ_AT, pmoEtc: 0, projectedFinalCost: 7000, projectedVariance: null, projectedUtilization: null },
      { ...ROW, category: 'Travel & accommodation', pmoBudgetAmount: null, actualsToDate: 9000, actualsAsOf: READ_AT, pmoEtc: 0, projectedFinalCost: 9000, projectedVariance: null, projectedUtilization: null, attributionKnown: false },
      { ...ROW, category: 'Materials', pmoBudgetAmount: 10000, actualsToDate: 0, actualsAsOf: READ_AT, pmoEtc: 0, projectedFinalCost: 0, projectedVariance: 10000, projectedUtilization: 0 },
    ];
    fetchMock.mockResolvedValue(annualRows);
    comparisonMock.mockImplementation(async (_projectId: string, _fiscalYear: string | null) => [
      { category: 'Labor', budgetTotal: null, recorded: 12000, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: null, percentUsed: null },
      { category: 'Equipment', budgetTotal: null, recorded: 7000, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: null, percentUsed: null },
      { category: 'Travel & accommodation', budgetTotal: null, recorded: 9000, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: null, percentUsed: null },
      { category: 'Materials', budgetTotal: 10000, recorded: 0, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 10000, percentUsed: 0 },
    ]);
    phasingMock.mockResolvedValue(phasing({ Labor: ['FY-B'], Materials: ['FY-A'] }));
    const csv: string[] = [];
    const onExport = vi.fn((payload: BudgetProjectionExport) => {
      csv.push(buildBudgetProjectionCsv(payload, {
        budgetCurrency: 'USD', projectCurrency: 'USD', categoryLabel: (category) => category,
      }));
    });

    renderForecast({ onExport });
    await rowFor('Labor');
    const scope = screen.getByRole('combobox', { name: 'Fiscal year' });
    await user.selectOptions(scope, JSON.stringify({ kind: 'year', year: 'FY-A' }));
    const labor = within(await rowFor('Labor'));
    expect(labor.getAllByText('—').length).toBeGreaterThan(0);
    expect(labor.queryByText('-$12,000')).not.toBeInTheDocument();
    expect(within(await rowFor('Equipment')).getByText('-$7,000')).toBeInTheDocument();
    expect(within(await rowFor('Travel & accommodation')).queryByText('-$9,000')).not.toBeInTheDocument();
    const totalRow = screen.getAllByRole('row').find((row) => /Total/.test(row.textContent ?? ''))!;
    expect(totalRow).toHaveTextContent('—');
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect(csv[0]).toContain('"Fiscal year","FY-A","Labor","","Active budget version","12000","ERP ledger","2026-03-04T09:00:00.000Z","0","12000",""');
    expect(csv[0]).toContain('"Fiscal year","FY-A","Equipment","","Active budget version","7000","ERP ledger","2026-03-04T09:00:00.000Z","0","7000","-7000"');
    expect(csv[0]).toContain('"Fiscal year","FY-A","Travel & accommodation","","Active budget version","9000","ERP ledger","2026-03-04T09:00:00.000Z","0","9000",""');

    await user.selectOptions(scope, JSON.stringify({ kind: 'year', year: 'FY-C' }));
    expect(await screen.findByText('Equipment: No budget is recorded for this fiscal year.')).toBeInTheDocument();
    expect(within(await rowFor('Equipment')).getAllByText('—').length).toBeGreaterThan(0);
    const noBudgetYearTotal = screen.getAllByRole('row').find((row) => /Total/.test(row.textContent ?? ''))!;
    expect(noBudgetYearTotal).toHaveTextContent('—');
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect(csv[1]).toContain('"Fiscal year","FY-C","Equipment","","Active budget version","7000","ERP ledger","2026-03-04T09:00:00.000Z","0","7000",""');
    expect(csv[1]).not.toContain('"-7000"');
  });

  it('resets the scope to the new project default after project identity changes', async () => {
    calendarMock.mockImplementation(async (projectId: string) => projectId === 'proj-a'
      ? { status: 'resolved', project: { start: '2025-04-01', end: '2026-03-31' }, years: [{ name: 'FY-A', start: '2025-04-01', end: '2026-03-31' }] }
      : { status: 'resolved', project: { start: '2025-04-01', end: '2026-03-31' }, years: [{ name: 'FY-C', start: '2025-04-01', end: '2026-03-31' }] });
    yearsMock.mockImplementation(async (projectId: string) => projectId === 'proj-a'
      ? [{ fiscalYear: 'FY-A', hasActiveBudget: true }, { fiscalYear: 'FY-B', hasActiveBudget: false }]
      : [{ fiscalYear: 'FY-C', hasActiveBudget: true }]);
    comparisonMock.mockResolvedValue([{ category: 'Labor', budgetTotal: 10, recorded: 2, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 8, percentUsed: 0.2 }]);
    const view = renderForecast({ projectId: 'proj-a' });
    await rowFor('Labor');
    const select = screen.getByRole('combobox', { name: 'Fiscal year' });
    await userEvent.selectOptions(select, JSON.stringify({ kind: 'year', year: 'FY-A' }));
    expect(select).toHaveValue(JSON.stringify({ kind: 'year', year: 'FY-A' }));
    view.rerenderForecast({ projectId: 'proj-b' });
    await waitFor(() => expect(select).toHaveValue(JSON.stringify({ kind: 'year', year: 'FY-C' })));
  });

  it('AC-013 keeps explicit zero, unmapped spending, and an unread ledger distinct with provenance', async () => {
    setTwoYearCurrentCalendar();
    yearsMock.mockResolvedValue([
      { fiscalYear: 'FY-A', hasActiveBudget: true },
      { fiscalYear: 'FY-B', hasActiveBudget: false },
    ]);
    comparisonMock.mockResolvedValue([
      { category: 'Labor', budgetTotal: 0, recorded: 0, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 0, percentUsed: null },
      { category: 'Equipment', budgetTotal: 20000, recorded: null, recordedAsOf: null, mapped: false, hasLedger: false, remaining: null, percentUsed: null },
      { category: 'Travel', budgetTotal: 50000, recorded: null, recordedAsOf: null, mapped: true, hasLedger: false, remaining: null, percentUsed: null },
    ]);
    const onExport = vi.fn<(payload: BudgetProjectionExport) => void>();
    renderForecast({ ...TWO_YEAR_PROJECT, onExport });
    const labor = within(await rowFor('Labor'));
    expect(labor.getAllByText('$0').length).toBeGreaterThan(0);
    expect(labor.getByText(`As of ${formatDay('2026-03-04')}`)).toBeInTheDocument();
    expect(labor.getByText('Unavailable')).toBeInTheDocument();
    expect(within(await rowFor('Equipment')).getByText('No ledger account is mapped')).toBeInTheDocument();
    expect(within(await rowFor('Travel')).getByText('No ledger reading is available')).toBeInTheDocument();
    expect(screen.getByTestId('whole-project-unknown')).toHaveTextContent('Equipment');
    expect(screen.getByTestId('whole-project-unknown')).toHaveTextContent('Travel');
    expect(screen.getByText('% recorded', { selector: 'dt' }).parentElement).toHaveTextContent('Unavailable');
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(onExport).toHaveBeenCalledWith({ scope: { kind: 'all' }, rows: expect.arrayContaining([
      expect.objectContaining({ category: 'Labor', budgetTotal: 0, recorded: 0 }),
      expect.objectContaining({ category: 'Equipment', budgetTotal: 20000, recorded: null }),
    ]) });
    const exportedRows = onExport.mock.calls[0][0].rows;
    expect(exportedRows[0]).not.toHaveProperty('pmoEtc');
    await userEvent.click(screen.getByRole('button', { name: 'Open Labor budget comparison' }));
    const drawer = screen.getByRole('dialog', { name: 'Labor' });
    expect(within(drawer).getAllByText('$0').length).toBeGreaterThan(0);
    expect(within(drawer).queryByText(/Cost to finish|Forecast final/)).not.toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Export' }));
    expect(onExport).toHaveBeenLastCalledWith({ scope: { kind: 'all' }, rows: [expect.objectContaining({ category: 'Labor', budgetTotal: 0, recorded: 0 })] });
  });

  it('AC-013 suppresses all-year remaining and percent when budget and project currencies differ', async () => {
    setTwoYearCurrentCalendar();
    yearsMock.mockResolvedValue([
      { fiscalYear: 'FY-A', hasActiveBudget: true },
      { fiscalYear: 'FY-B', hasActiveBudget: false },
    ]);
    comparisonMock.mockResolvedValue([{ category: 'Labor', budgetTotal: 100000, recorded: 40000, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 60000, percentUsed: 0.4 }]);
    renderForecast({ ...TWO_YEAR_PROJECT, budgetCurrency: 'GBP' });
    const row = within(await rowFor('Labor'));
    expect(row.getByText('£100,000')).toBeInTheDocument();
    expect(row.getByText('$40,000')).toBeInTheDocument();
    expect(row.getByText('Unavailable')).toBeInTheDocument();
    expect(row.queryByText('$60,000')).not.toBeInTheDocument();
    expect(row.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('keeps annual screen and drawer CSVs on separate currencies with blank cross-currency remaining', async () => {
    yearsMock.mockResolvedValue([{ fiscalYear: ERP_FISCAL_YEAR, hasActiveBudget: true }]);
    fetchMock.mockResolvedValue([{ ...ROW, pmoBudgetAmount: 100, actualsToDate: 40, pmoEtc: 5, projectedFinalCost: 45, projectedVariance: 55, projectedUtilization: 0.45 }]);
    comparisonMock.mockResolvedValue([{ category: 'Labor', budgetTotal: 100, recorded: 40, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 60, percentUsed: 0.4 }]);
    const csv: string[] = [];
    const onExport = vi.fn((payload: BudgetProjectionExport) => {
      csv.push(buildBudgetProjectionCsv(payload, { budgetCurrency: 'GBP', projectCurrency: 'USD', categoryLabel: (category) => category }));
    });
    renderForecast({ budgetCurrency: 'GBP', onExport });
    const laborRow = within(await rowFor('Labor'));
    expect(laborRow.getAllByText('£100').length).toBeGreaterThan(0);
    expect(laborRow.getAllByText('$40').length).toBeGreaterThan(0);
    expect(laborRow.getByText('Unavailable')).toBeInTheDocument();
    expect(laborRow.queryByText('$55')).not.toBeInTheDocument();
    expect(laborRow.queryByRole('progressbar')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(csv[0]).toContain('"Budget (GBP)"');
    expect(csv[0]).toContain('"Spent (USD)"');
    expect(csv[0]).toContain('"Forecast remaining (Unavailable across currencies)"');
    expect(csv[0]).toContain('"Fiscal year","2025-2026","Labor","100","Active budget version","40","ERP ledger"');
    expect(csv[0]).not.toContain('"55"');

    await userEvent.click(screen.getByRole('row', { name: /Labor/ }));
    const drawer = screen.getByRole('dialog', { name: 'Labor' });
    expect(within(drawer).getByText('£100')).toBeInTheDocument();
    expect(within(drawer).getByText('$40')).toBeInTheDocument();
    expect(within(drawer).getByText('—')).toBeInTheDocument();
    expect(within(drawer).queryByText('$55')).not.toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Export' }));
    expect(csv).toHaveLength(2);
    expect(csv[1]).toContain('"Fiscal year","2025-2026","Labor","100","Active budget version","40","ERP ledger"');
    expect(csv[1]).not.toContain('"55"');
  });

  it('loads only the selected yearly forecast after opening a multi-year project in All years', async () => {
    setTwoYearCurrentCalendar();
    const years = Array.from({ length: 40 }, (_, i) => ({ fiscalYear: `opaque-${i}`, hasActiveBudget: i === 0 }));
    yearsMock.mockResolvedValue(years);
    fetchMock.mockResolvedValue([ROW]);
    renderForecast(TWO_YEAR_PROJECT);
    await rowFor('Labor');
    const select = screen.getByRole('combobox', { name: 'Fiscal year' });
    expect(select).toHaveValue(JSON.stringify({ kind: 'all' }));
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.selectOptions(select, JSON.stringify({ kind: 'year', year: 'opaque-2' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('proj-1', 'opaque-2'));
    expect(comparisonMock).toHaveBeenCalledWith('proj-1', 'opaque-2');
  });

  it('defaults to the current fiscal year when no active budget record covers it', async () => {
    yearsMock.mockResolvedValue([{ fiscalYear: 'single-year', hasActiveBudget: false }]);
    renderForecast();
    await rowFor('Labor');
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'year', year: ERP_FISCAL_YEAR }));
    expect(fetchMock).toHaveBeenCalledWith('proj-1', ERP_FISCAL_YEAR);
  });

  it('surfaces a saved distribution read error without guessing a project scope', async () => {
    distributionMock.mockReturnValue({ data: null, isSuccess: false, isPending: false, isError: true, refetch: vi.fn() });
    renderForecast({ budgetMode: 'whole_project' });
    expect(await screen.findByText('Saved fiscal-year choices could not be loaded.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['en', 'Remaining', 'Forecast remaining / (overrun)', '% used', 'Forecast budget used'],
    ['id', 'Sisa', 'Proyeksi sisa / (kelebihan)', '% terpakai', 'Proyeksi anggaran terpakai'],
  ])('AC-1440: keeps forecast headers short with their full meaning available in %s', async (locale, remaining, remainingMeaning, used, usedMeaning) => {
    // The redesigned page uses projectTabs for the short labels. Load the shipped locale files
    // into this focused finance test instance so the ID row proves the real user-facing strings.
    financeTestI18n.addResourceBundle('en', 'projectTabs', enProjectTabs, true, true);
    financeTestI18n.addResourceBundle('id', 'projectTabs', idProjectTabs, true, true);
    await financeTestI18n.changeLanguage(locale);
    renderForecast();
    const table = await screen.findByRole('table');
    const remainingHeader = table.querySelector('th[data-col-key="remaining"]') as HTMLElement;
    const usedHeader = table.querySelector('th[data-col-key="status"]') as HTMLElement;
    const remainingLabel = remainingHeader.querySelector('[title]');
    const usedLabel = usedHeader.querySelector('[title]');
    expect(remainingHeader).toHaveAccessibleName(remainingMeaning);
    expect(remainingLabel).toHaveAttribute('title', remainingMeaning);
    expect(remainingLabel).toHaveTextContent(remaining);
    expect(usedHeader).toHaveAccessibleName(usedMeaning);
    expect(usedLabel).toHaveAttribute('title', usedMeaning);
    expect(usedLabel).toHaveTextContent(used);
  });

  it('H-4 offers only fiscal years that exist for this project — never a synthesized calendar year', async () => {
    renderForecast();
    await rowFor('Labor');
    const options = Array.from((screen.getByRole('combobox', { name: 'Fiscal year' }) as HTMLSelectElement).options).map((o) => o.value);
    expect(options).toEqual([JSON.stringify({ kind: 'all' }), JSON.stringify({ kind: 'year', year: ERP_FISCAL_YEAR })]);
  });

  it('H-4 selecting another fiscal year reads THAT year', async () => {
    const user = userEvent.setup();
    yearsMock.mockResolvedValue([
      { fiscalYear: ERP_FISCAL_YEAR, hasActiveBudget: true },
      { fiscalYear: PRIOR_ERP_FISCAL_YEAR, hasActiveBudget: false },
    ]);
    renderForecast();
    await rowFor('Labor');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: PRIOR_ERP_FISCAL_YEAR }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('proj-1', PRIOR_ERP_FISCAL_YEAR));
  });

  it('uses comparison approved and recorded values for a selected year while retaining ETC forecast math', async () => {
    fetchMock.mockResolvedValue([{ ...ROW, pmoBudgetAmount: 900000, actualsToDate: 800000, pmoEtc: 35000 }]);
    comparisonMock.mockResolvedValue([{
      category: 'Labor', budgetTotal: 100000, recorded: 30000, recordedAsOf: READ_AT,
      mapped: true, hasLedger: true, remaining: 70000, percentUsed: 0.3,
    }]);
    renderForecast();
    const row = within(await rowFor('Labor'));
    expect(row.getByText('$100,000')).toBeInTheDocument();
    expect(row.getByText('$30,000')).toBeInTheDocument();
    expect(row.getByText('$65,000')).toBeInTheDocument();
    expect(row.getAllByText('$35,000').length).toBeGreaterThan(0);
    expect(row.queryByText('$900,000')).not.toBeInTheDocument();
    expect(row.queryByText('$800,000')).not.toBeInTheDocument();
    expect(comparisonMock).toHaveBeenCalledWith('proj-1', ERP_FISCAL_YEAR);
  });

  it('shows an honest empty all-years state when there are no categories and offers no year editor', async () => {
    setTwoYearCurrentCalendar();
    yearsMock.mockResolvedValue([]);
    comparisonMock.mockResolvedValue([]);
    renderForecast(TWO_YEAR_PROJECT);
    expect(await screen.findByText('No approved budget or recorded spending is available yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(comparisonMock).toHaveBeenCalledWith('proj-1', null);
    expect(screen.queryByText(/estimate to complete/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit cost to finish/i })).not.toBeInTheDocument();
  });

  it('H-4 surfaces a failure to read the fiscal years rather than falling back to a guessed year', async () => {
    yearsMock.mockRejectedValue(new Error('boom'));
    renderForecast();
    expect(await screen.findByText('Saved fiscal-year choices could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a null budget and utilization read as an explained dash, never 0 or blank', async () => {
    fetchMock.mockResolvedValue([{ ...ROW, pmoBudgetAmount: null, projectedVariance: null, projectedUtilization: null }]);
    renderForecast();
    const row = within(await rowFor('Labor'));
    expect(row.getByText('—')).toBeInTheDocument();
    expect(row.getByText('-$75,000')).toBeInTheDocument();
    expect(row.getByText('Unavailable')).toBeInTheDocument();
    expect(within(screen.getByTestId('forecast-recorded-Labor')).queryByText('$0')).not.toBeInTheDocument();
    expect(row.queryByText('0%')).not.toBeInTheDocument();
  });

  it('shows a loading state and no figures while fetching', async () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    renderForecast();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('$100,000')).not.toBeInTheDocument();
  });

  it('shows an error state with retry on a failed fetch', async () => {
    const user = userEvent.setup();
    setTwoYearCurrentCalendar(['current-a', 'current-b']);
    yearsMock.mockResolvedValue([
      { fiscalYear: ERP_FISCAL_YEAR, hasActiveBudget: true },
      { fiscalYear: PRIOR_ERP_FISCAL_YEAR, hasActiveBudget: false },
    ]);
    renderForecast(TWO_YEAR_PROJECT);
    await rowFor('Labor');

    // Let fiscal-year discovery and its default-year scan succeed first. Fail the user's
    // subsequent forecast read for a different listed year, so this exercises forecast Retry.
    fetchMock.mockRejectedValueOnce(new Error('boom'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: ERP_FISCAL_YEAR }));

    expect(await screen.findByText('Forecast could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('BudgetProjection — an unobtainable figure is never rendered as money (C-1/C-2/NEW-4)', () => {
  const unread = { ...ROW, actualsToDate: null, projectedFinalCost: null, projectedVariance: null, projectedUtilization: null };

  it('C-1 an unmapped category shows no actuals figure and no 0% — never a confident $0', async () => {
    fetchMock.mockResolvedValue([{ ...unread, category: 'Equipment', pmoBudgetAmount: 20000 }]);
    renderForecast();
    const row = within(await rowFor('Equipment'));
    expect(within(screen.getByTestId('forecast-recorded-Equipment')).queryByText('$0')).not.toBeInTheDocument();
    expect(row.queryByText('0%')).not.toBeInTheDocument();
  });

  it('NEW-4 a never-read ledger shows no actuals figure, while the PMO budget is still stated', async () => {
    fetchMock.mockResolvedValue([{ ...unread, actualsAsOf: null }]);
    renderForecast();
    const row = within(await rowFor('Labor'));
    expect(within(screen.getByTestId('forecast-recorded-Labor')).queryByText('$0')).not.toBeInTheDocument();
    expect(row.getByText('$100,000')).toBeInTheDocument();
    expect(screen.queryByText(/Recorded spending as of/)).not.toBeInTheDocument();
  });

  it('C-1 a MAPPED category with an empty ledger still shows a real $0 — the distinction is the point', async () => {
    fetchMock.mockResolvedValue([{ ...ROW, actualsToDate: 0, pmoEtc: 0, projectedFinalCost: 0, projectedVariance: 100000, projectedUtilization: 0 }]);
    renderForecast();
    const row = within(await rowFor('Labor'));
    expect(row.getAllByText('$0').length).toBeGreaterThanOrEqual(1);
    expect(row.queryByText('Unavailable')).not.toBeInTheDocument();
  });

  it('AC-PLC-005: dates the actuals reading on the viewer-timezone calendar day', async () => {
    fetchMock.mockResolvedValue([{ ...ROW, actualsAsOf: '2026-06-14T23:30:00.000Z' }]);
    setActiveLocale({ ...EN_LOCALE, timezone: 'UTC' });
    const utc = renderForecast();
    expect(await screen.findByText(new RegExp(`Recorded spending as of ${formatDay('2026-06-14')}`))).toBeInTheDocument();
    utc.unmount();

    setActiveLocale({ ...EN_LOCALE, timezone: 'Asia/Jakarta' });
    renderForecast();
    expect(await screen.findByText(new RegExp(`Recorded spending as of ${formatDay('2026-06-15')}`))).toBeInTheDocument();
  });

  it('C-4 the spending column header uses business words and its source is stated on demand', async () => {
    const user = userEvent.setup();
    renderForecast();
    await rowFor('Labor');
    expect(screen.queryByRole('columnheader', { name: /ERP|ETC|PMO/ })).not.toBeInTheDocument();
    const spent = within(await rowFor('Labor')).getByText('$40,000').closest('button') as HTMLElement;
    await user.hover(spent);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/ERP ledger through/);
  });

  it('#2084 an explained figure in a forecast row is one help button: focus or a press shows the source, Escape closes it', async () => {
    const user = userEvent.setup();
    renderForecast();
    const row = await rowFor('Labor');
    expect(row.querySelectorAll('span[tabindex="0"]')).toHaveLength(0);
    const spent = within(row).getByRole('button', { name: '$40,000' });
    act(() => spent.focus());
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/ERP ledger through/);
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: '$40,000' })).toHaveTextContent(/ERP ledger through/);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('UX-036 an unknown figure invalidates the totals that need it — never a partial sum shown as the total', async () => {
    fetchMock.mockResolvedValue([ROW, { ...unread, category: 'Travel', pmoBudgetAmount: 10000 }]);
    renderForecast();
    await rowFor('Travel');
    const totalRow = screen.getAllByRole('row').find((row) => /Total/.test(row.textContent ?? ''))!;
    expect(totalRow).toBeDefined();
    expect(totalRow).toHaveTextContent('$110,000');
    expect(totalRow).not.toHaveTextContent('$40,000');
    expect(totalRow).not.toHaveTextContent('$75,000');
  });

  it('T5 read-only money rounds to whole units and suppresses a zero fraction', async () => {
    fetchMock.mockResolvedValue([{ ...ROW, pmoBudgetAmount: 400000.5, actualsToDate: 180000 }]);
    renderForecast();
    const row = within(await rowFor('Labor'));
    expect(row.getByText('$400,001')).toBeInTheDocument();
    expect(row.getByText('$180,000')).toBeInTheDocument();
  });

  it('UX-034/035 the totals row preserves budget, recorded spending, cost to finish, forecast final, remaining and separate project commitments', async () => {
    fetchMock.mockResolvedValue([ROW, { ...ROW, category: 'Materials', pmoBudgetAmount: 50000, actualsToDate: 10000, pmoEtc: 5000, projectedFinalCost: 15000, projectedVariance: 35000, projectedUtilization: 0.3 }]);
    renderForecast({ committedByCategory: { Labor: 7000, Materials: 3000 } });
    await rowFor('Materials');
    const totalRow = screen.getAllByRole('row').find((row) => /Total/.test(row.textContent ?? ''))!;
    for (const amount of ['$150,000', '$50,000', '$40,000', '$90,000', '$60,000', '$10,000']) expect(totalRow).toHaveTextContent(amount);
  });

  it('UX-035 an overrun is named an overrun', async () => {
    fetchMock.mockResolvedValue([{ ...ROW, pmoBudgetAmount: 400000, actualsToDate: 180000, pmoEtc: 250000, projectedFinalCost: 430000, projectedVariance: -30000, projectedUtilization: 1.075 }]);
    renderForecast();
    const row = within(await rowFor('Labor'));
    expect(row.getByText('Over budget')).toBeInTheDocument();
    expect(row.getByText('-$30,000')).toBeInTheDocument();
  });

  it('reads the projection fraction as a percent: 0.95 is 95% and At risk, 0.75 is Watch', async () => {
    fetchMock.mockResolvedValue([
      { ...ROW, pmoBudgetAmount: 100000, actualsToDate: 60000, projectedFinalCost: 95000, projectedVariance: 5000, projectedUtilization: 0.95 },
    ]);
    renderForecast();
    const row = within(await rowFor('Labor'));
    expect(row.getByText('At risk')).toBeInTheDocument();
    expect(row.getByRole('progressbar', { name: /forecast utilization/i })).toHaveAttribute('aria-valuenow', '95');
  });

  it('UX-038 the percentage says it is forecast usage', async () => {
    renderForecast();
    await rowFor('Labor');
    expect(screen.getByRole('progressbar', { name: /forecast utilization/i })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /^utilization$/i })).not.toBeInTheDocument();
  });
});

describe('BudgetProjection — a NULL budget says WHICH kind of absence it is', () => {
  const NO_BUDGET = { ...ROW, pmoBudgetAmount: null, projectedVariance: null, projectedUtilization: null };

  it('never claims "budgeted in another year" while a sibling line is un-placeable', async () => {
    fetchMock.mockResolvedValue([{ ...NO_BUDGET, attributionKnown: false }]);
    phasingMock.mockResolvedValue(phasing({ Labor: ['2026-2027'] }, { Labor: true }));
    renderForecast();
    await screen.findByText(/Labor: Budget attribution is stale or incomplete/);
    const incomplete = screen.getByTestId('forecast-incomplete');
    expect(incomplete).toHaveTextContent(/Labor: Budget attribution is stale or incomplete/);
    expect(incomplete).not.toHaveTextContent(/Budgeted in another fiscal year/);
  });

  it('never says "no line" about a category that HAS lines, some of them un-placeable', async () => {
    fetchMock.mockResolvedValue([{ ...NO_BUDGET, attributionKnown: false }]);
    phasingMock.mockResolvedValue(phasing({ Labor: [ERP_FISCAL_YEAR] }, { Labor: true }));
    renderForecast();
    await screen.findByText(/Review the line phasing/);
    const incomplete = screen.getByTestId('forecast-incomplete');
    expect(incomplete).toHaveTextContent(/Review the line phasing/);
    expect(incomplete).not.toHaveTextContent(/No budget line is recorded/);
  });

  it('does not blame staleness for a category that has no lines at all, and keeps its unbudgeted-spend alarm', async () => {
    fetchMock.mockResolvedValue([{ ...NO_BUDGET, attributionKnown: true, projectedVariance: -75000 }]);
    phasingMock.mockResolvedValue(phasing({ Materials: [ERP_FISCAL_YEAR] }, { Materials: true }));
    renderForecast();
    await screen.findByText(/Labor: No budget line is recorded for this category/);
    const incomplete = screen.getByTestId('forecast-incomplete');
    expect(incomplete).toHaveTextContent(/Labor: No budget line is recorded for this category/);
    expect(incomplete).not.toHaveTextContent(/phasing/);
    expect(within(await rowFor('Labor')).getByText('-$75,000')).toBeInTheDocument();
  });
});

describe('BudgetProjection — a NULL budget, continued (HIGH-1, FU-2)', () => {
  const NO_BUDGET = { ...ROW, pmoBudgetAmount: null, projectedVariance: null, projectedUtilization: null };

  it('HIGH-1 says the budget is not on record for the selected year, and on the recorded year that the category has no line', async () => {
    // A late posting lands in a year the budget never covered; Labor has no line in any year.
    const user = userEvent.setup();
    yearsMock.mockResolvedValue([
      { fiscalYear: ERP_FISCAL_YEAR, hasActiveBudget: true },
      { fiscalYear: PRIOR_ERP_FISCAL_YEAR, hasActiveBudget: false },
    ]);
    fetchMock.mockResolvedValue([{ ...NO_BUDGET, actualsToDate: 12000, pmoEtc: 0, projectedFinalCost: 12000 }]);
    phasingMock.mockResolvedValue(phasing({ Materials: [ERP_FISCAL_YEAR] }));
    renderForecast();
    await screen.findByRole('option', { name: new RegExp(ERP_FISCAL_YEAR) });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: ERP_FISCAL_YEAR }));
    // HIGH-1 (second half): on the year the budget IS on record for, it is a missing line.
    expect(await screen.findByText('Labor: No budget line is recorded for this category.')).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: PRIOR_ERP_FISCAL_YEAR }));
    expect(await screen.findByText('Labor: No budget is recorded for this fiscal year.')).toBeInTheDocument();
    expect(within(await rowFor('Labor')).getAllByText('$12,000').length).toBeGreaterThan(0);
  });

  it('makes no attribution claim when phasing cannot be read', async () => {
    fetchMock.mockResolvedValue([{ ...NO_BUDGET, attributionKnown: false }]);
    phasingMock.mockRejectedValue(new Error('unavailable'));
    renderForecast();
    const incomplete = await screen.findByTestId('forecast-incomplete');
    await waitFor(() => expect(phasingMock).toHaveBeenCalled());
    expect(incomplete).not.toHaveTextContent(/cannot be attributed|stale|No budget|another fiscal year/);
    expect(within(await rowFor('Labor')).getAllByText('—').length).toBeGreaterThanOrEqual(2);
  });

  it('makes NO claim while the phasing fact is still in flight — never a transient false reason', async () => {
    fetchMock.mockResolvedValue([{ ...NO_BUDGET, attributionKnown: false }]);
    let deliver!: (value: ReturnType<typeof phasing>) => void;
    phasingMock.mockReturnValue(new Promise((resolve) => { deliver = resolve; }));
    renderForecast();
    const incomplete = await screen.findByTestId('forecast-incomplete');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(incomplete).not.toHaveTextContent(/cannot be attributed|stale|No budget/);

    await act(async () => { deliver(phasing({ Labor: ['2026-2027'] })); });
    expect(await screen.findByText('Labor: Budgeted in another fiscal year: 2026-2027')).toBeInTheDocument();
    expect(screen.getByTestId('forecast-incomplete')).not.toHaveTextContent(/cannot be attributed/);
  });
});

describe('BudgetProjection — cost to finish editing (OD-BUDGET-3, UX-039)', () => {
  const MATERIALS = { ...ROW, category: 'Materials' as const, pmoEtc: 30000 };
  const openEditor = async (rows = [ROW, MATERIALS]) => {
    fetchMock.mockResolvedValue(rows);
    const user = userEvent.setup();
    renderForecast();
    await screen.findByRole('option', { name: new RegExp(ERP_FISCAL_YEAR) });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: ERP_FISCAL_YEAR }));
    await user.click(await screen.findByRole('button', { name: 'Edit cost to finish' }));
    return user;
  };
  const type = async (user: ReturnType<typeof userEvent.setup>, category: string, value: string) => {
    const field = screen.getByRole('textbox', { name: `Cost to finish for ${category}` });
    await user.clear(field);
    await user.type(field, value);
    return field;
  };

  it('saves only the changed category against the selected fiscal year', async () => {
    const user = await openEditor();
    await type(user, 'Materials', '45000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(upsertEtcMock).toHaveBeenCalledTimes(1));
    expect(upsertEtcMock).toHaveBeenCalledWith('proj-1', ERP_FISCAL_YEAR, 'Materials', 45000);
  });

  it('retains typing during a partial save and retries only unsaved changes in the same year', async () => {
    let finish!: () => void;
    upsertEtcMock.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }))
      .mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const user = await openEditor();
    await type(user, 'Labor', '41000');
    await type(user, 'Materials', '42000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(upsertEtcMock).toHaveBeenCalledWith('proj-1', ERP_FISCAL_YEAR, 'Labor', 41000);
    await type(user, 'Labor', '43000');
    await act(async () => finish());
    await screen.findByText(/Not saved: Materials/);
    expect(screen.getByRole('textbox', { name: 'Cost to finish for Labor' })).toHaveValue('43000');
    expect(screen.getByRole('textbox', { name: 'Cost to finish for Labor' })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Cost to finish for Materials' })).toHaveValue('42000');
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Retry failed edits' }));
    await waitFor(() => expect(upsertEtcMock).toHaveBeenCalledTimes(4));
    expect(upsertEtcMock.mock.calls.slice(2)).toEqual([
      ['proj-1', ERP_FISCAL_YEAR, 'Labor', 43000],
      ['proj-1', ERP_FISCAL_YEAR, 'Materials', 42000],
    ]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit cost to finish' })).toHaveFocus());
  });

  it('keeps newer typing open after a successful pending save', async () => {
    let finish!: () => void;
    upsertEtcMock.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; })).mockResolvedValue(undefined);
    const user = await openEditor([ROW]);
    await type(user, 'Labor', '41000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await type(user, 'Labor', '43000');
    await act(async () => finish());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    expect(screen.getByRole('textbox', { name: 'Cost to finish for Labor' })).toHaveValue('43000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(upsertEtcMock).toHaveBeenLastCalledWith('proj-1', ERP_FISCAL_YEAR, 'Labor', 43000));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit cost to finish' })).toHaveFocus());
  });

  it('keeps a new editor session intact when a cancelled save finishes', async () => {
    let finish!: () => void;
    upsertEtcMock.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const user = await openEditor([ROW]);
    await type(user, 'Labor', '41000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit cost to finish' }));
    await type(user, 'Labor', '43000');
    await act(async () => finish());
    expect(screen.getByRole('textbox', { name: 'Cost to finish for Labor' })).toHaveValue('43000');
    expect(screen.getByRole('textbox', { name: 'Cost to finish for Labor' })).toHaveFocus();
  });

  it('waits for a cancelled write before saving the newer session value', async () => {
    let finish!: () => void;
    let stored = 35000;
    upsertEtcMock.mockImplementation(async (_project, _year, _category, amount) => {
      if (amount === 41000) await new Promise<void>((resolve) => { finish = resolve; });
      stored = amount;
    });
    const user = await openEditor([ROW]);
    await type(user, 'Labor', '41000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit cost to finish' }));
    await type(user, 'Labor', '43000');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toBeDisabled();
    await act(async () => finish());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(stored).toBe(43000));
    expect(upsertEtcMock.mock.calls.map((call) => call[3])).toEqual([41000, 43000]);
  });

  it('saves the reopened baseline if the cancelled write changed it', async () => {
    let finish!: () => void;
    upsertEtcMock.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; })).mockResolvedValue(undefined);
    const user = await openEditor([ROW]);
    await type(user, 'Labor', '41000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit cost to finish' }));
    await act(async () => finish());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(upsertEtcMock).toHaveBeenLastCalledWith('proj-1', ERP_FISCAL_YEAR, 'Labor', 35000));
  });

  it('keeps a different-year session intact when the cancelled write fails late', async () => {
    let fail!: (reason: Error) => void;
    upsertEtcMock.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { fail = reject; }));
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <FinanceI18nTestProvider><QueryClientProvider client={client}>{children}</QueryClientProvider></FinanceI18nTestProvider>
    );
    const { result, rerender } = renderHook(({ project, year, org, version }) => useForecastEditor(project, year, [ROW], org, version), {
      wrapper, initialProps: { project: 'proj-1', year: ERP_FISCAL_YEAR, org: 'org-1', version: 'version-1' },
    });
    act(() => result.current.beginEdit());
    act(() => result.current.changeDraft('Labor', '41000'));
    act(() => result.current.saveEdits());
    await waitFor(() => expect(upsertEtcMock).toHaveBeenCalledTimes(1));
    act(() => result.current.cancelEdit());
    rerender({ project: 'proj-2', year: PRIOR_ERP_FISCAL_YEAR, org: 'org-1', version: 'version-1' });
    act(() => result.current.beginEdit());
    act(() => result.current.changeDraft('Labor', '43000'));
    act(() => result.current.saveEdits());
    expect(upsertEtcMock).toHaveBeenCalledTimes(1);
    await act(async () => fail(new Error('offline')));
    await waitFor(() => expect(result.current.save.isPending).toBe(false));
    expect(result.current.editing).toBe(true);
    expect(result.current.draft.Labor).toBe('43000');
    expect(result.current.errors).toEqual({});
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['budget-projection', 'org-1', 'proj-1', 'version-1', ERP_FISCAL_YEAR] });
    expect(upsertEtcMock).toHaveBeenCalledWith('proj-1', ERP_FISCAL_YEAR, 'Labor', 41000);
  });

  it('retries only the failed entry and then saves a separately selected year', async () => {
    upsertEtcMock.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    yearsMock.mockResolvedValue([
      { fiscalYear: ERP_FISCAL_YEAR, hasActiveBudget: true },
      { fiscalYear: PRIOR_ERP_FISCAL_YEAR, hasActiveBudget: false },
    ]);
    const user = await openEditor();
    await type(user, 'Labor', '41000');
    await type(user, 'Materials', '42000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(/Not saved: Materials/);
    await user.click(screen.getByRole('button', { name: 'Retry failed edits' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit cost to finish' })).toHaveFocus());
    expect(upsertEtcMock.mock.calls).toEqual([
      ['proj-1', ERP_FISCAL_YEAR, 'Labor', 41000],
      ['proj-1', ERP_FISCAL_YEAR, 'Materials', 42000],
      ['proj-1', ERP_FISCAL_YEAR, 'Materials', 42000],
    ]);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: PRIOR_ERP_FISCAL_YEAR }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('proj-1', PRIOR_ERP_FISCAL_YEAR));
    await user.click(await screen.findByRole('button', { name: 'Edit cost to finish' }));
    await type(user, 'Labor', '44000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(upsertEtcMock).toHaveBeenLastCalledWith('proj-1', PRIOR_ERP_FISCAL_YEAR, 'Labor', 44000));
  });

  it('I-2 UX-039 there is ONE edit trigger for the whole table, never one per category', async () => {
    fetchMock.mockResolvedValue([ROW, MATERIALS]);
    renderForecast();
    await rowFor('Materials');
    expect(screen.getAllByRole('button', { name: /edit cost to finish/i })).toHaveLength(1);
  });

  it('I-3 opening the editor moves focus INTO it, and cancelling returns focus to the trigger', async () => {
    const user = await openEditor();
    expect(screen.getByRole('textbox', { name: 'Cost to finish for Labor' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit cost to finish' })).toHaveFocus());
  });

  it('moves focus into the editor when the forecast renders as narrow cards', async () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 390, height: 100, x: 0, y: 0, top: 0, bottom: 100, left: 0, right: 390, toJSON: () => ({}) });
    try {
      await openEditor();
      expect(screen.getByRole('textbox', { name: 'Cost to finish for Labor' })).toHaveFocus();
    } finally { rect.mockRestore(); }
  });

  it('I-3 saving also returns focus to the trigger, never to <body>', async () => {
    const user = await openEditor();
    await type(user, 'Materials', '45000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit cost to finish' })).toHaveFocus());
  });

  it('UX-039 the fiscal year is locked while the editor is open, so a save stays on the year it was opened for', async () => {
    yearsMock.mockResolvedValue([
      { fiscalYear: ERP_FISCAL_YEAR, hasActiveBudget: true },
      { fiscalYear: PRIOR_ERP_FISCAL_YEAR, hasActiveBudget: false },
    ]);
    const user = await openEditor();
    const year = screen.getByRole('combobox', { name: 'Fiscal year' });
    expect(year).toBeDisabled();
    await user.selectOptions(year, JSON.stringify({ kind: 'year', year: PRIOR_ERP_FISCAL_YEAR })).catch(() => undefined);
    expect(year).toHaveValue(JSON.stringify({ kind: 'year', year: ERP_FISCAL_YEAR }));
    await type(user, 'Materials', '45000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(upsertEtcMock).toHaveBeenCalledWith('proj-1', ERP_FISCAL_YEAR, 'Materials', 45000));
    expect(upsertEtcMock).not.toHaveBeenCalledWith('proj-1', PRIOR_ERP_FISCAL_YEAR, expect.anything(), expect.anything());
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toBeEnabled());
  });

  it('AC-PLC-009: rejects an en-US amount with excess precision before any write', async () => {
    const user = await openEditor([ROW]);
    await type(user, 'Labor', '1.234');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a non-negative amount with up to 2 decimal places.')).toBeInTheDocument();
    expect(upsertEtcMock).not.toHaveBeenCalled();
  });

  it('AC-PLC-009: parses id-ID grouping "1.234" as 1234 before the write', async () => {
    setActiveLocale(ID_LOCALE);
    const user = await openEditor([ROW]);
    await type(user, 'Labor', '1.234');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(upsertEtcMock).toHaveBeenCalledWith('proj-1', ERP_FISCAL_YEAR, 'Labor', 1234));
  });

  it('I-4 an invalid row blocks the whole save, marks the field invalid and wires the message to it', async () => {
    const user = await openEditor();
    await type(user, 'Labor', '1000');
    const field = await type(user, 'Materials', '-5');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const message = await screen.findByText('Enter a non-negative amount with up to 2 decimal places.');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field.getAttribute('aria-describedby') ?? '').toContain(message.id || message.closest('[id]')?.id || '__missing__');
    expect(upsertEtcMock).not.toHaveBeenCalled();
  });

  it('cancel discards every draft and writes nothing', async () => {
    const user = await openEditor();
    await type(user, 'Labor', '1');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(upsertEtcMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox', { name: 'Cost to finish for Labor' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit cost to finish' })).toBeInTheDocument();
  });

  it('no edit affordance without the budgetLine edit right', async () => {
    fetchMock.mockResolvedValue([ROW]);
    renderForecast({ canEdit: false });
    await rowFor('Labor');
    expect(screen.queryByRole('button', { name: /edit cost to finish/i })).not.toBeInTheDocument();
  });
});

describe('BudgetProjection — Bahasa (AC-CAT-005, AC-L10N-B01)', () => {
  it('localizes categories and the edit control without changing the amounts', async () => {
    await financeTestI18n.changeLanguage('id');
    fetchMock.mockResolvedValue([{ ...ROW, category: 'Special expenses' }]);
    renderForecast();
    expect(await screen.findByText('Biaya khusus')).toBeInTheDocument();
    expect(within(await rowFor('Biaya khusus')).getByText('$100,000')).toBeInTheDocument();
    expect(screen.queryByText('Special expenses')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit cost to finish' })).not.toBeInTheDocument();
  });
});

describe('BudgetProjection — no accounting system (#2325)', () => {
  it('AC-BCNL-010 on the PMO basis the table shows Uncategorized, the source names paid purchases, and the scope opens on All years', async () => {
    setTwoYearCurrentCalendar(['FY-2027', 'FY-2028']);
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-2027', hasActiveBudget: true }, { fiscalYear: 'FY-2028', hasActiveBudget: true }]);
    comparisonMock.mockResolvedValue([
      { category: 'Labor', budgetTotal: 5000, recorded: 1000, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 4000, percentUsed: 0.2 },
      { category: null, budgetTotal: 0, recorded: 300, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: -300, percentUsed: null },
    ]);
    renderForecast({ ...TWO_YEAR_PROJECT, ledgerBasis: 'pmo' });
    expect(await rowFor('Labor')).toHaveTextContent('$1,000');
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'all' }));
    const uncategorized = await rowFor('Uncategorized');
    expect(uncategorized).toHaveTextContent('$300');
    expect(screen.queryByText(/mapped ERP ledger/)).not.toBeInTheDocument();
    // The source on the recorded figure says paid purchases, in the row's tooltip content.
    await userEvent.hover(within(uncategorized).getByText('$300'));
    expect(await screen.findByText(/paid purchases before tax/)).toBeInTheDocument();
    // The uncategorised row has no per-category drawer.
    await userEvent.click(uncategorized);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('AC-BCNL-010 a year scope on the PMO basis says spending is not split by year, never asks for an accounting system', async () => {
    setTwoYearCurrentCalendar(['FY-2027', 'FY-2028']);
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-2027', hasActiveBudget: true }, { fiscalYear: 'FY-2028', hasActiveBudget: true }]);
    phasingMock.mockResolvedValue(phasing({ Labor: ['FY-2027'] }));
    fetchMock.mockResolvedValue([{ ...ROW, actualsToDate: null, actualsAsOf: null, projectedFinalCost: null, projectedVariance: null, projectedUtilization: null }]);
    renderForecast({ ...TWO_YEAR_PROJECT, ledgerBasis: 'pmo' });
    await rowFor('Labor');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: 'FY-2027' }));
    expect(await screen.findByTestId('forecast-incomplete')).toHaveTextContent('Labor: Spending is not split by year yet. See All years.');
    expect(screen.queryByText(/accounting system/i)).not.toBeInTheDocument();
  });

  it('AC-BCNL-014 a no-ERP organisation never reads the ERP fiscal calendar: All years, no calendar error, no Retry, the year reason in en and id', async () => {
    calendarMock.mockRejectedValue(new Error('no ERP binding'));
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-2027', hasActiveBudget: true }]);
    phasingMock.mockResolvedValue(phasing({ Labor: ['FY-2027'] }));
    renderForecast({ ...TWO_YEAR_PROJECT, ledgerBasis: 'pmo' });
    await rowFor('Labor');
    const view = screen.getByTestId('budget-forecast-view');
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'all' }));
    expect(calendarMock).not.toHaveBeenCalled();
    expect(within(view).queryByText(/fiscal calendar/i)).not.toBeInTheDocument();
    expect(within(view).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    fetchMock.mockResolvedValue([{ ...ROW, actualsToDate: null, actualsAsOf: null, projectedFinalCost: null, projectedVariance: null, projectedUtilization: null }]);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: 'FY-2027' }));
    expect(await screen.findByTestId('forecast-incomplete')).toHaveTextContent('Labor: Spending is not split by year yet. See All years.');
    expect(within(view).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('AC-BCNL-014 Bahasa: the year reason reads Pengeluaran belum dipisah per tahun', async () => {
    await financeTestI18n.changeLanguage('id');
    calendarMock.mockRejectedValue(new Error('no ERP binding'));
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-2027', hasActiveBudget: true }]);
    phasingMock.mockResolvedValue(phasing({ Labor: ['FY-2027'] }));
    fetchMock.mockResolvedValue([{ ...ROW, actualsToDate: null, actualsAsOf: null, projectedFinalCost: null, projectedVariance: null, projectedUtilization: null }]);
    renderForecast({ ...TWO_YEAR_PROJECT, ledgerBasis: 'pmo' });
    const select = await screen.findByRole('combobox', { name: /tahun fiskal/i });
    await waitFor(() => expect(within(screen.getByTestId('budget-forecast-view')).queryByText(/memuat/i)).not.toBeInTheDocument());
    await userEvent.selectOptions(select, JSON.stringify({ kind: 'year', year: 'FY-2027' }));
    expect(await screen.findByTestId('forecast-incomplete')).toHaveTextContent('Pengeluaran belum dipisah per tahun. Lihat Semua tahun.');
    expect(calendarMock).not.toHaveBeenCalled();
  });

  it('AC-BCNL-015 the Uncategorized row is not offered as openable; a row with nothing paid yet says nothing about a date', async () => {
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-2027', hasActiveBudget: true }]);
    comparisonMock.mockResolvedValue([
      { category: 'Labor', budgetTotal: 5000, recorded: 700, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: 4300, percentUsed: 0.14 },
      { category: 'Travel', budgetTotal: 1000, recorded: 0, recordedAsOf: null, mapped: true, hasLedger: false, remaining: 1000, percentUsed: 0 },
      { category: null, budgetTotal: 0, recorded: 300, recordedAsOf: READ_AT, mapped: true, hasLedger: true, remaining: -300, percentUsed: null },
    ]);
    renderForecast({ ...TWO_YEAR_PROJECT, ledgerBasis: 'pmo' });
    const uncategorized = await rowFor('Uncategorized');
    // Its only buttons explain a figure (#2084); none of them opens the row.
    for (const button of within(uncategorized).getAllByRole('button')) expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    expect(uncategorized).not.toHaveClass('cursor-pointer');
    expect(await rowFor('Labor')).toHaveClass('cursor-pointer');
    expect(within(await rowFor('Labor')).getByRole('button', { name: /Open Labor budget comparison/ })).toBeInTheDocument();
    expect(within(await rowFor('Travel')).queryByText('Date unavailable')).not.toBeInTheDocument();
  });

  it('AC-BCNL-015 a connected organisation still says when a ledger reading has no date', async () => {
    comparisonMock.mockResolvedValue([
      { category: 'Labor', budgetTotal: 5000, recorded: 700, recordedAsOf: null, mapped: true, hasLedger: true, remaining: 4300, percentUsed: 0.14 },
    ]);
    renderForecast({ ledgerBasis: 'erp' });
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'all' }));
    expect(within(await rowFor('Labor')).getByText('Date unavailable')).toBeInTheDocument();
  });

  it('AC-BCNL-014 a connected organisation with a failing calendar keeps its error and Retry', async () => {
    calendarMock.mockRejectedValue(new Error('calendar offline'));
    renderForecast({ ...TWO_YEAR_PROJECT, ledgerBasis: 'erp' });
    const view = screen.getByTestId('budget-forecast-view');
    expect(await within(view).findByText('The current project fiscal calendar is unavailable.')).toBeInTheDocument();
    expect(within(view).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('BudgetProjection — PMO fiscal calendar (#2329)', () => {
  const PMO_YEARS = [
    { name: '2025-2026', start: '2025-04-01', end: '2026-03-31' },
    { name: '2026-2027', start: '2026-04-01', end: '2027-03-31' },
  ];
  const comparisonRow = (recorded: number | null, recordedAsOf: string | null) => ({
    category: 'Labor', budgetTotal: 5000, recorded, recordedAsOf, mapped: true, hasLedger: recorded !== null && recorded > 0,
    remaining: recorded === null ? null : 5000 - recorded, percentUsed: recorded === null ? null : recorded / 5000,
  });

  it('AC-FCAL-011 with a PMO calendar the Budget tab offers its fiscal years and shows recorded spending per year', async () => {
    pmoCalendarMock.mockResolvedValue({
      status: 'resolved', project: { start: TWO_YEAR_PROJECT.projectStartDate, end: TWO_YEAR_PROJECT.projectEndDate }, years: PMO_YEARS,
    });
    yearsMock.mockResolvedValue([{ fiscalYear: '2025-2026', hasActiveBudget: true }, { fiscalYear: '2026-2027', hasActiveBudget: true }]);
    phasingMock.mockResolvedValue(phasing({ Labor: ['2025-2026', '2026-2027'] }));
    comparisonMock.mockImplementation(async (_projectId: string, fiscalYear: string | null) =>
      [fiscalYear === '2025-2026' ? comparisonRow(1000, '2026-03-31T00:00:00.000Z')
        : fiscalYear === '2026-2027' ? comparisonRow(400, '2026-04-01T00:00:00.000Z')
          : comparisonRow(1400, '2026-04-01T00:00:00.000Z')]);
    renderForecast({ ...TWO_YEAR_PROJECT, ledgerBasis: 'pmo' });
    expect(await rowFor('Labor')).toHaveTextContent('$1,400');
    expect(pmoCalendarMock).toHaveBeenCalledWith('proj-1');
    expect(calendarMock).not.toHaveBeenCalled();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: '2025-2026' }));
    await waitFor(() => expect(comparisonMock).toHaveBeenCalledWith('proj-1', '2025-2026'));
    expect(await rowFor('Labor')).toHaveTextContent('$1,000');
    expect(screen.queryByText(/not split by year/)).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: '2026-2027' }));
    await waitFor(() => expect(within(screen.getByRole('row', { name: /Labor/ })).getByText('$400')).toBeInTheDocument());
  });

  it('AC-FCAL-011 a single-year project with a PMO calendar opens on its fiscal year', async () => {
    pmoCalendarMock.mockResolvedValue({ status: 'resolved', project: { start: '2025-04-01', end: '2026-03-31' }, years: [PMO_YEARS[0]] });
    yearsMock.mockResolvedValue([{ fiscalYear: '2025-2026', hasActiveBudget: true }]);
    phasingMock.mockResolvedValue(phasing({ Labor: ['2025-2026'] }));
    comparisonMock.mockResolvedValue([comparisonRow(1000, '2026-03-31T00:00:00.000Z')]);
    renderForecast({ ledgerBasis: 'pmo' });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'year', year: '2025-2026' })));
    expect(await rowFor('Labor')).toHaveTextContent('$1,000');
  });

  it('AC-FCAL-012 with no PMO calendar the Budget tab opens on All years and a year says spending is not split', async () => {
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY-2027', hasActiveBudget: true }]);
    phasingMock.mockResolvedValue(phasing({ Labor: ['FY-2027'] }));
    comparisonMock.mockImplementation(async (_projectId: string, fiscalYear: string | null) =>
      [fiscalYear ? comparisonRow(null, null) : comparisonRow(1400, '2026-04-01T00:00:00.000Z')]);
    renderForecast({ ...TWO_YEAR_PROJECT, ledgerBasis: 'pmo' });
    await rowFor('Labor');
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'all' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: 'FY-2027' }));
    expect(await screen.findByTestId('forecast-incomplete')).toHaveTextContent('Labor: Spending is not split by year yet. See All years.');
  });

  it('AC-FCAL-013 a budget year that is not a fiscal year of the PMO calendar says spending cannot be placed in it', async () => {
    pmoCalendarMock.mockResolvedValue({
      status: 'resolved', project: { start: TWO_YEAR_PROJECT.projectStartDate, end: TWO_YEAR_PROJECT.projectEndDate }, years: PMO_YEARS,
    });
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY26', hasActiveBudget: true }]);
    phasingMock.mockResolvedValue(phasing({ Labor: ['FY26'] }));
    comparisonMock.mockImplementation(async (_projectId: string, fiscalYear: string | null) =>
      [fiscalYear === 'FY26' ? comparisonRow(null, null) : comparisonRow(1400, '2026-04-01T00:00:00.000Z')]);
    renderForecast({ ...TWO_YEAR_PROJECT, ledgerBasis: 'pmo' });
    await rowFor('Labor');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year' }), JSON.stringify({ kind: 'year', year: 'FY26' }));
    expect(await screen.findByTestId('forecast-incomplete')).toHaveTextContent(
      'Labor: FY26 is not a fiscal year of your calendar, so spending cannot be placed in it.');
  });

  it('AC-FCAL-013 Bahasa: the not-a-fiscal-year reason is translated', async () => {
    await financeTestI18n.changeLanguage('id');
    pmoCalendarMock.mockResolvedValue({
      status: 'resolved', project: { start: TWO_YEAR_PROJECT.projectStartDate, end: TWO_YEAR_PROJECT.projectEndDate }, years: PMO_YEARS,
    });
    yearsMock.mockResolvedValue([{ fiscalYear: 'FY26', hasActiveBudget: true }]);
    phasingMock.mockResolvedValue(phasing({ Labor: ['FY26'] }));
    comparisonMock.mockImplementation(async (_projectId: string, fiscalYear: string | null) =>
      [fiscalYear === 'FY26' ? comparisonRow(null, null) : comparisonRow(1400, '2026-04-01T00:00:00.000Z')]);
    renderForecast({ ...TWO_YEAR_PROJECT, ledgerBasis: 'pmo' });
    const select = await screen.findByRole('combobox', { name: /tahun fiskal/i });
    await waitFor(() => expect(within(screen.getByTestId('budget-forecast-view')).queryByText(/memuat/i)).not.toBeInTheDocument());
    await userEvent.selectOptions(select, JSON.stringify({ kind: 'year', year: 'FY26' }));
    expect(await screen.findByTestId('forecast-incomplete')).toHaveTextContent(
      'FY26 bukan tahun fiskal dalam kalender Anda, sehingga pengeluaran tidak dapat ditempatkan di dalamnya.');
  });
});

describe('#2078 the fiscal-year scope lives in the address', () => {
  const Search = () => <div data-testid="address">{useLocation().search}</div>;
  const twoYears = () => {
    setTwoYearCurrentCalendar();
    yearsMock.mockResolvedValue([]);
  };

  it('a link opens on its year with no read of the default scope first; choosing the default leaves the address', async () => {
    twoYears();
    renderForecast(TWO_YEAR_PROJECT, '/?budgetView=forecast&fiscalYear=FY-B', <Search />);
    await rowFor('Labor');
    const select = screen.getByRole('combobox', { name: 'Fiscal year' });
    expect(select).toHaveValue(JSON.stringify({ kind: 'year', year: 'FY-B' }));
    expect(comparisonMock.mock.calls.map(([, year]) => year)).toEqual(['FY-B']);
    await userEvent.selectOptions(select, JSON.stringify({ kind: 'year', year: 'FY-A' }));
    expect(screen.getByTestId('address')).toHaveTextContent('?budgetView=forecast&fiscalYear=FY-A');
    await userEvent.selectOptions(select, JSON.stringify({ kind: 'all' }));
    expect(screen.getByTestId('address')).toHaveTextContent(/^\?budgetView=forecast$/);
  });

  it('a year the project does not have opens on the default scope', async () => {
    twoYears();
    renderForecast(TWO_YEAR_PROJECT, '/?fiscalYear=FY-unknown');
    await rowFor('Labor');
    expect(screen.getByRole('combobox', { name: 'Fiscal year' })).toHaveValue(JSON.stringify({ kind: 'all' }));
  });
});
