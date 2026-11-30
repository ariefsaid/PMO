import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useHomeNeedsSnapshot } from './useHomeNeedsSnapshot';

const h = vi.hoisted(() => ({ read: vi.fn(), user: { id: 'u1', org_id: 'org1' } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: h.user }) }));
vi.mock('@/src/lib/db/homeNeeds', () => ({ readHomeNeeds: h.read }));
const snapshot = () => ({ sources: { approvals: [], organizationDay: '2026-11-30', manpower: [] }, failed: [], counts: {} });
const mount = (twice = false, waitsOnly = false) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => {
    const first = useHomeNeedsSnapshot('Executive', waitsOnly);
    const second = useHomeNeedsSnapshot(twice ? 'Executive' : null);
    return twice ? second : first;
  }, { wrapper });
};
beforeEach(() => { h.read.mockReset(); });

it('AC-S21-005 one snapshot supplies all source reads without further requests', async () => {
  h.read.mockResolvedValue(snapshot());
  const { result } = mount();
  await waitFor(() => expect(result.current.waiting.isPending).toBe(false));
  expect(result.current.read('organizationDay').data).toBe('2026-11-30');
  expect(result.current.read('manpower')).toMatchObject({ data: [], isSuccess: true });
  expect(result.current.waiting).toMatchObject({ entries: [], count: 0, failedKinds: [] });
  expect(h.read.mock.calls).toEqual([['Executive']]);
});

it('AC-S21-010 two home consumers share the same one snapshot request', async () => {
  h.read.mockResolvedValue(snapshot());
  const { result } = mount(true);
  await waitFor(() => expect(result.current.waiting.isPending).toBe(false));
  expect(h.read.mock.calls).toEqual([['Executive']]);
});

it('the queue-only consumer requests no personal or company facts', async () => {
  h.read.mockResolvedValue(snapshot());
  const { result } = mount(false, true);
  await waitFor(() => expect(result.current.waiting.isPending).toBe(false));
  expect(h.read.mock.calls).toEqual([['Executive', true]]);
});

it('AC-S21-012 refreshing several home sections joins one in-flight snapshot retry', async () => {
  h.read.mockResolvedValueOnce(snapshot());
  let resolve: (value: ReturnType<typeof snapshot>) => void = () => {};
  h.read.mockImplementationOnce(() => new Promise<ReturnType<typeof snapshot>>((done) => { resolve = done; }));
  const { result } = mount();
  await waitFor(() => expect(result.current.waiting.count).toBe(0));
  act(() => {
    void result.current.read('dashboard').refetch();
    void result.current.read('manpower').refetch();
    result.current.waiting.refetch();
  });
  expect(h.read).toHaveBeenCalledTimes(2);
  await act(async () => resolve(snapshot()));
});

it('AC-S21-006 a failed kind withholds the total while preserving successful rows and Retry', async () => {
  const entry = { key: 'timesheets:t1', kind: 'timesheets', createdAt: '2026-11-01', row: { id: 't1' } };
  h.read.mockResolvedValueOnce({ ...snapshot(), sources: { ...snapshot().sources, approvals: [entry] }, failed: ['procurement'], counts: { timesheets: 1 } })
    .mockResolvedValueOnce(snapshot());
  const { result } = mount();
  await waitFor(() => expect(result.current.waiting.isError).toBe(true));
  expect(result.current.waiting).toMatchObject({ count: undefined, entries: [entry], failedKinds: ['procurement'] });
  expect(result.current.waiting.countFor('timesheets')).toBe(1);
  await act(async () => result.current.waiting.refetch());
  await waitFor(() => expect(result.current.waiting.count).toBe(0));
});

it('AC-S21-007 a failed fact stays unknown and does not erase approvals', async () => {
  h.read.mockResolvedValue({ ...snapshot(), failed: ['supplierTotals'] });
  const { result } = mount();
  await waitFor(() => expect(result.current.waiting.count).toBe(0));
  expect(result.current.read('supplierTotals')).toMatchObject({ data: undefined, isPending: false, isError: true });
  expect(result.current.waiting.isError).toBe(false);
});

it('AC-S21-008 the database-listed source failing marks every kind it owns as failed', async () => {
  h.read.mockResolvedValue({ ...snapshot(), failed: ['database'] });
  const { result } = mount();
  await waitFor(() => expect(result.current.waiting.isError).toBe(true));
  expect(result.current.waiting.failedKinds).toEqual(expect.arrayContaining(['check_in', 'daily_report', 'attendance_decision', 'order_receiving']));
  expect(result.current.waiting.count).toBeUndefined();
});

it('AC-S21-009 an HTTP refusal ends loading and Retry rereads the snapshot', async () => {
  h.read.mockRejectedValueOnce(new Error('refused')).mockResolvedValueOnce(snapshot());
  const { result } = mount();
  await waitFor(() => expect(result.current.waiting.isError).toBe(true));
  expect(result.current.waiting.isPending).toBe(false);
  expect(result.current.read('dashboard').isPending).toBe(false);
  await act(async () => result.current.waiting.refetch());
  await waitFor(() => expect(result.current.waiting.count).toBe(0));
});
