/**
 * Ported from the deleted ExecutiveDashboard.approvalError.test.tsx (AC-W2-4-06 / AC-SL-A-001):
 * the approvals count is never a fabricated 0 when one of its sources failed. The real hook runs
 * against mocked data sources; only the network seams are stubbed.
 */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as homeNeeds from '@/src/hooks/useHomeNeedsSnapshot';
import { homeNeedsHookFixture, homeNeedsSnapshot } from '@/src/test/homeNeedsSnapshot';

const h = vi.hoisted(() => ({
  procurements: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: () => Promise.resolve() },
  timesheetsAwaiting: [] as unknown[],
  timesheetsAwaitingFails: false,
  role: 'Executive' as string,
  snapshotReads: 0,
}));

vi.mock('@/src/hooks/useMedicalRelease', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/hooks/useMedicalRelease')>()), useMedicalReleases: () => ({ data: [], isPending: false, isError: false, refetch: () => undefined }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'exec-1', org_id: 'org-1' }, role: h.role }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: h.role, realRole: h.role }) }));
vi.mock('@/src/hooks/useProcurements', async () => (await import('@/src/test/supplierTotalsFromRows')).withSupplierTotals({ useProcurements: () => h.procurements }));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({
  useUnbilledWorkOrders: () => ({ data: { totals: [], incompleteCount: 0 }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useInvoicesAwaitingViewer', () => ({
  useInvoicesAwaitingViewer: () => ({ rows: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useMyTasks', async () => { const { mockHomeTasks } = await import('@/src/test/homeTasks'); return { useHomeTasks: () => mockHomeTasks({ data: [], isPending: false, isError: false, refetch: vi.fn() }, '2026-10-27') }; });
vi.mock('@/src/hooks/useTimesheets', () => ({ useTimesheets: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/lib/db/dashboard', () => ({
  getExecutiveDashboard: () => Promise.resolve({ projects_at_risk: 0 }),
  getFinanceBudgetReview: () => Promise.resolve([]),
  getPMDashboardProjects: () => Promise.resolve([]),
}));
// fix-waiting: the shared waiting list reads timesheets through the same hook the inbox page uses.
vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useTimesheetsAwaitingApproval: () => h.timesheetsAwaitingFails
    ? { data: undefined, isPending: false, isError: true, refetch: vi.fn() }
    : { data: h.timesheetsAwaiting, isPending: false, isError: false, refetch: vi.fn() },
}));
vi.mock('@/src/hooks/useMaterialRequests', () => ({ useWaitingForMe: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
// The accepted waiting-state contract (ccbcd1ba3) reads two more waiting sources that this fixture never stubbed, so they
// errored and withheld the total for every case: `useLeaveRequests()` (its `useLeaveAvailability` prerequisite calls
// `leaveRepository.settings()` -> `db/leave.getLeaveSettings()` on the real, unstubbed client, so the settings read failed and
// produced `prerequisiteError`; `visible()` would fail next) and `useImprestAwaiting()` (its queryFn calls
// `repositories.imprest.listAwaitingImprest`, absent from this file's partial repositories mock, so the read threw). The
// product implements both paths; this spec owns only the count/error contract, so both sources are held settled-empty here,
// exactly as material/timesheets/procurements/invoices already are.
vi.mock('@/src/hooks/useLeave', () => ({
  useLeaveRequests: () => ({ data: [], isPending: false, isError: false, enabled: false, prerequisitePending: false, prerequisiteError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useImprest', () => ({
  useImprestAwaiting: () => ({ data: { plans: [], replenishments: [] }, isPending: false, isError: false, enabled: false, refetch: vi.fn() }),
}));
// A client acceptance (BAST) waiting on the viewer is its own caller-filtered read; held idle here so the approvals total
// under test is fed only by the sources this spec controls.
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({
  useAcceptancesAwaitingConfirmation: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    fxRates: { context: () => Promise.resolve({ currency: 'USD', timezone: 'UTC' }) },
    revenue: { listInvoices: () => Promise.resolve([]), listOverdueInvoiceFacts: () => Promise.resolve([]) },
    expenseClaim: { list: () => Promise.resolve({ rows: [] }), routes: () => Promise.resolve([]) },
    task: { list: () => Promise.resolve([]) },
    // The at-risk facts come from the page's executive dashboard read, not the snapshot.
    dashboard: { executive: () => Promise.resolve({ projects_at_risk: 0 }) },
  },
}));

vi.mock("@/src/lib/db/homeNeeds", async () => {
  const { homeNeedsSnapshot } = await import("@/src/test/homeNeedsSnapshot");
  return { readHomeNeeds: () => { h.snapshotReads += 1; return Promise.resolve(homeNeedsSnapshot({
    approvals: h.timesheetsAwaiting.map((row) => ({ key: `timesheets:${(row as { id: string }).id}`, kind: "timesheets", createdAt: "2026-10-20", row })),
  }, [...(h.procurements.isError ? ["procurement"] : []), ...(h.timesheetsAwaitingFails ? ["timesheets"] : [])], { timesheets: h.timesheetsAwaiting.length })); } };
});

import { useNeedsYou } from './useNeedsYou';

function renderNeeds(role = 'Executive') {
  h.role = role;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children);
  return renderHook(() => useNeedsYou(role as 'Executive' | 'Finance' | 'Project Manager'), { wrapper });
}

const approvals = (items: Array<{ id: string; count: number }>) => items.find((item) => item.id === 'approvals');

beforeEach(() => {
  vi.restoreAllMocks();
  h.snapshotReads = 0;
  h.procurements = { data: [], isPending: false, isError: false, refetch: () => Promise.resolve() };
  h.timesheetsAwaiting = [];
  h.timesheetsAwaitingFails = false;
  h.role = 'Executive';
});

describe('Executive approvals count on a failed source (AC-W2-4-06)', () => {
  it('JOB-T3 exposes answered approvals while another kind is pending without inventing a total', () => {
    h.procurements = { data: undefined, isPending: true, isError: false, refetch: () => Promise.resolve() };
    h.timesheetsAwaiting = [{ id: 'ready-timesheet', week_start_date: '2026-11-02' }];
    // This test owns the projection of a partial waiting state. Supply it at the replaced
    // waiting seam; the snapshot wire/pending behavior has its own hook tests.
    const partial = homeNeedsHookFixture(homeNeedsSnapshot({ approvals: [{
      key: 'timesheets:ready-timesheet', kind: 'timesheets', createdAt: '2026-11-02', row: h.timesheetsAwaiting[0],
    }] }));
    vi.spyOn(homeNeeds, 'useHomeNeedsSnapshot').mockReturnValue({ ...partial, waiting: {
      ...partial.waiting, count: undefined, pendingKinds: ['procurement'], isPending: true,
    } });
    const { result } = renderNeeds('Finance');
    expect(result.current.availableApprovals).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'timesheets' })]));
    expect(result.current.approvalsPendingKinds).toContain('procurement');
    expect(result.current.approvals).toBeUndefined();
  });
  it('JOB-T3 retains answered approvals beside a failed kind and retries the snapshot once', async () => {
    h.procurements = { data: undefined, isPending: false, isError: true, refetch: () => Promise.resolve() };
    h.timesheetsAwaiting = [{ id: 'ready-timesheet', week_start_date: '2026-11-02' }];
    const { result } = renderNeeds('Finance');
    await waitFor(() => expect(result.current.approvalsError).toBe(true));
    expect(result.current.availableApprovals).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'timesheets' })]));
    expect(result.current.approvals).toBeUndefined();
    expect(h.snapshotReads).toBe(1);
    h.procurements = { data: [], isPending: false, isError: false, refetch: () => Promise.resolve() };
    await act(async () => result.current.refetch());
    await waitFor(() => expect(result.current.approvalsError).toBe(false));
    expect(result.current.approvals).toHaveLength(1);
    expect(h.snapshotReads).toBe(2);
  });
  it('AC-W2-4-06: a failed procurements read reports the error and no approvals count, never 0', async () => {
    h.procurements = { data: undefined, isPending: false, isError: true, refetch: () => Promise.resolve() };
    const { result } = renderNeeds();

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(approvals(result.current.items)).toBeUndefined();
    expect(result.current.items.some((item) => item.count === 0)).toBe(false);
  });

  it('AC-W2-4-06: a failed timesheet-approval read reports the error and no approvals count, never 0', async () => {
    h.timesheetsAwaitingFails = true;
    const { result } = renderNeeds();

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(approvals(result.current.items)).toBeUndefined();
  });

  it('AC-SL-A-001: with every source read and nothing waiting, no approvals item is shown and nothing is in error', async () => {
    const { result } = renderNeeds();

    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.isError).toBe(false);
    expect(approvals(result.current.items)).toBeUndefined();
  });

  it('shows the numeric count, linked to approvals, when an item waits and no source failed', async () => {
    h.timesheetsAwaiting = [{ id: 't1' }];
    const { result } = renderNeeds();

    await waitFor(() => expect(approvals(result.current.items)).toBeDefined());
    expect(result.current.isError).toBe(false);
    expect(approvals(result.current.items)).toMatchObject({ count: 1, href: '/approvals' });
  });

  it('includes PM timesheets in the same approvals total shown by the inbox', async () => {
    h.timesheetsAwaiting = [{ id: 'pm-timesheet', week_start_date: '2026-11-02' }];
    const { result } = renderNeeds('Project Manager');

    await waitFor(() => expect(approvals(result.current.items)).toBeDefined());
    expect(approvals(result.current.items)).toMatchObject({ count: 1, href: '/approvals' });
  });

  it('includes Finance timesheets in the same approvals total shown by the inbox', async () => {
    h.timesheetsAwaiting = [{ id: 'finance-timesheet', week_start_date: '2026-11-02' }];
    const { result } = renderNeeds('Finance');

    await waitFor(() => expect(approvals(result.current.items)).toBeDefined());
    expect(result.current.isError).toBe(false);
    expect(approvals(result.current.items)).toMatchObject({ count: 1, href: '/approvals' });
  });
});
