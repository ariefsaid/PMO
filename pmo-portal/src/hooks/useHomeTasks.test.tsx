import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ myHome: vi.fn(), today: '2026-06-10' }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { task: { myHome: h.myHome } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('./useOrgToday', () => ({ useOrgToday: () => h.today }));
import { useHomeTasks } from './useMyTasks';
import { invalidateTaskProjections } from './taskQueryKeys';

const answer = (today: string) => ({ today, late: 0, dueToday: 0, rows: [], next: [], lateByProject: {} });
let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000 } } });
  h.today = '2026-06-10';
  h.myHome.mockReset().mockImplementation(async () => answer(h.today));
});

it('sends one request for a home, however many cards need it (#2970)', async () => {
  const { result } = renderHook(() => [useHomeTasks(), useHomeTasks(), useHomeTasks()], { wrapper });
  await waitFor(() => expect(result.current.every((query) => query.isSuccess)).toBe(true));
  expect(h.myHome).toHaveBeenCalledTimes(1);
});

it('asks again after the organisation\'s midnight, once for all cards', async () => {
  const { result, rerender } = renderHook(() => [useHomeTasks(), useHomeTasks()], { wrapper });
  await waitFor(() => expect(result.current[0].isSuccess).toBe(true));
  h.today = '2026-06-11';
  rerender();
  await waitFor(() => expect(result.current[1].data?.today).toBe('2026-06-11'));
  expect(h.myHome).toHaveBeenCalledTimes(2);
});

it('refreshes after a task is saved', async () => {
  const { result } = renderHook(() => useHomeTasks(), { wrapper });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  act(() => invalidateTaskProjections(client, 'o1', 'p1'));
  await waitFor(() => expect(h.myHome).toHaveBeenCalledTimes(2));
});

it('reads nothing while it is held', () => {
  renderHook(() => useHomeTasks(false), { wrapper });
  expect(h.myHome).not.toHaveBeenCalled();
});
