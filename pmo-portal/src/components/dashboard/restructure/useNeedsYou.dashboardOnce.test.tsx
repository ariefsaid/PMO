/**
 * Home needs computed once (E02-REQ-09): the home snapshot no longer carries the executive dashboard.
 * The at-risk facts come from the page's own dashboard read, which shares its query with the company home.
 */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  role: 'Executive' as string,
  readHomeNeeds: vi.fn(),
  timesheetList: vi.fn(() => Promise.resolve([])),
  listByAssignee: vi.fn(() => Promise.resolve([])),
  procurementsOpts: [] as unknown[],
  executive: vi.fn(),
}));

vi.mock('@/src/hooks/useMedicalRelease', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/hooks/useMedicalRelease')>()), useMedicalReleases: () => ({ data: [], isPending: false, isError: false, refetch: () => undefined }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-1', org_id: 'org-1' }, role: h.role }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: h.role, realRole: h.role }) }));
vi.mock('@/src/hooks/useProcurements', async () => (await import('@/src/test/supplierTotalsFromRows')).withSupplierTotals({
  useProcurements: (opts: unknown) => { h.procurementsOpts.push(opts); return { data: [], isPending: false, isError: false, refetch: vi.fn() }; },
}));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({
  useUnbilledWorkOrders: () => ({ data: { totals: [], incompleteCount: 0 }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useInvoicesAwaitingViewer', () => ({
  useInvoicesAwaitingViewer: () => ({ rows: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useErpPurchases', () => ({ useErpPurchases: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/lib/db/dashboard', () => ({
  getExecutiveDashboard: () => Promise.resolve({ projects_at_risk: 0 }),
  getFinanceBudgetReview: () => Promise.resolve([]),
  getPMDashboardProjects: () => Promise.resolve([]),
}));
vi.mock('@/src/lib/db/timesheetTransition', () => ({ listTimesheetsAwaitingApproval: () => Promise.resolve([]) }));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({ useTimesheetsAwaitingApproval: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useMaterialRequests', () => ({ useWaitingForMe: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    fxRates: { context: () => Promise.resolve({ currency: 'USD', timezone: 'UTC' }) },
    revenue: { listInvoices: () => Promise.resolve([]), listOverdueInvoiceFacts: () => Promise.resolve([]) },
    expenseClaim: { list: () => Promise.resolve({ rows: [] }), routes: () => Promise.resolve([]) },
    task: { listByAssignee: h.listByAssignee, listDueRows: () => Promise.resolve([]) },
    timesheet: { list: h.timesheetList },
    dashboard: { executive: h.executive },
  },
}));

vi.mock("@/src/lib/db/homeNeeds", () => ({ readHomeNeeds: h.readHomeNeeds }));
import { homeNeedsSnapshot } from "@/src/test/homeNeedsSnapshot";
import { useDashboard } from '@/src/hooks/useDashboard';
import { useNeedsYou } from './useNeedsYou';

function render(role: 'Executive' | 'Project Manager') {
  h.role = role;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children);
  // The company home reads the dashboard first; the needs hook joins that read.
  return renderHook(() => { useDashboard(); return useNeedsYou(role); }, { wrapper });
}

beforeEach(() => {
  h.readHomeNeeds.mockReset().mockResolvedValue(homeNeedsSnapshot());
  h.executive.mockReset().mockResolvedValue({ projects_at_risk: 3, risk_unchecked_projects: 1 });
});

describe('useNeedsYou takes the at-risk facts from the one dashboard read', () => {
  it('the snapshot carries no dashboard and the at-risk item uses the dashboard read', async () => {
    expect(homeNeedsSnapshot().sources).not.toHaveProperty('dashboard');
    const { result } = render('Executive');
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(h.executive).toHaveBeenCalledOnce();
    expect(result.current.items.find((item) => item.id === 'at-risk')).toBeDefined();
  });

  it('a failed dashboard read makes the needs fail, and Retry reads the dashboard again', async () => {
    h.executive.mockRejectedValueOnce(new Error('timeout'));
    const { result } = render('Executive');
    await waitFor(() => expect(result.current.isError).toBe(true));
    act(() => result.current.refetch());
    await waitFor(() => expect(result.current.isError).toBe(false));
    expect(h.executive).toHaveBeenCalledTimes(2);
  });

  it('a Project Manager home does not read the executive dashboard for its needs', async () => {
    h.role = 'Project Manager';
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children);
    const { result } = renderHook(() => useNeedsYou('Project Manager'), { wrapper });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(h.executive).not.toHaveBeenCalled();
  });
});

it('uses the complete overdue aggregate from the snapshot', async () => {
  const overdue = { count: 2001, knownTotals: [{ currency: 'USD', amount: 2001 }], unknownBalances: 0, oldestDays: 30 };
  h.readHomeNeeds.mockResolvedValue(homeNeedsSnapshot({ salesInvoices: { rows: [], overdue, receivables: { count: 2001 }, owed: { totals: [], unknown: 0 } } }));
  const { result } = render('Executive');
  await waitFor(() => expect(result.current.overdueInvoices).toEqual(overdue));
});
