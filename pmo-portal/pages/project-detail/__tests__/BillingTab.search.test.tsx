import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  role: 'Finance' as string,
  erpConnected: true,
  revenueMode: 'erp' as 'native' | 'erp',
  routeReady: true,
  billing: { data: null as unknown, isPending: false, isError: false, refetch: vi.fn() },
  boq: [] as unknown[],
  claims: [] as unknown[],
  workOrders: [] as unknown[],
  docs: [] as unknown[],
  readIds: { claims: [] as string[], allocations: [] as string[], documents: [] as string[] },
  mutations: {} as Record<string, { mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }>,
}));

vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'finance-1', org_id: 'org-synthetic' } }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  return {
    usePermission: () => (action: never, entity: never, ctx: Record<string, unknown> = {}) =>
      can(action, entity, { realRole: h.role, ...ctx } as never),
  };
});
vi.mock('@/src/hooks/useErpItemOptions', () => ({ useErpItemOptions: () => ({ connected: h.erpConnected, loadOptions: vi.fn() }) }));
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => h.revenueMode }));
vi.mock('@/src/hooks/useOwnershipCacheSync', () => ({ useRevenueRouteReady: () => h.routeReady }));
vi.mock('@/src/hooks/useProgressBilling', () => ({
  useProjectBilling: () => h.billing,
  useBoqItems: () => ({ data: h.boq, isPending: false, isError: false, refetch: vi.fn() }),
  useProjectClaims: (id: string) => { h.readIds.claims.push(id); return { data: h.claims, isPending: false, isError: false, refetch: vi.fn() }; },
  useProgressBillingMutations: () => h.mutations,
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: h.workOrders, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({
  useWorkOrderLines: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectWorkOrderLines: (id: string) => { h.readIds.allocations.push(id); return { data: [], isPending: false, isError: false, refetch: vi.fn() }; },
}));
vi.mock('@/src/hooks/useDocuments', () => ({ useDocuments: (id: string) => { h.readIds.documents.push(id); return { data: h.docs, isPending: false, isError: false }; } }));
vi.mock('../TimeAndMaterials', () => ({ default: () => null }));
vi.mock('@/src/hooks/useTimeAndMaterials', () => ({ useInvoiceTmClaimNative: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('@/src/hooks/useClaimOverCap', () => ({ useClaimOverCap: () => ({ data: 'warn' }) }));

vi.mock('../tabs/BillingReconciliation', () => ({ BillingReconciliation: () => null }));
import BillingTab from '../tabs/BillingTab';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';

beforeEach(() => {
  h.role = 'Finance';
  h.erpConnected = true;
  h.revenueMode = 'erp';
  h.routeReady = true;
  h.billing = { data: null, isPending: false, isError: false, refetch: vi.fn() };
  h.boq = [];
  h.claims = [];
  h.workOrders = [];
  h.docs = [];
  h.readIds = { claims: [], allocations: [], documents: [] };
  h.mutations = Object.fromEntries(
    ['createBoq', 'updateBoq', 'deleteBoq', 'recordAssessment', 'createClaim', 'attachEvidence', 'withdrawClaim', 'raiseInvoice', 'raiseNativeInvoice']
      .map((name) => [name, { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false }]),
  );
});

const renderTab = (role: string = 'Finance', clientId: string | null = 'client-synthetic', mode: 'full' | 'contract-tools' = 'full', search = '') => {
  h.role = role;
  return render(
    <MemoryRouter initialEntries={[`/projects/project-synthetic/billing${search}`]}>
      <QueryClientTestProvider><ToastProvider>
        <BillingTab projectId="project-synthetic" currency="IDR" clientId={clientId} projectManagerId="pm-synthetic" mode={mode} />
        <RouteProbe />
      </ToastProvider></QueryClientTestProvider>
    </MemoryRouter>,
  );
};

const RouteProbe: React.FC = () => {
  const location = useLocation();
  return <output data-testid="route">{`${location.pathname}${location.search}`}</output>;
};


/** #3851 picture 8: the bill of quantities (card and "Edit contract lines" drawer) is searchable once it is longer than one page. Synthetic data only. */
const lineItem = (n: number) => ({
  id: `b${n}`, org_id: 'org-synthetic', project_id: 'project-synthetic', earning_basis: 'unit_rate', line_no: null, import_key: null,
  item_code: `A.${n}`, description: n === 237 ? 'Rare zebra paint' : `Common work ${n}`, unit: 'm2', quantity: 10, rate: 100,
  created_at: '', catalogue_item_id: null, catalogue_variant_id: null, catalogue_priced_as_of: null, discipline_id: null,
});
const contract = (count: number) => { h.boq = Array.from({ length: count }, (_, i) => lineItem(i + 1)); };
const field = () => screen.queryByRole('searchbox', { name: 'Search by item code or description' });
const openDrawer = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'Edit contract lines' }));
  return screen.getByRole('dialog', { name: 'Bill of quantities' });
};

describe('Bill of quantities search (#3851, picture 8)', () => {
  it('drawer: no search for 50 lines, a search for 51, beside Import and Add', async () => {
    const user = userEvent.setup();
    contract(50);
    const first = renderTab('Finance', 'client-synthetic', 'contract-tools');
    expect(field()).not.toBeInTheDocument();
    const drawer50 = await openDrawer(user);
    expect(within(drawer50).queryByRole('searchbox')).not.toBeInTheDocument();
    first.unmount();
    contract(51);
    renderTab('Finance', 'client-synthetic', 'contract-tools');
    const drawer = await openDrawer(user);
    expect(within(drawer).getByRole('searchbox', { name: 'Search by item code or description' })).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Add line' })).toBeInTheDocument();
  });

  it('drawer: finds a line from page 5 by its words and by its code, with the count', async () => {
    const user = userEvent.setup();
    contract(300);
    renderTab('Finance', 'client-synthetic', 'contract-tools');
    const drawer = await openDrawer(user);
    expect(within(drawer).queryByText('Rare zebra paint')).not.toBeInTheDocument();
    await user.type(within(drawer).getByRole('searchbox'), 'zebra');
    expect(await within(drawer).findByText('zebra', { selector: 'mark' })).toBeInTheDocument();
    expect(within(drawer).getByRole('status')).toHaveTextContent('1 line matches of 300');
    expect(within(drawer).getAllByRole('row')).toHaveLength(2);

    await user.clear(within(drawer).getByRole('searchbox'));
    await user.type(within(drawer).getByRole('searchbox'), 'A.299');
    expect(await within(drawer).findByText('A.299', { selector: 'mark' })).toBeInTheDocument();
    expect(within(drawer).getAllByRole('row')).toHaveLength(2);
  });

  it('drawer: a matched row keeps its menu (Edit opens the form), and no match keeps the field', async () => {
    const user = userEvent.setup();
    contract(300);
    renderTab('Finance', 'client-synthetic', 'contract-tools');
    const drawer = await openDrawer(user);
    await user.type(within(drawer).getByRole('searchbox'), 'qqq');
    expect(await within(drawer).findByText('No line for “qqq”')).toBeInTheDocument();
    expect(within(drawer).getByRole('searchbox')).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Clear search' }));
    await user.type(within(drawer).getByRole('searchbox'), 'zebra');
    await within(drawer).findByText('zebra', { selector: 'mark' });
    const matched = within(drawer).getAllByRole('row')[1];
    await user.click(within(matched).getByRole('button', { name: /actions/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    expect(await screen.findByDisplayValue('Rare zebra paint')).toBeInTheDocument();
  });

  it('card: the search sits in the card head with the actions, and finds a line of 300', async () => {
    const user = userEvent.setup();
    contract(300);
    renderTab('Finance', 'client-synthetic', 'full');
    const card = screen.getByRole('heading', { name: 'Bill of quantities' }).closest('[data-slot="card"]') as HTMLElement;
    await user.type(within(card).getByRole('searchbox', { name: 'Search by item code or description' }), 'zebra');
    expect(await within(card).findByText('zebra', { selector: 'mark' })).toBeInTheDocument();
    expect(within(card).getByRole('status')).toHaveTextContent('1 line matches of 300');
    expect(within(card).getByRole('button', { name: 'Add line' })).toBeInTheDocument();
  });

  it('opens the detail of a line the search hides, from the address', async () => {
    const user = userEvent.setup();
    contract(300);
    renderTab('Finance', 'client-synthetic', 'full', '?open=b237&openType=billingBoq');
    expect(await screen.findByRole('dialog', { name: /Rare zebra paint/ })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.type(field()!, 'A.5');
    await screen.findByText(/lines? match(es)? of 300/);
    expect(screen.queryByText('Rare zebra paint')).not.toBeInTheDocument();
  });
});
