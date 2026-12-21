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
it('counts all linked order statuses and rejects a retained cached result after a failed refresh', async () => {
  list.mockResolvedValueOnce([{ id: 'order', status: 'Cancelled' }]).mockRejectedValueOnce(new Error('offline'));
  const { result, client } = setup();
  await waitFor(() => expect(result.current.missing).toEqual(['row']));
  expect(result.current.ordersByProject.project).toEqual([{ id: 'order', status: 'Cancelled' }]);
  await client.invalidateQueries({ queryKey: ['work-orders'] });
  await waitFor(() => expect(result.current.unavailable).toBe(true));
  expect(result.current.requirements.project).toBe('unknown');
  expect(result.current.ordersByProject.project).toBeUndefined();
});
it('treats a confirmed empty project as optional', async () => {
  list.mockReset().mockResolvedValue([]);
  const { result } = setup();
  await waitFor(() => expect(result.current.requirements.project).toBe('optional'));
  expect(result.current).toMatchObject({ missing: [], unavailable: false, ordersByProject: { project: [] } });
});
it('withholds cached orders while a refresh is still in flight', async () => {
  let finish: (value: Array<{ id: string; status: string }>) => void = () => {};
  list.mockReset().mockResolvedValueOnce([{ id: 'old', status: 'Issued' }]).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const { result, client } = setup();
  await waitFor(() => expect(result.current.ordersByProject.project).toEqual([{ id: 'old', status: 'Issued' }]));
  const refresh = client.invalidateQueries({ queryKey: ['work-orders'] });
  await waitFor(() => expect(result.current.ordersByProject.project).toBeUndefined());
  finish([{ id: 'old', status: 'Issued' }, { id: 'new', status: 'Issued' }]);
  await refresh;
  await waitFor(() => expect(result.current.ordersByProject.project).toHaveLength(2));
});
