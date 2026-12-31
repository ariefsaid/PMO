import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  done: vi.fn(),
  countByStatus: vi.fn(async () => ({ draft: 4, submitted: 11, validated: 42, returned: 3 })),
  saveDraft: vi.fn(async () => 'report-1'),
  submit: vi.fn(async () => undefined),
  withdraw: vi.fn(async () => undefined),
  validate: vi.fn(async () => undefined),
  returnReport: vi.fn(async () => undefined),
  correct: vi.fn(async () => undefined),
  uploadPhoto: vi.fn(async () => undefined),
  listIdleReasons: vi.fn(async () => []),
  listWeatherConditions: vi.fn(async () => []),
  listContractItems: vi.fn(async () => []),
  reportHours: vi.fn(async () => ({ peopleHours: '0', equipment: [] })),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { dailySiteReport: h } }));
vi.mock('@/src/lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/analytics')>()),
  trackJobDone: h.done,
}));

import { useDailySiteReportStatusCounts, useDailySiteReportMutations, useDsrLookups } from './useDailySiteReports';

it('omits empty read-only lookup lists while keeping the displayed hours read', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result, rerender } = renderHook(({ needed }) => useDsrLookups('wo', 'report', { idle: needed, weather: needed, items: needed }), { wrapper, initialProps: { needed: false } });
  await waitFor(() => expect(result.current.hours.data).toEqual({ peopleHours: '0', equipment: [] }));
  expect(h.reportHours).toHaveBeenCalledTimes(1);
  expect(h.listIdleReasons).toHaveBeenCalledTimes(0);
  expect(h.listWeatherConditions).toHaveBeenCalledTimes(0);
  expect(h.listContractItems).toHaveBeenCalledTimes(0);
  rerender({ needed: true });
  await waitFor(() => expect(result.current.items.data).toEqual([]));
  expect(h.listIdleReasons).toHaveBeenCalledTimes(1);
  expect(h.listWeatherConditions).toHaveBeenCalledTimes(1);
  expect(h.listContractItems).toHaveBeenCalledTimes(1);
});

it('invalidates reconciliation after saving site progress quantities', async () => {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const projectKey = ['billing-reconciliation', 'org-1', 'p1', null];
  const workOrderKey = ['billing-reconciliation', 'org-1', 'p1', 'wo-1'];
  const otherProjectKey = ['billing-reconciliation', 'org-1', 'p2', null];
  client.setQueryData(projectKey, []);
  client.setQueryData(workOrderKey, []);
  client.setQueryData(otherProjectKey, []);
  const { result } = renderHook(() => useDailySiteReportMutations('p1'), { wrapper });

  await act(async () => {
    await result.current.save.mutateAsync({ workOrderId: 'wo-1', workDate: '2026-11-26', progress: [], idle: [], consumables: [] });
  });

  expect(client.getQueryState(projectKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(workOrderKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(otherProjectKey)?.isInvalidated).toBe(false);
});

function countWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

it('waits for an all-status page and counts only its complete crew list, including a confirmed empty list', () => {
  h.countByStatus.mockClear();
  const rows = [{ status: 'draft' }, { status: 'submitted' }, { status: 'submitted' }, { status: 'returned' }] as const;
  const { result, rerender } = renderHook(({ ready, empty }) =>
    useDailySiteReportStatusCounts('crew', 0, undefined, ready ? { rows: empty ? [] : rows, hasMore: false } : undefined),
  { wrapper: countWrapper(), initialProps: { ready: false, empty: false } });
  expect(result.current.data).toBeUndefined();
  rerender({ ready: true, empty: false });
  expect(result.current.data).toEqual({ draft: 1, waiting_check: 0, submitted: 2, returned: 1, validated: 0 });
  rerender({ ready: true, empty: true });
  expect(result.current.data).toEqual({ draft: 0, waiting_check: 0, submitted: 0, returned: 0, validated: 0 });
  rerender({ ready: false, empty: false });
  expect(result.current.data).toBeUndefined();
  expect(h.countByStatus).not.toHaveBeenCalled();
});

it.each([
  { page: 0, status: undefined, hasMore: true, crew: 'crew' },
  { page: 1, status: undefined, hasMore: false, crew: '' },
  { page: 0, status: 'submitted' as const, hasMore: false, crew: 'crew' },
])('keeps exact counts for partial lists ($page, $status, $hasMore) and ignores old totals on return', async ({ page, status, hasMore, crew }) => {
  h.countByStatus.mockClear();
  const { result, rerender } = renderHook(({ partial }) =>
    useDailySiteReportStatusCounts(crew, partial ? page : 0, partial ? status : undefined,
      { rows: [{ status: 'submitted' }], hasMore: partial && hasMore }),
  { wrapper: countWrapper(), initialProps: { partial: true } });
  await waitFor(() => expect(result.current.data?.submitted).toBe(11));
  expect(h.countByStatus).toHaveBeenCalledWith(crew ? { crewId: crew } : {});
  rerender({ partial: false });
  expect(result.current.data).toEqual({ draft: 0, waiting_check: 0, submitted: 1, returned: 0, validated: 0 });
  expect(h.countByStatus).toHaveBeenCalledTimes(1);
});

it('E13 CF-AP-5 a saved validation sends done, a rejected one sends none', async () => {
  h.done.mockReset();
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useDailySiteReportMutations('p1'), { wrapper });
  h.validate.mockRejectedValueOnce(new Error('refused'));
  await act(async () => { await result.current.validate.mutateAsync('r1').catch(() => {}); });
  expect(h.done).not.toHaveBeenCalled();
  await act(async () => { await result.current.validate.mutateAsync('r1'); });
  expect(h.done.mock.calls).toEqual([['CF-AP-5']]);
});
