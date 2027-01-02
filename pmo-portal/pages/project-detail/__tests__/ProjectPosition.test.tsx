import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { renderWithQueryClient } from '@/test/renderWithQueryClient';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const state = vi.hoisted(() => ({
  role: 'Project Manager',
  orgDay: '2026-10-27',
  forceInvoiceView: false,
  orgCurrency: 'IDR',
  fxRateCalls: [] as unknown[][],
  versions: [] as unknown[],
  finances: null as unknown,
  financePending: false,
  financeError: false,
  financeRefetch: vi.fn(),
  invoices: [] as unknown[],
  invoicesPending: false,
  invoicesError: false,
  invoicesRefetch: vi.fn(),
  milestones: [] as unknown[],
  milestonesPending: false,
  milestonesError: false,
  milestonesRefetch: vi.fn(),
  procurements: [] as unknown[],
  procurementsPending: false,
  procurementsError: false,
  procurementsRefetch: vi.fn(),
  budgetPosition: null as unknown,
  budgetPositionPending: false,
  budgetPositionError: false,
  budgetPositionRefetch: vi.fn(),
  billing: { contractLines: [] } as { contractNet?: number; contractLines: unknown[] },
  boqItems: [] as unknown[],
  tasks: [] as unknown[],
  taskReads: [] as string[],
  versionReads: [] as string[],
  invoiceReads: [] as Array<boolean | undefined>,
  procurementReads: [] as Array<string | null>,
}));

vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, entity: string) => {
    if (entity === 'salesInvoice' && action === 'view') return state.forceInvoiceView || state.role !== 'Engineer';
    if (entity === 'salesInvoice' && action === 'create') return ['Admin', 'Executive', 'Finance'].includes(state.role);
    if (entity === 'milestone' && action !== 'view') return ['Admin', 'Project Manager'].includes(state.role);
    if (entity === 'project' && action === 'edit') return ['Admin', 'Project Manager'].includes(state.role);
    if (entity === 'procurement' && action === 'transition') return state.role !== 'Engineer';
    if (entity === 'procurement' && action === 'view') return true;
    return true;
  },
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'viewer-1', org_id: 'org-1' }, role: state.role }),
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: state.role, realRole: state.role }),
}));
vi.mock('@/src/hooks/useBudget', () => ({
  useBudgetVersions: (id: string) => { state.versionReads.push(id); return { data: state.versions, isPending: false, isError: false, refetch: vi.fn() }; },
}));
vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({ data: state.finances, isPending: state.financePending, isError: state.financeError, refetch: state.financeRefetch }),
}));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({
  useProjectBudgetPositions: () => ({
    data: state.budgetPosition ? { p1: state.budgetPosition } : {},
    isPending: state.budgetPositionPending,
    isError: state.budgetPositionError,
    refetch: state.budgetPositionRefetch,
  }),
}));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: (_p: string, opts?: { enabled?: boolean }) => { state.invoiceReads.push(opts?.enabled); return { data: state.invoices, isPending: state.invoicesPending, isError: state.invoicesError, refetch: state.invoicesRefetch }; },
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: state.orgDay, isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrencyState: () => ({ currency: state.orgCurrency, isResolved: true, isError: false }),
}));
vi.mock('@/src/hooks/useFxRates', () => ({
  useFxRate: (...args: unknown[]) => {
    state.fxRateCalls.push(args);
    return { data: { rate: 16_300, rate_date: '2026-10-09' }, isPending: false, isError: false, refetch: vi.fn() };
  },
}));
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => ({ data: state.milestones, isPending: state.milestonesPending, isError: state.milestonesError, refetch: state.milestonesRefetch }),
  useMilestoneMutations: () => ({ create: { mutateAsync: vi.fn() }, update: { mutateAsync: vi.fn() }, remove: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProjectProcurements: (id: string | null) => { state.procurementReads.push(id); return { data: state.procurements, isPending: state.procurementsPending, isError: state.procurementsError, refetch: state.procurementsRefetch }; },
  useProjectCommittedSpend: () => ({ data: 0, otherCurrencies: [], commitmentSource: 'pmo', ledgerBasis: 'erp', ownershipPending: false, ownershipError: false, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProgressBilling', () => ({ useBoqItems: () => ({ data: state.boqItems, isPending: false, isError: false, refetch: vi.fn() }), useProjectBilling: () => ({ data: { contractNet: 1_000, ...state.billing }, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useTasks', () => ({ useTasks: (id: string) => { if (id) state.taskReads.push(id); return { data: state.tasks, isPending: false, isError: false, refetch: vi.fn() }; } }));
vi.mock('../ProjectProfitLossSection', () => ({ default: () => null }));

import { useBudgetPosition, useOverdueReceivables, useProjectAttention } from '@/src/hooks/useProjectPosition';
import { buildBudgetSummaryRows } from '@/src/lib/budget/budgetModel';
import { CostBlock, DeliveryBlock, MoneyBlock } from '../ProjectBlocks';
import { PrimaryProjectAction } from '../ProjectSections';
import { ProjectAttention } from '../ProjectAttention';
import { MyOpenTasks } from '../MyOpenTasks';

const project = (overrides: Omit<Partial<ProjectWithRefs>, 'contract_value'> & { contract_value?: number | null } = {}) => ({
  id: 'p1', status: 'Ongoing Project', currency: 'USD', contract_value: 1_000,
  contract_date: '2026-10-10', tax_treatment: 'exclusive', tax_amount: 0,
  ...overrides,
}) as ProjectWithRefs;

const renderMoneyPosition = (value = project()) => renderWithQueryClient(
  <MemoryRouter><MoneyBlock project={value} /></MemoryRouter>,
);

const budgetVersion = (lineItems: unknown[]) => ({
  id: 'bv1', status: 'Active', line_items: lineItems,
});

const actuals = (categories: unknown[], currency = 'USD') => ({ actuals: { currency, categories } });
const budgetPosition = (overrides: Record<string, unknown> = {}) => ({
  projectId: 'p1', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '100',
  spent: '90', openCommitment: '0', consumption: '90', complete: true, usedRatio: '0.9', usedPercent: '90',
  consumptionVariance: '-10', riskEligible: true, atRisk: true, ...overrides,
});

// #2204: the server projection's per-currency invoice bucket the Money position reads.
const usdBucket = (overrides: Record<string, unknown> = {}) => ({
  currency: 'USD', invoice_count: 1, invoiced: '250.00', settled: '200.00', outstanding: '50.00',
  missing_amount: 0, missing_outstanding: 0, tax_basis: 'inclusive', work_revenue: '250.00', missing_work: 0, ...overrides,
});
const invoice = (overrides: Record<string, unknown> = {}) => ({
  id: 'inv-1', status: 'Submitted', invoice_date: '2026-10-01', erp_due_date: '2026-10-20',
  erp_payment_terms_days: 30, erp_outstanding_amount: '50', grand_total: '9999', tax_treatment: 'inclusive', tax_amount: 0,
  ...overrides,
});

beforeEach(() => {
  state.role = 'Project Manager';
  state.orgDay = '2026-10-27';
  state.forceInvoiceView = false;
  state.orgCurrency = 'IDR';
  state.fxRateCalls = [];
  state.versions = [];
  state.finances = null;
  state.financePending = false;
  state.financeError = false;
  state.financeRefetch.mockReset();
  state.invoices = [];
  state.invoicesPending = false;
  state.invoicesError = false;
  state.invoicesRefetch.mockReset();
  state.milestones = [];
  state.milestonesPending = false;
  state.milestonesError = false;
  state.milestonesRefetch.mockReset();
  state.procurements = [];
  state.procurementsPending = false;
  state.procurementsError = false;
  state.procurementsRefetch.mockReset();
  state.budgetPosition = null;
  state.budgetPositionPending = false;
  state.budgetPositionError = false;
  state.budgetPositionRefetch.mockReset();
  state.billing = { contractLines: [] };
  state.boqItems = [];
  state.tasks = [];
  state.taskReads = [];
});

afterEach(() => vi.useRealTimers());

describe('project money position', () => {
  it('W11 reads no budget versions, invoices or purchases when the screen shows no attention rows', () => {
    state.versionReads.length = 0; state.invoiceReads.length = 0; state.procurementReads.length = 0;
    const view = renderHook(() => useProjectAttention(project(), 'money', { moneyReads: false }));
    expect(state.versionReads.every((id) => id === '')).toBe(true);
    expect(state.invoiceReads.every((on) => on === false)).toBe(true);
    expect(state.procurementReads.every((id) => id === null)).toBe(true);
    expect(view.result.current.isPending).toBe(false);
    view.unmount();
    state.versionReads.length = 0;
    renderHook(() => useProjectAttention(project(), 'money'));
    expect(state.versionReads.at(-1)).toBe('p1');
  });
  it('starts the task read for the delivery lens only', () => {
    const view = renderHook(({ lens }: { lens: 'pm' | 'money' | 'delivery' }) => useProjectAttention(project(), lens), { initialProps: { lens: 'pm' } });
    expect(state.taskReads).toEqual([]);
    view.rerender({ lens: 'money' });
    expect(state.taskReads).toEqual([]);
    view.rerender({ lens: 'delivery' });
    expect(state.taskReads).toEqual(['p1']);
  });
  it('uses the organization day when deciding whether project phases are late', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-28T00:15:00.000Z'));
    state.milestones = [{ id: 'm1', name: 'Design', target_date: '2026-10-27', effective_pct: 40, task_count: 2 }];

    const { result } = renderHook(() => useProjectAttention(project(), 'pm'));
    expect(result.current.items.some((item) => item.key === 'phases')).toBe(false);
  });

  it('keeps the canonical project total when category allocation is unknown', () => {
    state.versions = [budgetVersion([
      { category: 'Labor', budgeted_amount: '100' },
      { category: 'Materials', budgeted_amount: '100' },
    ])];
    state.finances = actuals([
      { category: 'Labor', mapped: true, amount: '90' },
      { category: 'Materials', mapped: false, amount: '20' },
    ]);
    state.budgetPosition = budgetPosition({ activeBudgetAmount: '200', spent: '90', consumption: '90', usedRatio: '0.45', usedPercent: '45', consumptionVariance: '-110', atRisk: false });

    const { result } = renderHook(() => useBudgetPosition(project()));
    expect(result.current.spent).toBe(90);
    expect(result.current.unknown).toBe(1);
  });

  it('AC-2330-006 states paid spending with no budget category beside the categories, which keep their figures', () => {
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.finances = { actuals: { currency: 'USD', total: null, uncategorized: { amount: '50.00' }, categories: [
      { category: 'Labor', mapped: true, amount: '60' },
    ] } };
    state.budgetPosition = budgetPosition({ spent: '110', consumption: '110', usedRatio: '1.1', usedPercent: '110', consumptionVariance: '10', atRisk: true });

    const { result } = renderHook(() => useBudgetPosition(project()));
    expect(result.current.rows).toEqual([{ category: 'Labor', budget: 100, actual: 60 }]);
    expect(result.current.unknown).toBe(0);
    expect(result.current.uncategorized).toEqual({ amount: 50 });
    expect(result.current.spent).toBe(110);
  });

  it('AC-2330-006 the Overview cost block names the paid spending that has no budget category', () => {
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.finances = { actuals: { currency: 'USD', total: null, uncategorized: { amount: '50.00' }, categories: [
      { category: 'Labor', mapped: true, amount: '60' },
    ] } };
    state.budgetPosition = budgetPosition({ spent: '110', consumption: '110', usedRatio: '1.1', usedPercent: '110', consumptionVariance: '10', atRisk: true });
    renderWithQueryClient(<MemoryRouter><CostBlock project={project()} /></MemoryRouter>);
    expect(screen.getByText('$50.00 paid has no budget category, so it is not in any category.')).toBeInTheDocument();
  });

  it('AC-2330-006 the Overview cost block states the uncategorized amount in the spending currency, with that currency\'s own precision', () => {
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.finances = { actuals: { currency: 'IDR', total: null, uncategorized: { amount: '1234.56' }, categories: [
      { category: 'Labor', mapped: true, amount: '60' },
    ] } };
    state.budgetPosition = budgetPosition({ currency: 'IDR', budgetCurrency: 'IDR', spent: '1294.56', consumption: '1294.56', usedRatio: '12.9456', usedPercent: '1294', consumptionVariance: '1194.56', atRisk: true });
    renderWithQueryClient(<MemoryRouter><CostBlock project={project({ currency: 'IDR' })} /></MemoryRouter>);
    expect(screen.getByText(`IDR 1,235 paid has no budget category, so it is not in any category.`)).toBeInTheDocument();
  });

  it('gives labour its own row when it counts and no budget was set for it, also before any hour has a rate', () => {
    state.versions = [budgetVersion([{ category: 'Materials', budgeted_amount: '100' }])];
    const labour = { from: '2026-10-01', amount: '0.00', hours: '12', unpriced_hours: '12', unknown: false };
    state.finances = { actuals: { ...(actuals([{ category: 'Materials', mapped: true, amount: '60' }]) as { actuals: object }).actuals, labour } };
    state.budgetPosition = budgetPosition({ spent: '60', consumption: '60', usedRatio: '0.6', usedPercent: '60', consumptionVariance: '-40', atRisk: false });
    const { result } = renderHook(() => useBudgetPosition(project()));
    expect(result.current.rows).toEqual([{ category: 'Materials', budget: 100, actual: 60 }, { category: 'Labor', budget: 0, actual: 0 }]);
    expect(result.current.unknown).toBe(0);
    expect(result.current.labour).toEqual(labour);
  });

  it('includes paid spending in categories without a budget line', () => {
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.finances = actuals([
      { category: 'Labor', mapped: true, amount: '0' },
      { category: 'Materials', mapped: true, amount: '60' },
    ]);
    state.budgetPosition = budgetPosition({ spent: '60', consumption: '60', usedRatio: '0.6', usedPercent: '60', consumptionVariance: '-40', atRisk: false });

    const { result } = renderHook(() => useBudgetPosition(project()));
    expect(result.current.rows).toContainEqual({ category: 'Materials', budget: 0, actual: 60 });
    expect(result.current.spent).toBe(60);
    const rows = buildBudgetSummaryRows({
      lines: [{ category: 'Labor', description: null, budgeted_amount: 100 }],
      actuals: result.current.rows,
      procurements: [{ status: 'Paid', budget_category: 'Materials', approved_total_value: 60, total_value: 60, open_commitment: 0, currency: 'USD' }],
      canReadProcurements: true,
      currency: 'USD',
    });
    expect(rows.find((row) => row.category === 'Materials')).toMatchObject({ budget: 0, spent: 60, committed: 0 });
  });

  it('withholds budget comparisons when actuals are in another currency', () => {
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.finances = actuals([{ category: 'Labor', mapped: true, amount: '90' }], 'EUR');
    state.budgetPosition = budgetPosition({ currency: 'EUR', spent: '90' });

    const { result } = renderHook(() => useBudgetPosition(project()));
    expect(result.current.rows[0]?.actual).toBeNull();
    expect(result.current.spent).toBeNull();
    expect(result.current.unknown).toBe(1);
  });

  it('#2066 actuals in another currency stay readable in their own currency but are never compared', () => {
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }, { category: 'Materials', budgeted_amount: '100' }])];
    state.finances = actuals([
      { category: 'Labor', mapped: true, amount: '90' },
      { category: 'Materials', mapped: false, amount: null },
    ], 'IDR');
    state.budgetPosition = budgetPosition({ currency: 'IDR', spent: '90' });

    const { result } = renderHook(() => useBudgetPosition(project()));
    expect(result.current.spendCurrency).toBe('IDR');
    expect(result.current.currencyDiffers).toBe(true);
    expect(result.current.spendRows).toEqual([{ category: 'Labor', actual: 90 }, { category: 'Materials', actual: null }]);
    expect(result.current.rows.map((row) => row.actual)).toEqual([null, null]);
    expect(result.current.spent).toBeNull();
    expect(result.current.displaySpent).toEqual({ amount: 90, currency: 'IDR' });
    expect(result.current.budgetComparisonKnown).toBe(false);
  });

  it('#2066 actuals in the project currency compare as before and are not flagged as a different currency', () => {
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.finances = actuals([{ category: 'Labor', mapped: true, amount: '90' }]);
    state.budgetPosition = budgetPosition();

    const { result } = renderHook(() => useBudgetPosition(project()));
    expect(result.current.currencyDiffers).toBe(false);
    expect(result.current.spendRows).toEqual([{ category: 'Labor', actual: 90 }]);
    expect(result.current.rows[0]?.actual).toBe(90);
  });

  it('#2066 the Overview cost block says spending is in another currency, not that it is unlinked', () => {
    state.role = 'Admin';
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.finances = actuals([{ category: 'Labor', mapped: true, amount: '90' }], 'IDR');
    state.budgetPosition = budgetPosition({ currency: 'IDR', spent: '90' });
    renderWithQueryClient(<MemoryRouter><CostBlock project={project()} /></MemoryRouter>);
    expect(screen.getByText('Budget $100')).toBeInTheDocument();
    expect(screen.getByText('Spending is recorded in IDR, not the project currency, so it is not compared with the budget.')).toBeInTheDocument();
    expect(screen.queryByText("Spending isn't linked yet.")).not.toBeInTheDocument();
    expect(screen.queryByText(/% used|within budget|over budget/i)).not.toBeInTheDocument();
  });

  it('sorts known over-budget categories by the largest overrun first', () => {
    state.versions = [budgetVersion([
      { category: 'Labor', budgeted_amount: '100' },
      { category: 'Materials', budgeted_amount: '100' },
      { category: 'Equipment', budgeted_amount: '100' },
    ])];
    state.finances = actuals([
      { category: 'Labor', mapped: true, amount: '140' },
      { category: 'Materials', mapped: true, amount: '180' },
      { category: 'Equipment', mapped: true, amount: '120' },
    ]);
    state.budgetPosition = budgetPosition({ activeBudgetAmount: '300', spent: '440', consumption: '440', usedRatio: '1.4667', usedPercent: '147', consumptionVariance: '140', atRisk: true });

    const { result } = renderHook(() => useBudgetPosition(project()));
    expect(result.current.overRows.map((row) => row.category)).toEqual(['Materials', 'Labor', 'Equipment']);
    expect(result.current.spent).toBe(440);
  });

  it('uses only complete unpaid balances for overdue receivables and otherwise shows age without invoice totals', () => {
    state.invoices = [
      invoice({ id: 'inv-1', erp_due_date: '2026-10-20', erp_outstanding_amount: '50', grand_total: '9999' }),
      invoice({ id: 'inv-2', erp_due_date: '2026-10-23', erp_outstanding_amount: null, grand_total: '8888' }),
    ];

    const { result } = renderHook(() => useOverdueReceivables(project()));
    expect(result.current.data).toMatchObject({ count: 2, oldest: 7, balance: null });

    const attention = renderHook(() => useProjectAttention(project(), 'money'));
    const ar = attention.result.current.items.find((item) => item.key === 'ar');
    expect(ar?.size).toBe('7 days past due');
    expect(ar?.size).not.toContain('9999');
    expect(ar?.size).not.toContain('8888');
  });

  it('shows the summed unpaid balance only when every overdue invoice balance is known', () => {
    state.invoices = [
      invoice({ id: 'inv-1', erp_due_date: '2026-10-20', erp_outstanding_amount: '50' }),
      invoice({ id: 'inv-2', erp_due_date: '2026-10-23', erp_outstanding_amount: '25' }),
    ];

    const { result } = renderHook(() => useOverdueReceivables(project()));
    expect(result.current.data).toMatchObject({ count: 2, oldest: 7, balance: 75 });
  });

  it('collects over-budget, overdue, late-phase and waiting-request actions with danger items first', () => {
    const twoDaysAgo = new Date(`${state.orgDay}T00:00:00Z`);
    twoDaysAgo.setUTCDate(twoDaysAgo.getUTCDate() - 2);
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.finances = actuals([{ category: 'Labor', mapped: true, amount: '130' }]);
    state.budgetPosition = budgetPosition({ activeBudgetAmount: '100', spent: '130', consumption: '130', usedRatio: '1.3', usedPercent: '130', consumptionVariance: '30', atRisk: true });
    state.invoices = [invoice({ id: 'inv-1', erp_due_date: '2026-10-20', erp_outstanding_amount: '40' })];
    state.milestones = [{ id: 'm1', name: 'Design', target_date: twoDaysAgo.toISOString().slice(0, 10), effective_pct: 40, task_count: 2 }];
    state.procurements = [{
      id: 'req-1', status: 'Requested', requested_by_id: 'another-user',
      approvalRoute: { route: 'flat', approvers: [] },
    }];

    const { result } = renderHook(() => useProjectAttention(project(), 'pm'));
    expect(result.current.items.map((item) => item.key)).toEqual(['budget', 'ar', 'phases', 'approve']);
    // N16: a late phase carries the same red as the phase rows, not the warning tone.
    expect(result.current.items.find((item) => item.key === 'phases')?.tone).toBe('danger');
    expect(result.current.items.slice(0, 2).every((item) => item.tone === 'danger')).toBe(true);
    expect(result.current.items[0]).toMatchObject({ what: 'Project over on spending', to: '/projects/p1/budget' });
    expect(result.current.items[1]?.size).toContain('$40 unpaid');
    expect(result.current.items[2]?.what).toContain('Design');
    expect(result.current.items[3]?.what).toBe('Procurement waiting for your approval');
    expect(result.current.items[3]?.size).toBe('1 procurement');
  });

  it('counts waiting procurements in the plural only when there are several', () => {
    const waiting = (id: string) => ({ id, status: 'Requested', requested_by_id: 'another-user', approvalRoute: { route: 'flat', approvers: [] } });
    state.procurements = [waiting('req-1'), waiting('req-2')];
    const { result } = renderHook(() => useProjectAttention(project(), 'pm'));
    expect(result.current.items.find((item) => item.key === 'approve')).toMatchObject({
      what: '2 procurements waiting for your approval', size: '2 procurements',
    });
  });

  it('says which lateness figure a several-phase row carries: the count, and the worst by N days', () => {
    const daysAgo = (n: number) => {
      const d = new Date(`${state.orgDay}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - n);
      return d.toISOString().slice(0, 10);
    };
    state.milestones = [
      { id: 'm1', name: 'Design', target_date: daysAgo(288), effective_pct: 40, task_count: 2 },
      { id: 'm2', name: 'Build', target_date: daysAgo(30), effective_pct: 10, task_count: 3 },
      { id: 'm3', name: 'Test', target_date: daysAgo(5), effective_pct: 10, task_count: 1 },
    ];
    const { result } = renderHook(() => useProjectAttention(project(), 'pm'));
    const phases = result.current.items.find((item) => item.key === 'phases');
    expect(phases?.what).toBe('3 phases late, worst by 288 days');
    expect(phases?.size).toBeUndefined();
  });

  it('shows the Engineer only their overdue or blocked task attention', () => {
    state.role = 'Engineer';
    // Exercise the lens rule independently of the invoice permission gate: even if a stale or
    // overbroad reader supplies receivables, the delivery lens must not surface money attention.
    state.forceInvoiceView = true;
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.finances = actuals([{ category: 'Labor', mapped: true, amount: '130' }]);
    state.invoices = [invoice()];
    state.milestones = [{ id: 'm1', name: 'Late phase', target_date: '2000-01-01', effective_pct: 40, task_count: 2 }];
    state.procurements = [{ id: 'req-1', status: 'Requested', requested_by_id: 'other', approvalRoute: { route: 'flat', approvers: [] } }];
    state.tasks = [
      { id: 'task-1', name: 'Review drawings', status: 'Blocked', assignee_id: 'viewer-1', end_date: '2000-01-01' },
      { id: 'task-2', name: 'Someone else task', status: 'Blocked', assignee_id: 'other', end_date: '2000-01-01' },
      { id: 'task-3', name: 'Finished task', status: 'Done', assignee_id: 'viewer-1', end_date: '2000-01-01' },
    ];

    const { result } = renderHook(() => useProjectAttention(project(), 'delivery'));
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]).toMatchObject({
      key: 'task-task-1', what: 'Review drawings is blocked', tone: 'danger',
      action: 'Open task', to: '/projects/p1/tasks?open=task-1',
    });
    expect(result.current.items[0]?.what).not.toContain('budget');
  });

  it.each(['milestones', 'budget actuals', 'receivables', 'procurements'])(
    'does not declare the project clear while %s is pending', (source) => {
      if (source === 'milestones') state.milestonesPending = true;
      if (source === 'budget actuals') {
        state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
        state.financePending = true;
      }
      if (source === 'receivables') state.invoicesPending = true;
      if (source === 'procurements') state.procurementsPending = true;

      const { result } = renderHook(() => useProjectAttention(project(), 'pm'));
      expect(result.current.isPending).toBe(true);
      const view = render(<ProjectAttention items={result.current.items} isPending={result.current.isPending} />);
      expect(view.getByRole('heading', { name: 'Needs attention' })).toBeInTheDocument();
      expect(view.queryByText(/Nothing needs you/i)).not.toBeInTheDocument();
    },
  );

  it('reports one failed spending check with a retry instead of a clear state', async () => {
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.financeError = true;
    const { result } = renderHook(() => useProjectAttention(project(), 'pm'));
    const view = render(
      <ProjectAttention items={result.current.items} isPending={result.current.isPending} error={result.current.error} />,
    );
    expect(view.getByText("Couldn't check spending")).toBeInTheDocument();
    expect(view.queryByText(/Nothing needs you/i)).not.toBeInTheDocument();
    await userEvent.click(view.getByRole('button', { name: 'Retry' }));
    expect(state.financeRefetch).toHaveBeenCalled();
  });
});

describe('project primary invoice action', () => {
  it('prioritizes Chase payment while an invoice is overdue', async () => {
    state.role = 'Finance';
    state.finances = { remaining_to_invoice: 500 };
    state.invoices = [invoice({ erp_due_date: '2026-10-20', erp_outstanding_amount: '50' })];

    renderWithQueryClient(
      <MemoryRouter><PrimaryProjectAction project={project()} isPipeline={false} /></MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Chase payment' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
  });

  it('offers Raise invoice at the five-percent remaining threshold and nothing below it', () => {
    state.role = 'Finance';
    state.invoices = [];
    state.finances = { remaining_to_invoice: 50 };
    const view = renderWithQueryClient(
      <MemoryRouter><PrimaryProjectAction project={project()} isPipeline={false} /></MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Raise invoice' })).toBeInTheDocument();

    view.unmount();
    state.finances = { remaining_to_invoice: 49 };
    renderWithQueryClient(
      <MemoryRouter><PrimaryProjectAction project={project()} isPipeline={false} /></MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
  });

  it.each([
    ['pipeline deal', 'Finance', true],
    ['role without invoice permission', 'Engineer', false],
  ])('offers no invoice action for a %s', (_case, role, isPipeline) => {
    state.role = role;
    state.finances = { remaining_to_invoice: 500 };
    state.invoices = [];

    renderWithQueryClient(
      <MemoryRouter><PrimaryProjectAction project={project()} isPipeline={isPipeline} /></MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Chase payment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
  });

  it('uses accepted unclaimed contract quantities when contract lines exist', () => {
    state.role = 'Finance';
    state.invoices = [];
    state.finances = { remaining_to_invoice: 10 };
    state.billing = { contractLines: [{ allocations: [
      { acceptedQuantity: 8, claimedQuantity: 5 },
      { acceptedQuantity: 4, claimedQuantity: 4 },
    ] }] };

    renderWithQueryClient(
      <MemoryRouter><PrimaryProjectAction project={project()} isPipeline={false} /></MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Raise invoice' })).toBeInTheDocument();
  });

  it('does not raise an invoice when all accepted contract quantities have been claimed', () => {
    state.role = 'Finance';
    state.invoices = [];
    state.finances = { remaining_to_invoice: 500 };
    state.billing = { contractLines: [{ allocations: [
      { acceptedQuantity: 8, claimedQuantity: 8 },
    ] }] };

    renderWithQueryClient(
      <MemoryRouter><PrimaryProjectAction project={project()} isPipeline={false} /></MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
  });

  it('offers only Chase payment in contract-only mode', () => {
    state.role = 'Finance';
    state.invoices = [];
    state.finances = { remaining_to_invoice: 500 };
    renderWithQueryClient(
      <MemoryRouter><PrimaryProjectAction project={project()} isPipeline={false} chaseOnly /></MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
  });

  it('takes Raise invoice to Contract & billing and omits it in contract-only mode', async () => {
    state.role = 'Finance';
    state.invoices = [];
    state.finances = { remaining_to_invoice: 50 };
    renderWithQueryClient(
      <MemoryRouter initialEntries={['/projects/p1/overview']}>
        <Routes>
          <Route path="/projects/p1/overview" element={<PrimaryProjectAction project={project()} isPipeline={false} />} />
          <Route path="/projects/p1/contract" element={<p>Contract &amp; billing surface</p>} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Raise invoice' }));
    expect(screen.getByText('Contract & billing surface')).toBeInTheDocument();
  });
});

describe('pipeline overview blocks and engineer task links', () => {
  it('keeps the pre-win budget estimate while making the phase planner reachable', () => {
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.finances = actuals([{ category: 'Labor', mapped: true, amount: '150' }]);
    state.milestones = [{ id: 'm1', name: 'Should not leak', weight: 1, effective_pct: 50, target_date: null, task_count: 1 }];
    renderWithQueryClient(
      <ToastProvider><MemoryRouter>
        <CostBlock project={project({ budget: 1200 })} isPipeline />
        <DeliveryBlock projectId="p1" isPipeline />
      </MemoryRouter></ToastProvider>,
    );
    expect(screen.getByText('Estimated budget $1,200')).toBeInTheDocument();
    expect(screen.getByText('Should not leak')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add phase' })).toBeInTheDocument();
    expect(screen.queryByText(/over budget|within budget/i)).not.toBeInTheDocument();
  });

  it('keeps an unknown budget total without a false within-budget claim and names one setup fix', () => {
    state.role = 'Admin';
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.finances = actuals([{ category: 'Labor', mapped: false, amount: null }]);
    renderWithQueryClient(<MemoryRouter><CostBlock project={project()} /></MemoryRouter>);
    expect(screen.getByText('Budget $100')).toBeInTheDocument();
    expect(screen.queryByText(/within budget/i)).not.toBeInTheDocument();
    expect(screen.getByText("Spending isn't linked yet.")).toBeInTheDocument();
    // The note is the one caveat: the summary line does not also say spending is unavailable.
    expect(screen.queryByText(/Spending is unavailable/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Finish spending setup' })).toHaveAttribute('href', '/administration/accounting#budget-account-map');
    expect(screen.queryByText(/categories have no spending linked yet/i)).not.toBeInTheDocument();
  });

  it('says only that there are no phases yet: an empty timeline does not mount the progress curve', () => {
    state.milestones = [];
    renderWithQueryClient(<ToastProvider><MemoryRouter><DeliveryBlock projectId="p1"><p>Progress curve</p></DeliveryBlock></MemoryRouter></ToastProvider>);
    const block = screen.getByRole('region', { name: 'Phase timeline' });
    expect(block).toHaveTextContent('No phases yet. Add phases to track delivery progress.');
    expect(within(block).queryByText('Progress curve')).not.toBeInTheDocument();
  });

  it('shows category rows worst first and opens the Budget area from a category row', () => {
    state.role = 'Admin';
    state.versions = [budgetVersion([
      { category: 'Labor', budgeted_amount: '100' },
      { category: 'Materials', budgeted_amount: '100' },
    ])];
    state.finances = actuals([
      { category: 'Labor', mapped: true, amount: '150' },
      { category: 'Materials', mapped: true, amount: '50' },
    ]);
    renderWithQueryClient(<MemoryRouter><CostBlock project={project()} /></MemoryRouter>);
    const links = screen.getAllByRole('link', { name: /Open .* in Budget/ });
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Open Labor in Budget', 'Open Materials in Budget',
    ]);
    expect(links[0]).toHaveAttribute('href', '/projects/p1/budget');
  });

  it('keeps phase editing reachable on phone layouts', () => {
    renderWithQueryClient(<MemoryRouter><DeliveryBlock projectId="p1" /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Update phases' })).not.toHaveClass('max-md:hidden');
  });

  it('links the open-task count to the filtered task tab and uses destructive text for urgency', () => {
    state.tasks = [
      { id: 'task-17', name: 'Review drawings', status: 'In Progress', assignee_id: 'viewer-1', end_date: '2000-01-01' },
      { id: 'task-18', name: 'Archived review', status: 'In Progress', assignee_id: 'viewer-1', end_date: '2000-01-01', archived_at: '2026-10-01' },
    ];
    renderWithQueryClient(<MemoryRouter><MyOpenTasks projectId="p1" /></MemoryRouter>);
    expect(screen.getByRole('link', { name: /1 open task/i })).toHaveAttribute('href', '/projects/p1/tasks?scope=mine&status=open');
    expect(screen.queryByText('Review drawings')).not.toBeInTheDocument();
    expect(screen.getByText(/1 overdue/i)).toHaveClass('text-destructive-text');
  });
});

describe('contract billing block', () => {
  it('AC-1402-M1/M5/M6 keeps full finance provenance in a quiet Money position Details disclosure', async () => {
    state.role = 'Finance';
    state.finances = {
      contract_invoiced: '250', remaining_to_invoice: '750',
      invoices: [{ currency: 'USD', invoice_count: 2, invoiced: '250', settled: '100', outstanding: '150', missing_outstanding: 0, work_revenue: '230', tax_basis: 'mixed' }],
      cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '100' }] },
      actuals: { currency: 'USD', total: '100.00', as_of: '2026-10-25T00:00:00Z', excludes_restricted_rows: true, tagged_total: '80.00', attributed_total: '20.00', categories: [{ category: 'Labor', mapped: true, amount: '100.00', attributed_amount: '20.00' }, { category: 'Travel', mapped: false, amount: null }] },
    };
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '200' }])];

    renderWithQueryClient(<MemoryRouter><MoneyBlock project={project()} /></MemoryRouter>);

    const details = screen.getByRole('button', { name: 'Details' });
    expect(details).toHaveClass('hit-target'); // #2135: 24px hit area on a mouse
    expect(details).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Project finances')).not.toBeInTheDocument();

    await userEvent.click(details);
    expect(details).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Project finances')).toBeInTheDocument();
    expect(screen.getByText('2 invoices')).toBeInTheDocument();
    expect(screen.getByText(/Updated/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Recorded spending · USD' })).toBeInTheDocument();
    expect(screen.getByText('Some spending is hidden by your access.', { exact: true })).toHaveAttribute('role', 'status');
    const setupPrompt = screen.getByTestId('spending-setup-prompt');
    expect(setupPrompt).toHaveTextContent('Recorded spending will appear after account setup is complete.');
    expect(within(setupPrompt).getByRole('link', { name: 'Open spending setup' })).toHaveAttribute(
      'href', '/administration/accounting#budget-account-map',
    );
    expect(screen.getByText('Show category details')).toBeInTheDocument();
    expect(screen.getByText('Contract remaining after cost')).toBeInTheDocument();
    const currencySection = within(screen.getByTestId('project-finances-USD'));
    expect(currencySection.getByText('Invoiced')).toBeInTheDocument();
    expect(currencySection.getByText('Settled')).toBeInTheDocument();
    expect(currencySection.getByText('Outstanding')).toBeInTheDocument();
    expect(currencySection.getByText('Billed-work revenue')).toBeInTheDocument();
    expect(currencySection.getByText('Mixed tax bases')).toBeInTheDocument();
    expect(screen.getByText('Remaining to invoice')).toBeInTheDocument();

    await userEvent.click(details);
    expect(details).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Project finances')).not.toBeInTheDocument();
  });

  it('AC-UNB-001 shows the contract invoice position on a won project', async () => {
    state.role = 'Finance';
    state.invoices = [invoice({ currency: 'IDR', amount: 2200 }), invoice({ id: 'inv-2', currency: 'IDR', amount: 900, status: 'Unpaid' })];
    state.finances = {
      contract_invoiced: '2900', remaining_to_invoice: '7100',
      invoices: [{ currency: 'IDR', invoice_count: 2, invoiced: '3100', settled: '0', outstanding: '3100', missing_outstanding: 0, work_revenue: '2900', tax_basis: 'mixed' }],
      cash_received: { state: 'known', buckets: [] },
      actuals: { currency: null, total: null, as_of: null, excludes_restricted_rows: false, categories: [] },
    };
    renderWithQueryClient(<MemoryRouter><MoneyBlock project={project({ currency: 'IDR', contract_value: 10000, tax_treatment: 'exclusive' })} /></MemoryRouter>);

    await userEvent.click(screen.getByText('Details', { exact: true }));
    expect(screen.getByRole('heading', { name: 'Contract invoice position · IDR' })).toBeInTheDocument();
    expect(screen.getByText('Invoiced against contract').parentElement).toHaveTextContent('2,900');
    expect(screen.getByText('Remaining to invoice').parentElement).toHaveTextContent('7,100');
    expect(screen.getByTestId('project-finances-contract-basis')).toHaveTextContent('excl. tax');
  });

  it('shows the contract-to-paid cascade from BoQ, work-order allocation, and invoice facts', () => {
    state.boqItems = [{ id: 'boq-1', quantity: 10, rate: 100 }];
    state.billing = { contractLines: [{ allocations: [
      { boqItemId: 'boq-1', quantity: 5, acceptedQuantity: 4 },
    ] }] };
    state.invoices = [{ ...invoice(), currency: 'USD', amount: 250, erp_outstanding_amount: 50 }];
    state.finances = {
      contract_invoiced: '250', remaining_to_invoice: '750', invoices: [usdBucket()],
      cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '150' }], receipt_count: 1 },
      actuals: { currency: 'USD', total: '100.00', as_of: null, excludes_restricted_rows: false, categories: [] },
    };

    renderWithQueryClient(<MemoryRouter><MoneyBlock project={project()} /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Money position' })).toBeInTheDocument();
    // The contract value is a header fact; the panel holds the client's four figures: each figure sits with its own label, a stage carries its share of the contract.
    const figure = (label: string) => screen.getByText(label, { exact: true }).closest('[data-testid^="money-figure-"]') as HTMLElement;
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0);
    expect(figure('In work orders')).toHaveTextContent(/\$500.*50% of contract/);
    expect(figure('Delivered')).toHaveTextContent(/\$400.*40% of contract/);
    expect(figure('Invoiced')).toHaveTextContent(/\$250.*25% of contract/);
    expect(figure('Paid')).toHaveTextContent(/\$200.*20% of contract.*Received \$150/);
  });

  it.each([
    // Items worth 1,000 on a 7,800,000 contract once read "7700% of contract".
    ['add up to less than the approved value: the approved value', 5_000, 5_000, '5% of contract', /Contract items add up to \$1,000 so far.*approved contract value/],
    ['equal the approved value', 1_000, 1_000, '25% of contract', null],
    ['add up to more than the approved value: the items', 500, 500, '25% of contract', /Contract items add up to \$1,000\. The shares above use that total/],
    ['are the only value recorded', null, 0, null, /Contract items add up to \$1,000\. The shares above use that total/],
  ])('takes each share of the contract when its items %s', (_case, contractValue, contractNet, share, note) => {
    state.boqItems = [{ id: 'boq-1', quantity: 10, rate: 100 }];
    state.billing = { contractNet, contractLines: [] };
    state.finances = { contract_invoiced: '250', invoices: [usdBucket()], cash_received: null, actuals: null };
    renderMoneyPosition(project({ contract_value: contractValue }));
    expect(screen.getByTestId('money-figure-invoiced')).toHaveTextContent(share ?? /^Invoiced\$250$/);
    if (note) expect(screen.getByText(note)).toBeInTheDocument();
    else expect(screen.queryByText(/Contract items add up to/)).not.toBeInTheDocument();
  });

  it('takes work-order shares of an inclusive contract from its value before tax, and invoiced shares from its value with tax', () => {
    state.boqItems = [{ id: 'boq-1', quantity: 10, rate: 100 }];
    state.billing = { contractNet: 5_000, contractLines: [{ allocations: [{ boqItemId: 'boq-1', quantity: 5, acceptedQuantity: 4 }] }] };
    state.finances = { contract_invoiced: '555', invoices: [usdBucket({ invoiced: '555.00', settled: '555.00', outstanding: '0.00' })], cash_received: null, actuals: null };
    renderMoneyPosition(project({ contract_value: 5_550, tax_treatment: 'inclusive', tax_amount: 550 }));
    expect(screen.getByTestId('money-figure-ordered')).toHaveTextContent('10% of contract');
    expect(screen.getByTestId('money-figure-invoiced')).toHaveTextContent('10% of contract');
  });

  it('AC-SET-001 #2204 Money position leaves Invoiced and Paid out when the projection has two currency buckets', async () => {
    state.boqItems = [{ id: 'boq-1', quantity: 10, rate: 100 }];
    state.billing = { contractLines: [] };
    state.invoices = [
      { ...invoice(), currency: 'USD', amount: 250, erp_outstanding_amount: 50 },
      { ...invoice({ id: 'inv-2' }), currency: 'IDR', amount: 900_000, erp_outstanding_amount: 0 },
    ];
    state.finances = {
      contract_invoiced: null, remaining_to_invoice: null,
      invoices: [usdBucket(), usdBucket({ currency: 'IDR', invoiced: '900000.00', settled: '900000.00', outstanding: '0.00' })],
      cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '150' }], receipt_count: 1 },
      actuals: { currency: 'USD', total: '100.00', as_of: null, excludes_restricted_rows: false, categories: [] },
    };

    renderMoneyPosition();
    const strip = screen.getByRole('region', { name: /Money position/ });
    expect(within(strip).queryByText('Invoiced')).not.toBeInTheDocument();
    expect(within(strip).queryByText('Paid')).not.toBeInTheDocument();
    expect(screen.queryByText('$250')).not.toBeInTheDocument();
    expect(screen.getByText(/Invoiced and paid are left out because the invoices are not all in the project currency/i)).toBeInTheDocument();
  });

  it('AC-SET-004 #2204 an unknown invoice balance does not hide or invent receipt cash', () => {
    state.invoices = [{ ...invoice(), currency: 'USD', amount: 250, erp_outstanding_amount: null }];
    state.finances = {
      contract_invoiced: '250', remaining_to_invoice: '750',
      invoices: [usdBucket({ invoiced: '250.00', settled: null, outstanding: null, missing_outstanding: 1, tax_basis: 'inclusive' })],
      cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '65' }], receipt_count: 1 },
      actuals: { currency: 'USD', total: '100.00', as_of: null, excludes_restricted_rows: false, categories: [] },
    };
    renderMoneyPosition();
    const strip = screen.getByRole('region', { name: /Money position/ });
    expect(screen.getByTestId('money-figure-invoiced')).toHaveTextContent('$250');
    expect(within(strip).queryByText('Paid')).not.toBeInTheDocument();
    // Paid is unknown, so the receipt cash is a figure of its own.
    expect(screen.getByTestId('money-figure-received')).toHaveTextContent('$65');
    expect(screen.getByTestId('figures-hidden')).toHaveTextContent('Paid');
  });

  it('AC-SET-002 #2204 Money position reads Invoiced and Paid on the gross basis for a tax-exclusive invoice', () => {
    state.boqItems = [{ id: 'boq-1', quantity: 10, rate: 100 }];
    state.billing = { contractLines: [] };
    state.invoices = [{ ...invoice(), currency: 'USD', tax_treatment: 'exclusive', tax_amount: 25, amount: 250, erp_outstanding_amount: 275 }];
    state.finances = {
      contract_invoiced: '250', remaining_to_invoice: '750',
      invoices: [usdBucket({ tax_basis: 'exclusive', invoiced: '250.00', settled: '0.00', outstanding: '275.00' })],
      cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '0' }], receipt_count: 0 },
      actuals: { currency: 'USD', total: '100.00', as_of: null, excludes_restricted_rows: false, categories: [] },
    };

    renderMoneyPosition();
    expect(screen.getByTestId('money-figure-invoiced')).toHaveTextContent('$275');
    const paidRow = screen.getByTestId('money-figure-paid');
    expect(paidRow).toHaveTextContent('$0');
    expect(paidRow).not.toHaveTextContent('-');
  });

  it('AC-SET-005 #2204 a fully paid tax-exclusive invoice reads Paid equal to Invoiced, both including tax', () => {
    state.boqItems = [];
    state.billing = { contractLines: [] };
    state.invoices = [{ ...invoice(), status: 'Paid', currency: 'USD', tax_treatment: 'exclusive', tax_amount: 110, amount: 1_000, erp_outstanding_amount: 0 }];
    state.finances = {
      contract_invoiced: '1000', remaining_to_invoice: '0',
      invoices: [usdBucket({ tax_basis: 'exclusive', invoiced: '1000.00', settled: '1110.00', outstanding: '0.00' })],
      cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '1110' }], receipt_count: 1 },
      actuals: { currency: 'USD', total: '100.00', as_of: null, excludes_restricted_rows: false, categories: [] },
    };

    renderMoneyPosition(project({ contract_value: 1_000, tax_treatment: 'exclusive', tax_amount: 110 }));
    expect(screen.getByTestId('money-figure-invoiced')).toHaveTextContent('$1,110');
    expect(screen.getByTestId('money-figure-paid')).toHaveTextContent('$1,110');
    expect(screen.getByTestId('money-figure-invoiced')).toHaveTextContent('100% of contract');
  });

  it('AC-SET-005 #2204 shows the Paid share when the contract value is on the same gross basis', () => {
    state.boqItems = [];
    state.billing = { contractLines: [] };
    state.invoices = [{ ...invoice(), currency: 'USD', amount: 1_110, erp_outstanding_amount: 555 }];
    state.finances = {
      contract_invoiced: '1110', remaining_to_invoice: '0',
      invoices: [usdBucket({ invoiced: '1110.00', settled: '555.00', outstanding: '555.00' })],
      cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '555' }], receipt_count: 1 },
      actuals: { currency: 'USD', total: '100.00', as_of: null, excludes_restricted_rows: false, categories: [] },
    };

    renderMoneyPosition(project({ contract_value: 1_110, tax_treatment: 'inclusive', tax_amount: 110 }));
    expect(screen.getByTestId('money-figure-paid')).toHaveTextContent('50% of contract');
  });

  it('explains settled invoice value that has no matched receipt and links to matching', () => {
    state.boqItems = [{ id: 'boq-1', quantity: 10, rate: 100 }];
    state.billing = { contractLines: [] };
    state.invoices = [{ ...invoice(), currency: 'USD', amount: 250, erp_outstanding_amount: 50 }];
    state.finances = {
      contract_invoiced: '250', remaining_to_invoice: '750', invoices: [usdBucket()],
      cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '150' }], receipt_count: 1 },
      actuals: { currency: 'USD', total: '100.00', as_of: null, excludes_restricted_rows: false, categories: [] },
    };

    renderWithQueryClient(<MemoryRouter><MoneyBlock project={project()} /></MemoryRouter>);
    expect(screen.getByText(/50 is settled in accounting but no receipt is matched to it yet\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Match payments' })).toHaveAttribute('href', '/finance/receivables?view=payments');
  });

  it('omits unknown received values and offers Match payments in the hidden-figure reasons', async () => {
    state.finances = {
      contract_invoiced: '100',
      remaining_to_invoice: null,
      // #2204: the bucket the Money position now reads states the invoice it counts (a tax-inclusive 100, balance unknown).
      invoices: [usdBucket({ invoiced: '100.00', settled: null, missing_outstanding: 1, outstanding: null })],
      cash_received: { state: 'unknown', buckets: [] },
    };

    renderMoneyPosition(project({ contract_value: null }));
    expect(screen.getByText('Money position')).toBeInTheDocument();
    // C4: an unknown cash figure is left out (no label with a placeholder value); the reason is said once.
    expect(screen.queryByText('Cash received', { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText(/Unavailable|Not available/)).not.toBeInTheDocument();
    expect(screen.queryByText('Received', { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText('Outstanding', { exact: true })).not.toBeInTheDocument();
    const hidden = screen.getByTestId('figures-hidden');
    // The panel names its own figures it cannot compute yet, beside the ones it shows.
    expect(hidden).toHaveTextContent(/figures? hidden: Contract, In work orders, Delivered, Paid, Gross margin, Cash received/);
    expect(screen.getByText(/Paid is left out until every invoice balance is known/i)).toBeInTheDocument();
    expect(screen.getByText(/Receipt-backed cash is not available yet/i)).toBeInTheDocument();
    expect(screen.getByText(/Contract value is not recorded/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Match payments' })).toHaveAttribute('href', '/finance/receivables?view=payments');
  });
});

describe('overview restructure rulings (L5/L6/L10/C4/L12)', () => {
  it('L6/C4: Money position keeps each figure once — no spent-vs-budget pair, no placeholder margin — and says why margin is left out', async () => {
    state.role = 'Admin';
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.invoices = [{ ...invoice(), currency: 'USD', amount: 250, erp_outstanding_amount: 50 }];
    state.finances = {
      contract_invoiced: '250', remaining_to_invoice: '750',
      invoices: [{ currency: 'USD', invoice_count: 1, invoiced: '250', settled: '200', outstanding: '50', missing_outstanding: 0, work_revenue: '230', tax_basis: 'exclusive' }],
      cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '200' }] },
      actuals: { currency: 'USD', total: null, as_of: null, excludes_restricted_rows: false, categories: [{ category: 'Labor', mapped: false, amount: null }] },
    };
    renderMoneyPosition();
    const money = screen.getByRole('region', { name: /Money position/ });
    expect(within(money).queryByText('Spent vs budget')).not.toBeInTheDocument();
    expect(within(money).queryByText('Gross margin')).not.toBeInTheDocument();
    expect(within(money).queryByText(/Unavailable/)).not.toBeInTheDocument();
    expect(screen.getByTestId('figures-hidden')).toBeInTheDocument();
    expect(screen.getByText(/Gross margin is left out/)).toBeInTheDocument();
    expect(within(money).getByTestId('money-lead-cash')).toBeInTheDocument();
  });

  it('L6: shows a known gross margin in whole units with no .00', () => {
    state.role = 'Admin';
    state.invoices = [{ ...invoice(), currency: 'USD', amount: 250, erp_outstanding_amount: 50 }];
    state.finances = {
      contract_invoiced: '250', remaining_to_invoice: '750',
      invoices: [{ currency: 'USD', invoice_count: 1, invoiced: '250', settled: '200', outstanding: '50', missing_outstanding: 0, work_revenue: '1230.00', tax_basis: 'exclusive' }],
      cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '200' }] },
      actuals: { currency: 'USD', total: '1000.00', as_of: null, excludes_restricted_rows: false, categories: [{ category: 'Labor', mapped: true, amount: '1000.00' }] },
    };
    renderWithQueryClient(<MemoryRouter><MoneyBlock project={project()} /></MemoryRouter>);
    const money = screen.getByRole('region', { name: /Money position/ });
    expect(within(money).getByText('Gross margin')).toBeInTheDocument();
    expect(within(money).getAllByText('$230')[0]).toBeInTheDocument();
    expect(within(money).queryByText(/\.00/)).not.toBeInTheDocument();
  });

  it('C4: Money position names why cash received is left out — incomplete allocation or an unverified reading', async () => {
    state.finances = { contract_invoiced: '100', remaining_to_invoice: '900', invoices: [],
      cash_received: { state: 'incomplete', buckets: [], receipt_count: 1, reasons: ['allocation-unreported'] } };
    const first = renderMoneyPosition();
    expect(screen.getAllByText(/receipts not allocated to invoices/).length).toBeGreaterThan(0);
    first.unmount();
    state.finances = { contract_invoiced: '100', remaining_to_invoice: '900', invoices: [],
      cash_received: { state: 'unavailable', buckets: [], reason: 'invalid-reading' } };
    renderMoneyPosition();
    expect(screen.getAllByText(/receipt reading not verified/).length).toBeGreaterThan(0);
  });

  it('AC-UWC-009: Money position shows known cash received — a known zero stays 0, and only the project-currency bucket counts', () => {
    state.finances = { contract_invoiced: '100', remaining_to_invoice: '900', invoices: [],
      cash_received: { state: 'known', buckets: [], receipt_count: 0 } };
    const first = renderWithQueryClient(<MemoryRouter><MoneyBlock project={project()} /></MemoryRouter>);
    expect(screen.getByTestId('money-lead-cash')).toHaveTextContent(/\$0$/);
    first.unmount();
    state.finances = { contract_invoiced: '100', remaining_to_invoice: '900', invoices: [],
      cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '30.00' }, { currency: 'IDR', amount: '7.00' }], receipt_count: 2 } };
    renderWithQueryClient(<MemoryRouter><MoneyBlock project={project()} /></MemoryRouter>);
    expect(screen.getByTestId('money-lead-cash')).toHaveTextContent(/\$30$/);
  });

  it('L10: the phase timeline lists phases only, marks an overdue phase, and links to Tasks › Timeline instead of embedding the Gantt', () => {
    state.milestones = [
      { id: 'phase-1', project_id: 'p1', name: 'Design', sort_order: 1, target_date: '2000-01-15', weight: 1, input_pct: null, task_count: 2, calculated_pct: 50, effective_pct: 50 },
      { id: 'phase-2', project_id: 'p1', name: 'Build', sort_order: 2, target_date: '2999-06-01', weight: 3, input_pct: null, task_count: 0, calculated_pct: 0, effective_pct: 0 },
    ];
    state.tasks = [
      { id: 't1', name: 'Survey the site in detail', status: 'Done', milestone_id: 'phase-1', start_date: '2000-01-01', end_date: '2000-01-05', dependencies: [] },
      { id: 't2', name: 'Draw the plans', status: 'In Progress', milestone_id: 'phase-1', start_date: '2000-01-06', end_date: '2000-01-10', dependencies: [] },
    ];
    renderWithQueryClient(<ToastProvider><MemoryRouter><DeliveryBlock projectId="p1" /></MemoryRouter></ToastProvider>);
    const block = screen.getByRole('region', { name: 'Phase timeline' });
    expect(within(block).queryByText('Survey the site in detail')).not.toBeInTheDocument();
    expect(within(block).queryByText(/larger screen/i)).not.toBeInTheDocument();
    expect(within(block).getByRole('link', { name: 'Open timeline' })).toHaveAttribute('href', '/projects/p1/tasks?view=timeline');
    expect(within(block).getByRole('progressbar', { name: 'Design 50% complete' })).toBeInTheDocument();
    expect(within(block).getByRole('columnheader', { name: 'Late by' })).toBeInTheDocument();
    expect(within(block).getAllByText(/days/).length).toBeGreaterThan(0);
    // #design-1115: the card leads with its answer, and a phase past its target says "late", never "overdue".
    expect(within(block).getByText('Current phase: Design')).toBeInTheDocument();
    expect(within(block).queryByText(/overdue/)).not.toBeInTheDocument();
    expect(within(block).getByRole('cell', { name: /Design 25% of project/ })).toBeInTheDocument();
  });

  it('AC-TREE-108: the phase row counts work linked through an active task group once', () => {
    state.milestones = [
      { id: 'phase-1', project_id: 'p1', name: 'Design', sort_order: 1, target_date: '2000-01-15', weight: 1, input_pct: null, task_count: 2, calculated_pct: 50, effective_pct: 50 },
    ];
    const task_group = { milestone_id: 'phase-1', archived_at: null };
    state.tasks = [
      { id: 't1', status: 'Done', milestone_id: null, task_group },
      { id: 't2', status: 'In Progress', milestone_id: 'phase-1', task_group },
      { id: 't3', status: 'Done', milestone_id: null, task_group: { ...task_group, archived_at: '2000-01-01' } },
    ];
    renderWithQueryClient(<ToastProvider><MemoryRouter><DeliveryBlock projectId="p1" /></MemoryRouter></ToastProvider>);
    const row = screen.getByRole('row', { name: /Design/ });
    expect(within(row).getByRole('cell', { name: '1 of 2' })).toBeInTheDocument();
  });

  it('withholds budget use when the canonical position read fails', () => {
    state.role = 'Admin';
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '1000' }])];
    state.finances = actuals([{ category: 'Labor', mapped: true, amount: '100' }]);
    state.budgetPositionError = true;
    renderWithQueryClient(<MemoryRouter><CostBlock project={project()} /></MemoryRouter>);
    expect(screen.queryByText(/10% used/)).not.toBeInTheDocument();
    expect(screen.getByText(/Couldn't check spending/)).toBeInTheDocument();
  });

  it('S04: Overview uses the canonical project total and names the after-orders headroom', () => {
    state.role = 'Admin';
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '1000' }])];
    state.finances = actuals([{ category: 'Labor', mapped: true, amount: '100' }]);
    state.procurements = [
      { status: 'Ordered', budget_category: 'Labor', approved_total_value: 300, total_value: 300, currency: 'USD' },
      { status: 'Vendor Invoiced', budget_category: null, approved_total_value: null, total_value: 62, currency: 'USD' },
      { status: 'Approved', budget_category: 'Labor', approved_total_value: 999, total_value: 999, currency: 'USD' },
    ];
    state.budgetPosition = budgetPosition({ activeBudgetAmount: '1000', spent: '100', openCommitment: '362', consumption: '462', usedRatio: '0.462', usedPercent: '46', consumptionVariance: '-538', atRisk: false });
    renderWithQueryClient(<MemoryRouter><CostBlock project={project()} /></MemoryRouter>);
    expect(screen.getByText(/Committed \$362/)).toBeInTheDocument();
    expect(screen.getByText(/Committed \$362/)).toHaveTextContent('Left after open orders $538');
  });
});

describe('project phase and budget feature floor', () => {
  it('AC-1402-M3 lets permitted owners plan phases for a pre-win project', async () => {
    renderWithQueryClient(<ToastProvider><MemoryRouter><DeliveryBlock projectId="p1" isPipeline /></MemoryRouter></ToastProvider>);
    expect(await screen.findByRole('button', { name: 'Plan delivery phases' })).toBeInTheDocument();
  });

  it('AC-1402-M3 keeps pre-win phase planning unavailable to engineers', async () => {
    state.role = 'Engineer';
    renderWithQueryClient(<ToastProvider><MemoryRouter><DeliveryBlock projectId="p1" isPipeline /></MemoryRouter></ToastProvider>);
    expect(await screen.findByText(/planning starts once this is won/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Plan delivery phases' })).not.toBeInTheDocument();
  });

  it('AC-1402-R4 exposes full phase details to read-only project readers', async () => {
    state.milestones = [{ id: 'phase-1', project_id: 'p1', name: 'Design', sort_order: 1, target_date: null, weight: 2, input_pct: null, task_count: 2, calculated_pct: 50, effective_pct: 50 }];
    state.tasks = [
      { id: 'blocked-1', name: 'Approve drawings', status: 'Blocked', milestone_id: 'phase-1' },
      { id: 'done-1', name: 'Survey site', status: 'Done', milestone_id: 'phase-1' },
    ];
    state.role = 'Engineer';

    renderWithQueryClient(<ToastProvider><MemoryRouter><DeliveryBlock projectId="p1" /></MemoryRouter></ToastProvider>);

    await screen.findByTestId('phase-read-details');
    expect(screen.getByRole('region', { name: 'Phase timeline' })).toHaveTextContent('Current phase: Design');
    expect(screen.getByRole('cell', { name: '1 of 2' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Approve drawings' })).toHaveAttribute('href', '/projects/p1/tasks?open=blocked-1');
    expect(screen.queryByRole('button', { name: 'Update phases' })).not.toBeInTheDocument();
  });

  it('AC-1402-M7 shows remaining budget, total use and eligible At risk status', async () => {
    state.versions = [budgetVersion([{ category: 'Labor', budgeted_amount: '100' }])];
    state.finances = { actuals: { currency: 'USD', total: '95', as_of: null, excludes_restricted_rows: false, categories: [{ category: 'Labor', mapped: true, amount: '95' }] } };
    state.budgetPosition = budgetPosition({ spent: '95', consumption: '95', usedPercent: '95', consumptionVariance: '-5', atRisk: true });

    renderWithQueryClient(<MemoryRouter><CostBlock project={project()} /></MemoryRouter>);

    expect(await screen.findByText(/Left after open orders \$5/)).toBeInTheDocument();
    expect(screen.getByTestId('budget-total-row')).toHaveTextContent(/\$100.*\$95.*\$5 left/);
    expect(screen.getByText('At risk')).toBeInTheDocument();
  });
});
