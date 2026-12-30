import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

/** #2133: the header's health pill reads what the page already holds. It must never start a read of its own. */
const reads = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('@/src/lib/repositories', () => {
  const area = (name: string) => new Proxy({}, { get: (_t, method) => async () => { reads.calls.push(`${name}.${String(method)}`); return null; } });
  return { repositories: new Proxy({}, { get: (_t, name) => area(String(name)), has: () => true }) };
});
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'viewer-1', org_id: 'org-1' }, role: 'Project Manager' }) }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: 'Project Manager', realRole: 'Project Manager' }),
  useOptionalRealRole: () => 'Project Manager',
}));

import { useProjectAttention } from '@/src/hooks/useProjectPosition';
import { budgetVersionsQuery, milestonesQuery, salesInvoicesQuery } from '@/src/lib/routeQueries/projectArea';
import { projectBudgetPositionsQuery, projectFinancesQuery } from '@/src/lib/projectRouteQueries';

const project = { id: 'p1', status: 'Ongoing Project', currency: 'USD', contract_value: 1_000 } as ProjectWithRefs;
const position = (spent: string | null, budget: string | null = '100') => ({
  p1: { projectId: 'p1', ledgerBasis: 'pmo', currency: spent === null ? null : 'USD', budgetCurrency: 'USD', activeBudgetAmount: budget, spent },
});
const phase = (over: object) => ({ id: 'm1', name: 'Structure', weight: 1, target_date: '2020-01-01', effective_pct: 40, task_count: 2, ...over });

let client: QueryClient;
const Wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const seed = ({ milestones = [phase({ target_date: '2999-01-01' })], spent = position('10'), invoices = [] as unknown[] }: { milestones?: unknown[]; spent?: object; invoices?: unknown[] } = {}) => {
  client.setQueryData(['fx-context', 'org-1'], { currency: 'USD', timezone: 'UTC' });
  client.setQueryData(milestonesQuery('org-1', 'p1').queryKey, milestones as never);
  client.setQueryData(projectBudgetPositionsQuery('org-1', ['p1']).queryKey, spent as never);
  client.setQueryData(projectFinancesQuery('org-1', 'p1').queryKey, { actuals: { currency: 'USD', categories: [], uncategorized: null } } as never);
  client.setQueryData(budgetVersionsQuery('org-1', 'p1').queryKey, [{ id: 'v1', status: 'Active', line_items: [] }] as never);
  client.setQueryData(salesInvoicesQuery('org-1', 'p1').queryKey, invoices as never);
};
const passive = () => renderHook(() => useProjectAttention(project, 'money', { passive: true }), { wrapper: Wrapper });

beforeEach(() => {
  reads.calls.length = 0;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe('useProjectAttention, passive (#2133)', () => {
  it('starts no read when the page has read nothing, and says each source is not read', async () => {
    const { result } = passive();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reads.calls).toEqual([]);
    expect(result.current.items).toEqual([]);
    expect(result.current.health).toMatchObject({ phases: { read: 'unread' }, spending: { read: 'unread' }, receivables: { read: 'unread' } });
  });

  it('does not refetch old data the page already holds', async () => {
    seed();
    await client.invalidateQueries({ refetchType: 'none' });
    const { result } = passive();
    await waitFor(() => expect(result.current.health).toMatchObject({ phases: { read: 'known' }, spending: { read: 'known' }, receivables: { read: 'known' } }));
    expect(reads.calls).toEqual([]);
  });

  it('reports no health for the callers that own their reads', () => {
    seed();
    const { result } = renderHook(() => useProjectAttention(project, 'money'), { wrapper: Wrapper });
    expect(result.current.health).toBeUndefined();
  });

  it('proves late phases, an overdue invoice and overspending from the held data', async () => {
    seed({
      milestones: [phase({})],
      spent: position('130'),
      invoices: [{ id: 'i1', status: 'Submitted', amount: 50, invoice_date: '2020-01-01', erp_due_date: '2020-02-01', erp_outstanding_amount: null }],
    });
    const { result } = passive();
    await waitFor(() => expect(result.current.items.map((item) => item.key).sort()).toEqual(['ar', 'budget', 'phases']));
    expect(result.current.items.find((item) => item.key === 'ar')!.size).toMatch(/days past due/);
  });

  it('proves overspending from the shared position alone, when the page has not read the category detail', async () => {
    client.setQueryData(projectBudgetPositionsQuery('org-1', ['p1']).queryKey, position('130') as never);
    const { result } = passive();
    await waitFor(() => expect(result.current.health?.spending.read).toBe('known'));
    expect(result.current.items.map((item) => item.key)).toEqual(['budget']);
  });

  it('keeps unknown spending unknown, and names the budget when there is none', async () => {
    seed({ spent: position(null) });
    const first = passive();
    await waitFor(() => expect(first.result.current.health?.spending).toEqual({ read: 'unknown', missing: 'spending' }));
    first.unmount();
    seed({ spent: position('10', null) });
    const second = passive();
    await waitFor(() => expect(second.result.current.health?.spending).toEqual({ read: 'unknown', missing: 'budget' }));
  });

  it.each([
    ['no phases', []],
    ['phases without a target date', [phase({ target_date: null })]],
    ['a phase past its date with nothing recorded on it', [phase({ effective_pct: 0, task_count: 0 })]],
  ])('cannot judge the schedule from %s', async (_name, milestones) => {
    seed({ milestones });
    const { result } = passive();
    await waitFor(() => expect(result.current.health?.phases).toEqual({ read: 'unknown', missing: 'phases' }));
  });

  it('cannot judge dates while the organisation day is not known', async () => {
    seed();
    client.removeQueries({ queryKey: ['fx-context'] });
    const { result } = passive();
    await waitFor(() => expect(result.current.health?.phases).toEqual({ read: 'unread', missing: 'today' }));
    expect(result.current.health?.receivables).toEqual({ read: 'unread', missing: 'today' });
  });

  it('reports a failed read as failed', async () => {
    seed();
    const key = salesInvoicesQuery('org-1', 'p1').queryKey;
    client.removeQueries({ queryKey: key });
    await client.prefetchQuery({ queryKey: key, queryFn: () => Promise.reject(new Error('no')) });
    const { result } = passive();
    await waitFor(() => expect(result.current.health?.receivables).toEqual({ read: 'failed', missing: 'receivables' }));
  });
});
