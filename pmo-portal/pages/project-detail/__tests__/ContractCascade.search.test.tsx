import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const h = vi.hoisted(() => ({
  boq: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  billing: { data: { contractLines: [], contractNet: 500_000, dpBilled: 0, dpRecovered: 0 } as unknown, isPending: false, isError: false, refetch: vi.fn() },
  orders: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  orderBilling: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  invoices: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  childLines: vi.fn(() => ({ data: [], isPending: false, isError: false })),
  canViewMoney: true,
  orgDay: '2026-06-01' as string | null,
  drawdown: { data: { committed: 200_000, draft: 50_000, ceiling: 500_000, currency: 'IDR', basis: 'net' }, isPending: false, isError: false, refetch: vi.fn() },
  finances: null as unknown,
}));
// #2204: the server projection's per-currency bucket for the default orphan invoice (12,345.60 of which 2,345.60 owed).
const orphanBucket = { currency: 'IDR', invoice_count: 1, invoiced: '12345.60', settled: '10000.00', outstanding: '2345.60',
  missing_amount: 0, missing_outstanding: 0, tax_basis: 'inclusive', work_revenue: '12345.60', missing_work: 0 };
const bucketOf = (over: Record<string, unknown>) => ({ ...orphanBucket, ...over });

vi.mock('@/src/hooks/useProgressBilling', () => ({
  useBoqItems: () => h.boq,
  useProjectBilling: () => h.billing,
  useProjectClaims: () => ({ data: [] }),
  useProgressBillingMutations: () => ({}),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => h.orders, useProjectDrawdown: () => h.drawdown, useWorkOrderMutations: () => ({}) }));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({ useWorkOrderBilling: () => h.orderBilling, useWorkOrderAcceptanceAge: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useRevenue', () => ({ useSalesInvoices: () => h.invoices }));
vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({ data: h.finances, isPending: false, isError: false }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canViewMoney }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: null }) }));
vi.mock('@/src/hooks/useDocuments', () => ({ useDocuments: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({ useProjectWorkOrderLines: h.childLines, useWorkOrderAcceptances: () => ({ data: [] }), useWorkOrderAcceptanceMutations: () => ({}) }));
vi.mock('@/src/hooks/useErpItemOptions', () => ({ useErpItemOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => 'native' }));
vi.mock('@/src/hooks/useOwnershipCacheSync', () => ({ useRevenueRouteReady: () => true, useOwnershipCacheSynced: () => true }));
// #1457: the overdue figure is bounded by the org's business day; the cascade's overdue rule reads it.
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: h.orgDay, isPending: false, isError: false, retry: vi.fn() }),
}));

import { ContractCascade } from '../ContractCascade';
vi.mock('../tabs/BillingReconciliation', () => ({ BillingReconciliation: () => null }));
// C11: WorkOrderListsProvider loads the organisation's lists for real now; this cascade test reads them quiet.
vi.mock('@/src/lib/repositories/workOrderLists', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories/workOrderLists')>();
  return { ...actual, workOrderListRepository: { ...actual.workOrderListRepository, list: async () => [] } };
});
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';

const project = {
  id: 'p1', code: 'PRJ-1', name: 'Busy project', currency: 'IDR', contract_value: 500_000,
  tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 11, tax_base_numerator: 1, tax_base_denominator: 1,
  client: null, end_client: null, pm: null, project_manager_id: 'pm-synthetic',
} as unknown as ProjectWithRefs;

const RouteSearch = () => {
  const location = useLocation();
  return <output data-testid="cascade-route-search" aria-hidden="true">{location.search}</output>;
};
const renderCascade = (initialEntry = '/', children?: React.ReactNode, record = project) => render(<MemoryRouter initialEntries={[initialEntry]}><FinanceI18nTestProvider><ContractCascade project={record}>{children}</ContractCascade><RouteSearch /></FinanceI18nTestProvider></MemoryRouter>);


/** #3851 picture 8: the not-yet-ordered table is searchable once it is longer than one page. Synthetic data only. */
const lineItem = (n: number) => ({
  id: `b${n}`, item_code: `A.${n}`, description: n === 237 ? 'Rare zebra paint' : `Common work ${n}`, unit: 'm2', quantity: 10, rate: 100,
});
const contract = (count: number) => {
  h.boq = { data: Array.from({ length: count }, (_, i) => lineItem(i + 1)), isPending: false, isError: false, refetch: vi.fn() };
  h.billing = {
    data: { contractNet: count * 1_000, dpBilled: 0, dpRecovered: 0, contractLines: Array.from({ length: count }, (_, i) => ({ boqItemId: `b${i + 1}`, contractBalance: 10, allocations: [] })) },
    isPending: false, isError: false, refetch: vi.fn(),
  };
};
const field = () => screen.queryByRole('searchbox', { name: 'Search by item code or description' });
const table = () => screen.getByRole('region', { name: 'Contract lines' });
const rowsOf = () => within(table()).queryAllByRole('row').length - 1;

describe('Contract lines table search (#3851, picture 8)', () => {
  beforeEach(() => {
    h.orders = { data: [], isPending: false, isError: false, refetch: vi.fn() };
    h.orderBilling = { data: [], isPending: false, isError: false, refetch: vi.fn() };
    h.invoices = { data: [], isPending: false, isError: false, refetch: vi.fn() };
    h.canViewMoney = true;
    h.orgDay = '2026-06-01';
    h.finances = null;
  });

  it('shows no search for 50 lines and a search for 51', () => {
    contract(50);
    const { unmount } = renderCascade();
    expect(field()).not.toBeInTheDocument();
    unmount();
    contract(51);
    renderCascade();
    expect(field()).toBeInTheDocument();
  });

  it('finds a line from page 6 of 300 by words and by code, and shows how many match', async () => {
    contract(300);
    const user = userEvent.setup();
    renderCascade();
    expect(screen.queryByText('Rare zebra paint')).not.toBeInTheDocument();
    await user.type(field()!, 'zebra');
    expect(await within(table()).findByText('zebra', { selector: 'mark' })).toBeInTheDocument();
    expect(within(table()).getByRole('status')).toHaveTextContent('1 line matches of 300');
    expect(rowsOf()).toBe(1);

    await user.clear(field()!);
    await user.type(field()!, 'A.299');
    expect(await within(table()).findByText('A.299', { selector: 'mark' })).toBeInTheDocument();
    expect(rowsOf()).toBe(1);
  });

  it('keeps the field after no match, and the row menu and the line detail still work on a match', async () => {
    contract(300);
    const user = userEvent.setup();
    renderCascade();
    await user.type(field()!, 'qqq');
    expect(await within(table()).findByText('No line for “qqq”')).toBeInTheDocument();
    expect(field()).toBeInTheDocument();
    await user.clear(field()!);
    await user.type(field()!, 'zebra');
    await within(table()).findByText('zebra', { selector: 'mark' });
    await user.click(within(table()).getByRole('button', { name: /row actions|more actions|actions/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'View quantity history' }));
    expect(screen.getByTestId('cascade-route-search')).toHaveTextContent('open=b237&openType=contractBoq');
    expect(await screen.findByRole('dialog', { name: /Rare zebra paint/ })).toBeInTheDocument();
  });

  it('opens the detail of a line the search hides, from the address', async () => {
    contract(300);
    const user = userEvent.setup();
    renderCascade('/?open=b237&openType=contractBoq');
    expect(await screen.findByRole('dialog', { name: /Rare zebra paint/ })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.type(field()!, 'A.5');
    await within(table()).findByText(/matches? of 300|match of 300/);
    expect(screen.queryByText('Rare zebra paint')).not.toBeInTheDocument();
  });
});
