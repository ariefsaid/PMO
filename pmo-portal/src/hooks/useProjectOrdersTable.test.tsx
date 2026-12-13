import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ read: vi.fn(async () => ({ rows: [] })) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org', id: 'pm', role: 'Project Manager' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, resource: string) => action === 'view' && ['salesInvoice', 'workOrderPlan'].includes(resource) }));
vi.mock('@/src/lib/repositories/workOrderDashboard', () => ({ workOrderDashboardRepository: { project: h.read } }));
import { ProjectMoneyScopeContext } from './useProjectMoneyScope';
import { useProjectOrdersTable } from './useProjectOrdersTable';

it('shares the exact scoped read between the route and table, and never reads while disabled', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Reader = ({ enabled }: { enabled: boolean }) => { useProjectOrdersTable('p1', enabled); return null; };
  const view = render(<QueryClientProvider client={client}><ProjectMoneyScopeContext.Provider value={false}>
    <Reader enabled={false} /><Reader enabled={false} />
  </ProjectMoneyScopeContext.Provider></QueryClientProvider>);
  expect(h.read).not.toHaveBeenCalled();
  view.rerender(<QueryClientProvider client={client}><ProjectMoneyScopeContext.Provider value={false}>
    <Reader enabled /><Reader enabled />
  </ProjectMoneyScopeContext.Provider></QueryClientProvider>);
  await waitFor(() => expect(h.read).toHaveBeenCalledOnce());
  expect(h.read).toHaveBeenCalledWith('p1', false, false);
  view.rerender(<QueryClientProvider client={client}><ProjectMoneyScopeContext.Provider value={true}>
    <Reader enabled /><Reader enabled />
  </ProjectMoneyScopeContext.Provider></QueryClientProvider>);
  await waitFor(() => expect(h.read).toHaveBeenCalledTimes(2));
  expect(h.read).toHaveBeenLastCalledWith('p1', true, true);
});
