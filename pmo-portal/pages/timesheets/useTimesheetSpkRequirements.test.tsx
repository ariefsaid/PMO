import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
const { list } = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { workOrder: { list } } }));
import { useTimesheetSpkRequirements } from './useTimesheetSpkRequirements';
const user = { org_id: 'org', id: 'u', role: 'Engineer', manager_id: null } as never;
const row = { rowId: 'row', projectId: 'project', attribution: { workOrderId: null } };
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, ...renderHook(() => useTimesheetSpkRequirements(user, [row], true), { wrapper }) };
}
it('allows cancelled-only orders and rejects a retained cached result after a failed refresh', async () => {
  list.mockResolvedValueOnce([{ id: 'order', status: 'Cancelled' }]).mockRejectedValueOnce(new Error('offline'));
  const { result, client } = setup();
  await waitFor(() => expect(result.current.requirements.project).toBe('optional'));
  expect(result.current.missing).toEqual([]);
  await client.invalidateQueries({ queryKey: ['work-orders'] });
  await waitFor(() => expect(result.current.unavailable).toBe(true));
  expect(result.current.requirements.project).toBe('unknown');
});
it('treats a confirmed empty project as optional', async () => {
  list.mockReset().mockResolvedValue([]);
  const { result } = setup();
  await waitFor(() => expect(result.current.requirements.project).toBe('optional'));
  expect(result.current).toMatchObject({ missing: [], unavailable: false });
});

it('treats cached eligibility as unknown while refreshing', async () => {
  let finish: (orders: Array<{ id: string; status: string }>) => void = () => {};
  list.mockReset().mockResolvedValueOnce([{ id: 'old', status: 'Cancelled' }]).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const { result, client } = setup();
  await waitFor(() => expect(result.current.requirements.project).toBe('optional'));
  const refresh = client.invalidateQueries({ queryKey: ['work-orders'] });
  await waitFor(() => expect(result.current.requirements.project).toBe('unknown'));
  expect(result.current.unavailable).toBe(true);
  finish([{ id: 'new', status: 'Issued' }]);
  await refresh;
  await waitFor(() => expect(result.current.requirements.project).toBe('required'));
});
it('requires an order for mixed cancelled and usable orders', async () => {
  list.mockReset().mockResolvedValue([{ id: 'old', status: 'Cancelled' }, { id: 'new', status: 'Closed' }]);
  const { result } = setup();
  await waitFor(() => expect(result.current.missing).toEqual(['row']));
});
