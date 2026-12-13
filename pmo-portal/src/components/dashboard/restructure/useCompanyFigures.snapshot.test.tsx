import React from 'react';
import { expect, it, vi } from 'vitest';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';
import { homeNeedsSnapshot, homeNeedsHookFixture } from '@/src/test/homeNeedsSnapshot';
import { useCompanyFigures } from './useCompanyFigures';

const h = vi.hoisted(() => ({ executive: vi.fn(), invoices: vi.fn(), suppliers: vi.fn(), workOrders: vi.fn(), payments: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' }, role: 'Executive' }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Executive', effectiveRole: 'Executive' }) }));
vi.mock('@/src/hooks/useDashboard', async (original) => ({ ...(await original<typeof import('@/src/hooks/useDashboard')>()),
  useSalesPipeline: () => ({ data: { projects: [] }, isPending: false, isError: false }),
  useWinRate: () => ({ data: undefined, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useManagementPack', () => ({ useManagementPack: () => ({ data: { months: [], rows: [], totals: [] }, isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD', useOrgCurrencyState: () => ({ isResolved: true }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  dashboard: { executive: h.executive },
  revenue: { listOverdueInvoiceFacts: h.invoices, listPaidPaymentFacts: h.payments, hasAnySalesInvoice: vi.fn(), hasAnyIncomingPayment: vi.fn() },
  procurement: { getSupplierPayablesTotals: h.suppliers },
  workOrder: { unbilled: h.workOrders },
} }));

it('AC-S21-011 the company figures reuse the snapshot without starting their four standalone reads', () => {
  const dashboard = { active_projects: 1, projects_by_status: [{ status: 'Ongoing Project', count: 1 }], procurements_by_status: [] };
  const { read } = homeNeedsHookFixture(homeNeedsSnapshot({ dashboard }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useCompanyFigures(
    { key: 'month', label: 'October', from: '2026-10', to: '2026-10' },
    { figures: false, trend: false, sales: false }, read,
  ), { wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  expect(result.current.dashboard).toEqual(dashboard);
  expect(h.executive).not.toHaveBeenCalled();
  expect(h.invoices).not.toHaveBeenCalled();
  expect(h.suppliers).not.toHaveBeenCalled();
  expect(h.workOrders).not.toHaveBeenCalled();
});

it('starts secondary figure reads after the first dashboard content, and still loads them', async () => {
  h.executive.mockResolvedValue({ active_projects: 1, projects_by_status: [{ status: 'Ongoing Project', count: 1 }], procurements_by_status: [] });
  h.invoices.mockResolvedValue([]);
  h.suppliers.mockResolvedValue([]);
  h.workOrders.mockResolvedValue({ totals: [], incompleteCount: 0 });
  h.payments.mockReset().mockResolvedValue([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Probe = () => { const figures = useCompanyFigures({ key: 'month', label: 'October', from: '2026-10', to: '2026-10' }, { figures: true, trend: false, sales: false }); return <output data-testid="supplier-state">{figures.figureStatus('supplier-payables').pending ? 'loading' : 'settled'}</output>; };
  const tree = (ready: boolean) => <AfterFirstDataContext.Provider value={ready}><QueryClientProvider client={client}><Probe /></QueryClientProvider></AfterFirstDataContext.Provider>;
  const { rerender } = render(tree(false));
  await waitFor(() => expect(h.executive).toHaveBeenCalledTimes(1));
  expect(h.invoices).not.toHaveBeenCalled();
  expect(h.suppliers).not.toHaveBeenCalled();
  expect(h.workOrders).not.toHaveBeenCalled();
  expect(h.payments).not.toHaveBeenCalled();
  expect(screen.getByTestId('supplier-state')).toHaveTextContent('loading');
  rerender(tree(true));
  await waitFor(() => {
    expect(h.invoices).toHaveBeenCalledTimes(1);
    expect(h.suppliers).toHaveBeenCalledTimes(1);
    expect(h.workOrders).toHaveBeenCalledTimes(1);
    expect(h.payments).toHaveBeenCalledTimes(1);
  });
});

it('waits for this dashboard read even when the shell gate was opened by an earlier route', async () => {
  h.executive.mockReset().mockImplementation(() => new Promise(() => {}));
  h.invoices.mockReset().mockResolvedValue([]);
  h.suppliers.mockReset().mockResolvedValue([]);
  h.workOrders.mockReset().mockResolvedValue({ totals: [], incompleteCount: 0 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  renderHook(() => useCompanyFigures({ key: 'month', label: 'October', from: '2026-10', to: '2026-10' }, { figures: false, trend: false, sales: false }), {
    wrapper: ({ children }: { children: React.ReactNode }) => <AfterFirstDataContext.Provider value={true}><QueryClientProvider client={client}>{children}</QueryClientProvider></AfterFirstDataContext.Provider>,
  });
  await waitFor(() => expect(h.executive).toHaveBeenCalledTimes(1));
  expect(h.invoices).not.toHaveBeenCalled();
  expect(h.suppliers).not.toHaveBeenCalled();
  expect(h.workOrders).not.toHaveBeenCalled();
});

it('still loads the independent figures if the dashboard read fails', async () => {
  h.executive.mockReset().mockRejectedValue(new Error('dashboard unavailable'));
  h.invoices.mockReset().mockResolvedValue([]);
  h.suppliers.mockReset().mockResolvedValue([]);
  h.workOrders.mockReset().mockResolvedValue({ totals: [], incompleteCount: 0 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  renderHook(() => useCompanyFigures({ key: 'month', label: 'October', from: '2026-10', to: '2026-10' }, { figures: false, trend: false, sales: false }), {
    wrapper: ({ children }: { children: React.ReactNode }) => <AfterFirstDataContext.Provider value={true}><QueryClientProvider client={client}>{children}</QueryClientProvider></AfterFirstDataContext.Provider>,
  });
  await waitFor(() => {
    expect(h.invoices).toHaveBeenCalledTimes(1);
    expect(h.suppliers).toHaveBeenCalledTimes(1);
    expect(h.workOrders).toHaveBeenCalledTimes(1);
  });
});
