import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import i18next from 'i18next';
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


/** #3887: the "Bill of quantities" panel shows five figures without a sideways scroll. Synthetic data only. */
const line = (n: number) => ({
  id: `b${n}`, org_id: 'org-synthetic', project_id: 'project-synthetic', earning_basis: 'unit_rate', line_no: null, import_key: null,
  item_code: `LS-${n}`, description: `Culvert ${n}`, unit: 'm3', quantity: 175, rate: 1250,
  created_at: '', catalogue_item_id: null, catalogue_variant_id: null, catalogue_priced_as_of: null, discipline_id: null,
});
const facts = () => ({
  currency: 'IDR', contractNet: 1, workBilled: 0, dpBilled: 0, dpRecovered: 0, notSubmitted: 0, assessment: null,
  claimedByBoqItem: {}, assessedByBoqItem: { b1: 3 }, earnedValue: 0,
  contractLines: [{ boqItemId: 'b1', earningBasis: 'unit_rate', lineNo: null, orderedQuantity: 40, acceptedQuantity: 0, closedFinal: 0, earnedQuantity: 0, contractBalance: 135, allocations: [] }],
});
const open = async (user: ReturnType<typeof userEvent.setup>, role = 'Finance') => {
  i18next.addResourceBundle('en', 'stock', { allowance: { action: 'Material allowance' } }, true, true);
  h.boq = [line(1)];
  h.billing = { data: facts(), isPending: false, isError: false, refetch: vi.fn() };
  renderTab(role, 'client-synthetic', 'contract-tools');
  await user.click(screen.getByRole('button', { name: 'Edit contract lines' }));
  return screen.getByRole('dialog', { name: 'Bill of quantities' });
};
const headers = (panel: HTMLElement) => within(panel).getAllByRole('columnheader').map((c) => c.textContent?.replace(/\s+/g, ' ').trim());

describe('Bill of quantities panel columns (#3887)', () => {
  beforeEach(() => { window.localStorage.clear(); });
  it('shows Item, Contract, Rate, Ordered and Not yet ordered, and no inline Edit, Allowance or Delete', async () => {
    const user = userEvent.setup();
    const panel = await open(user);
    const names = headers(panel);
    expect(names.slice(0, 5)).toEqual(['Item', 'Contract', 'Rate (IDR)', 'Ordered', 'Not yet ordered']);
    for (const hidden of ['Accepted (BAST)', 'Assessed', 'Earned', 'Claimed', 'Left to claim']) {
      expect(names).not.toContain(hidden);
    }
    const row = within(panel).getAllByRole('row')[1];
    for (const label of ['Edit', 'Material allowance', 'Delete']) expect(within(row).queryByRole('button', { name: label })).toBeNull();
    expect(within(row).getByText(/^1[.,]?250$/)).toBeInTheDocument();
    expect(row.textContent).not.toContain('Rp');
  });

  it('offers the hidden columns in the column chooser', async () => {
    const user = userEvent.setup();
    const panel = await open(user);
    await user.click(within(panel).getByRole('button', { name: /columns/i }));
    for (const name of ['Accepted (BAST)', 'Assessed', 'Earned', 'Claimed', 'Left to claim']) {
      expect(await screen.findByRole('menuitemcheckbox', { name })).not.toBeChecked();
    }
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Assessed' }));
    expect(headers(panel)).toContain('Assessed');
  });

  it('puts Edit, Material allowance and Delete in the row menu, each with its own permission', async () => {
    const user = userEvent.setup();
    const panel = await open(user);
    await user.click(within(panel).getAllByRole('row')[1].querySelector('button[aria-haspopup]') as HTMLElement);
    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Material allowance' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
  });

  it('keeps the allowance out of the row menu for a Project Manager of another project, who still edits lines', async () => {
    const user = userEvent.setup();
    const panel = await open(user, 'Project Manager');
    await user.click(within(panel).getAllByRole('row')[1].querySelector('button[aria-haspopup]') as HTMLElement);
    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Material allowance' })).toBeNull();
  });

  it('shows no rate and no row menu to a role that may only read lines', async () => {
    const user = userEvent.setup();
    const panel = await open(user, 'Engineer');
    expect(headers(panel)).toEqual(expect.arrayContaining(['Item', 'Contract', 'Ordered', 'Not yet ordered']));
    expect(within(panel).queryByText('Rate (IDR)')).toBeNull();
    expect(within(panel).getAllByRole('row')[1].querySelector('button[aria-haspopup]')).toBeNull();
  });

  it('the full-width Billing page table keeps every column and its inline actions', () => {
    h.boq = [line(1)];
    h.billing = { data: facts(), isPending: false, isError: false, refetch: vi.fn() };
    renderTab('Finance', 'client-synthetic', 'full');
    const card = screen.getByRole('heading', { name: 'Bill of quantities' }).closest('[data-slot="card"]') as HTMLElement;
    const names = headers(card);
    for (const shown of ['Accepted (BAST)', 'Assessed', 'Earned', 'Claimed', 'Left to claim']) expect(names).toContain(shown);
    expect(within(card).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });

  it('stays a table in the 840 px panel and turns into cards when the panel is narrower than the five columns (#3887)', async () => {
    const user = userEvent.setup();
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    rect.mockReturnValue({ width: 800, height: 400, top: 0, left: 0, right: 800, bottom: 400, x: 0, y: 0, toJSON: () => ({}) });
    const panel = await open(user);
    expect(within(panel).getAllByRole('columnheader').length).toBeGreaterThan(4);
    cleanup();
    rect.mockReturnValue({ width: 600, height: 400, top: 0, left: 0, right: 600, bottom: 400, x: 0, y: 0, toJSON: () => ({}) });
    const narrow = await open(user);
    expect(within(narrow).queryAllByRole('columnheader')).toHaveLength(0);
    expect(within(narrow).getByText('LS-1')).toBeInTheDocument();
    expect(within(narrow).getByText('Ordered')).toBeInTheDocument();
    expect(within(narrow).getByText('Not yet ordered')).toBeInTheDocument();
    expect(within(narrow).queryByText('Accepted (BAST)')).toBeNull();
    rect.mockRestore();
  });

  it('on a phone the panel shows cards with the same four figures and a menu', async () => {
    const user = userEvent.setup();
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn() })) as unknown as typeof window.matchMedia;
    try {
      const panel = await open(user);
      expect(within(panel).queryAllByRole('columnheader')).toHaveLength(0);
      for (const label of ['Contract', 'Rate (IDR)', 'Ordered', 'Not yet ordered']) expect(within(panel).getByText(label)).toBeInTheDocument();
      expect(within(panel).queryByText('Assessed')).toBeNull();
      expect(within(panel).getByText('Culvert 1')).toBeInTheDocument();
      expect(panel.querySelector('button[aria-haspopup]')).not.toBeNull();
    } finally { window.matchMedia = original; }
  });

  it.each([
    ['a quantity', 'unit_rate', { b1: 3 }, '3'], ['a share of a lump sum', 'lump_sum', { b1: 0.25 }, '25%'], ['no assessment', 'unit_rate', {}, '—'],
  ] as const)('the line details show the assessed figure: %s', async (_, earning_basis, assessedByBoqItem, shown) => {
    h.boq = [{ ...line(1), earning_basis, quantity: earning_basis === 'lump_sum' ? 1 : 175 }];
    h.billing = { data: { ...facts(), assessedByBoqItem }, isPending: false, isError: false, refetch: vi.fn() };
    renderTab('Finance', 'client-synthetic', 'full', '?open=b1&openType=billingBoq');
    const details = await screen.findByRole('dialog', { name: /Culvert 1/ });
    expect(within(details).getByText('Assessed').parentElement).toHaveTextContent(shown);
  });
});
