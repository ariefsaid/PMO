/**
 * #1741, #2970: the PM dashboard takes the overdue tasks of the PM's projects from ONE read that the database counts,
 * not one task-list read per project. Counts per project stay identical.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  readHomeNeeds: vi.fn(),
  list: vi.fn(() => Promise.resolve([])),
  listDueRows: vi.fn(() => Promise.resolve([])),
  listByAssignee: vi.fn(() => Promise.resolve([])),
  // What my_home_tasks answers: p1 and p2 have one late task each. p3 has none, and p9 is not in this person's project list.
  myHome: vi.fn(() => Promise.resolve({ today: '2026-10-27', late: 0, dueToday: 0, rows: [], next: [], lateByProject: { p1: 1, p2: 1, p9: 4 } })),
}));

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'pm-1', org_id: 'org-1' }, role: 'Project Manager' }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Project Manager', realRole: 'Project Manager' }) }));
vi.mock('@/src/hooks/useProcurements', async () => (await import('@/src/test/supplierTotalsFromRows')).withSupplierTotals({ useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({
  useUnbilledWorkOrders: () => ({ data: { totals: [], incompleteCount: 0 }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useInvoicesAwaitingViewer', () => ({
  useInvoicesAwaitingViewer: () => ({ rows: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useTimesheets', () => ({ useTimesheets: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-10-27', orgDayNow: () => '2026-10-27' }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({
  useProjectBudgetPositions: (ids: string[]) => ({ data: {}, isPending: ids.length === 0, isError: false, fetchStatus: 'idle', refetch: vi.fn() }),
}));
vi.mock('@/src/lib/db/dashboard', () => ({
  getExecutiveDashboard: () => Promise.resolve({ projects_at_risk: 0 }),
  getFinanceBudgetReview: () => Promise.resolve([]),
  getPMDashboardProjects: () => Promise.resolve([
    { id: 'p1', status: 'In Progress' }, { id: 'p2', status: 'In Progress' }, { id: 'p3', status: 'In Progress' },
  ]),
}));
vi.mock('@/src/lib/db/timesheetTransition', () => ({ listTimesheetsAwaitingApproval: () => Promise.resolve([]) }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    fxRates: { context: () => Promise.resolve({ currency: 'USD', timezone: 'UTC' }) },
    revenue: { listInvoices: () => Promise.resolve([]), listOverdueInvoiceFacts: () => Promise.resolve([]) },
    expenseClaim: { list: () => Promise.resolve({ rows: [] }), routes: () => Promise.resolve([]) },
    task: { list: h.list, listDueRows: h.listDueRows, listByAssignee: h.listByAssignee, myHome: h.myHome },
  },
}));

vi.mock("@/src/lib/db/homeNeeds", () => ({ readHomeNeeds: h.readHomeNeeds }));
import { homeNeedsSnapshot } from "@/src/test/homeNeedsSnapshot";
import { useNeedsYou } from './useNeedsYou';

describe('PM overdue-task counts (#1741)', () => {
  it('takes every project\'s late count from the one task read of the home', async () => {
    h.readHomeNeeds.mockResolvedValue(homeNeedsSnapshot({
      pmProjects: ["p1", "p2", "p3"].map((id) => ({ id, status: "In Progress" })),
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children);
    const { result } = renderHook(() => useNeedsYou('Project Manager'), { wrapper });

    await waitFor(() => expect(result.current.pmOverdueTasksByProject).toEqual({ p1: 1, p2: 1, p3: 0 }));
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(h.list).not.toHaveBeenCalled();
    expect(h.listDueRows).not.toHaveBeenCalled();
    expect(h.listByAssignee).not.toHaveBeenCalled();
    expect(h.myHome).toHaveBeenCalledTimes(1);
    expect(result.current.areaItems.find((item) => item.id === 'overdue-project-tasks')?.count).toBe(2);
    expect(h.readHomeNeeds.mock.calls).toEqual([['Project Manager']]);
  });
});
