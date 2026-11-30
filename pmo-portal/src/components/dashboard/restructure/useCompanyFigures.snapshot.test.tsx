import React from 'react';
import { expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { homeNeedsSnapshot, homeNeedsHookFixture } from '@/src/test/homeNeedsSnapshot';
import { useCompanyFigures } from './useCompanyFigures';

const h = vi.hoisted(() => ({ executive: vi.fn(), invoices: vi.fn(), suppliers: vi.fn(), workOrders: vi.fn() }));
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
  revenue: { listOverdueInvoiceFacts: h.invoices, listPaidPaymentFacts: vi.fn(), hasAnySalesInvoice: vi.fn(), hasAnyIncomingPayment: vi.fn() },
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
