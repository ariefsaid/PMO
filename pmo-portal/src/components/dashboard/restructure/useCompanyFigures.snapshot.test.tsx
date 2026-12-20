import React from 'react';
import { expect, it, vi } from 'vitest';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';
import { homeNeedsSnapshot, homeNeedsHookFixture } from '@/src/test/homeNeedsSnapshot';
import { useCompanyFigures } from './useCompanyFigures';
import { useDashboard } from '@/src/hooks/useDashboard';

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

it('AC-S21-011 the company figures reuse the snapshot for three reads and read the dashboard once themselves', async () => {
  // E02-REQ-09: the snapshot no longer carries the executive dashboard.
  const dashboard = { active_projects: 1, projects_by_status: [{ status: 'Ongoing Project', count: 1 }], procurements_by_status: [] };
  h.executive.mockReset().mockResolvedValue(dashboard);
  h.invoices.mockReset(); h.suppliers.mockReset(); h.workOrders.mockReset();
  const { read } = homeNeedsHookFixture(homeNeedsSnapshot());
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useCompanyFigures(
    { key: 'month', label: 'October', from: '2026-10', to: '2026-10' },
    { figures: false, trend: false, sales: false }, read,
  ), { wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(result.current.dashboard).toEqual(dashboard));
  expect(h.executive).toHaveBeenCalledTimes(1);
  expect(h.invoices).not.toHaveBeenCalled();
  expect(h.suppliers).not.toHaveBeenCalled();
  expect(h.workOrders).not.toHaveBeenCalled();
});

it('uses the first dashboard read and the snapshot invoice facts without making duplicate reads', async () => {
  const dashboard = { active_projects: 1, projects_by_status: [{ status: 'Ongoing Project', count: 1 }], procurements_by_status: [] };
  h.executive.mockReset().mockResolvedValue(dashboard);
  h.invoices.mockReset(); h.suppliers.mockReset(); h.workOrders.mockReset();
  const invoice = { id: 'i1', status: 'Unpaid', currency: 'USD', invoice_date: '2026-01-01', erp_due_date: '2026-10-01', received_date: null, erp_outstanding_amount: 100, erp_payment_terms_days: 30, retention_held: 0 };
  const { read } = homeNeedsHookFixture(homeNeedsSnapshot({ salesInvoices: [invoice] }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => {
    const first = useDashboard();
    return useCompanyFigures({ key: 'month', label: 'October', from: '2026-10', to: '2026-10' }, { figures: false, trend: false, sales: false }, read, first);
  }, { wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(result.current.dashboard).toEqual(dashboard));
  expect(result.current.receivables).toMatchObject({ count: 1, overdueCount: 1, overdue: [{ currency: 'USD', amount: 100 }] });
  expect(h.executive).toHaveBeenCalledTimes(1);
  expect(h.invoices).not.toHaveBeenCalled();
  expect(h.suppliers).not.toHaveBeenCalled();
  expect(h.workOrders).not.toHaveBeenCalled();
});

it('keeps supplier figures loading while their deferred snapshot has not started', () => {
  const fixture = homeNeedsHookFixture(homeNeedsSnapshot(), ['supplierTotals']);
  const read = ((key: string) => {
    const source = fixture.read(key);
    return key === 'supplierTotals' ? { ...source, fetchStatus: 'idle' } : source;
  }) as typeof fixture.read;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useCompanyFigures(
    { key: 'month', label: 'October', from: '2026-10', to: '2026-10' },
    { figures: false, trend: false, sales: false }, read,
  ), { wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  expect(result.current.figureStatus('supplier-payables').pending).toBe(true);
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

 it('uses aggregate invoice figures beyond the row cap', async () => {
  h.executive.mockResolvedValue({ active_projects: 1, projects_by_status: [{ status: 'Ongoing Project', count: 1 }], procurements_by_status: [] });
  const aggregate = { rows: [], overdue: { count: 2001, knownTotals: [{ currency: 'USD', amount: 2001 }], unknownBalances: 0, oldestDays: 30 }, receivables: { count: 2001, overdueCount: 2001, overdue: [{ currency: 'USD', amount: 2001 }], notDue: [], unknownBalances: 0, oldestDays: 30 }, owed: { totals: [{ currency: 'USD', amount: 2001 }], unknown: 0 } };
  const { read } = homeNeedsHookFixture(homeNeedsSnapshot({ salesInvoices: aggregate }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useCompanyFigures({ key: 'month', label: 'October', from: '2026-10', to: '2026-10' }, { figures: false, trend: false, sales: false }, read), { wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(result.current.receivables?.count).toBe(2001));
  expect(result.current.receivables?.overdueCount).toBe(2001);
});
