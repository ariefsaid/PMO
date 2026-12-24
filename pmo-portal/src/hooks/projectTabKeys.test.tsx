import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: 'Admin' } }) }));
vi.mock('@/src/hooks/useContractBatch', () => ({ useContractBatchPending: () => false }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  task: { listTab: vi.fn(async () => ({ tasks: [] })), list: vi.fn(async () => []) },
  milestone: { list: vi.fn(async () => []) },
  budget: { deriveProjectBudget: vi.fn(async () => 0), listVersions: vi.fn(async () => []) },
} }));

import { useTasks } from './useTasks';
import { useMilestones } from './useMilestones';
import { useBudgetVersions, useProjectBudget } from './useBudget';
import { milestonesQuery, projectBudgetQuery, budgetVersionsQuery, projectTasksTabQuery } from '@/src/lib/routeQueries/projectArea';

/** An early read and the tab's own hook must share one cache key, or the tab asks a second time. */
describe('project tab hooks use the early-read keys', () => {
  it('finds the same cache entries', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    renderHook(() => { useTasks('p1', { tab: true }); useMilestones('p1'); useProjectBudget('p1'); useBudgetVersions('p1'); }, { wrapper });
    const keys = client.getQueryCache().getAll().map((q) => JSON.stringify(q.queryKey)).sort();
    const want = [projectTasksTabQuery('o1', 'p1'), milestonesQuery('o1', 'p1'), projectBudgetQuery('o1', 'p1'), budgetVersionsQuery('o1', 'p1')].map((q) => JSON.stringify(q.queryKey)).sort();
    expect(keys).toEqual(want);
  });
});
