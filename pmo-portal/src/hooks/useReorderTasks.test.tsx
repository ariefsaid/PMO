import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import React from 'react';
import { expect, it, vi } from 'vitest';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { task: { reorder: vi.fn().mockResolvedValue(2) } } }));
import { useReorderTasks } from './useReorderTasks';

it('#3707: a new order counts as saved only when the task list is read back', async () => {
  const reads: Array<(rows: string[]) => void> = [];
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const client = new QueryClient();
  const { result } = renderHook(() => ({
    tasks: useQuery({ queryKey: ['tasks', 'org-1', 'p1'], queryFn: () => new Promise<string[]>((resolve) => { reads.push(resolve); }) }),
    reorder: useReorderTasks('p1'),
  }), { wrapper });
  await act(async () => { reads[0](['a', 'b']); });
  let saved = false;
  act(() => { void result.current.reorder.mutateAsync(['b', 'a']).then(() => { saved = true; }); });
  await waitFor(() => expect(reads).toHaveLength(2));
  expect(saved).toBe(false);
  await act(async () => { reads[1](['b', 'a']); });
  await waitFor(() => expect(saved).toBe(true));
  expect(result.current.tasks.data).toEqual(['b', 'a']);
  expect(reads).toHaveLength(2);
});
