import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useSearchParams } from 'react-router';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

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
import { summarizeInvoiceSettlement } from '@/src/lib/invoiceSettlement';
vi.mock('../tabs/BillingReconciliation', () => ({ BillingReconciliation: () => null }));
import WorkOrdersTab from '../tabs/WorkOrdersTab';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
// C11: WorkOrderListsProvider loads the organisation's lists for real now; this cascade test reads them quiet.
vi.mock('@/src/lib/repositories/workOrderLists', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories/workOrderLists')>();
  return { ...actual, workOrderListRepository: { ...actual.workOrderListRepository, list: async () => [] } };
});
import { ToastProvider } from '@/src/components/blocks/Toast';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n } from '@/test/financeI18nTestInstance';

const project = {
  id: 'p1', code: 'PRJ-1', name: 'Busy project', currency: 'IDR', contract_value: 500_000,
  tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 11, tax_base_numerator: 1, tax_base_denominator: 1,
  client: null, end_client: null, pm: null, project_manager_id: 'pm-synthetic',
} as unknown as ProjectWithRefs;

const RouteSearch = () => {
  const location = useLocation();
  return <output data-testid="cascade-route-search" aria-hidden="true">{location.search}</output>;
};
const StatefulContractTools: React.FC = () => {
  const [reference, setReference] = React.useState('');
  return <label>Contract reference<input aria-label="Contract reference" value={reference} onChange={(event) => setReference(event.target.value)} /></label>;
};
const renderCascade = (initialEntry = '/', children?: React.ReactNode, record = project) => render(<MemoryRouter initialEntries={[initialEntry]}><FinanceI18nTestProvider><ContractCascade project={record}>{children}</ContractCascade><RouteSearch /></FinanceI18nTestProvider></MemoryRouter>);

describe('ContractCascade orderless invoices (AC-1402)', () => {
  beforeEach(() => {
    h.boq = { data: [], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractLines: [], contractNet: 500_000, dpBilled: 0, dpRecovered: 0 }, isPending: false, isError: false, refetch: vi.fn() };
    h.orders = { data: [], isPending: false, isError: false, refetch: vi.fn() };
    h.orderBilling = { data: [], isPending: false, isError: false, refetch: vi.fn() };
    h.invoices = { data: [{ currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 0, id: 'si-orphan', work_order_id: null, status: 'Unpaid', amount: 12_345.6,
      erp_outstanding_amount: 2_345.6, si_number: 'INV-ORPHAN' }], isPending: false, isError: false, refetch: vi.fn() };
    h.canViewMoney = true;
    h.orgDay = '2026-06-01';
    h.finances = { contract_invoiced: '12345.60', remaining_to_invoice: '487654.40', invoices: [orphanBucket] };
    h.drawdown = { data: { committed: 200_000, draft: 50_000, ceiling: 500_000, currency: 'IDR', basis: 'net' }, isPending: false, isError: false, refetch: vi.fn() };
  });

  it('places the contract summary and its tools in the shared record section', () => {
    render(<MemoryRouter><FinanceI18nTestProvider><ContractCascade project={project} contractTools={<span>Contract tools</span>} /></FinanceI18nTestProvider></MemoryRouter>);
    const section = screen.getByRole('region', { name: 'Contract' });
    expect(section).toHaveAttribute('data-slot', 'card');
    expect(within(section).getByText('Contract tools')).toBeInTheDocument();
  });

  it.each([
    ['below the approved value: the approved value', 100, '500,000', 'IDR 500K'],
    ['above the approved value: the item total', 6_000, '600,000', 'IDR 600K'],
  ])('states the contract value with items %s', (_case, rate, expected, short) => {
    h.boq = { ...h.boq, data: [{ id: 'boq-1', quantity: 100, rate }] };
    renderCascade();
    const list = screen.getByRole('list', { name: 'Contract' });
    // The card draws the short amount; the exact one is its accessible name (#3849).
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent(short);
    expect(within(list).getAllByRole('listitem')[0]).toHaveAccessibleName(new RegExp(`Contract value IDR\\s${expected}`));
  });

  it('mounts the lower sections with the contract summary, not after the page settles (#3757)', () => {
    const page = () => <MemoryRouter><FinanceI18nTestProvider>
      <AfterFirstDataContext.Provider value={false}>
        <ContractCascade project={project} contractTools={<span>Contract tools</span>} timeAndMaterials={<span>Time and materials</span>}>
          <span>Work order details</span>
        </ContractCascade>
      </AfterFirstDataContext.Provider>
    </FinanceI18nTestProvider></MemoryRouter>;
    const loaded = h.billing;
    h.billing = { ...loaded, data: undefined, isPending: true };
    const { rerender } = render(page());
    expect(screen.getByText('Contract tools')).toBeInTheDocument();
    expect(screen.queryByTestId('project-drawdown')).not.toBeInTheDocument();
    expect(screen.queryByText('Work order details')).not.toBeInTheDocument();
    expect(screen.queryByText('Time and materials')).not.toBeInTheDocument();
    h.billing = loaded;
    rerender(page());
    expect(screen.getByRole('list', { name: 'Contract' })).toBeInTheDocument();
    expect(screen.getByTestId('project-drawdown')).toBeInTheDocument();
    expect(screen.getByText('Work order details')).toBeInTheDocument();
    expect(screen.getByText('Time and materials')).toBeInTheDocument();
  });

  it('shows the contract value before it draws the contract lines table (#3512)', async () => {
    h.boq = { ...h.boq, data: [{ id: 'b1', quantity: 10, rate: 100, item_code: 'L-1', description: 'Line', unit: 'ea' }] };
    h.billing = { ...h.billing, data: { contractLines: [{ boqItemId: 'b1', contractBalance: 10, allocations: [] }], contractNet: 500_000, dpBilled: 0, dpRecovered: 0 } };
    const cascade = <MemoryRouter><FinanceI18nTestProvider><ContractCascade project={project} /></FinanceI18nTestProvider></MemoryRouter>;
    // The first draw is what the server renderer returns: it runs no effect.
    const first = renderToString(cascade);
    expect(first).toContain('Contract value');
    expect(first).not.toContain('<table');
    render(cascade);
    expect(await screen.findByRole('table', { name: 'Contract lines' })).toBeInTheDocument();
  });

  it('waits to mount time and materials until it nears the viewport', () => {
    let notify: IntersectionObserverCallback | undefined;
    class Observer {
      constructor(callback: IntersectionObserverCallback) { notify = callback; }
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords() { return []; }
    }
    vi.stubGlobal('IntersectionObserver', Observer);
    const read = vi.fn();
    const TimeAndMaterials = () => { React.useEffect(() => { read(); }, []); return <span>Time and materials</span>; };
    try {
      render(<MemoryRouter><FinanceI18nTestProvider>
        <AfterFirstDataContext.Provider value>
          <ContractCascade project={project} timeAndMaterials={<TimeAndMaterials />} />
        </AfterFirstDataContext.Provider>
      </FinanceI18nTestProvider></MemoryRouter>);
      expect(screen.getByRole('list', { name: 'Contract' })).toBeInTheDocument();
      expect(read).not.toHaveBeenCalled();
      act(() => notify?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
      expect(screen.getByText('Time and materials')).toBeInTheDocument();
      expect(read).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });

  it('opens a linked billing claim without waiting for the viewport', () => {
    class Observer { observe() {} disconnect() {} unobserve() {} takeRecords() { return []; } }
    vi.stubGlobal('IntersectionObserver', Observer);
    try {
      render(<MemoryRouter initialEntries={['/?open=record-1&openType=billingClaim']}><FinanceI18nTestProvider>
        <AfterFirstDataContext.Provider value={false}>
          <ContractCascade project={project} timeAndMaterials={<span>Time and materials</span>} />
        </AfterFirstDataContext.Provider>
      </FinanceI18nTestProvider></MemoryRouter>);
      expect(screen.getByText('Time and materials')).toBeInTheDocument();
    } finally { vi.unstubAllGlobals(); }
  });

  it('waits to mount the order details until they approach the viewport', () => {
    let notify: IntersectionObserverCallback | undefined;
    class Observer {
      constructor(callback: IntersectionObserverCallback) { notify = callback; }
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords() { return []; }
    }
    vi.stubGlobal('IntersectionObserver', Observer);
    const read = vi.fn();
    const OrderDetails = () => { React.useEffect(() => { read(); }, []); return <span>Work order details</span>; };
    try {
      render(<MemoryRouter><FinanceI18nTestProvider>
        <AfterFirstDataContext.Provider value>
          <ContractCascade project={project}><OrderDetails /></ContractCascade>
        </AfterFirstDataContext.Provider>
      </FinanceI18nTestProvider></MemoryRouter>);
      expect(read).not.toHaveBeenCalled();
      act(() => notify?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
      expect(screen.getByText('Work order details')).toBeInTheDocument();
      expect(read).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });

  it('opens a linked work order without waiting for the viewport', () => {
    class Observer { observe() {} disconnect() {} unobserve() {} takeRecords() { return []; } }
    vi.stubGlobal('IntersectionObserver', Observer);
    try {
      render(<MemoryRouter initialEntries={['/?wo=wo-1&action=delivery']}><FinanceI18nTestProvider>
        <AfterFirstDataContext.Provider value={false}>
          <ContractCascade project={project}><span>Work order details</span></ContractCascade>
        </AfterFirstDataContext.Provider>
      </FinanceI18nTestProvider></MemoryRouter>);
      expect(screen.getByText('Work order details')).toBeInTheDocument();
    } finally { vi.unstubAllGlobals(); }
  });

  it('opens a linked work order immediately while the first-content gate is closed', () => {
    render(<MemoryRouter initialEntries={['/?wo=wo-1&action=delivery']}><FinanceI18nTestProvider>
      <AfterFirstDataContext.Provider value={false}>
        <ContractCascade project={project}><span>Work order details</span></ContractCascade>
      </AfterFirstDataContext.Provider>
    </FinanceI18nTestProvider></MemoryRouter>);
    expect(screen.getByText('Work order details')).toBeInTheDocument();
  });

  it.each([
    ['workOrder', 'Work order details'],
    ['billingClaim', 'Time and materials'],
  ])('opens a linked %s record while the first-content gate is closed', (type, expected) => {
    render(<MemoryRouter initialEntries={[`/?open=record-1&openType=${type}`]}><FinanceI18nTestProvider>
      <AfterFirstDataContext.Provider value={false}>
        <ContractCascade project={project} timeAndMaterials={<span>Time and materials</span>}><span>Work order details</span></ContractCascade>
      </AfterFirstDataContext.Provider>
    </FinanceI18nTestProvider></MemoryRouter>);
    expect(screen.getByText(expected)).toBeInTheDocument();
  });

  it.each(['workOrder', 'billingClaim'])('keeps the linked %s section mounted when its link is consumed', async (type) => {
    const LinkedSection = () => {
      const [, setSearchParams] = useSearchParams();
      return <button onClick={() => setSearchParams({})}>Consume record link</button>;
    };
    render(<MemoryRouter initialEntries={[`/?open=record-1&openType=${type}`]}><FinanceI18nTestProvider>
      <AfterFirstDataContext.Provider value={false}>
        <ContractCascade project={project} timeAndMaterials={type === 'billingClaim' ? <LinkedSection /> : null}>
          {type === 'workOrder' ? <LinkedSection /> : null}
        </ContractCascade>
      </AfterFirstDataContext.Provider>
    </FinanceI18nTestProvider></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'Consume record link' }));
    expect(screen.getByRole('button', { name: 'Consume record link' })).toBeInTheDocument();
  });

  // Payments can land outside the ERP balance (project receipts), so a missing balance is unknown, never "all unpaid".
  // Changed field (#2204, FR-SET-006): dev read `paid` 0 here; the title already said paid is unknown, now it is (`settled` null).
  it('AC-1402 #2204 leaves paid/unpaid unknown when a submitted invoice has no accounting balance', () => {
    expect(summarizeInvoiceSettlement([{ status: 'Submitted', currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 0, amount: 7_700_000, erp_outstanding_amount: null }])).toEqual({
      denomination: 'single',
      currency: 'IDR',
      documentTotal: 7_700_000,
      gross: 7_700_000,
      outstanding: null,
      settled: null,
      balancesKnown: false,
    });
  });

  it('AC-SET-001 #2204 Contract Paid reads unknown, never a project-currency sum, when the projection has two currency buckets', () => {
    h.finances = { contract_invoiced: null, remaining_to_invoice: null, invoices: [orphanBucket, bucketOf({ currency: 'USD', invoiced: '100.00', settled: '100.00', outstanding: '0.00' })] };
    renderCascade();

    const summary = screen.getByRole('list', { name: 'Contract' });
    const paid = within(summary).getByRole('listitem', { name: /^Paid / });
    expect(paid).toHaveAccessibleName(/^Paid —/);
    expect(paid).not.toHaveTextContent(/IDR/);
  });

  it('AC-SET-003 #2204 foreign draft and cancelled invoice rows do not alter the counted projection', () => {
    h.invoices = { data: [
      { id: 'counted', work_order_id: null, status: 'Unpaid', currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 0, amount: 12345.6, erp_outstanding_amount: 2345.6, si_number: 'INV-COUNTED' },
      { id: 'draft', work_order_id: null, status: 'Draft', currency: 'USD', amount: 99, erp_outstanding_amount: null, si_number: 'INV-DRAFT' },
      { id: 'cancelled', work_order_id: null, status: 'Cancelled', currency: 'USD', amount: 99, erp_outstanding_amount: 0, si_number: 'INV-CANCELLED' },
      { id: 'erp-cancelled', work_order_id: null, status: 'Unpaid', currency: 'USD', amount: 99, erp_outstanding_amount: 0, erp_docstatus: 2, si_number: 'INV-ERP-CANCELLED' },
    ], isPending: false, isError: false, refetch: vi.fn() };
    h.finances = { contract_invoiced: '12345.60', remaining_to_invoice: '487654.40', invoices: [orphanBucket] };
    renderCascade();
    const summary = screen.getByRole('list', { name: 'Contract' });
    expect(within(summary).getByRole('listitem', { name: /^Paid IDR\s10,000/ })).toHaveTextContent('IDR 10K');
    expect(screen.queryByTestId('contract-mixed-currency')).not.toBeInTheDocument();
  });

  it('AC-SET-002 #2204 Contract Paid reads the projection gross settlement for mixed tax bases', () => {
    h.finances = { contract_invoiced: '2000000.00', remaining_to_invoice: '0.00', invoices: [bucketOf({
      invoice_count: 2, invoiced: '2110000.00', settled: '1110000.00', outstanding: '1110000.00', tax_basis: 'mixed' })] };
    renderCascade();

    const summary = screen.getByRole('list', { name: 'Contract' });
    // Gross 2.22M less 1.11M still owed: 1.11M settled, shown beside the 2.22M it is a part of.
    expect(within(summary).getByRole('listitem', { name: /^Paid / })).toHaveAccessibleName(/^Paid IDR\s1,110,000 \d+% of IDR\s2,220,000 invoiced, including tax$/);
  });

  it.each([
    ['exclusive', 1_000_000, 110_000, '1000000.00', 1_000_000],
    ['inclusive', 1_110_000, 110_000, '1110000.00', 1_000_000],
    ['exclusive', 1_000_000, 110_000, '2000000.00', 2_000_000],
  ])('a fully billed and paid %s contract of %i, tax %i, invoiced %s, items %i: Invoiced and Paid read the whole contract', (treatment, value, tax, invoiced, items) => {
    const gross = items * 1.11;
    h.boq = { ...h.boq, data: [{ id: 'boq-1', quantity: 1, rate: items }] };
    h.billing = { ...h.billing, data: { ...(h.billing.data as object), contractNet: 1_000_000 } };
    h.finances = { contract_invoiced: invoiced, remaining_to_invoice: '0.00', invoices: [bucketOf({
      invoiced, settled: gross.toFixed(2), outstanding: '0.00', tax_basis: treatment })] };
    renderCascade('/', undefined, { ...project, contract_value: value, tax_treatment: treatment, tax_amount: tax } as unknown as ProjectWithRefs);
    const summary = within(screen.getByRole('list', { name: 'Contract' }));
    expect(summary.getByRole('listitem', { name: /^Invoiced / })).toHaveTextContent('100%');
    expect(summary.getByRole('listitem', { name: /^Paid / })).toHaveTextContent('100%');
  });

  it('AC-SET-005 #2204 a fully paid tax-exclusive invoice names the gross invoiced its Paid is a part of', () => {
    h.finances = { contract_invoiced: '1000000.00', remaining_to_invoice: '0.00', invoices: [bucketOf({
      invoiced: '1000000.00', settled: '1110000.00', outstanding: '0.00', tax_basis: 'exclusive' })] };
    renderCascade();

    const summary = screen.getByRole('list', { name: 'Contract' });
    const paid = within(summary).getByRole('listitem', { name: /^Paid / });
    expect(paid).toHaveAccessibleName(/^Paid IDR\s1,110,000 \d+% of IDR\s1,110,000 invoiced, including tax$/);
  });

  it('AC-SET-006 #2204 never adds overdue balances in two currencies into one project-currency figure', () => {
    h.invoices = { data: [
      { currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 0, id: 'si-idr', work_order_id: null, status: 'Unpaid', amount: 500, erp_outstanding_amount: 300, erp_due_date: '2020-01-01', si_number: 'INV-IDR' },
      { currency: 'USD', tax_treatment: 'inclusive', tax_amount: 0, id: 'si-usd', work_order_id: null, status: 'Unpaid', amount: 50, erp_outstanding_amount: 20, erp_due_date: '2020-01-01', si_number: 'INV-USD' },
    ], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const section = screen.getByRole('heading', { name: 'Contract' }).closest('section')!;
    expect(within(section).getByTestId('contract-overdue')).toHaveTextContent(/^Overdue—$/);
    expect(section).not.toHaveTextContent(/IDR 320|IDR\u00a0320/);
  });

  it('AC-SET-001 #2204 names Paid alone when Invoiced is still known and the invoices span currencies', () => {
    h.finances = { contract_invoiced: '100.00', remaining_to_invoice: '900.00', invoices: [orphanBucket, bucketOf({ currency: 'USD', invoiced: '100.00', settled: '100.00', outstanding: '0.00' })] };
    renderCascade();
    expect(screen.getByTestId('contract-mixed-currency')).toHaveTextContent('Paid is left out because the invoices are not all in the project currency');
    expect(screen.getByTestId('contract-mixed-currency')).not.toHaveTextContent(/Invoiced/);
  });

  it.each([
    ['en', 'Invoiced and paid are left out because the invoices are not all in the project currency', 'Signed contract · excluding tax'],
    ['id', 'Ditagihkan dan dibayar tidak ditampilkan karena invoice tidak semuanya dalam mata uang proyek', 'Kontrak ditandatangani · tidak termasuk pajak'],
  ])('AC-SET-001 #2204 %s: states why Invoiced and Paid are dashes in a mixed-currency project, and words the billing share as before tax', async (lng, reason, share) => {
    await financeTestI18n.changeLanguage(lng);
    try {
      h.finances = { contract_invoiced: null, remaining_to_invoice: null, invoices: [orphanBucket, bucketOf({ currency: 'USD', invoiced: '100.00', settled: '100.00', outstanding: '0.00' })] };
      renderCascade();
      const summary = screen.getByRole('list', { name: lng === 'en' ? 'Contract' : 'Kontrak' });
      expect(within(summary).getAllByText('—')).toHaveLength(2);
      expect(screen.getByTestId('contract-mixed-currency')).toHaveTextContent(reason);

      cleanup();
      h.finances = { contract_invoiced: '495000.00', remaining_to_invoice: '5000.00', invoices: [bucketOf({ invoiced: '549450.00', settled: '0.00', outstanding: '549450.00', tax_basis: 'inclusive' })] };
      h.billing = { data: { contractLines: [], contractNet: 500_000, dpBilled: 0, dpRecovered: 0 }, isPending: false, isError: false, refetch: vi.fn() };
      renderCascade();
      expect(screen.queryByTestId('contract-mixed-currency')).not.toBeInTheDocument();
      expect(screen.getByText(share)).toBeInTheDocument();
    } finally {
      await financeTestI18n.changeLanguage('en');
    }
  });

  it('shows the contract → invoiced → paid line when invoices exist without contract lines', () => {
    renderCascade();

    const heading = screen.getByRole('heading', { name: 'Contract' });
    const section = heading.closest('section')!;
    expect(section).toHaveTextContent('IDR');
    // Each card figure names its currency and reads short; its exact amount is the card's accessible name (#3849, owner: every card figure).
    expect(within(section).getByText('IDR 500K')).toBeInTheDocument();
    expect(within(section).getByText('IDR 12.3K')).toBeInTheDocument();
    expect(within(section).getByText('IDR 10K')).toBeInTheDocument();
    expect(within(section).getByRole('listitem', { name: /^Invoiced IDR\s12,346/ })).toBeInTheDocument();
    expect(within(section).getByRole('listitem', { name: /^Paid IDR\s10,000/ })).toBeInTheDocument();
    expect(within(section).getByText('Invoiced')).toBeInTheDocument();
    expect(within(section).getByText('Paid')).toBeInTheDocument();
  });

  it('screen rules: leaves the project tax basis to the customer-orders heading', () => {
    renderCascade();

    const contract = screen.getByRole('region', { name: 'Contract' });
    // The currency is named on each figure ("IDR 500,000"), not on a separate line under the heading.
    expect(within(contract).getAllByText(/^IDR /).length).toBeGreaterThan(0);
    expect(within(contract).queryByText(/excl\. PPN/)).not.toBeInTheDocument();
  });

  it('keeps contract tools with the contract summary', () => {
    const props = { project, contractTools: <button>Edit contract lines</button> };
    render(<MemoryRouter><FinanceI18nTestProvider><ContractCascade {...props} /></FinanceI18nTestProvider></MemoryRouter>);
    expect(within(screen.getByRole('region', { name: 'Contract' })).getByRole('button', { name: 'Edit contract lines' })).toBeInTheDocument();
  });

  it('C1 keeps typed contract tools mounted when a cascade read fails, without showing money figures', async () => {
    const user = userEvent.setup();
    const refetchBoq = vi.fn();
    const refetchBilling = vi.fn();
    const refetchOrders = vi.fn();
    const tree = () => <MemoryRouter><FinanceI18nTestProvider><ContractCascade project={project} contractTools={<StatefulContractTools />}><button type="button">Open customer orders</button></ContractCascade></FinanceI18nTestProvider></MemoryRouter>;

    const view = render(tree());
    await user.type(screen.getByLabelText('Contract reference'), 'typed contract note');
    const contractPanel = screen.getByRole('heading', { name: 'Contract' }).closest('section');
    expect(contractPanel).not.toBeNull();
    expect(within(contractPanel!).getByText('IDR 500K')).toBeVisible();

    h.boq = { data: undefined, isPending: false, isError: true, refetch: refetchBoq };
    h.billing = { data: undefined, isPending: false, isError: false, refetch: refetchBilling };
    h.orders = { data: [], isPending: false, isError: false, refetch: refetchOrders };
    view.rerender(tree());

    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('Contract could not be loaded.')).toBeVisible();
    expect(screen.getByLabelText('Contract reference')).toHaveValue('typed contract note');
    expect(screen.queryByRole('button', { name: 'Open customer orders' })).not.toBeInTheDocument();
    expect(screen.queryByText(/IDR/)).not.toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(refetchBoq).toHaveBeenCalledTimes(1);
    expect(refetchBilling).toHaveBeenCalledTimes(1);
    expect(refetchOrders).toHaveBeenCalledTimes(1);
  });

  it('labels contract value and omits its self-comparison bar', () => {
    renderCascade();
    const cascade = within(screen.getByRole('list', { name: 'Contract' }));
    expect(screen.getByRole('list', { name: 'Contract' })).toHaveAttribute('data-figure-band-frame');
    const figure = cascade.getByRole('listitem', { name: /Contract value IDR\s500,000/ });

    expect(within(figure).getByText('Contract value')).toBeVisible();
    expect(within(figure).getByText('IDR 500K')).toBeVisible();
    expect(within(figure).getByText('IDR 500K').closest('[data-figure-tier]')).toHaveAttribute('data-figure-tier', 'tile');
    // Each cue is one Tab stop (the help button); nothing inside it is focusable on its own.
    expect(figure.querySelectorAll('button [tabindex]')).toHaveLength(0);
    expect(within(figure).getAllByRole('button')).toHaveLength(2);
    expect(within(figure).queryByRole('progressbar', { name: 'Contract' })).not.toBeInTheDocument();
  });

  it('explains contract percentages once at the section heading', async () => {
    const user = userEvent.setup();
    renderCascade();

    // The explanation lives behind the card head's one help control: the heading itself stays plain
    // text (CardHead's children may hold no interactive content — the static guard enforces it), and
    // the note is said once, not repeated under each figure.
    const headingRow = screen.getByRole('heading', { name: 'Contract' }).parentElement!.parentElement!;
    await user.click(within(headingRow).getByRole('button', { name: 'About Contract' }));

    expect(await screen.findByText('Computed as this stage value divided by the contract value.')).toBeVisible();
  });

  it('AC-1402 shows can-invoice and overdue callouts from delivered quantities and ERP balances', () => {
    h.boq = { data: [{ id: 'b1', quantity: 10, rate: 100, item_code: 'L-1', description: 'Line', unit: 'ea' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 1_000, dpBilled: 0, dpRecovered: 0, contractLines: [{ boqItemId: 'b1', contractBalance: 6, allocations: [{ boqItemId: 'b1', workOrderId: 'wo-1', quantity: 4, acceptedQuantity: 4, claimedQuantity: 2 }] }] }, isPending: false, isError: false, refetch: vi.fn() };
    h.invoices = { data: [{ id: 'si-overdue', work_order_id: 'wo-1', status: 'Unpaid', currency: 'IDR', amount: 500, erp_outstanding_amount: 300, erp_due_date: '2020-01-01', si_number: 'INV-OVERDUE' }], isPending: false, isError: false, refetch: vi.fn() };
    h.orders = { data: [{ id: 'wo-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const section = screen.getByRole('heading', { name: 'Contract' }).closest('section')!;
    // A figure names its currency wherever it stands.
    expect(within(section).getByText('Can invoice').parentElement).toHaveTextContent(/^Can invoiceIDR 200$/);
    expect(within(section).getByText('IDR 300').parentElement).toHaveTextContent(/^OverdueIDR 300$/);
    expect(within(section).getByText('Can invoice')).toBeInTheDocument();
    expect(within(section).getByText('Overdue')).toBeInTheDocument();
  });

  it('draws one page of a long contract and reaches the rest (#3851)', async () => {
    const user = userEvent.setup();
    const ids = Array.from({ length: 120 }, (_, i) => `L-${String(i + 1).padStart(3, '0')}`);
    h.boq = { data: ids.map((id, i) => ({ id, quantity: i + 1, rate: 100, item_code: id, description: `Line ${id}`, unit: 'ea' })), isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 1_000, dpBilled: 0, dpRecovered: 0, contractLines: ids.map((id, i) => ({ boqItemId: id, contractBalance: i + 1, allocations: [] })) }, isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const table = () => screen.getByRole('table', { name: 'Contract lines' });
    expect(within(table()).getAllByRole('row')).toHaveLength(51);
    expect(screen.getByText('Showing 1 to 50 of 120')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Page 3' }));
    expect(within(table()).getAllByRole('row')).toHaveLength(21);
    expect(within(table()).getByText('Line L-120')).toBeInTheDocument();
  });

  const lineProject = () => {
    h.boq = { data: [{ id: 'b1', quantity: 10, rate: 100, item_code: 'L-1', description: 'Line', unit: 'ea' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 1_000, dpBilled: 700, dpRecovered: 0, contractLines: [{ boqItemId: 'b1', contractBalance: 10, allocations: [] }] }, isPending: false, isError: false, refetch: vi.fn() };
  };

  it('a project with no customer orders keeps the contract, invoiced and paid figures and drops the order chain', () => {
    lineProject();
    h.invoices = { data: [{ id: 'si-1', work_order_id: null, status: 'Unpaid', amount: 500, erp_outstanding_amount: 300, erp_due_date: '2020-01-01', si_number: 'INV-1' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const summary = screen.getByRole('heading', { name: 'Contract' }).closest('section')!;
    for (const kept of ['Contract value', 'Invoiced', 'Paid', 'Overdue']) expect(within(summary).getByText(kept)).toBeInTheDocument();
    expect(summary).toHaveTextContent(/Down payment/);
    for (const dropped of ['Ordered', 'Delivered', 'Can invoice', 'Not yet ordered']) expect(within(summary).queryByText(dropped)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Billing' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('billability-step-order')).not.toBeInTheDocument();
  });

  it('a project with no customer orders names its contract-lines table for what it lists', () => {
    lineProject();
    renderCascade();

    expect(screen.queryByRole('heading', { name: 'Not yet ordered' })).not.toBeInTheDocument();
    const lines = screen.getByRole('region', { name: 'Contract lines' });
    expect(within(lines).getByText('Line')).toBeInTheDocument();
    // Ordered and Remaining would only repeat the Contract column when nothing is ordered.
    const headers = within(lines).getAllByRole('columnheader').map((header) => header.textContent);
    expect(headers).toEqual(expect.arrayContaining(['Item', 'Contract', 'Value']));
    expect(headers).not.toContain('Ordered');
    expect(headers).not.toContain('Remaining');
    expect(within(lines).queryByTestId('contract-balance-b1')).not.toBeInTheDocument();
  });

  it('a project with a customer order keeps the order chain, the unordered value and the billing steps', () => {
    lineProject();
    h.orders = { data: [{ id: 'wo-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const summary = screen.getByRole('heading', { name: 'Contract' }).closest('section')!;
    for (const shown of ['Ordered · on customer orders', 'Delivered', 'Can invoice', 'Not yet ordered']) expect(within(summary).getByText(shown)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Billing' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Not yet ordered' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Contract lines' })).not.toBeInTheDocument();
    const headers = within(screen.getByRole('region', { name: 'Not yet ordered' })).getAllByRole('columnheader').map((header) => header.textContent);
    expect(headers).toEqual(expect.arrayContaining(['Item', 'Contract', 'Ordered', 'Remaining', 'Value']));
  });

  it('offers Retry where the can-invoice figure could not be read (#3630)', async () => {
    h.orders = { data: [{ id: 'wo-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() };
    h.orderBilling = { data: undefined as unknown as unknown[], isPending: false, isError: true, refetch: vi.fn() };
    renderCascade();
    const alert = screen.getByText(/The billable amount could not be loaded\./);
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(h.orderBilling.refetch).toHaveBeenCalledTimes(1);
  });

  it('fix-billing item 4: the billable figure is zero while the only customer order is a draft, whatever value it carries', () => {
    h.orders = { data: [{ id: 'wo-draft', status: 'Draft' }], isPending: false, isError: false, refetch: vi.fn() };
    h.orderBilling = { data: [{ workOrderId: 'wo-draft', status: 'Draft', orderNet: 5_000, lineCount: 0, figuresComplete: true, remaining: 5_000 }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();
    const summary = screen.getByRole('heading', { name: 'Contract' }).closest('section')!;
    expect(within(summary).getByText('Can invoice').parentElement).toHaveTextContent(/0/);
    expect(within(summary).getByText('Can invoice').parentElement).not.toHaveTextContent(/5[.,]?000/);
  });

  it('names a draft customer order as the blocker and links to that order', () => {
    h.orders = { data: [{ id: 'wo-draft', status: 'Draft' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const checklist = screen.getByRole('region', { name: 'Billing' });
    expect(checklist).toHaveTextContent('The customer order is still a draft.');
    expect(within(checklist).getByRole('link', { name: 'Open draft order' })).toHaveAttribute('href', '/projects/p1/contract?wo=wo-draft&action=po');
  });

  it('explains a zero billable amount when customer orders have no allocated contract lines', () => {
    h.boq = { data: [{ id: 'b1', quantity: 10, rate: 100, item_code: 'L-1', description: 'Line', unit: 'ea' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 1_000, dpBilled: 0, dpRecovered: 0, contractLines: [{ boqItemId: 'b1', contractBalance: 10, allocations: [] }] }, isPending: false, isError: false, refetch: vi.fn() };
    h.orders = { data: [{ id: 'wo-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const checklist = screen.getByRole('region', { name: 'Billing' });
    expect(checklist).toHaveTextContent('No contract lines are allocated.');
    expect(within(within(checklist).getByTestId('billability-step-order')).getByText('Done')).toBeVisible();
    expect(within(within(checklist).getByTestId('billability-step-allocation')).getByText('Missing')).toBeVisible();
    expect(within(checklist).getByRole('link', { name: 'Allocate contract lines' })).toHaveAttribute('href', '/projects/p1/contract?wo=wo-1&action=allocate');
  });

  it('explains a zero billable amount when allocated lines have no accepted quantities', () => {
    h.boq = { data: [{ id: 'b1', quantity: 10, rate: 100, item_code: 'L-1', description: 'Line', unit: 'ea' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 1_000, dpBilled: 0, dpRecovered: 0, contractLines: [{ boqItemId: 'b1', contractBalance: 6, allocations: [{ boqItemId: 'b1', workOrderId: 'wo-1', quantity: 4, acceptedQuantity: null, claimedQuantity: 0 }] }] }, isPending: false, isError: false, refetch: vi.fn() };
    h.orders = { data: [{ id: 'wo-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const checklist = screen.getByRole('region', { name: 'Billing' });
    expect(checklist).toHaveTextContent('No accepted quantities.');
    expect(within(within(checklist).getByTestId('billability-step-acceptance')).getByText('Missing')).toBeVisible();
    expect(within(checklist).getByRole('link', { name: 'Record accepted quantity' })).toHaveAttribute('href', '/projects/p1/contract?wo=wo-1&action=delivery');
  });

  it('explains that accepted quantities are already claimed when nothing remains to bill', () => {
    h.boq = { data: [{ id: 'b1', quantity: 10, rate: 100, item_code: 'L-1', description: 'Line', unit: 'ea' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 1_000, dpBilled: 0, dpRecovered: 0, contractLines: [{ boqItemId: 'b1', contractBalance: 6, allocations: [{ boqItemId: 'b1', workOrderId: 'wo-1', quantity: 4, acceptedQuantity: 4, claimedQuantity: 4 }] }] }, isPending: false, isError: false, refetch: vi.fn() };
    h.orders = { data: [{ id: 'wo-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const checklist = screen.getByRole('region', { name: 'Billing' });
    expect(checklist).toHaveTextContent('Accepted quantities are already claimed.');
    expect(within(within(checklist).getByTestId('billability-step-unclaimed')).getByText('Missing')).toBeVisible();
  });

  it('explains when money-only customer order value is already invoiced', () => {
    h.orders = { data: [{ id: 'wo-money', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() };
    h.orderBilling = { data: [{ lineCount: 0, figuresComplete: true, remaining: 0 }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const checklist = screen.getByRole('region', { name: 'Billing' });
    expect(checklist).toHaveTextContent('Customer order value is already invoiced.');
    expect(within(within(checklist).getByTestId('billability-step-order')).getByText('Done')).toBeVisible();
  });

  it('shows a real computed zero separately from missing or claimed billing inputs', () => {
    h.boq = { data: [{ id: 'b1', quantity: 10, rate: 0, item_code: 'L-1', description: 'Zero-rate line', unit: 'ea' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 0, dpBilled: 0, dpRecovered: 0, contractLines: [{ boqItemId: 'b1', contractBalance: 6, allocations: [{ boqItemId: 'b1', workOrderId: 'wo-1', quantity: 4, acceptedQuantity: 4, claimedQuantity: 0 }] }] }, isPending: false, isError: false, refetch: vi.fn() };
    h.orders = { data: [{ id: 'wo-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const checklist = screen.getByRole('region', { name: 'Billing' });
    expect(checklist).toHaveTextContent('The billable total is zero at current contract rates.');
    expect(within(within(checklist).getByTestId('billability-step-unclaimed')).getByText('Done')).toBeVisible();
    expect(within(checklist).queryByText('No accepted quantities.')).not.toBeInTheDocument();
    expect(within(checklist).queryByText('Accepted quantities are already claimed.')).not.toBeInTheDocument();
  });

  it('marks every billability check done when accepted unclaimed quantity has value', () => {
    h.boq = { data: [{ id: 'b1', quantity: 10, rate: 100, item_code: 'L-1', description: 'Line', unit: 'ea' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 1_000, dpBilled: 0, dpRecovered: 0, contractLines: [{ boqItemId: 'b1', contractBalance: 6, allocations: [{ boqItemId: 'b1', workOrderId: 'wo-1', quantity: 4, acceptedQuantity: 4, claimedQuantity: 2 }] }] }, isPending: false, isError: false, refetch: vi.fn() };
    h.orders = { data: [{ id: 'wo-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const checklist = screen.getByRole('region', { name: 'Billing' });
    const summary = screen.getByRole('heading', { name: 'Contract' }).closest('section')!;
    expect(within(summary).getByText('Can invoice').parentElement).toHaveTextContent(/^Can invoiceIDR 200$/);
    for (const step of ['order', 'allocation', 'acceptance', 'unclaimed']) {
      expect(within(within(checklist).getByTestId(`billability-step-${step}`)).getByText('Done')).toBeVisible();
    }
    expect(within(checklist).queryByText(/zero at current contract rates/i)).not.toBeInTheDocument();
  });

  // #1457 regression: the shared overdue rule derives the due date when the ERP one is absent, so a
  // terms-past-due invoice that the old ERP-due-date-only copy missed now counts, on the org day.
  it('#1457 counts an invoice past its terms-derived due date even without an ERP due date', () => {
    h.boq = { data: [{ id: 'b1', quantity: 10, rate: 100, item_code: 'L-1', description: 'Line', unit: 'ea' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 1_000, dpBilled: 0, dpRecovered: 0, contractLines: [{ boqItemId: 'b1', contractBalance: 6, allocations: [] }] }, isPending: false, isError: false, refetch: vi.fn() };
    // invoice_date 2026-01-05 + 30 terms = due 2026-02-04; org day 2026-06-01 → 117 days overdue.
    h.invoices = { data: [{ currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 0, id: 'si-terms-overdue', work_order_id: null, status: 'Unpaid', amount: 800, erp_outstanding_amount: 450, erp_due_date: null, invoice_date: '2026-01-05', erp_payment_terms_days: 30, si_number: 'INV-TERMS' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const section = screen.getByRole('heading', { name: 'Contract' }).closest('section')!;
    expect(within(section).getByText('IDR 450').parentElement).toHaveTextContent(/^OverdueIDR 450$/);
  });

  it('#1457 leaves an invoice out of the overdue figure until the organization day is known', () => {
    h.orgDay = null;
    h.boq = { data: [{ id: 'b1', quantity: 10, rate: 100, item_code: 'L-1', description: 'Line', unit: 'ea' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 1_000, dpBilled: 0, dpRecovered: 0, contractLines: [{ boqItemId: 'b1', contractBalance: 6, allocations: [] }] }, isPending: false, isError: false, refetch: vi.fn() };
    h.invoices = { data: [{ currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 0, id: 'si-overdue', work_order_id: null, status: 'Unpaid', amount: 500, erp_outstanding_amount: 300, erp_due_date: '2020-01-01', si_number: 'INV-OVERDUE' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    const section = screen.getByRole('heading', { name: 'Contract' }).closest('section')!;
    expect(within(section).queryByText('Overdue')).not.toBeInTheDocument();
  });

  it('AC-1402 opens the not-yet-ordered contract line in an addressable quantity-history drawer', async () => {
    h.boq = { data: [{ id: 'b1', quantity: 10, rate: 100, item_code: 'L-1', description: 'Line', unit: 'ea' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 1_000, dpBilled: 0, dpRecovered: 0, contractLines: [{ boqItemId: 'b1', contractBalance: 6, allocations: [{ boqItemId: 'b1', workOrderId: 'wo-1', quantity: 4, acceptedQuantity: 4, claimedQuantity: 2 }] }] }, isPending: false, isError: false, refetch: vi.fn() };
    const user = userEvent.setup();
    renderCascade();

    await user.click(screen.getByRole('button', { name: 'Open Line quantity history' }));
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText('Quantity history')).toBeInTheDocument();
    expect(screen.getByTestId('cascade-route-search')).toHaveTextContent('open=b1&openType=contractBoq');
    expect(within(drawer).getByRole('link', { name: 'Open full page' })).toBeInTheDocument();
  });

  it('AC-CQ-020 exposes the remaining contract quantity on its visible not-yet-ordered row', () => {
    h.boq = { data: [{ id: 'b1', quantity: 1_900, rate: 50_000, item_code: 'KM-1', description: 'Cable route', unit: 'km' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 95_000_000, dpBilled: 0, dpRecovered: 0, contractLines: [{ boqItemId: 'b1', contractBalance: 903, allocations: [] }] }, isPending: false, isError: false, refetch: vi.fn() };
    h.orders = { data: [{ id: 'wo-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    expect(screen.getByTestId('contract-balance-b1')).toHaveTextContent(/903\s*km/);
  });

  it('AC-1402 does not render contract money for an Engineer', () => {
    h.canViewMoney = false;
    h.boq = { data: [{ id: 'b1', quantity: 10, rate: 100, item_code: 'L-1', description: 'Line', unit: 'ea' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 1_000, dpBilled: 0, dpRecovered: 0, contractLines: [] }, isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();

    expect(screen.queryByRole('heading', { name: 'Contract' })).not.toBeInTheDocument();
    expect(screen.queryByText('1,000')).not.toBeInTheDocument();
    expect(screen.queryByText('Can invoice')).not.toBeInTheDocument();
  });

  it('M4 shows the detailed drawdown figures directly beside the contract cascade', () => {
    renderCascade();

    const drawdown = screen.getByTestId('project-drawdown');
    expect(drawdown).toBeVisible();
    expect(within(drawdown).getByTestId('drawdown-ceiling')).toHaveTextContent('500,000');
    expect(within(drawdown).getByTestId('drawdown-committed')).toHaveTextContent('200,000');
    expect(within(drawdown).getByTestId('drawdown-draft')).toHaveTextContent('50,000');
    expect(screen.queryByRole('button', { name: 'Drawdown headroom' })).not.toBeInTheDocument();
  });

  it('L6: the not-yet-ordered value is shown once without a retired drawdown toggle', () => {
    h.boq = { data: [{ id: 'b1', quantity: 10, rate: 100, item_code: 'L-1', description: 'Line', unit: 'ea' }], isPending: false, isError: false, refetch: vi.fn() };
    h.billing = { data: { contractNet: 1_000, dpBilled: 0, dpRecovered: 0, contractLines: [{ boqItemId: 'b1', contractBalance: 6, allocations: [{ boqItemId: 'b1', workOrderId: 'wo-1', quantity: 4, acceptedQuantity: 4, claimedQuantity: 2 }] }] }, isPending: false, isError: false, refetch: vi.fn() };
    h.orderBilling = { data: [{ status: 'Issued', orderNet: 400, lineCount: 1, figuresComplete: true, remaining: 0 }], isPending: false, isError: false, refetch: vi.fn() };
    h.orders = { data: [{ id: 'wo-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();
    const section = screen.getByRole('heading', { name: 'Contract' }).closest('section')!;
    expect(within(section).getAllByText('IDR 600')).toHaveLength(1);
    expect(within(section).queryByRole('button', { name: 'Drawdown headroom' })).not.toBeInTheDocument();
  });

  it('keeps the completed parent error boundary around children', () => {
    h.boq = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    renderCascade('/', <div data-testid="child-content">Customer orders</div>);
    expect(screen.getByText('Contract could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByTestId('child-content')).not.toBeInTheDocument();
  });

  it('prioritizes loading over an error while another parent query is pending', () => {
    h.boq = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    h.billing = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    renderCascade('/', <div data-testid="child-content">Customer orders</div>);
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByText('The contract could not be loaded.')).not.toBeInTheDocument();
    expect(screen.getByTestId('child-content')).toBeInTheDocument();
  });

  it('starts the real customer orders child query while cascade metrics are pending', () => {
    h.boq = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    h.billing = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    h.orders = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    h.childLines.mockClear();
    renderCascade('/', <QueryClientTestProvider><ToastProvider><WorkOrdersTab projectId={project.id} currency={project.currency} /></ToastProvider></QueryClientTestProvider>);
    expect(h.childLines).toHaveBeenCalledWith(project.id);
    expect(screen.getAllByTestId('liststate-loading').length).toBeGreaterThan(0);
  });

  it('#3845 draws why a work order link did not open as the first line of the tab', async () => {
    renderCascade('/?wo=missing&action=edit', <QueryClientTestProvider><ToastProvider><WorkOrdersTab projectId={project.id} currency={project.currency} showOrderList={false} /></ToastProvider></QueryClientTestProvider>);
    const line = await screen.findByText('This work order is not in this project, or your role does not see it.');
    expect(document.querySelector('[data-first-content]')?.firstElementChild).toContainElement(line);
  });

  it('mounts children concurrently while cascade queries are pending', () => {
    h.boq = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    h.billing = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    h.orders = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };

    const childMounted = vi.fn();
    const ChildComponent = () => {
      React.useEffect(() => { childMounted(); }, []);
      return <div data-testid="concurrent-child">Customer orders content</div>;
    };

    renderCascade('/', <ChildComponent />);

    expect(screen.getByTestId('concurrent-child')).toBeInTheDocument();
    expect(childMounted).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
  });
});

describe('#3541 first content of the Contract tab', () => {
  it.each([
    ['slow', { data: undefined, isPending: true, isError: false }, 'pending'],
    ['empty', { data: [], isPending: false, isError: false }, 'ready'],
    ['failed', { data: undefined, isPending: false, isError: true }, undefined],
  ])('%s contract read', (_name, read, expected) => {
    h.boq = { ...read, refetch: vi.fn() };
    h.billing = { data: { contractLines: [], contractNet: 500_000, dpBilled: 0, dpRecovered: 0 }, isPending: false, isError: false, refetch: vi.fn() };
    h.orders = { data: [], isPending: false, isError: false, refetch: vi.fn() };
    renderCascade();
    expect(document.querySelector('[data-first-content]')?.getAttribute('data-first-content')).toBe(expected);
  });
});
