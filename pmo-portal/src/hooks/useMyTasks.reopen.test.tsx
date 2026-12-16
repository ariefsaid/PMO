import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
const task = vi.hoisted(() => ({ listByAssignee: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { task } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
import { useMyTasks } from './useMyTasks';
import { queryClient } from '@/src/lib/queryClient';

// N10 (#3088): a reopen with nothing changed comes from the cache. The app's own cache settings, not a test default.
describe('My tasks reopen', () => {
  it('N10: closing and reopening the screen inside the fresh window shows the list at once with no second read', async () => {
    task.listByAssignee.mockResolvedValue([{ id: 't1' }, { id: 't2' }]);
    const client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const first = renderHook(() => useMyTasks(), { wrapper });
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    first.unmount();
    const second = renderHook(() => useMyTasks(), { wrapper });
    expect(second.result.current.isPending).toBe(false);
    expect(second.result.current.data).toHaveLength(2);
    expect(task.listByAssignee).toHaveBeenCalledTimes(1);
  });
});

it('leaves exhausted task reads to manual retry without fetching every page again', async () => {
  task.listByAssignee.mockReset().mockRejectedValue(new Error('Service unavailable'));
  const defaults = queryClient.getDefaultOptions();
  const client = new QueryClient({ defaultOptions: { queries: { ...defaults.queries, retryDelay: 0 } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const tasks = renderHook(() => useMyTasks(), { wrapper });
  await waitFor(() => expect(tasks.result.current.isError).toBe(true));
  expect(task.listByAssignee).toHaveBeenCalledTimes(1);

  task.listByAssignee.mockResolvedValueOnce([{ id: 'recovered' }]);
  await tasks.result.current.refetch();
  await waitFor(() => expect(tasks.result.current.data).toEqual([{ id: 'recovered' }]));
  expect(task.listByAssignee).toHaveBeenCalledTimes(2);
});
