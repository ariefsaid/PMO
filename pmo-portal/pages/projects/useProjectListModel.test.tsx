import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { TFunction } from 'i18next';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { CanonicalBudgetReading } from '@/src/lib/db/projectMoney';
import { useProjectListModel } from './useProjectListModel';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';
import React from 'react';
import * as projectHealth from '@/src/lib/projects/projectHealth';

const { state } = vi.hoisted(() => ({ state: {
  projects: [] as unknown[], money: {} as Record<string, unknown>, pending: false, error: false, filter: 'All', tasks: [] as unknown[], tasksPending: false, lastOptions: undefined as unknown, tasksEnabled: undefined as unknown, healthPending: false, healthError: false, inFlight: false, delivery: { risk: { deliveryPct: 40 } } as Record<string, unknown>, moneyIds: [] as string[], deliveryIds: [] as string[], clientOptions: undefined as unknown, companyOptions: undefined as unknown, managerOptions: undefined as unknown,
} }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => ({ data: state.projects, isPending: false, isError: false }),
  useClientCompanies: (options?: unknown) => (state.clientOptions = options, { data: [] }), useProjectManagers: (options?: unknown) => (state.managerOptions = options, { data: [] }),
  useProjectsMilestoneDates: () => ({ data: [], isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: (options?: unknown) => (state.companyOptions = options, { data: [] }) }));
vi.mock('@/src/hooks/useMyTasks', () => ({ useMyTasks: (enabled?: boolean) => (state.tasksEnabled = enabled, { data: state.tasks, isPending: state.tasksPending, isError: false }) }));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({ useProjectsDeliverySummary: (ids: string[]) => (state.deliveryIds = ids, { data: state.delivery, isPending: state.inFlight, isError: false }) }));
vi.mock('@/src/hooks/useProjectsMoneyCollection', () => ({ useProjectsMoneyCollection: (ids: string[]) => (state.moneyIds = ids, { data: state.money, isPending: state.pending || state.inFlight, isError: state.error }) }));
vi.mock('@/src/hooks/useProjectListHealth', async () => {
  const { projectOverBudget } = await import('@/src/lib/projects/projectHealth');
  return { useProjectListHealth: () => ({
    data: Object.fromEntries(Object.entries(state.money).map(([id, value]) => {
      const money = value as import('@/src/lib/db/projectMoney').ProjectMoneyRead;
      return [id, { currency: money.budgetPosition?.currency, budgetCurrency: money.budgetPosition?.budgetCurrency,
        atRisk: money.budgetPosition?.atRisk === true, overBudget: projectOverBudget({ currency: money.budgetPosition?.currency ?? '' }, money) }];
    })),
    isPending: state.healthPending || state.pending, fetchStatus: 'fetching', isError: state.error || state.healthError, refetch: vi.fn(),
  }) };
});
vi.mock('@/src/hooks/useListWorkingSet', () => ({
  useListWorkingSet: (_l: string, o: unknown) => (state.lastOptions = o, { workingSet: { filter: state.filter, client: 'All', endClient: 'All', pm: 'All', view: 'table', q: '' }, setWorkingSet: vi.fn() }),
  useUrlSearchInput: () => ['', vi.fn()],
}));
vi.mock('@/src/hooks/useProjectView', async (original) => ({ ...(await original<typeof import('@/src/hooks/useProjectView')>()), readProjectView: () => 'table', writeProjectView: vi.fn() }));

const safe = { id: 'safe', name: 'Safe', status: 'Ongoing Project', currency: 'USD' } as ProjectWithRefs;
const risky = { id: 'risk', name: 'Risk', status: 'Ongoing Project', currency: 'USD' } as ProjectWithRefs;
const position = (ledgerBasis: 'pmo' | 'erp'): CanonicalBudgetReading => ({
  projectId: 'risk', ledgerBasis, currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000', spent: '950',
  openCommitment: ledgerBasis === 'pmo' ? '0' : null, consumption: '950', complete: true, usedRatio: '0.95',
  usedPercent: '95', consumptionVariance: '-50', riskEligible: true, atRisk: true,
});
const money = { ledgerBasis: 'pmo', actuals: { currency: 'USD', total: '950', complete: true, categories: [], excludesRestrictedRows: false },
  activeBudgetAmount: '1000', activeBudgetCurrency: 'USD', hasActiveBudget: true, budgetPosition: position('pmo') };
const t = ((key: string, fallback: string) => fallback || key) as TFunction;

beforeEach(() => { state.projects = [safe, risky]; state.money = { risk: money }; state.pending = false; state.error = false; state.filter = 'All'; state.tasks = []; state.tasksPending = false; state.lastOptions = undefined; state.tasksEnabled = undefined; state.healthPending = false; state.healthError = false; state.inFlight = false; });

describe('project risk classification', () => {
  it('loads filter options after the project list first content', () => {
    let ready = false;
    const wrapper = ({ children }: { children: React.ReactNode }) => <AfterFirstDataContext.Provider value={ready}>{children}</AfterFirstDataContext.Provider>;
    const { result, rerender } = renderHook(() => useProjectListModel('Executive', null, t), { wrapper });
    expect(result.current.all).toHaveLength(2);
    expect(state.clientOptions).toEqual({ enabled: false });
    expect(state.companyOptions).toEqual({ enabled: false });
    expect(state.managerOptions).toEqual({ enabled: false });
    ready = true;
    rerender();
    expect(state.clientOptions).toEqual({ enabled: true });
    expect(state.companyOptions).toEqual({ enabled: true });
    expect(state.managerOptions).toEqual({ enabled: true });
  });
  it('E03-REQ-07: starts the money and delivery reads before list-wide health ends, and requests only the visible page', () => {
    state.projects = Array.from({ length: 55 }, (_, index) => ({ ...safe, id: `p${index}` }));
    state.healthPending = true;
    const { result, rerender } = renderHook(() => useProjectListModel('Project Manager', null, t));
    expect(state.moneyIds).toHaveLength(50);
    expect(state.deliveryIds).toEqual(state.moneyIds);
    state.healthPending = false;
    rerender();
    expect(state.moneyIds).toHaveLength(50);
    expect(state.deliveryIds).toEqual(state.moneyIds);
    act(() => result.current.setPage(2));
    expect(state.moneyIds).toEqual(['p50', 'p51', 'p52', 'p53', 'p54']);
    expect(state.deliveryIds).toEqual(state.moneyIds);
    state.filter = 'Ongoing';
    rerender();
    expect(state.moneyIds).toHaveLength(50);
    expect(state.moneyIds[0]).toBe('p0');
    state.healthPending = false;
  });
  it('E03-REQ-07: once health lands, the requested page follows the worst-first order', () => {
    state.projects = [...Array.from({ length: 50 }, (_, index) => ({ ...safe, id: `p${index}` })), risky];
    state.healthPending = true;
    const { rerender } = renderHook(() => useProjectListModel('Project Manager', null, t));
    expect(state.moneyIds).not.toContain('risk');
    state.healthPending = false;
    rerender();
    expect(state.moneyIds[0]).toBe('risk');
    expect(state.moneyIds).toHaveLength(50);
    expect(state.deliveryIds).toEqual(state.moneyIds);
  });
  it('E03-REQ-09: shows no money or delivery figure while health is pending, even when those reads have returned', () => {
    state.healthPending = true;
    const { result, rerender } = renderHook(() => useProjectListModel('Project Manager', null, t));
    expect(result.current.projectMoney).toBeUndefined();
    expect(result.current.moneyPending).toBe(true);
    expect(result.current.deliverySummary).toBeUndefined();
    expect(result.current.deliveryPending).toBe(true);
    expect(result.current.deliveryError).toBe(false);
    // Health lands while the money and delivery reads are still in flight: both stay pending.
    state.healthPending = false;
    state.inFlight = true;
    rerender();
    expect(result.current.moneyPending).toBe(true);
    expect(result.current.deliveryPending).toBe(true);
    state.inFlight = false;
    rerender();
    expect(result.current.projectMoney).toEqual({ risk: money });
    expect(result.current.moneyPending).toBe(false);
    expect(result.current.deliverySummary).toEqual(state.delivery);
    expect(result.current.deliveryPending).toBe(false);
  });
  it.each([true, false])('E03-REQ-09: a failed health read shows the same failure state as before (reads in flight: %s)', (inFlight) => {
    state.healthError = true;
    state.inFlight = inFlight; // the money and delivery reads started before health failed
    const { result } = renderHook(() => useProjectListModel('Project Manager', null, t));
    expect(result.current.moneyError).toBe(true);
    expect(result.current.moneyPending).toBe(false);
    expect(result.current.projectMoney).toBeUndefined();
    expect(result.current.deliverySummary).toBeUndefined();
    expect(result.current.deliveryPending).toBe(true);
    expect(result.current.deliveryError).toBe(false);
  });
  it.each(['error', 'pending'] as const)('does not sort or filter retained data as risk when the read is %s', (flag) => {
    const { result, rerender } = renderHook(() => useProjectListModel('Project Manager', null, t));
    expect(result.current.filtered.map((p) => p.id)).toEqual(['risk', 'safe']);
    state[flag] = true;
    rerender();
    expect(result.current.filtered.map((p) => p.id)).toEqual(['safe', 'risk']);
    expect(result.current.isAtRiskActual(risky)).toBe(false);
    state.filter = 'at-risk';
    rerender();
    expect(result.current.filtered).toEqual([]);
  });

  it('does not classify the same ID after a currency change, while current PMO and ERP positions remain eligible', () => {
    const { result, rerender } = renderHook(() => useProjectListModel('Project Manager', null, t));
    expect(result.current.isAtRiskActual(risky)).toBe(true);
    const changed = { ...risky, currency: 'EUR' };
    state.projects = [safe, changed];
    rerender();
    expect(result.current.isAtRiskActual(changed)).toBe(false);
    expect(result.current.filtered.map((p) => p.id)).toEqual(['safe', 'risk']);
    state.filter = 'at-risk';
    rerender();
    expect(result.current.filtered).toEqual([]);
    state.projects = [safe, risky];
    state.money = { risk: { ...money, ledgerBasis: 'erp', budgetPosition: position('erp') } };
    rerender();
    expect(result.current.filtered.map((p) => p.id)).toEqual(['risk']);
  });
});

describe('worst first (#design-1115)', () => {
  const over = { id: 'over', name: 'Over', status: 'Ongoing Project', currency: 'USD' } as ProjectWithRefs;
  const late = { id: 'late', name: 'Late', status: 'Ongoing Project', currency: 'USD', end_date: '2000-01-31' } as ProjectWithRefs;
  const closedLate = { id: 'closed', name: 'Closed', status: 'Close Out', currency: 'USD', end_date: '2000-01-31' } as ProjectWithRefs;
  const overMoney = { ...money, budgetPosition: { ...position('pmo'), projectId: 'over', spent: '1100', consumption: '1100', usedRatio: '1.1', usedPercent: '110', atRisk: false } };

  beforeEach(() => {
    state.projects = [safe, closedLate, late, over, risky];
    state.money = { risk: money, over: overMoney };
  });

  it('calculates each project lateness a bounded number of times when ranking a large list', () => {
    const lateDays = vi.spyOn(projectHealth, 'projectLateDays');
    state.projects = Array.from({ length: 100 }, (_, index) => ({ ...safe, id: `p${index}`, end_date: `2000-01-${String(1 + index % 28).padStart(2, '0')}` }));
    renderHook(() => useProjectListModel('Project Manager', null, t));
    expect(lateDays.mock.calls.length).toBeLessThanOrEqual(200);
    lateDays.mockRestore();
  });

  it('orders at risk, then over budget, then late, then the rest in their own order', () => {
    const { result } = renderHook(() => useProjectListModel('Project Manager', null, t));
    expect(result.current.filtered.map((p) => p.id)).toEqual(['risk', 'over', 'late', 'safe', 'closed']);
  });

  it('counts the finding line across the whole list, and each clause filters to its rows', () => {
    const { result, rerender } = renderHook(() => useProjectListModel('Project Manager', null, t));
    expect(result.current.health).toEqual({ total: 5, atRisk: 1, overBudget: 1, late: 1 });
    state.filter = 'over-budget';
    rerender();
    expect(result.current.filtered.map((p) => p.id)).toEqual(['over']);
    state.filter = 'late';
    rerender();
    // A closed-out project is never late, the same rule the record header uses.
    expect(result.current.filtered.map((p) => p.id)).toEqual(['late']);
  });
});

describe('the Engineer default tab', () => {
  const defaultFilter = () => (state.lastOptions as { projectsDefaultFilter: string }).projectsDefaultFilter;

  it('opens on My Projects while the person has projects of their own', () => {
    state.tasks = [{ project_id: 'safe' }];
    renderHook(() => useProjectListModel('Engineer', null, t));
    expect(defaultFilter()).toBe('My Projects');
  });

  it('opens on All when the person has none, instead of an empty table', () => {
    state.tasks = [];
    renderHook(() => useProjectListModel('Engineer', null, t));
    expect(defaultFilter()).toBe('All');
  });

  it('keeps My Projects until the person\'s tasks have loaded, so a slow read never flips the tab', () => {
    state.tasksPending = true;
    renderHook(() => useProjectListModel('Engineer', null, t));
    expect(defaultFilter()).toBe('My Projects');
  });

  it('leaves other roles on All', () => {
    renderHook(() => useProjectListModel('Project Manager', null, t));
    expect(defaultFilter()).toBe('All');
  });
});

describe('own-tasks read', () => {
  it.each([['Engineer', true], ['Project Manager', false], ['Admin', false]] as const)(
    'runs the cross-project tasks read only for an Engineer (%s -> %s)',
    (role, expected) => {
      renderHook(() => useProjectListModel(role, null, t));
      expect(state.tasksEnabled).toBe(expected);
    },
  );
});
