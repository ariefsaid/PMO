import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
const { listStatusesByProject: list } = vi.hoisted(() => ({ listStatusesByProject: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { workOrder: { listStatusesByProject: list } } }));
import { useTimesheetSpkRequirements } from './useTimesheetSpkRequirements';
const user = { org_id: 'org', id: 'u', role: 'Engineer', manager_id: null } as never;
const row = { rowId: 'row', projectId: 'project', attribution: { workOrderId: null } };
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, ...renderHook(() => useTimesheetSpkRequirements(user, [row], true), { wrapper }) };
}
it('allows cancelled-only orders and rejects a retained cached result after a failed refresh', async () => {
  list.mockResolvedValueOnce({ project: [{ id: 'order', status: 'Cancelled' }] }).mockRejectedValueOnce(new Error('offline'));
  const { result, client } = setup();
  await waitFor(() => expect(result.current.requirements.project).toBe('optional'));
  expect(result.current.missing).toEqual([]);
  expect(result.current.ordersByProject.project).toEqual([{ id: 'order', status: 'Cancelled' }]);
  await client.invalidateQueries({ queryKey: ['work-orders'] });
  await waitFor(() => expect(result.current.unavailable).toBe(true));
  expect(result.current.requirements.project).toBe('unknown');
  expect(result.current.ordersByProject.project).toBeUndefined();
});
it('treats a confirmed empty project as optional', async () => {
  list.mockReset().mockResolvedValue({ project: [] });
  const { result } = setup();
  await waitFor(() => expect(result.current.requirements.project).toBe('optional'));
  expect(result.current).toMatchObject({ missing: [], unavailable: false, ordersByProject: { project: [] } });
});
it('withholds cached orders while a refresh is still in flight', async () => {
  let finish: (value: Record<string, Array<{ id: string; status: string }>>) => void = () => {};
  list.mockReset().mockResolvedValueOnce({ project: [{ id: 'old', status: 'Cancelled' }] }).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const { result, client } = setup();
  await waitFor(() => expect(result.current.ordersByProject.project).toEqual([{ id: 'old', status: 'Cancelled' }]));
  const refresh = client.invalidateQueries({ queryKey: ['work-orders'] });
  await waitFor(() => expect(result.current.ordersByProject.project).toBeUndefined());
  expect(result.current.unavailable).toBe(true);
  expect(result.current.requirements.project).toBe('unknown');
  finish({ project: [{ id: 'old', status: 'Issued' }, { id: 'new', status: 'Issued' }] });
  await refresh;
  await waitFor(() => expect(result.current.ordersByProject.project).toHaveLength(2));
});

it('requires an order when cancelled and usable orders are mixed', async () => {
  list.mockReset().mockResolvedValue({ project: [{ id: 'cancelled', status: 'Cancelled' }, { id: 'usable', status: 'Closed' }] });
  const { result } = setup();
  await waitFor(() => expect(result.current.missing).toEqual(['row']));
  expect(result.current.requirements.project).toBe('required');
});

it('preserves an existing cancelled assignment', async () => {
  list.mockReset().mockResolvedValue({ project: [{ id: 'old', status: 'Cancelled' }] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const historical = { ...row, attribution: { workOrderId: 'old' } };
  const { result } = renderHook(() => useTimesheetSpkRequirements(user, [historical], true), { wrapper });
  await waitFor(() => expect(result.current.requirements.project).toBe('optional'));
  expect(result.current.missing).toEqual([]);
  expect(historical.attribution.workOrderId).toBe('old');
});

it('reads the work orders of three projects in one request', async () => {
  list.mockReset().mockResolvedValue({ a: [{ id: 'oa', status: 'Issued' }], b: [], c: [{ id: 'oc', status: 'Cancelled' }] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const rows = ['c', 'a', 'b', 'a'].map((projectId, i) => ({ rowId: `r${i}`, projectId, attribution: { workOrderId: null } }));
  const { result } = renderHook(() => useTimesheetSpkRequirements(user, rows, true), { wrapper });
  await waitFor(() => expect(result.current.requirements).toEqual({ a: 'required', b: 'optional', c: 'optional' }));
  expect(list).toHaveBeenCalledTimes(1);
  expect(list).toHaveBeenCalledWith(['a', 'b', 'c']);
  expect(result.current.missing).toEqual(['r1', 'r3']);
});
