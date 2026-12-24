import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const r = vi.hoisted(() => ({
  scope: vi.fn(), versions: vi.fn(), total: vi.fn(), overview: vi.fn(), project: vi.fn(), priceKnown: vi.fn(),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1', role: 'Project Manager', built_in_role: null } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager' }), useOptionalRealRole: () => 'Project Manager' }));
vi.mock('@/src/lib/priceReadPath', () => ({ isPriceVisibilityResolved: () => r.priceKnown() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  projectMoney: { ownProjectIds: r.scope },
  budget: { listVersions: r.versions, deriveProjectBudget: r.total },
  projectOverview: { read: r.overview },
} }));
vi.mock('@/src/lib/repositories/projects', () => ({ sessionProjectReads: { getWithRefs: r.project } }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: {}, createSessionReadClient: () => ({}) }));

import { prefetchPrimaryRoute } from './earlyPrimaryRead';
import { useProjectMoneyInScope } from '@/src/hooks/useProjectMoneyScope';
import { useContractBatch } from '@/src/hooks/useContractBatch';
import { useBudgetVersions } from '@/src/hooks/useBudget';

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: 'user-1' }))}.x`;
const identity = { userId: 'user-1', orgId: 'org-1', role: 'Project Manager' as const, profileRole: 'Project Manager' as const, builtInRoleKey: null, token, invitePending: false, isCurrent: () => true };
const fresh = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000 } } });

beforeEach(() => {
  for (const fn of Object.values(r)) fn.mockReset();
  r.priceKnown.mockReturnValue(true);
  r.scope.mockResolvedValue(['p1']);
  r.versions.mockResolvedValue([]);
  r.total.mockResolvedValue(0);
  r.overview.mockResolvedValue({});
  // The project row stays unanswered for the whole test.
  r.project.mockImplementation(() => new Promise(() => undefined));
});

const settle = () => new Promise((done) => setTimeout(done, 30));

it('contract: the money scope and the contract summary start before the project row returns', async () => {
  const client = fresh();
  prefetchPrimaryRoute(client, '/projects/p1/contract', identity);
  await waitFor(() => expect(r.overview).toHaveBeenCalledTimes(1));
  expect(r.scope).toHaveBeenCalledTimes(1);
  expect(r.project).toHaveBeenCalledTimes(1);
  // The project row has not returned, and the summary asked for the money sections only.
  expect(client.getQueryState(['projects', 'org-1', 'p1'])?.status ?? 'pending').not.toBe('success');
  expect(r.overview.mock.calls[0][0]).toBe('p1');
});

it('contract: the page finds the scope and the summary already read and asks for neither again', async () => {
  const client = fresh();
  prefetchPrimaryRoute(client, '/projects/p1/contract', identity);
  await waitFor(() => expect(r.overview).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(client.isFetching()).toBe(1)); // only the project row is still open
  const calls = r.scope.mock.calls.length + r.overview.mock.calls.length;
  const view = renderHook(() => { const inScope = useProjectMoneyInScope({ id: 'p1' }); useContractBatch('p1', inScope); return inScope; }, { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await settle();
  expect(view.result.current).toBe(true);
  expect(r.scope.mock.calls.length + r.overview.mock.calls.length).toBe(calls);
});

it('contract: a project the scope read does not list starts no figures', async () => {
  r.scope.mockResolvedValue(['other']);
  const client = fresh();
  prefetchPrimaryRoute(client, '/projects/p1/contract', identity);
  await waitFor(() => expect(r.scope).toHaveBeenCalledTimes(1));
  await settle();
  expect(r.overview).not.toHaveBeenCalled();
});

it('contract: a failed scope read starts no figures', async () => {
  r.scope.mockRejectedValue(new Error('no'));
  prefetchPrimaryRoute(fresh(), '/projects/p1/contract', identity);
  await settle();
  expect(r.overview).not.toHaveBeenCalled();
});

it('contract: the figures wait for the price answer, as the page does', async () => {
  r.priceKnown.mockReturnValue(false);
  prefetchPrimaryRoute(fresh(), '/projects/p1/contract', identity);
  await waitFor(() => expect(r.scope).toHaveBeenCalledTimes(1));
  await settle();
  expect(r.overview).not.toHaveBeenCalled();
});

it('budget: the money scope and the versions start before the project row returns, and the budget total does not start', async () => {
  const client = fresh();
  prefetchPrimaryRoute(client, '/projects/p1/budget', identity);
  await waitFor(() => expect(r.versions).toHaveBeenCalledTimes(1));
  expect(r.scope).toHaveBeenCalledTimes(1);
  expect(r.project).toHaveBeenCalledTimes(1);
  expect(r.total).not.toHaveBeenCalled();
  await waitFor(() => expect(client.isFetching()).toBe(1));
  const calls = r.scope.mock.calls.length + r.versions.mock.calls.length;
  const view = renderHook(() => { const inScope = useProjectMoneyInScope({ id: 'p1' }); useBudgetVersions('p1'); return inScope; }, { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await settle();
  expect(view.result.current).toBe(true);
  expect(r.scope.mock.calls.length + r.versions.mock.calls.length).toBe(calls);
});

it('budget: a project the scope read does not list starts no versions', async () => {
  r.scope.mockResolvedValue([]);
  prefetchPrimaryRoute(fresh(), '/projects/p1/budget', identity);
  await waitFor(() => expect(r.scope).toHaveBeenCalledTimes(1));
  await settle();
  expect(r.versions).not.toHaveBeenCalled();
});

it('every section: the scope read starts with the navigation, and the project row is read once', async () => {
  prefetchPrimaryRoute(fresh(), '/projects/p1/tasks', identity);
  await waitFor(() => expect(r.scope).toHaveBeenCalledTimes(1));
  expect(r.project).toHaveBeenCalledTimes(1);
});

it('a role that is not scoped to its own projects reads no scope', async () => {
  prefetchPrimaryRoute(fresh(), '/projects/p1/contract', { ...identity, role: 'Admin', profileRole: 'Admin' });
  await settle();
  expect(r.scope).not.toHaveBeenCalled();
});
