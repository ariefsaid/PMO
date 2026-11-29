import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { milestone: { createTaskGroup: vi.fn().mockResolvedValue({}) } } }));
import { useTaskGroupMutations } from './useTaskGroups';

it('refreshes list availability after a task group change', async () => {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  client.setQueryData(['projects-money', 'org-1', 'list-health', 'u1'], {});
  client.setQueryData(['projects-money', 'org-2', 'list-health', 'u2'], {});
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useTaskGroupMutations('p1'), { wrapper });
  await act(async () => { await result.current.create.mutateAsync({ name: 'Group' } as never); });
  expect(client.getQueryState(['projects-money', 'org-1', 'list-health', 'u1'])?.isInvalidated).toBe(true);
  expect(client.getQueryState(['projects-money', 'org-2', 'list-health', 'u2'])?.isInvalidated).toBe(false);
});
