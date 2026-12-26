/**
 * N7: on the Approvals page every per-kind list takes its rows from ONE `approvals_inbox()` request; everywhere else each list keeps its own read.
 * The hooks are the real ones; only the network edge (the inbox read and each kind's own read) is replaced, so the counts are the requests the page makes.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => {
  const own = {
    procurements: vi.fn(async () => [{ id: 'own-p' }]),
    awaiting: vi.fn(async () => [{ id: 'own-t' }]),
    reopenable: vi.fn(async () => [{ id: 'own-r' }]),
    pushes: vi.fn(async () => []),
    expenseList: vi.fn(async () => ({ rows: [{ id: 'own-c' }], truncated: false })),
    expenseRoutes: vi.fn(async () => []),
    imprest: vi.fn(async () => ({ plans: [], replenishments: [] })),
    acceptances: vi.fn(async () => []),
    material: vi.fn(async () => []),
    leave: vi.fn(async () => []),
    medical: vi.fn(async () => []),
    canEnter: vi.fn(async () => false),
    decisions: vi.fn(async () => []),
    standing: vi.fn(async () => false),
  };
  return { own, read: vi.fn() };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' }, role: 'Admin' }) }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1', useOptionalOrgId: () => 'org-1' }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useModuleOn: () => true }));
vi.mock('@/src/hooks/moduleGate', () => ({ useEnabledOffWhenModuleOff: (on: boolean) => on }));
vi.mock('@/src/lib/db/approvalsInbox', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/lib/db/approvalsInbox')>()), readApprovalsInbox: h.read }));
vi.mock('@/src/lib/repositories/shellRepositories', async () => ({ shellRepositories: (await import('@/src/lib/repositories')).repositories }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    procurement: { list: h.own.procurements },
    timesheet: { listAwaitingApproval: h.own.awaiting, listReopenableApproved: h.own.reopenable, listPushesNeedingAttention: h.own.pushes },
    expenseClaim: { list: h.own.expenseList, routes: h.own.expenseRoutes },
    imprest: { listAwaitingImprest: h.own.imprest },
    workOrderAcceptance: { listAwaitingConfirmation: h.own.acceptances },
  },
}));
vi.mock('@/src/lib/repositories/materialRequests', () => ({ materialRequestRepository: { waitingForMe: h.own.material } }));
vi.mock('@/src/lib/repositories/leave', () => ({ leaveRepository: { visible: h.own.leave } }));
vi.mock('@/src/lib/repositories/leaveSettings', () => ({ leaveSettingsRepository: { settings: async () => ({ enabled: true }) } }));
vi.mock('@/src/lib/repositories/medicalRelease', () => ({ medicalReleaseRepository: { visible: h.own.medical, canEnter: h.own.canEnter } }));
vi.mock('@/src/hooks/useWaitingDecisions', async () => vi.importActual('@/src/hooks/useWaitingDecisions'));
vi.mock('@/src/lib/db/waitingDecisions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/db/waitingDecisions')>()),
  listWaitingDecisions: h.own.decisions,
  hasDecisionStanding: h.own.standing,
}));

import { resetActivityForTests } from '@/src/lib/activePolling';
import { ApprovalsInboxProvider } from './useApprovalsInbox';
import { INBOX_WAIT_MS } from './inboxQueryFn';
import { useProcurements } from './useProcurements';
import { usePushesNeedingAttention, useReopenableApprovedTimesheets, useTimesheetsAwaitingApproval } from './useTimesheetApproval';
import { useExpenseClaimsAwaitingDecision } from './useExpenseClaims';
import { useImprestAwaiting } from './useImprest';
import { useAcceptancesAwaitingConfirmation } from './useWorkOrderAcceptances';
import { useWaitingForMe } from './useMaterialRequests';
import { useLeaveRequests } from './useLeave';
import { useCanEnterRelease, useMedicalReleases } from './useMedicalRelease';
import { useDatabaseWaiting, useDecisionStanding } from './useWaitingDecisions';

const useEveryKind = () => {
  const queries = {
    proc: useProcurements({ status: 'Requested' }),
    timesheets: useTimesheetsAwaitingApproval(),
    reopenable: useReopenableApprovedTimesheets(),
    pushes: usePushesNeedingAttention(),
    expenses: useExpenseClaimsAwaitingDecision(true),
    imprest: useImprestAwaiting(true),
    bast: useAcceptancesAwaitingConfirmation(true),
    material: useWaitingForMe(true),
    leave: useLeaveRequests(),
    medical: useMedicalReleases(),
    decisions: useDatabaseWaiting('org-1', 'me', true),
    standing: useDecisionStanding(),
  };
  return { queries, canEnter: useCanEnterRelease() };
};

const inbox = (over: Record<string, unknown> = {}) => ({
  failed: [],
  decisions: [{ kind: 'daily_report', record_id: 'd1', project_id: null, title: 'T', created_at: '2026-11-01T00:00:00Z' }],
  standing: true,
  material: [], acceptances: [], leave: [], medical: [], medicalCanEnter: true,
  timesheets: [], reopenable: [],
  pushes: [{ timesheet_id: 't1', push_state: 'failed', push_error: 'x', ts_number: null, week_start_date: '2026-11-16', approved_by: null, owner_name: 'Ayu' }],
  procurements: [{ id: 'p1', status: 'Requested' }], procurementRoutes: [],
  expenses: [{ id: 'c1' }], expenseRoutes: [],
  imprestPlans: [], imprestReplenishments: [],
  ...over,
});

let client: QueryClient;
const inProvider = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}><ApprovalsInboxProvider>{children}</ApprovalsInboxProvider></QueryClientProvider>
);
const bare = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const settled = (r: ReturnType<typeof useEveryKind>) => Object.values(r.queries).every((q) => !q.isPending);

beforeEach(() => {
  vi.clearAllMocks();
  for (const spy of Object.values(h.own)) spy.mockReset(); // back to the default answers; drops a test's held reads
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  h.read.mockResolvedValue(inbox());
});

describe('approvals inbox: one request for every list on the page', () => {
  it('AC-N7-010 the page asks the inbox ONCE and no list also reads for itself (#3757)', async () => {
    const { result } = renderHook(useEveryKind, { wrapper: inProvider });
    await waitFor(() => expect(settled(result.current)).toBe(true));
    expect(h.read).toHaveBeenCalledTimes(1);
    expect(result.current.queries.proc.data?.map((p) => p.id)).toEqual(['p1']);
    expect(result.current.queries.expenses.data?.map((e) => e.claim.id)).toEqual(['c1']);
    expect(result.current.queries.decisions.data).toEqual([{ kind: 'daily_report', recordId: 'd1', projectId: null, title: 'T', createdAt: '2026-11-01T00:00:00Z' }]);
    expect(result.current.queries.standing.data).toBe(true);
    expect(result.current.canEnter).toBe(true);
    expect(result.current.queries.pushes.data?.map((x) => x.owner_name)).toEqual(['Ayu']);
    for (const [name, spy] of Object.entries(h.own)) expect(spy, `${name} was read twice`).not.toHaveBeenCalled();
  });

  it('reuses the prefetched inbox but refreshes after a decision', async () => {
    client.setQueryData(['approvals-inbox', 'org-1', 'me', 'Admin'], inbox());
    const { result } = renderHook(useEveryKind, { wrapper: inProvider });
    await waitFor(() => expect(settled(result.current)).toBe(true));
    expect(h.read).not.toHaveBeenCalled();
    await act(async () => { await client.invalidateQueries({ queryKey: ['expense-claims-awaiting'] }); });
    await waitFor(() => expect(h.read).toHaveBeenCalledTimes(1));
  });

  it('AC-N7-011 off the Approvals page every list keeps its own read and the inbox is never asked', async () => {
    const { result } = renderHook(useEveryKind, { wrapper: bare });
    await waitFor(() => expect(settled(result.current)).toBe(true));
    expect(h.read).not.toHaveBeenCalled();
    expect(h.own.procurements).toHaveBeenCalledTimes(1);
    expect(h.own.expenseList).toHaveBeenCalledTimes(1);
    expect(h.own.decisions).toHaveBeenCalledTimes(1);
    expect(h.own.leave).toHaveBeenCalledTimes(1);
  });

  it('AC-N7-012 a kind the inbox could not read shows its own read\'s rows', async () => {
    h.read.mockResolvedValue(inbox({ failed: ['expenses'], expenses: undefined }));
    const { result } = renderHook(useEveryKind, { wrapper: inProvider });
    await waitFor(() => expect(settled(result.current)).toBe(true));
    expect(result.current.queries.expenses.data?.map((e) => e.claim.id)).toEqual(['own-c']);
  });

  it('AC-N7-012 a kind the prefetched inbox could not read is read alone, without asking for the whole inbox again', async () => {
    client.setQueryData(['approvals-inbox', 'org-1', 'me', 'Admin'], inbox({ failed: ['expenses'], expenses: undefined }));
    const { result } = renderHook(useEveryKind, { wrapper: inProvider });
    await waitFor(() => expect(settled(result.current)).toBe(true));
    expect(result.current.queries.expenses.data?.map((e) => e.claim.id)).toEqual(['own-c']);
    expect(h.read).not.toHaveBeenCalled();
  });

  it('AC-N7-012b a kind failed in the inbox and in its own read shows its error while the others keep their rows', async () => {
    h.read.mockResolvedValue(inbox({ failed: ['expenses'], expenses: undefined }));
    h.own.expenseList.mockRejectedValueOnce(new Error('own read failed'));
    const { result } = renderHook(useEveryKind, { wrapper: inProvider });
    await waitFor(() => expect(settled(result.current)).toBe(true));
    expect(result.current.queries.expenses.isError).toBe(true);
    expect(result.current.queries.proc.isSuccess).toBe(true);
    expect(result.current.queries.decisions.isError).toBe(false);
    expect(result.current.queries.decisions.data).toEqual(expect.any(Array));
  });

  it('AC-N7-013 a decision (any fed list invalidated) makes the next read fetch the database again', async () => {
    h.own.expenseList.mockImplementation(() => new Promise(() => {})); // the inbox answers first, both times
    const { result } = renderHook(useEveryKind, { wrapper: inProvider });
    await waitFor(() => expect(settled(result.current)).toBe(true));
    expect(result.current.queries.expenses.data?.map((e) => e.claim.id)).toEqual(['c1']);
    h.read.mockResolvedValue(inbox({ expenses: [{ id: 'c1' }, { id: 'c2' }] }));
    await act(async () => { await client.invalidateQueries({ queryKey: ['expense-claims-awaiting'] }); });
    await waitFor(() => expect(result.current.queries.expenses.data?.map((e) => e.claim.id)).toEqual(['c1', 'c2']));
    expect(h.read).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the same list', 'procurements'],
    ['another list', 'expense-claims-awaiting'],
  ])('a decision on %s while the inbox is being read again asks once more, so the decided record does not stay on screen', async (_, second) => {
    const { result } = renderHook(useEveryKind, { wrapper: inProvider });
    await waitFor(() => expect(settled(result.current)).toBe(true));
    expect(result.current.queries.proc.data).toHaveLength(1);
    expect(result.current.queries.expenses.data).toHaveLength(1);
    // Two approvals: the read after the first one started before the second one was saved, and answers last.
    let answerOld!: (rows: unknown) => void;
    h.read.mockImplementationOnce(() => new Promise((resolve) => { answerOld = resolve; }));
    h.read.mockResolvedValueOnce(inbox({ procurements: [], expenses: [] }));
    await act(async () => { void client.invalidateQueries({ queryKey: ['procurements'] }); await new Promise((r) => setTimeout(r, 5)); });
    expect(h.read).toHaveBeenCalledTimes(2);
    await act(async () => { void client.invalidateQueries({ queryKey: [second] }); await new Promise((r) => setTimeout(r, 5)); });
    await act(async () => { answerOld(inbox()); await new Promise((r) => setTimeout(r, 5)); });
    expect(h.read).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(result.current.queries.proc.data).toEqual([]));
    if (second === 'expense-claims-awaiting') await waitFor(() => expect(result.current.queries.expenses.data).toEqual([]));
    expect(h.own.procurements).not.toHaveBeenCalled();
  });

  it('one decision that refreshes several lists asks the inbox once', async () => {
    const { result } = renderHook(useEveryKind, { wrapper: inProvider });
    await waitFor(() => expect(settled(result.current)).toBe(true));
    await act(async () => {
      void client.invalidateQueries({ queryKey: ['procurements'] });
      void client.invalidateQueries({ queryKey: ['waiting-decisions'] });
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(h.read).toHaveBeenCalledTimes(2);
  });

  it('AC-N7-014 a list that starts a moment after the others reuses the shared result', async () => {
    const first = renderHook(() => useDecisionStanding(), { wrapper: inProvider });
    await waitFor(() => expect(first.result.current.isPending).toBe(false));
    const late = renderHook(() => useWaitingForMe(true), { wrapper: inProvider });
    await waitFor(() => expect(late.result.current.isPending).toBe(false));
    expect(h.read).toHaveBeenCalledTimes(1);
    expect(h.own.material).not.toHaveBeenCalled();
  });

  it('AC-N7-015 a poll tick keeps the two timesheet lists on their own narrow reads and never asks the inbox; a decision still does', async () => {
    const original = globalThis.setInterval;
    const timer = vi.spyOn(globalThis, 'setInterval').mockImplementation((fn, delay, ...args) => original(fn, delay === 60_000 ? 20 : delay, ...args));
    try {
      resetActivityForTests();
      const { result } = renderHook(() => ({ awaiting: useTimesheetsAwaitingApproval(), reopenable: useReopenableApprovedTimesheets() }), { wrapper: inProvider });
      await waitFor(() => expect(result.current.awaiting.isPending || result.current.reopenable.isPending).toBe(false));
      await waitFor(() => expect(h.own.awaiting.mock.calls.length).toBeGreaterThanOrEqual(2));
      await waitFor(() => expect(h.own.reopenable.mock.calls.length).toBeGreaterThanOrEqual(2));
      expect(h.read).toHaveBeenCalledTimes(1);
      await act(async () => { await client.invalidateQueries({ queryKey: ['timesheets-awaiting'] }); });
      await waitFor(() => expect(h.read).toHaveBeenCalledTimes(2));
    } finally {
      timer.mockRestore();
    }
  });

  it('E02-REQ-01 an inbox read held open does not hold the lists: after the wait limit every list reads for itself', async () => {
    vi.useFakeTimers();
    try {
      h.read.mockImplementation(() => new Promise(() => {}));
      const { result } = renderHook(useEveryKind, { wrapper: inProvider });
      await act(async () => { await vi.advanceTimersByTimeAsync(INBOX_WAIT_MS - 100); });
      for (const [name, spy] of Object.entries(h.own)) expect(spy, `${name} did not wait for the inbox`).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(settled(result.current)).toBe(true);
      for (const [name, spy] of Object.entries(h.own)) expect(spy, `${name} did not read for itself`).toHaveBeenCalledTimes(1);
      expect(result.current.queries.proc.data?.map((p) => p.id)).toEqual(['own-p']);
      expect(result.current.queries.timesheets.data?.map((t) => t.id)).toEqual(['own-t']);
      expect(result.current.queries.reopenable.data?.map((t) => t.id)).toEqual(['own-r']);
      expect(result.current.queries.expenses.data?.map((e) => e.claim.id)).toEqual(['own-c']);
      expect(Object.values(result.current.queries).some((q) => q.isError)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaving the page while the inbox read is open starts no list read', async () => {
    vi.useFakeTimers();
    try {
      h.read.mockImplementation((_role: unknown, _client: unknown, signal?: AbortSignal) => new Promise((_, reject) => { signal?.addEventListener('abort', () => reject(new Error('aborted'))); }));
      const { unmount } = renderHook(useEveryKind, { wrapper: inProvider });
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      unmount();
      await vi.advanceTimersByTimeAsync(INBOX_WAIT_MS * 2);
      for (const [name, spy] of Object.entries(h.own)) expect(spy, `${name} was read after leaving`).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('the inbox read receives a cancel signal, and leaving the page aborts it', async () => {
    let seen: AbortSignal | undefined;
    h.read.mockImplementation((_role: unknown, _client: unknown, signal?: AbortSignal) => { seen = signal; return new Promise(() => {}); });
    const { unmount } = renderHook(useEveryKind, { wrapper: inProvider });
    await waitFor(() => expect(seen).toBeInstanceOf(AbortSignal));
    expect(seen?.aborted).toBe(false);
    unmount();
    expect(seen?.aborted).toBe(true);
  });

  it('AC-N7-016 when the inbox request fails, every list reads for itself (one failed request, not one per list)', async () => {
    h.read.mockRejectedValue(new Error('canceling statement due to statement timeout'));
    const { result } = renderHook(useEveryKind, { wrapper: inProvider });
    await waitFor(() => expect(settled(result.current)).toBe(true));
    expect(h.read).toHaveBeenCalledTimes(1);
    expect(result.current.queries.proc.data?.map((p) => p.id)).toEqual(['own-p']);
    expect(result.current.queries.timesheets.data?.map((t) => t.id)).toEqual(['own-t']);
    expect(result.current.queries.expenses.data?.map((e) => e.claim.id)).toEqual(['own-c']);
    expect(Object.values(result.current.queries).some((q) => q.isError)).toBe(false);
  });
});

it('cancels a waiting list only when its last observer leaves, without recording a failed read', async () => {
  h.own.decisions.mockImplementationOnce(() => new Promise(() => {}));
  const first = renderHook(() => useDatabaseWaiting('org-1', 'me', true), { wrapper: bare });
  const second = renderHook(() => useDatabaseWaiting('org-1', 'me', true), { wrapper: bare });
  await waitFor(() => expect(h.own.decisions).toHaveBeenCalledOnce());
  const [signal] = (h.own.decisions as Mock).mock.calls[0] as [AbortSignal];
  first.unmount();
  expect(signal?.aborted).toBe(false);
  second.unmount();
  expect(signal.aborted).toBe(true);
  expect(client.getQueryState(['waiting-decisions', 'org-1', 'me'])).toMatchObject({ error: null, fetchStatus: 'idle' });
});
