import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setPricesHidden } from '@/src/lib/priceReadPath';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { DocumentViewerContext, type DocumentViewerApi } from '@/src/components/documents';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';
import { jobTap, resetJobTap } from '@/src/test/jobTap';
import type { Role } from '@/src/auth/AuthContext';
import type { WorkOrderRow } from '@/src/lib/db/workOrders';
import type { WorkOrderBillingRow } from '@/src/lib/db/workOrderBilling';
import type { WorkOrderAcceptanceWithLines } from '@/src/lib/db/workOrderAcceptances';

const h = vi.hoisted(() => ({
  docEnabled: [] as boolean[],
  reconciliation: vi.fn(() => ({ data: [], isPending: false, isError: false, refetch: vi.fn() })),
  list: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  billing: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  age: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  invoices: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  boq: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  projectBilling: { data: null as unknown, isPending: false, isError: false, refetch: vi.fn() },
  documents: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  orderLines: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  acceptances: [] as unknown[],
  claims: [] as unknown[],
  erpConnected: true,
  m: {} as Record<string, { mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }>,
  mode: 'erp' as 'erp' | 'native' | undefined,
  routeReady: true,
  synced: true,
  role: 'Finance' as string,
  contractTasks: vi.fn(),
  contractAlerts: vi.fn(),
  contractVariations: vi.fn(),
  listOptions: vi.fn(),
  ageRequests: vi.fn(),
}));
vi.mock('@/src/lib/repositories/contractOrderReads', () => ({ contractOrderReads: {
  tasks: h.contractTasks, alerts: h.contractAlerts, variations: h.contractVariations,
} }));
// #1457: the invoice-overdue figure is bounded by the org's business day (fixed here per test file).
vi.mock('@/src/components/tasks/WorkOrderOpenTasks', () => ({ WorkOrderOpenTasks: () => null }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-06-01', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useProjectWorkOrders: () => h.list,
  useProjectDrawdown: () => ({ data: { committed: 0, draft: 0, ceiling: 1_000_000, currency: 'USD', basis: 'net' }, isPending: false, isError: false, refetch: vi.fn() }),
  useWorkOrderMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false }, update: { mutateAsync: vi.fn(), isPending: false },
    setValue: { mutateAsync: vi.fn(), isPending: false }, transition: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/hooks/useSubcontract', () => ({
  useWorkOrderCostVariations: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProgressBilling', () => ({
  useBoqItems: () => h.boq,
  useProjectBilling: () => h.projectBilling,
  useProjectClaims: () => ({ data: h.claims, isPending: false, isError: false, refetch: vi.fn() }),
  useProgressBillingMutations: () => h.m,
}));
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({
  useWorkOrderLines: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectWorkOrderLines: () => h.orderLines,
  useWorkOrderAcceptances: () => ({ data: h.acceptances, isPending: false, isError: false, refetch: vi.fn() }),
  useWorkOrderAcceptanceMutations: () => ({}),
}));
vi.mock('@/src/hooks/useDocuments', () => ({ useDocuments: (_p: string, enabled = true) => { h.docEnabled.push(enabled); return h.documents; } }));
// #2522: the claim drawer's billing stages; a claim with no stage plan renders nothing.
vi.mock('@/src/hooks/useBillingStages', () => ({
  useBillingReconciliation: h.reconciliation,
  useClaimBillingTrace: () => ({ data: { stages: [], retention: null, deadline: null }, isPending: false, isError: false, refetch: vi.fn() }),
  useBillingStageMutations: () => ({ attachDocument: { mutateAsync: vi.fn(), isPending: false }, completeStage: { mutateAsync: vi.fn(), isPending: false } }),
  useStagesIncompleteReason: () => async (claimId: string) => `stages left on ${claimId}: Job sheet`,
}));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({ useWorkOrderBilling: () => h.billing, useWorkOrderAcceptanceAge: (id: string, enabled: boolean) => { h.ageRequests(id, enabled); return h.age; } }));
vi.mock('@/src/hooks/useRevenue', () => ({ useSalesInvoices: () => h.invoices }));
vi.mock('@/src/hooks/useErpItemOptions', () => ({ useErpItemOptions: () => ({ connected: h.erpConnected }) }));
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => h.mode }));
vi.mock('@/src/hooks/useOwnershipCacheSync', () => ({
  useRevenueRouteReady: (mode: unknown) => h.routeReady && mode !== undefined,
  useOwnershipCacheSynced: () => h.synced,
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-1', org_id: 'org-1' }, role: h.role }) }));
vi.mock('../InvoiceWorkOrderModal', () => ({
  default: ({ workOrder, remaining, clientId, onCreated }: { workOrder: { id: string }; remaining: number; clientId: string; onCreated: (invoice: { id: string; si_number: string | null }) => void }) => (
    <div data-testid="invoice-modal">
      {`${workOrder.id}|${remaining}|${clientId}`}
      {/* The two realities the real modal reports: the ERP named the invoice; a PMO Draft has no number yet. */}
      <button onClick={() => onCreated({ id: 'si-erp-returned', si_number: 'ACC-SINV-1' })}>modal-created-numbered</button>
      <button onClick={() => onCreated({ id: 'si-native-returned', si_number: null })}>modal-created-unnamed</button>
    </div>
  ),
}));

import WorkOrdersTab from '../tabs/WorkOrdersTab';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
// C11: WorkOrderListsProvider loads the organisation's lists for real now, so the tab renders
// inside the shared test query client; the lists themselves read quiet defaults here.
vi.mock('@/src/lib/repositories/workOrderLists', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories/workOrderLists')>();
  return { ...actual, workOrderListRepository: { ...actual.workOrderListRepository, list: h.listOptions } };
});
const WorkOrdersTabInClient = (props: React.ComponentProps<typeof WorkOrdersTab>) => (
  <QueryClientTestProvider><WorkOrdersTab {...props} /></QueryClientTestProvider>
);

import { financeTestI18n } from '@/test/financeI18nTestInstance';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { formatDay } from '@/src/lib/format';

const wo = (over: Partial<WorkOrderRow> = {}): WorkOrderRow => ({
  id: 'wo-1', org_id: 'org-1', project_id: 'p1', wo_number: 'WO-1', client_po_number: 'PO-77', title: 'Phase 1 fabrication',
  description: null, status: 'Issued', order_value: 500_000, currency: 'USD', tax_treatment: 'exclusive', tax_amount: 0,
  tax_rate: null, tax_template: null, tax_base_numerator: 1, tax_base_denominator: 1, order_date: '2026-08-01',
  start_date: null, end_date: null, order_value_set_by: 'u-2', order_value_set_at: '2026-08-01T00:00:00Z',
  issued_by: 'u-3', issued_at: '2026-08-02T00:00:00Z', over_commit_ack_by: null, over_commit_ack_at: null,
  closed_at: null, cancelled_at: null, created_at: '2026-08-01T00:00:00Z', ...over,
}) as WorkOrderRow;
const bill = (over: Partial<WorkOrderBillingRow> = {}): WorkOrderBillingRow => ({
  workOrderId: 'wo-1', projectId: 'p1', status: 'Issued', currency: 'USD', orderNet: 500_000, invoiced: 330_000,
  pending: 90_000, paid: 100_000, remaining: 80_000, figuresComplete: true, lineCount: 6, unpaidCount: 3, ...over,
});
const renderTab = (role: Role = 'Finance', clientId: string | null = 'c-1', focusWorkOrderId: string | null = null, initialEntry = '/', autoInvoiceWorkOrderId: string | null = null, open?: DocumentViewerApi['open']) => {
  h.role = role;
  const content = <><WorkOrdersTabInClient projectId="p1" currency="USD" clientId={clientId} focusWorkOrderId={focusWorkOrderId} autoInvoiceWorkOrderId={autoInvoiceWorkOrderId} /><RouteSearch /></>;
  return render(
    <MemoryRouter initialEntries={[initialEntry]}><ToastProvider>{open ? <DocumentViewerContext.Provider value={{ open, close: vi.fn() }}>{content}</DocumentViewerContext.Provider> : content}</ToastProvider></MemoryRouter>,
  );
};

const RouteSearch = () => {
  const location = useLocation();
  return <output data-testid="route-search" aria-hidden="true">{location.search}</output>;
};

beforeEach(() => {
  h.docEnabled.length = 0;
  h.contractTasks.mockReset().mockResolvedValue([]);
  h.contractAlerts.mockReset().mockResolvedValue({ warnings: {}, counts: {} });
  h.contractVariations.mockReset().mockResolvedValue([]);
  h.listOptions.mockReset().mockResolvedValue([]);
  h.ageRequests.mockClear();
  h.list = { data: [wo()], isPending: false, isError: false, refetch: vi.fn() };
  h.billing = { data: [bill()], isPending: false, isError: false, refetch: vi.fn() };
  h.age = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  h.invoices = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  h.boq = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  h.projectBilling = { data: null, isPending: false, isError: false, refetch: vi.fn() };
  h.documents = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  h.orderLines = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  h.acceptances = [];
  h.claims = [];
  h.erpConnected = true;
  h.m = Object.fromEntries(['createClaim', 'attachEvidence', 'withdrawClaim', 'raiseInvoice', 'raiseNativeInvoice', 'recordAssessment']
    .map((name) => [name, { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false }]));
  h.mode = 'erp';
  h.routeReady = true;
  h.synced = true;
});

describe('WorkOrdersTab — billing by work order (OD-BILL-1)', () => {
  it('does not read order-card alerts and variations when the contract page has no order cards', async () => {
    render(<MemoryRouter><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" showOrderList={false} /></ToastProvider></MemoryRouter>);
    await waitFor(() => expect(h.reconciliation).toHaveBeenCalled());
    expect(h.contractTasks).not.toHaveBeenCalled();
    expect(h.contractAlerts).not.toHaveBeenCalled();
    expect(h.contractVariations).not.toHaveBeenCalled();
    expect(h.listOptions).not.toHaveBeenCalled();
    expect(h.ageRequests).toHaveBeenLastCalledWith('p1', false);
  });
  it('W6 the Contract tab reads the document register only once a claim drawer, BAST form or evidence dialog opens', async () => {
    const view = render(<MemoryRouter><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" showOrderList={false} /></ToastProvider></MemoryRouter>);
    await waitFor(() => expect(h.reconciliation).toHaveBeenCalled());
    expect(h.docEnabled.length).toBeGreaterThan(0);
    expect(h.docEnabled.every((enabled) => enabled === false)).toBe(true);
    view.unmount();
    h.docEnabled.length = 0;
    h.acceptances = [{ id: 'bast-1', org_id: 'org-1', project_id: 'p1', work_order_id: 'wo-1', status: 'Draft',
      prepared_by: 'u-1', prepared_at: '2026-11-02T00:00:00Z', acceptance_date: '2026-11-01', is_final: false,
      document_id: null, confirmed_by: null, confirmed_at: null, confirm_basis: null, withdrawn_at: null, note: null, lines: [] }];
    render(<MemoryRouter initialEntries={['/?wo=wo-1&action=editAcceptance&acceptance=bast-1']}><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" showOrderList={false} /></ToastProvider></MemoryRouter>);
    expect(await screen.findByRole('dialog', { name: /^Edit BAST: WO-1/ })).toBeInTheDocument();
    expect(h.docEnabled.at(-1)).toBe(true);
  });
  it('W6 the orders list keeps reading the register for its order cards', async () => {
    render(<MemoryRouter><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" /></ToastProvider></MemoryRouter>);
    await waitFor(() => expect(h.docEnabled.at(-1)).toBe(true));
  });
  it('still reads order-card alerts and variations on the orders list', async () => {
    render(<MemoryRouter><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" /></ToastProvider></MemoryRouter>);
    await waitFor(() => {
      expect(h.contractTasks).toHaveBeenCalledWith(['wo-1']);
      expect(h.contractAlerts).toHaveBeenCalledWith(['wo-1']);
      expect(h.contractVariations).toHaveBeenCalledWith(['wo-1']);
      expect(h.listOptions).toHaveBeenCalledTimes(2);
      expect(h.ageRequests).toHaveBeenLastCalledWith('p1', true);
    });
  });
  it('loads area and group options when a Contract deep link opens an order', async () => {
    render(<MemoryRouter initialEntries={['/?open=wo-1&openType=workOrder']}><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" showOrderList={false} /></ToastProvider></MemoryRouter>);
    await waitFor(() => {
      expect(h.listOptions).toHaveBeenCalledWith('area');
      expect(h.listOptions).toHaveBeenCalledWith('group');
    });
  });
  it('#3512 opens a new claim after loading its form', async () => {
    h.projectBilling = { data: {
      currency: 'USD', contractNet: 500_000, workBilled: 0, dpBilled: 0, dpRecovered: 0, notSubmitted: 0,
      assessment: null, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 0, contractLines: [],
    }, isPending: false, isError: false, refetch: vi.fn() };
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: 'New claim' }));
    expect(await screen.findByLabelText('Bills', {}, { timeout: 10_000 })).toHaveValue('');
  });

  it('opens a claim from the project SPK action link', async () => {
    h.projectBilling = { data: {
      currency: 'USD', contractNet: 500_000, workBilled: 0, dpBilled: 0, dpRecovered: 0, notSubmitted: 0,
      assessment: null, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 0, contractLines: [],
    }, isPending: false, isError: false, refetch: vi.fn() };
    h.acceptances = [{ id: 'bast-c', org_id: 'org-1', project_id: 'p1', work_order_id: 'wo-1', status: 'Confirmed',
      prepared_by: 'u-1', prepared_at: '2026-11-02T00:00:00Z', acceptance_date: '2026-11-01', is_final: false,
      document_id: null, confirmed_by: 'u-2', confirmed_at: '2026-11-03T00:00:00Z', confirm_basis: 'standard',
      withdrawn_at: null, note: null, lines: [] }];
    renderTab('Finance', 'c-1', null, '/?wo=wo-1&action=claim');

    expect(await screen.findByLabelText('Bills')).toHaveTextContent('WO-1');
  });

  it('opens a draft BAST editor from the project SPK action link', async () => {
    h.acceptances = [{ id: 'bast-1', org_id: 'org-1', project_id: 'p1', work_order_id: 'wo-1', status: 'Draft',
      prepared_by: 'u-1', prepared_at: '2026-11-02T00:00:00Z', acceptance_date: '2026-11-01', is_final: false,
      document_id: null, confirmed_by: null, confirmed_at: null, confirm_basis: null, withdrawn_at: null, note: null, lines: [], }];
    renderTab('Finance', 'c-1', null, '/?wo=wo-1&action=editAcceptance&acceptance=bast-1');

    expect(await screen.findByRole('dialog', { name: /^Edit BAST: WO-1/ })).toBeInTheDocument();
  });

  it('C5 carries the existing project-document read state into claim evidence and offers its retry', async () => {
    h.projectBilling = { data: {
      currency: 'USD', contractNet: 500_000, workBilled: 0, dpBilled: 0, dpRecovered: 0, notSubmitted: 0,
      assessment: null, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 0, contractLines: [],
    }, isPending: false, isError: false, refetch: vi.fn() };
    h.claims = [{ id: 'claim-1', kind: 'progress', created_at: '2026-06-01T00:00:00Z', withdrawn_at: null,
      gross_amount: 10_000, dp_recovery_amount: 0, invoice: null, evidence: [], lines: [] }];
    h.documents = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    const user = userEvent.setup();
    const view = renderTab();
    const claims = screen.getByRole('table', { name: 'Claims & down payment' });
    await user.click(within(claims).getByRole('button', { name: 'Row actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Attach evidence' }));
    const dialog = await screen.findByRole('dialog', { name: 'Attach billing evidence' });
    expect(within(dialog).queryByText(/No issued or approved document/)).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Evidence document')).not.toBeInTheDocument();

    const retryDocuments = vi.fn();
    h.documents = { data: undefined, isPending: false, isError: true, refetch: retryDocuments };
    view.rerender(<MemoryRouter initialEntries={['/']}><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" /><RouteSearch /></ToastProvider></MemoryRouter>);

    expect(within(dialog).getByText('Evidence documents could not be loaded.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }));
    expect(retryDocuments).toHaveBeenCalledTimes(1);
  });

  it('AC-1402 filters customer-order cards by the selected status', async () => {
    h.list.data = [wo(), wo({ id: 'wo-closed', wo_number: 'WO-2', status: 'Closed' })];
    const user = userEvent.setup();
    renderTab();

    await user.selectOptions(screen.getByLabelText('Status'), 'Closed');

    expect(screen.queryByTestId('customer-order-wo-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('customer-order-wo-closed')).toBeInTheDocument();
  });

  it('AC-1402 opens the customer-order drawer from its order number', async () => {
    h.reconciliation.mockClear();
    const user = userEvent.setup();
    renderTab();

    expect(screen.getByRole('region', { name: 'Billing reconciliation' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'View details for WO-1' }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByRole('region', { name: 'Billing reconciliation' })).toBeInTheDocument();
    expect(h.reconciliation).toHaveBeenCalledWith('p1', null, 0);
    expect(h.reconciliation).toHaveBeenCalledWith('p1', 'wo-1', 0);
    expect(within(screen.getByRole('dialog')).getByText('Customer PO')).toBeInTheDocument();
    expect(screen.getByTestId('route-search')).toHaveTextContent('open=wo-1');
    expect(screen.getByTestId('route-search')).toHaveTextContent('openType=workOrder');
  });

  it('AC-1402 an Engineer can read orders without seeing invoice, rate, or drawdown money', () => {
    h.invoices = { data: [{ currency: 'USD', tax_treatment: 'inclusive', tax_amount: 0, id: 'si-1', work_order_id: 'wo-1', status: 'Unpaid', amount: 100_000, erp_outstanding_amount: 100_000, si_number: 'INV-1' }], isPending: false, isError: false, refetch: vi.fn() };
    renderTab('Engineer');

    expect(screen.getByTestId('customer-order-wo-1')).toBeInTheDocument();
    expect(screen.queryByTestId('wo-money-wo-1')).not.toBeInTheDocument();
    expect(screen.queryByText('Drawdown headroom')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Raise invoice/ })).not.toBeInTheDocument();
    expect(screen.queryByText('INV-1')).not.toBeInTheDocument();
    expect(screen.queryByText('Partly invoiced')).not.toBeInTheDocument();
    expect(screen.queryByText(/Still to invoice/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('wo-billing-summary')).not.toBeInTheDocument();
  });

  it('shows an Engineer the order value, and only while the person may see prices', async () => {
    h.list.data = [wo({ order_value: 77_123 }), wo({ id: 'wo-2', wo_number: null, title: 'Draft pump', status: 'Draft', order_value: 88_456 })];
    setPricesHidden(false);
    try {
      renderTab('Engineer');
      expect(screen.getByRole('columnheader', { name: 'Order value' })).toBeInTheDocument();
      expect(screen.getByText(/88,456/)).toBeInTheDocument();
      await userEvent.setup().click(screen.getByRole('button', { name: 'View details for WO-1' }));
      const drawer = within(screen.getByRole('dialog'));
      expect(drawer.getByText('Order value')).toBeInTheDocument();
      expect(drawer.getByText(/77,123/)).toBeInTheDocument();
      expect(drawer.queryByRole('region', { name: 'Billing reconciliation' })).toBeNull();
      act(() => setPricesHidden(true));
      expect(document.body).not.toHaveTextContent(/77,123|88,456/);
    } finally { setPricesHidden(true); }
  });

  it('AC-BWO-004 Finance sees each order billing state and remaining-to-invoice figure', async () => {
    renderTab('Finance');

    const order = screen.getByTestId('customer-order-wo-1');
    expect(within(order).getByText('Partly invoiced')).toBeInTheDocument();
    // C6/L6: a bare figure under the one currency heading, shown once — the Raise invoice action and a
    // one-order total no longer repeat it.
    const stillToInvoice = within(order).getByText('Still to invoice 80,000');
    expect(stillToInvoice).toBeInTheDocument();
    expect(screen.getAllByText(/80,000/)).toHaveLength(1);
    expect(within(order).getByRole('button', { name: 'Raise invoice' })).toBeInTheDocument();
    expect(screen.queryByTestId('wo-billing-total-still')).not.toBeInTheDocument();
    expect(screen.getByTestId('wo-billing-total-draft')).toHaveTextContent('90,000');
    await userEvent.hover(stillToInvoice);
    // #2123: hover intent is a deliberate 400ms step (600ms without a provider in tests), so the
    // journey waits for the tooltip; the goal assertion is unchanged.
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Drafts and unraised claims count as not yet invoiced.');
  });

  it('AC-CQ-020 Finance can read a closed work order’s closing value on its row', () => {
    h.list.data = [wo({ status: 'Closed', closing_value: 49_850_000, closed_at: '2026-10-05T00:00:00Z' })];
    h.billing.data = [bill({ status: 'Closed', orderNet: 49_850_000, remaining: 49_850_000 })];
    renderTab('Finance');

    const order = screen.getByTestId('customer-order-wo-1');
    expect(within(order).getByTestId('wo-closing-wo-1')).toHaveTextContent('49,850,000');
  });

  it('AC-1402 clicking an allocated line opens its quantity history drawer', async () => {
    h.boq.data = [{ id: 'boq-1', project_id: 'p1', item_code: 'L-1', description: 'Cable installation', unit: 'm', quantity: 10, rate: 25_000, earning_basis: 'unit_rate', line_no: 1 }];
    h.projectBilling.data = {
      currency: 'USD', contractNet: 250_000, workBilled: 0, dpBilled: 0, dpRecovered: 0, notSubmitted: 0,
      assessment: null, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 0,
      contractLines: [{ boqItemId: 'boq-1', earningBasis: 'unit_rate', lineNo: 1, orderedQuantity: 5, acceptedQuantity: 3, closedFinal: 0, earnedQuantity: 0, contractBalance: 5,
        allocations: [{ workOrderId: 'wo-1', boqItemId: 'boq-1', quantity: 5, claimedQuantity: 1, acceptedQuantity: 3, final: false }] }],
    };
    h.billing.data = [bill({ lineCount: 1, remaining: 80_000 })];
    h.orderLines.data = [{ id: 'line-1', work_order_id: 'wo-1', boq_item_id: 'boq-1', quantity: 5 }];
    const user = userEvent.setup();
    renderTab();

    await user.click(screen.getByRole('button', { name: 'Open Cable installation quantity history' }));

    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByRole('heading', { name: 'Cable installation', level: 1 })).toBeInTheDocument();
    expect(within(drawer).getByRole('heading', { name: 'Per-order split', level: 2 })).toBeInTheDocument();
    expect(within(drawer).getByRole('heading', { name: 'Quantity history', level: 2 })).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/projects/p1/orders?wo=wo-1');
  });

  it('AC-1402 omits aggregate payment figures until every invoice balance is known', async () => {
    h.invoices = {
      data: [
        { currency: 'USD', tax_treatment: 'inclusive', tax_amount: 0, id: 'si-part', work_order_id: 'wo-1', status: 'Unpaid', amount: 330_000, erp_outstanding_amount: 250_000, si_number: 'INV-1' },
        { currency: 'USD', tax_treatment: 'inclusive', tax_amount: 0, id: 'si-unknown', work_order_id: 'wo-1', status: 'Unpaid', amount: 120_000, erp_outstanding_amount: null, si_number: 'INV-2' },
        { currency: 'USD', tax_treatment: 'inclusive', tax_amount: 0, id: 'si-paid', work_order_id: 'wo-1', status: 'Paid', amount: 50_000, erp_outstanding_amount: 0, si_number: 'INV-3' },
      ],
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    };
    renderTab();

    const order = screen.getByTestId('customer-order-wo-1');
    const figures = within(screen.getByTestId('wo-money-wo-1'));
    expect(figures.getByText('Invoiced')).toBeInTheDocument();
    expect(figures.getByText('500,000')).toBeInTheDocument();
    expect(figures.queryByText('Paid')).not.toBeInTheDocument();
    expect(order).not.toHaveTextContent('Unpaid 200,000');
    expect(within(order).getByText('Invoice figures are incomplete.')).toBeInTheDocument();
    expect(within(order).getByRole('button', { name: 'Open invoice INV-1' })).toBeInTheDocument();
    expect(within(order).getByRole('button', { name: 'Open invoice INV-2' })).toBeInTheDocument();
    await userEvent.click(within(order).getByRole('button', { name: 'Open invoice INV-1' }));
    expect(within(screen.getByRole('dialog')).getByRole('heading', { name: 'INV-1' })).toBeInTheDocument();
  });

  it('AC-1402 sums settled amounts when all submitted invoice balances are known', () => {
    h.invoices = {
      data: [{ currency: 'USD', tax_treatment: 'inclusive', tax_amount: 0, id: 'si-part', work_order_id: 'wo-1', status: 'Unpaid', amount: 330_000, erp_outstanding_amount: 250_000, si_number: 'INV-1' }],
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    };
    renderTab();

    const figures = within(screen.getByTestId('wo-money-wo-1'));
    expect(figures.getByText('Paid')).toBeInTheDocument();
    expect(figures.getByText('80,000')).toBeInTheDocument();
    expect(figures.getByText('Unpaid')).toBeInTheDocument();
    expect(figures.getByText('250,000')).toBeInTheDocument();
    expect(screen.queryByText('Invoice figures are incomplete.')).toBeNull();
  });

  it('AC-SET-001 #2204 a customer order holding invoices in two currencies shows no added-up Invoiced, Paid or Unpaid', () => {
    h.billing.data = [bill({ figuresComplete: false })];
    h.invoices = { data: [
      { id: 'si-usd', work_order_id: 'wo-1', status: 'Unpaid', currency: 'USD', tax_treatment: 'inclusive', tax_amount: 0, amount: 330_000, erp_outstanding_amount: 250_000, si_number: 'INV-USD' },
      { id: 'si-eur', work_order_id: 'wo-1', status: 'Unpaid', currency: 'EUR', tax_treatment: 'inclusive', tax_amount: 0, amount: 70_000, erp_outstanding_amount: 70_000, si_number: 'INV-EUR' },
    ], isPending: false, isError: false, refetch: vi.fn() };
    renderTab();

    const order = screen.getByTestId('customer-order-wo-1');
    const money = within(screen.getByTestId('wo-money-wo-1'));
    expect(screen.getByTestId('wo-money-wo-1')).not.toHaveTextContent(/400,000|320,000/);
    // Unknown reads "—" with its reason, never a blank or an added-up figure.
    for (const label of ['Invoiced', 'Paid', 'Unpaid']) {
      expect(money.getByText(label).closest('div')!).toHaveTextContent(new RegExp(`^${label}—$`));
    }
    expect(within(order).getByText('Invoices on this order are in more than one currency, so they are not added up.')).toBeInTheDocument();
  });

  it('AC-SET-005 #2204 a fully paid tax-exclusive order invoice reads Paid + Unpaid = Invoiced, all including tax', () => {
    h.invoices = { data: [
      { id: 'si-excl', work_order_id: 'wo-1', status: 'Paid', currency: 'USD', tax_treatment: 'exclusive', tax_amount: 11_000, amount: 100_000, erp_outstanding_amount: 0, si_number: 'INV-EXCL' },
    ], isPending: false, isError: false, refetch: vi.fn() };
    renderTab();

    const figures = within(screen.getByTestId('wo-money-wo-1'));
    expect(within(figures.getByText('Invoiced').closest('div')!).getByText('111,000')).toBeInTheDocument();
    expect(within(figures.getByText('Paid').closest('div')!).getByText('111,000')).toBeInTheDocument();
    expect(within(figures.getByText('Unpaid').closest('div')!).getByText('0')).toBeInTheDocument();
  });

  it('AC-SET-006 #2204 a customer order never adds overdue balances in two currencies', () => {
    h.invoices = { data: [
      { id: 'si-usd', work_order_id: 'wo-1', status: 'Unpaid', currency: 'USD', tax_treatment: 'inclusive', tax_amount: 0, amount: 330_000, erp_outstanding_amount: 250_000, erp_due_date: '2020-01-01', si_number: 'INV-USD' },
      { id: 'si-eur', work_order_id: 'wo-1', status: 'Unpaid', currency: 'EUR', tax_treatment: 'inclusive', tax_amount: 0, amount: 70_000, erp_outstanding_amount: 70_000, erp_due_date: '2020-01-01', si_number: 'INV-EUR' },
    ], isPending: false, isError: false, refetch: vi.fn() };
    renderTab();

    const order = screen.getByTestId('customer-order-wo-1');
    expect(within(order).getByTestId('wo-overdue-wo-1')).toHaveTextContent(/^Overdue—$/);
    expect(order).not.toHaveTextContent('320,000');
  });

  it('AC-SET-002 #2204 customer-order figures settle tax-exclusive and tax-inclusive invoices on one gross basis', async () => {
    h.invoices = { data: [
      { id: 'si-excl', work_order_id: 'wo-1', status: 'Unpaid', currency: 'USD', tax_treatment: 'exclusive', tax_amount: 11_000, amount: 100_000, erp_outstanding_amount: 111_000, si_number: 'INV-EXCL' },
      { id: 'si-incl', work_order_id: 'wo-1', status: 'Paid', currency: 'USD', tax_treatment: 'inclusive', tax_amount: 11_000, amount: 111_000, erp_outstanding_amount: 0, si_number: 'INV-INCL' },
    ], isPending: false, isError: false, refetch: vi.fn() };
    renderTab();

    const figures = within(screen.getByTestId('wo-money-wo-1'));
    // Gross 222,000 less 111,000 owed: 111,000 settled (amount-minus-balance read 100,000).
    expect(within(figures.getByText('Invoiced').closest('div')!).getByText('222,000')).toBeInTheDocument();
    expect(within(figures.getByText('Paid').closest('div')!).getByText('111,000')).toBeInTheDocument();
    expect(within(figures.getByText('Unpaid').closest('div')!).getByText('111,000')).toBeInTheDocument();

    const order = screen.getByTestId('customer-order-wo-1');
    await userEvent.click(within(order).getByRole('button', { name: 'Open invoice INV-EXCL' }));
    const drawer = within(screen.getByRole('dialog'));
    // The unpaid exclusive invoice reads nothing paid, never a negative tax-sized "paid".
    expect(within(drawer.getByText('Paid').closest('div')!).getByText(/\$0\b/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/-\$11,000|\$-11,000/);
    expect(within(drawer.getByText('Unpaid', { selector: 'dt *' }).closest('div')!).getByText('$111,000')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(within(order).getByRole('button', { name: 'Open invoice INV-INCL' }));
    const inclusive = within(screen.getByRole('dialog'));
    expect(within(inclusive.getByText('Paid', { selector: 'dt *' }).closest('div')!).getByText('$111,000')).toBeInTheDocument();
    expect(within(inclusive.getByText('Unpaid', { selector: 'dt *' }).closest('div')!).getByText('$0')).toBeInTheDocument();
  });

  it('M17 empty register explains client PO drawdown without showing zero billing totals', () => {
    h.list.data = [];
    renderTab('Admin');

    expect(screen.getByText(/No work orders yet\. Create one on the Work orders tab/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Work orders' })).toBeInTheDocument();
    expect(screen.queryByTestId('wo-billing-summary')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wo-billing-total-still')).not.toBeInTheDocument();
  });

  it('AC-S15-003 loading work orders keep the loading state, never the empty first-use state', () => {
    h.list = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    renderTab();

    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByText(/No customer orders yet\. Client purchase orders/)).not.toBeInTheDocument();
  });

  it('AC-S15-003 failed work-order reads keep a retry state, never the empty first-use state', () => {
    h.list = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    renderTab();

    expect(screen.getByText('Couldn’t load the work orders')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByText(/No customer orders yet\. Client purchase orders/)).not.toBeInTheDocument();
  });

  it('AC-1402 keeps each order money summary tied to invoice balances', async () => {
    h.invoices = { data: [
      { currency: 'USD', tax_treatment: 'inclusive', tax_amount: 0, id: 'si-paid', work_order_id: 'wo-1', status: 'Paid', amount: 330_000, erp_outstanding_amount: 0, si_number: 'INV-PAID' },
    ], isPending: false, isError: false, refetch: vi.fn() };
    h.claims = [{ id: 'si-paid', work_order_id: 'wo-1', kind: 'down_payment', withdrawn_at: null,
      down_payment_amount: 330_000, gross_amount: 330_000, invoice: { status: 'Paid', si_number: 'INV-PAID', amount: 330_000 } }];
    h.projectBilling.data = { currency: 'USD', contractNet: 500_000, workBilled: 0, dpBilled: 330_000, dpRecovered: 0,
      notSubmitted: 0, assessment: null, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 0, contractLines: [] };
    renderTab();
    const figures = within(screen.getByTestId('wo-money-wo-1'));
    expect(figures.getByText('Invoiced')).toBeInTheDocument();
    expect(figures.getByText('Paid')).toBeInTheDocument();
    expect(figures.getAllByText('330,000')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Claims & down payment' })).toBeInTheDocument();
    expect(screen.getByText('Down payment held')).toBeInTheDocument();
    expect(within(screen.getByText('Down payment held').parentElement!).getByText('$330,000')).toBeInTheDocument();
  });

  it('AC-BWO-004 Finance gets Invoice on an Issued work order with something left; it opens the dialog with what is left', async () => {
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: /^Raise invoice/ }));
    expect(await screen.findByTestId('invoice-modal')).toHaveTextContent('wo-1|80000|c-1');
  });

  it('AC-BWO-004 a Closed work order with something left can still be invoiced (DD-BWO-7)', () => {
    h.list.data = [wo({ status: 'Closed' })];
    h.billing.data = [bill({ status: 'Closed' })];
    renderTab();
    expect(screen.getByRole('button', { name: /^Raise invoice/ })).toBeInTheDocument();
  });

  it.each([
    ['a Project Manager', () => {}, 'Project Manager' as Role, 'c-1'],
    ['an Engineer', () => {}, 'Engineer' as Role, 'c-1'],
    ['no project client', () => {}, 'Finance' as Role, null],
    ['nothing left', () => { h.billing.data = [bill({ remaining: 0, pending: 0 })]; }, 'Finance' as Role, 'c-1'],
    ['a Draft work order', () => { h.list.data = [wo({ status: 'Draft' })]; h.billing.data = [bill({ status: 'Draft', invoiced: 0, pending: 0, remaining: 500_000, lineCount: 0 })]; }, 'Finance' as Role, 'c-1'],
    ['figures that cannot be totalled', () => { h.billing.data = [bill({ figuresComplete: false })]; }, 'Finance' as Role, 'c-1'],
  ])('AC-BWO-004 no Invoice for %s', (_label, arrange, role, clientId) => {
    arrange();
    renderTab(role, clientId);
    expect(screen.queryByRole('button', { name: /^Raise invoice/ })).toBeNull();
  });

  it('#913 an undecidable revenue mode (undefined — the routing cache is not synced yet) offers no Invoice action', () => {
    h.mode = undefined;
    renderTab();
    expect(screen.queryByRole('button', { name: /^Raise invoice/ })).toBeNull();
  });

  it('#913 ownership loaded but repository route not ready offers no Invoice action', () => {
    h.routeReady = false;
    renderTab();
    expect(screen.queryByRole('button', { name: /^Raise invoice/ })).toBeNull();
  });

  it('#913 an org where PMO owns revenue gets Invoice too — the same dialog, the same remaining', async () => {
    h.mode = 'native';
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: /^Raise invoice/ }));
    expect(await screen.findByTestId('invoice-modal')).toHaveTextContent('wo-1|80000|c-1');
  });

  it('#913 an ERP-owned org reports the created draft by its ERP number', async () => {
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: /^Raise invoice/ }));
    await userEvent.click(screen.getByRole('button', { name: 'modal-created-numbered' }));
    const toast = await findToastAnnouncement('status', 'Draft invoice created');
    expect(toast).not.toHaveTextContent('submit it from Sales Invoices');
    expect(screen.getByRole('link', { name: 'Open draft' })).toHaveAttribute('href', '/sales-invoices/si-erp-returned');
    expect(screen.getByText('Draft created. A different Finance or Admin user must submit it.')).toBeInTheDocument();
  });

  it('AC-991-003 Indonesian ERP draft handoff names the invoice submission action', async () => {
    await financeTestI18n.changeLanguage('id');
    try {
      h.role = 'Finance';
      render(
        <FinanceI18nTestProvider>
          <MemoryRouter>
            <ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" /></ToastProvider>
          </MemoryRouter>
        </FinanceI18nTestProvider>,
      );
      await userEvent.click(screen.getByRole('button', { name: /^Tagih/ }));
      await userEvent.click(screen.getByRole('button', { name: 'modal-created-numbered' }));
      expect(screen.getByText('Draf dibuat. Pengguna Finance atau Admin lain harus mengajukan invoice ini.')).toBeInTheDocument();
    } finally {
      await financeTestI18n.changeLanguage('en');
    }
  });

  it('#913 a PMO-native draft is named by its work order and routed to a second person for approval', async () => {
    h.mode = 'native';
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: /^Raise invoice/ }));
    await userEvent.click(screen.getByRole('button', { name: 'modal-created-unnamed' }));
    const toast = await findToastAnnouncement('status', 'Draft invoice created in PMO');
    expect(toast).not.toHaveTextContent('approves it from Sales Invoices');
    expect(screen.getByRole('link', { name: 'Open draft' })).toHaveAttribute('href', '/sales-invoices/si-native-returned');
    expect(screen.getByText('Draft created. A different Finance or Admin user must approve it.')).toBeInTheDocument();
  });

  it('AC-BWO-004 an Engineer sees no sales-invoice totals or invoice actions', () => {
    renderTab('Engineer', 'c-1', null, '/projects/p1/work-orders?open=si-orphan&openType=workOrderInvoice');
    const order = screen.getByTestId('customer-order-wo-1');
    expect(order).not.toHaveTextContent('Invoiced');
    expect(order).not.toHaveTextContent('Paid');
    expect(within(order).queryByTestId('wo-value-wo-1')).not.toBeInTheDocument();
    expect(within(order).queryByTestId('wo-closing-wo-1')).not.toBeInTheDocument();
    expect(within(order).queryByRole('button', { name: /^Raise invoice/ })).toBeNull();
  });

  it('AC-1402 a failed invoice read never renders zero money totals', () => {
    h.invoices = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    renderTab();
    const order = screen.getByTestId('customer-order-wo-1');
    expect(order).not.toHaveTextContent('Invoiced $0');
    expect(order).not.toHaveTextContent('Paid $0');
    expect(within(order).getByText('Invoice figures could not be loaded.')).toBeInTheDocument();
    expect(within(order).getByRole('button', { name: 'Retry invoice figures' })).toBeInTheDocument();
  });

  it('AC-1402 keeps orderless invoices visible and opens their detail drawer', async () => {
    h.list.data = [];
    h.invoices = { data: [{ tax_treatment: 'inclusive', tax_amount: 0, id: 'si-orphan', work_order_id: null, status: 'Unpaid', amount: 12_345.6,
      erp_outstanding_amount: 2_345.6, si_number: 'INV-ORPHAN', invoice_date: '2026-10-04', currency: 'USD' }],
    isPending: false, isError: false, refetch: vi.fn() };
    const user = userEvent.setup();
    renderTab();

    const section = screen.getByRole('region', { name: 'Invoices without a customer order' });
    expect(within(section).getByRole('table', { name: 'Invoices without a customer order' })).toBeInTheDocument();
    const openButtons = within(section).getAllByRole('button', { name: 'Open invoice INV-ORPHAN' });
    expect(openButtons.length).toBeGreaterThan(0);
    expect(within(section).getAllByText(formatDay('2026-10-04')).length).toBeGreaterThan(0);
    expect(within(section).getAllByText('$12,346').length).toBeGreaterThan(0);
    expect(within(section).getAllByText('$10,000').length).toBeGreaterThan(0);
    expect(within(section).getAllByText('$2,346').length).toBeGreaterThan(0);
    expect(section).toHaveTextContent('Unpaid');
    // Every amount names its currency in whole units: no decimals.
    expect(section.textContent).not.toMatch(/\.00/);
    await user.click(openButtons[0]);
    expect(within(screen.getByRole('dialog')).getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/sales-invoices/si-orphan');
    expect(screen.getByTestId('route-search')).toHaveTextContent('open=si-orphan&openType=workOrderInvoice');
  });

  it('AC-1402 opens the invoice detail drawer from its status pill', async () => {
    h.invoices = { data: [{ tax_treatment: 'inclusive', tax_amount: 0, id: 'si-direct', work_order_id: 'wo-1', status: 'Unpaid', amount: 12_000,
      erp_outstanding_amount: 8_000, si_number: 'INV-DIRECT', invoice_date: '2026-10-05', currency: 'USD' }],
    isPending: false, isError: false, refetch: vi.fn() };
    renderTab();

    await userEvent.click(screen.getByRole('button', { name: 'Open invoice INV-DIRECT' }));
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/sales-invoices/si-direct');
    expect(screen.getByTestId('route-search')).toHaveTextContent('open=si-direct&openType=workOrderInvoice');
  });

  it('AC-1402 omits unknown invoice figures and offers one retry for the order block', async () => {
    h.invoices = { data: [{ tax_treatment: 'inclusive', tax_amount: 0, id: 'si-unknown', work_order_id: 'wo-1', status: 'Unpaid', amount: 12_000,
      erp_outstanding_amount: null, si_number: 'INV-UNKNOWN', currency: 'USD' }],
    isPending: false, isError: false, refetch: vi.fn() };
    renderTab();

    const order = screen.getByTestId('customer-order-wo-1');
    expect(order).not.toHaveTextContent('Unpaid balance pending');
    expect(within(order).getByText('Invoice figures are incomplete.')).toBeInTheDocument();
    expect(within(order).getAllByRole('button', { name: 'Retry invoice figures' })).toHaveLength(1);
    await userEvent.click(within(order).getByRole('button', { name: 'Retry invoice figures' }));
    expect(h.invoices.refetch).toHaveBeenCalledTimes(1);
  });

  it('AC-1402 hides invoice rows and every money figure from an Engineer', () => {
    h.invoices = { data: [{ tax_treatment: 'inclusive', tax_amount: 0, id: 'si-orphan', work_order_id: null, status: 'Paid', amount: 12_000,
      erp_outstanding_amount: 0, si_number: 'INV-PRIVATE', currency: 'USD' }],
    isPending: false, isError: false, refetch: vi.fn() };
    renderTab('Engineer');

    expect(screen.queryByText('INV-PRIVATE')).not.toBeInTheDocument();
    expect(within(screen.getByTestId('customer-order-wo-1')).queryByText(/Invoiced|Paid|Unpaid/)).not.toBeInTheDocument();
  });

  it('AC-1402 leaves paid and unpaid unknown without offering Retry when accounting has no balance', () => {
    h.list.data = [];
    h.invoices = { data: [{ currency: 'USD', tax_treatment: 'inclusive', tax_amount: 0, id: 'si-orphan', work_order_id: null, status: 'Paid', amount: 12_000,
      erp_outstanding_amount: null, si_number: 'INV-ORPHAN' }], isPending: false, isError: false, refetch: vi.fn() };
    renderTab();

    const section = screen.getByRole('region', { name: 'Invoices without a customer order' });
    expect(within(section).getByText('Paid and unpaid amounts will appear once the accounting system reports an invoice balance.')).toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    // An unknown balance is not a column of dashes: the Paid and Unpaid columns drop out, the note above
    // says why, and the row never shows a 0.
    const table = within(section).getByRole('table', { name: 'Invoices without a customer order' });
    const row = within(table).getByRole('row', { name: /INV-ORPHAN/ });
    const headers = [...table.querySelectorAll('thead th')].map((header) => header.textContent ?? '');
    expect(headers.some((header) => header.startsWith('Paid'))).toBe(false);
    expect(headers.some((header) => header.startsWith('Unpaid'))).toBe(false);
    expect(row).not.toHaveTextContent(/\b0\b/);
    expect(row).toHaveTextContent('12,000');
  });

  it('AC-1402 offers Retry for an orderless invoice query error', () => {
    h.list.data = [];
    h.invoices = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    renderTab();

    const section = screen.getByRole('region', { name: 'Invoices without a customer order' });
    expect(within(section).getByText('Invoice figures could not be loaded.')).toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('#3630 draws no section on a project with customer orders while the invoices read is held, so nothing comes and goes', () => {
    h.invoices = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    renderTab();
    expect(screen.queryByRole('region', { name: 'Invoices without a customer order' })).not.toBeInTheDocument();
  });

  it('#3630 keeps the section on a project with customer orders when the invoices read fails, and Retry reads the invoices only', async () => {
    h.invoices = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    renderTab();
    const section = screen.getByRole('region', { name: 'Invoices without a customer order' });
    expect(within(section).getByText('Invoice figures could not be loaded.')).toBeInTheDocument();
    await userEvent.click(within(section).getByRole('button', { name: 'Retry' }));
    expect(h.invoices.refetch).toHaveBeenCalledTimes(1);
    expect(h.list.refetch).not.toHaveBeenCalled();
  });

  it('#3630 draws no section when the invoices are read and each one has a customer order', () => {
    h.invoices = { data: [], isPending: false, isError: false, refetch: vi.fn() };
    renderTab();
    expect(screen.queryByRole('region', { name: 'Invoices without a customer order' })).not.toBeInTheDocument();
  });
});

describe('WorkOrdersTab — a claim is billed in PMO when no ERP owns revenue (#2465, AC-PBL-NAT-004)', () => {
  const FACTS = { currency: 'USD', contractNet: 500_000, workBilled: 0, dpBilled: 0, dpRecovered: 0, notSubmitted: 0,
    assessment: null, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 0, contractLines: [] };
  const claim = (id: string, over: Record<string, unknown> = {}) => ({ id, kind: 'progress', created_at: '2026-06-01T00:00:00Z', withdrawn_at: null,
    gross_amount: 10_000, dp_recovery_amount: 2_000, invoice: null,
    evidence: [{ id: `e-${id}`, document_id: 'doc-1', document_status: 'Issued', document_revision: 'A' }], lines: [], ...over });
  beforeEach(() => {
    h.projectBilling = { data: FACTS, isPending: false, isError: false, refetch: vi.fn() };
    h.claims = [claim('claim-1')];
    h.mode = 'native'; h.erpConnected = false;
  });
  const rowActions = async (user: ReturnType<typeof userEvent.setup>) => {
    const claims = screen.getByRole('table', { name: 'Claims & down payment' });
    await user.click(within(claims).getByRole('button', { name: 'Row actions' }));
  };

  describe('document evidence in the claim drawer', () => {
    const evidenceClaim = () => [{ id: 'cl-1', work_order_id: 'wo-1', kind: 'progress', withdrawn_at: null, created_at: '2026-10-01T00:00:00Z',
      down_payment_amount: null, gross_amount: 100_000, dp_recovery_amount: 0, invoice: null,
      evidence: [{ id: 'ev-1', document_id: 'doc-9', document_status: 'active', document_revision: 'A' }] }];

    it('document-preview AC-016 opens work-order claim evidence by its readable document title', async () => {
      h.claims = evidenceClaim();
      h.documents = { data: [{ id: 'doc-9', title: 'Site report', status: 'Issued', file_path: 'org/p/doc-9/r.pdf', source: 'upload' }], isPending: false, isError: false, refetch: vi.fn() };
      const open = vi.fn<DocumentViewerApi['open']>();
      renderTab('Finance', 'c-1', null, '/?open=cl-1&openType=workOrderClaim', null, open);
      expect(screen.queryByText('doc-9')).toBeNull();
      await userEvent.click(await screen.findByRole('button', { name: 'Preview Site report' }));
      expect(open).toHaveBeenCalledTimes(1);
      expect(open.mock.calls[0][0].key).toBe('project-document:doc-9');
    });

    it('document-preview AC-017 reports unavailable work-order evidence without a raw id', async () => {
      h.claims = evidenceClaim();
      renderTab('Finance', 'c-1', null, '/?open=cl-1&openType=workOrderClaim');
      expect(await screen.findByText('Document not available')).toBeInTheDocument();
      expect(screen.queryByText('doc-9')).toBeNull();
      expect(screen.queryByRole('button', { name: /Preview/ })).toBeNull();
    });
  });

  it('#2474 a claim row shows its gross, recovery and net in the project currency', () => {
    // Rupiah, not the platform default (USD), so a lost currency cannot pass.
    h.projectBilling = { ...h.projectBilling, data: { ...FACTS, currency: 'IDR' } };
    render(<MemoryRouter><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="IDR" clientId="c-1" showOrderList={false} /></ToastProvider></MemoryRouter>);

    const claims = screen.getByRole('table', { name: 'Claims & down payment' });
    const headers = within(claims).getAllByRole('columnheader');
    const { cells } = within(claims).getAllByRole<HTMLTableRowElement>('row')[1];
    const under = (name: string) => cells[headers.indexOf(within(claims).getByRole('columnheader', { name }))];
    expect(under('Gross')).toHaveTextContent(/^IDR 10,000$/);
    expect(under('DP recovery')).toHaveTextContent(/^IDR 2,000$/);
    expect(under('Net')).toHaveTextContent(/^IDR 8,000$/);
  });

  it('offers New claim, Attach evidence, Raise invoice and Withdraw to Finance with no ERP', async () => {
    const user = userEvent.setup();
    renderTab();
    expect(screen.getByRole('button', { name: 'New claim' })).toBeInTheDocument();
    await rowActions(user);
    for (const name of ['Attach evidence', 'Raise invoice', 'Withdraw']) expect(await screen.findByRole('menuitem', { name })).toBeInTheDocument();
  });

  it('creates the PMO invoice from the claim, naming a PMO Draft, and never calls the ERP raise', async () => {
    const user = userEvent.setup();
    renderTab();
    await rowActions(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Raise invoice' }));
    const dialog = screen.getByRole('dialog', { name: "Create this claim's invoice?" });
    expect(within(dialog).getByText(/A draft invoice is created in PMO/)).toBeInTheDocument();
    expect(within(dialog).getByTestId('raise-figures')).toHaveTextContent('Net');
    await user.click(within(dialog).getByRole('button', { name: 'Create invoice' }));
    expect(h.m.raiseNativeInvoice.mutateAsync).toHaveBeenCalledExactlyOnceWith('claim-1');
    expect(h.m.raiseInvoice.mutateAsync).not.toHaveBeenCalled();
    expect(await findToastAnnouncement('status', 'Invoice drafted in PMO')).toBeInTheDocument();
  });

  it('E13 AR-1 CF-FIN-3 start when the confirmation opens and are done after the invoice saves', async () => {
    let saved = () => {};
    h.m.raiseNativeInvoice.mutateAsync.mockReturnValue(new Promise<void>((resolve) => { saved = resolve; }));
    resetJobTap();
    const user = userEvent.setup();
    renderTab();
    await rowActions(user);
    expect(jobTap()).toEqual([]);
    await user.click(await screen.findByRole('menuitem', { name: 'Raise invoice' }));
    expect(jobTap()).toEqual(['started:AR-1', 'started:CF-FIN-3']);
    await user.click(screen.getByRole('button', { name: 'Create invoice' }));
    expect(h.m.raiseNativeInvoice.mutateAsync).toHaveBeenCalledTimes(1);
    expect(jobTap()).toEqual(['started:AR-1', 'started:CF-FIN-3']);
    await act(async () => saved());
    expect(jobTap()).toEqual(['started:AR-1', 'started:CF-FIN-3', 'done:AR-1', 'done:CF-FIN-3']);
  });

  it('E13 AR-1 CF-FIN-3 a refused invoice sends no done', async () => {
    h.m.raiseNativeInvoice.mutateAsync.mockRejectedValue(new Error('refused'));
    resetJobTap();
    const user = userEvent.setup();
    renderTab();
    await rowActions(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Raise invoice' }));
    await user.click(screen.getByRole('button', { name: 'Create invoice' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: "Create this claim's invoice?" })).toBeNull());
    expect(jobTap()).toEqual(['started:AR-1', 'started:CF-FIN-3']);
  });

  it('names a claim recovered in full in plain words', async () => {
    const { AppError } = await import('@/src/lib/appError');
    h.m.raiseNativeInvoice.mutateAsync.mockRejectedValue(new AppError('the invoice total must be above zero', 'invoice-total-invalid'));
    const user = userEvent.setup();
    renderTab();
    await rowActions(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Raise invoice' }));
    await user.click(within(screen.getByRole('dialog', { name: "Create this claim's invoice?" })).getByRole('button', { name: 'Create invoice' }));
    expect(await findToastAnnouncement('alert', "This claim's net is zero, so there is nothing to invoice. Withdraw it.")).toBeInTheDocument();
  });

  it.each([
    ['claim-already-invoiced', 'This claim already has an invoice.'],
    ['claim-erp-raise-in-flight', 'An invoice for this claim is still being raised in the ERP. Wait for it to finish.'],
  ])('names a %s refusal in plain words', async (code, words) => {
    const { AppError } = await import('@/src/lib/appError');
    h.m.raiseNativeInvoice.mutateAsync.mockRejectedValue(new AppError('refused', code as never));
    const user = userEvent.setup();
    renderTab();
    await rowActions(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Raise invoice' }));
    await user.click(within(screen.getByRole('dialog', { name: "Create this claim's invoice?" })).getByRole('button', { name: 'Create invoice' }));
    expect(await findToastAnnouncement('alert', words)).toBeInTheDocument();
  });

  it('#3151 names the billing stages the invoice still waits for, in the screen language, with no server text', async () => {
    const { AppError } = await import('@/src/lib/appError');
    h.m.raiseNativeInvoice.mutateAsync.mockRejectedValue(new AppError('complete every billing stage of this claim (with its documents) before raising its invoice', 'billing-stages-incomplete'));
    const user = userEvent.setup();
    renderTab();
    await rowActions(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Raise invoice' }));
    await user.click(within(screen.getByRole('dialog', { name: "Create this claim's invoice?" })).getByRole('button', { name: 'Create invoice' }));
    expect(await findToastAnnouncement('alert', 'stages left on claim-1: Job sheet')).toBeInTheDocument();
    expect(screen.queryByText(/complete every billing stage of this claim \(with/)).not.toBeInTheDocument();
  });

  it('keeps the ERP raise when the ownership read fails in an ERP-connected organisation (the route is not decided)', async () => {
    h.mode = 'native'; h.routeReady = false; h.erpConnected = true;
    const user = userEvent.setup();
    renderTab();
    await rowActions(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Raise invoice' }));
    const dialog = screen.getByRole('dialog', { name: "Raise this claim's invoice?" });
    await user.click(within(dialog).getByRole('button', { name: 'Create ERP invoice' }));
    expect(h.m.raiseInvoice.mutateAsync).toHaveBeenCalledTimes(1);
    expect(h.m.raiseNativeInvoice.mutateAsync).not.toHaveBeenCalled();
  });

  it('withdraws an open claim', async () => {
    const user = userEvent.setup();
    renderTab();
    await rowActions(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Withdraw' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Withdraw claim' }));
    expect(h.m.withdrawClaim.mutateAsync).toHaveBeenCalledExactlyOnceWith('claim-1');
  });

  it('leaves a time-and-materials claim to its own section: no Raise here', async () => {
    h.claims = [claim('tm-1', { kind: 'time_materials', dp_recovery_amount: 0 })];
    const user = userEvent.setup();
    renderTab();
    await rowActions(user);
    expect(await screen.findByRole('menuitem', { name: 'Attach evidence' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Raise invoice' })).toBeNull();
  });

  const openPanel = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: /^Open Progress claim/ }));
    return screen.findByRole('dialog', { name: 'Progress' });
  };
  const RAISED = { id: 'claim-1', status: 'Unpaid', si_number: 'INV-1', amount: 8000 };

  it('opens the claim after its route is set and closes it without reopening', async () => {
    const user = userEvent.setup();
    renderTab();
    const panel = await openPanel(user);
    expect(screen.getByTestId('route-search')).toHaveTextContent('openType=workOrderClaim');
    await user.click(within(panel).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Progress' })).not.toBeInTheDocument());
    expect(screen.getByTestId('route-search')).toBeEmptyDOMElement();
  });

  it('puts Raise invoice first in the row menu, and in the side panel, when the claim has evidence and is open', async () => {
    const user = userEvent.setup();
    renderTab();
    await rowActions(user);
    expect((await screen.findAllByRole('menuitem'))[0]).toHaveAccessibleName('Raise invoice');
    await user.keyboard('{Escape}');
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole('button', { name: 'Raise invoice' }));
    expect(screen.getByRole('dialog', { name: "Create this claim's invoice?" })).toBeInTheDocument();
  });

  it.each([
    ['has no evidence', { evidence: [] }, 'Attach evidence'],
    ['is withdrawn', { withdrawn_at: '2026-06-02T00:00:00Z' }, null],
    ['already has an invoice', { invoice: RAISED }, null],
  ])('offers no Raise in the row menu or the side panel when the claim %s', async (_n, over, instead) => {
    h.claims = [claim('claim-1', over)];
    const user = userEvent.setup();
    renderTab();
    const menu = within(screen.getByRole('table', { name: 'Claims & down payment' })).queryByRole('button', { name: 'Row actions' });
    if (menu) { await user.click(menu); expect(screen.queryByRole('menuitem', { name: 'Raise invoice' })).toBeNull(); await user.keyboard('{Escape}'); }
    const panel = await openPanel(user);
    expect(within(panel).queryByRole('button', { name: 'Raise invoice' })).toBeNull();
    if (instead) expect(within(panel).getByRole('button', { name: instead })).toBeInTheDocument();
  });

  it('offers no Raise in the side panel for a time-and-materials claim, or to a Project Manager', async () => {
    h.claims = [claim('tm-1', { kind: 'time_materials', dp_recovery_amount: 0 })];
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole('button', { name: /^Open Progress claim/ }));
    expect(within(await screen.findByRole('dialog', { name: 'Progress' })).queryByRole('button', { name: 'Raise invoice' })).toBeNull();
    cleanup();
    h.claims = [claim('claim-1')];
    renderTab('Project Manager');
    expect(within(await openPanel(user)).queryByRole('button', { name: 'Raise invoice' })).toBeNull();
  });

  it('offers the ERP raise from the side panel when an ERP owns revenue', async () => {
    h.mode = 'erp'; h.erpConnected = true;
    const user = userEvent.setup();
    renderTab();
    await user.click(within(await openPanel(user)).getByRole('button', { name: 'Raise invoice' }));
    expect(screen.getByRole('dialog', { name: "Raise this claim's invoice?" })).toBeInTheDocument();
  });

  it('says evidence is needed first only while an open claim lacks it', () => {
    const note = /Claims need evidence attached before an invoice draft can be raised/;
    renderTab();
    expect(screen.queryByText(note)).toBeNull();
    cleanup();
    h.claims = [claim('claim-1'), claim('claim-2', { evidence: [] })];
    renderTab();
    expect(screen.getByText(note)).toBeInTheDocument();
    cleanup();
    h.claims = [claim('claim-2', { evidence: [], withdrawn_at: '2026-06-02T00:00:00Z' }), claim('claim-3', { evidence: [], invoice: RAISED })];
    renderTab();
    expect(screen.queryByText(note)).toBeNull();
  });

  it('offers nothing to a Project Manager, with no client, or before the revenue route is decided', () => {
    renderTab('Project Manager');
    expect(screen.queryByRole('button', { name: 'New claim' })).toBeNull();
    cleanup();
    renderTab('Finance', null);
    expect(screen.queryByRole('button', { name: 'New claim' })).toBeNull();
    cleanup();
    h.routeReady = false;
    renderTab();
    expect(screen.queryByRole('button', { name: 'New claim' })).toBeNull();
  });

  it('keeps the ERP raise, with its own words, when an ERP owns revenue', async () => {
    h.mode = 'erp'; h.erpConnected = true;
    const user = userEvent.setup();
    renderTab();
    await rowActions(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Raise invoice' }));
    const dialog = screen.getByRole('dialog', { name: "Raise this claim's invoice?" });
    await user.click(within(dialog).getByRole('button', { name: 'Create ERP invoice' }));
    expect(h.m.raiseInvoice.mutateAsync).toHaveBeenCalledTimes(1);
    expect(h.m.raiseNativeInvoice.mutateAsync).not.toHaveBeenCalled();
  });
});

describe('WorkOrdersTab — billing by work order: restored oracles (AC-BWO-003/004, AC-UNB-002, NFR-BWO-005)', () => {
  // The per-order Invoiced/Paid figures read the project's invoices; this fixture matches the server billing row
  // (invoiced 330,000 · paid 100,000 · draft 90,000 · still to invoice 80,000).
  const invoicesMatchingBill = () => ({
    data: [{ tax_treatment: 'inclusive', tax_amount: 0, id: 'si-1', work_order_id: 'wo-1', status: 'Unpaid', amount: 330_000, erp_outstanding_amount: 230_000, si_number: 'INV-1', currency: 'USD' }],
    isPending: false, isError: false, refetch: vi.fn(),
  });

  it("AC-BWO-004 Finance sees the work order's billing status with invoiced, paid and still to invoice", () => {
    h.invoices = invoicesMatchingBill();
    renderTab();
    const order = screen.getByTestId('customer-order-wo-1');
    expect(within(order).getByText('Partly invoiced')).toBeInTheDocument();
    const figures = within(screen.getByTestId('wo-money-wo-1'));
    expect(figures.getByText('Invoiced').closest('dt')!.parentElement).toHaveTextContent('330,000');
    expect(figures.getByText('Paid').closest('dt')!.parentElement).toHaveTextContent('100,000');
    expect(within(order).getByText('Still to invoice 80,000')).toBeInTheDocument();
  });

  it('#2204 an incomplete same-currency billing projection never exposes calculated order totals', () => {
    h.billing.data = [bill({ figuresComplete: false, problems: [{ recordId: 'si-9', number: 'INV-9', cause: 'no-amount', currency: 'USD' }] })];
    h.invoices = { data: [{ id: 'si-1', work_order_id: 'wo-1', status: 'Paid', currency: 'USD', tax_treatment: 'inclusive', tax_amount: 0, amount: 100, erp_outstanding_amount: 0, si_number: 'INV-1' }], isPending: false, isError: false, refetch: vi.fn() };
    renderTab();
    const order = screen.getByTestId('customer-order-wo-1');
    const figures = within(screen.getByTestId('wo-money-wo-1'));
    for (const label of ['Invoiced', 'Paid', 'Unpaid', 'Still to invoice']) expect(figures.queryByText(label)).not.toBeInTheDocument();
    expect(order).toHaveTextContent('INV-9 has no amount');
    expect(within(order).queryByRole('button', { name: /Raise invoice/ })).not.toBeInTheDocument();
  });

  it('SUB-C the always-on summary note is gone, but the incomplete-totals note stays', () => {
    const { unmount } = renderTab();
    expect(screen.queryByText(/Issued and closed work orders, less what has been invoiced/)).toBeNull();
    unmount();
    h.billing.data = [bill({ figuresComplete: false, problems: [{ recordId: 'si-9', number: 'ACC-SINV-9', cause: 'no-amount', currency: 'USD' }] })];
    renderTab();
    expect(screen.getByText(/has no amount or is in another currency/)).toBeInTheDocument();
  });

  it('AC-BWO-004 an incl.-PPN work order shows the net value its billing figures reconcile against', async () => {
    h.list.data = [wo({ order_value: 555_000, tax_treatment: 'inclusive', tax_amount: 55_000 })];
    h.billing.data = [bill({ orderNet: 500_000 })];
    renderTab();
    await userEvent.hover(screen.getByRole('button', { name: /^Raise invoice/ }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Net value 500,000');
  });

  it('AC-BWO-004 an excl.-PPN work order needs no net line — its order value already is the net', () => {
    renderTab();
    expect(screen.getByTestId('customer-order-wo-1')).not.toHaveTextContent('Net value');
  });

  it("AC-BWO-004 a work order that can't be totalled names the invoice and the cause", () => {
    h.billing.data = [bill({
      figuresComplete: false,
      problems: [
        { recordId: 'si-9', number: 'ACC-SINV-9', cause: 'no-amount', currency: 'USD' },
        { recordId: 'si-7', number: 'ACC-SINV-7', cause: 'other-currency', currency: 'EUR' },
        { recordId: 'pc-1', number: null, cause: 'no-amount', currency: 'USD' },
      ],
    })];
    renderTab();
    const order = screen.getByTestId('customer-order-wo-1');
    expect(within(order).getByText("Can't total")).toBeInTheDocument();
    expect(order).toHaveTextContent('ACC-SINV-9 has no amount');
    expect(order).toHaveTextContent('ACC-SINV-7 is in EUR');
    expect(order).toHaveTextContent('An invoice has no amount');
    expect(order).not.toHaveTextContent('Still to invoice');
  });

  it.each([
    ['Paid', bill({ invoiced: 500_000, pending: 0, paid: 500_000, remaining: 0, unpaidCount: 0 }), 'Fully paid'],
    ['Fully invoiced', bill({ invoiced: 500_000, pending: 0, remaining: 0, unpaidCount: 2 }), 'Fully invoiced'],
    ['Awaiting submission', bill({ invoiced: 0, pending: 500_000, paid: 0, remaining: 0, unpaidCount: 0 }), 'Awaiting submission'],
    ['Not invoiced', bill({ invoiced: 0, pending: 0, paid: 0, remaining: 500_000, lineCount: 0, unpaidCount: 0 }), 'Not invoiced'],
    ["Can't total", bill({ figuresComplete: false }), "Can't total"],
  ])('AC-BWO-004 shows %s', (_label, row, pill) => {
    h.billing.data = [row];
    renderTab();
    expect(within(screen.getByTestId('customer-order-wo-1')).getByText(pill)).toBeInTheDocument();
  });

  it("AC-BWO-003 a work order covered only by a draft reads Awaiting submission with the draft amount — never 'Fully invoiced'", () => {
    h.billing.data = [bill({ invoiced: 0, pending: 500_000, paid: 0, remaining: 0, unpaidCount: 0 })];
    renderTab();
    const order = within(screen.getByTestId('customer-order-wo-1'));
    expect(order.getByText('Awaiting submission')).toBeInTheDocument();
    expect(order.queryByText('Fully invoiced')).toBeNull();
    // L6/C4: "Not yet submitted" and its amount are said once, in the billing summary.
    expect(screen.getByTestId('wo-billing-total-draft')).toHaveTextContent('500,000');
  });

  it('AC-BWO-003 the awaiting-submission pill reads in Bahasa', async () => {
    h.billing.data = [bill({ invoiced: 0, pending: 500_000, paid: 0, remaining: 0, unpaidCount: 0 })];
    await financeTestI18n.changeLanguage('id');
    try {
      h.role = 'Finance';
      render(<MemoryRouter><FinanceI18nTestProvider><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" /></ToastProvider></FinanceI18nTestProvider></MemoryRouter>);
      expect(within(screen.getByTestId('customer-order-wo-1')).getByText('Menunggu dikirim')).toBeInTheDocument();
    } finally {
      await financeTestI18n.changeLanguage('en');
    }
  });

  const renderBahasaTab = () => { h.role = 'Finance'; return render(<MemoryRouter><FinanceI18nTestProvider><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" /></ToastProvider></FinanceI18nTestProvider></MemoryRouter>); };

  it('an organisation where PMO owns billing reads no ERP in the empty claims card in Bahasa', async () => {
    h.mode = 'native';
    await financeTestI18n.changeLanguage('id');
    try {
      renderBahasaTab();
      expect(screen.getByText('Belum ada tagihan')).toBeInTheDocument();
      expect(screen.getByText('Satu tagihan menagih uang muka atau kuantitas yang diterima sebagai satu invoice.')).toBeInTheDocument();
      expect(screen.queryByText(/ERP/)).not.toBeInTheDocument();
    } finally {
      await financeTestI18n.changeLanguage('en');
    }
  });

  it('an ERP-owned organisation keeps the ERP wording in the empty claims card', async () => {
    h.mode = 'erp';
    await financeTestI18n.changeLanguage('id');
    try {
      renderBahasaTab();
      expect(screen.getByText('Satu tagihan menagih uang muka atau kuantitas yang diterima sebagai satu invoice ERP.')).toBeInTheDocument();
    } finally {
      await financeTestI18n.changeLanguage('en');
    }
  });

  it('AC-BWO-003 the summary leads with what is still to invoice', () => {
    h.list.data = [wo(), wo({ id: 'wo-2', wo_number: 'WO-2' })];
    h.billing.data = [bill(), bill({ workOrderId: 'wo-2' })];
    renderTab();
    const text = screen.getByTestId('wo-billing-summary').textContent ?? '';
    expect(text.indexOf('Still to invoice')).toBe(0);
    expect(text.indexOf('Still to invoice')).toBeLessThan(text.indexOf('Not yet submitted'));
  });

  it('AC-BWO-004 an over-invoiced work order states the excess', () => {
    h.billing.data = [bill({ remaining: -1_000 })];
    renderTab();
    const order = within(screen.getByTestId('customer-order-wo-1'));
    expect(order.getByText('Over-invoiced')).toBeInTheDocument();
    expect(order.getByText('Over by 1,000')).toBeInTheDocument();
  });

  it('AC-UNB-002 the project still-to-invoice total adds Issued and Closed work orders; an over-invoiced one adds nothing left', () => {
    h.list.data = [wo(), wo({ id: 'wo-2', status: 'Closed', wo_number: 'WO-2' }), wo({ id: 'wo-3', status: 'Draft', wo_number: null })];
    h.billing.data = [
      bill(),
      bill({ workOrderId: 'wo-2', status: 'Closed', invoiced: 105_000, pending: 0, paid: 0, remaining: -5_000 }),
      bill({ workOrderId: 'wo-3', status: 'Draft', invoiced: 0, pending: 0, paid: 0, remaining: 900_000, lineCount: 0, unpaidCount: 0 }),
    ];
    renderTab();
    expect(screen.getByTestId('wo-billing-total-still')).toHaveTextContent('80,000');
    expect(screen.getByTestId('wo-billing-total-still')).not.toHaveTextContent('980,000');
  });

  it('AC-UNB-002 one untotallable work order leaves the project totals out, never a partial sum', () => {
    h.list.data = [wo(), wo({ id: 'wo-2', wo_number: 'WO-2' })];
    h.billing.data = [bill(), bill({ workOrderId: 'wo-2', figuresComplete: false })];
    renderTab();
    expect(screen.queryByTestId('wo-billing-total-still')).toBeNull();
    expect(screen.queryByTestId('wo-billing-summary')).toBeNull();
    expect(within(screen.getByTestId('customer-order-wo-2')).getByText(/has no amount or is in another currency/)).toBeInTheDocument();
  });

  it('NFR-BWO-005 billing still loading shows a loading note, never zero invoiced or paid', () => {
    h.invoices = invoicesMatchingBill();
    h.billing = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    renderTab();
    const order = within(screen.getByTestId('customer-order-wo-1'));
    expect(order.getByText('Invoice figures are loading.')).toBeInTheDocument();
    expect(within(screen.getByTestId('wo-money-wo-1')).queryByText('Invoiced')).toBeNull();
    expect(within(screen.getByTestId('wo-money-wo-1')).queryByText('Paid')).toBeNull();
  });

  it('NFR-BWO-005 a failed billing read says so and offers Retry, never zeros', async () => {
    const refetch = vi.fn();
    h.invoices = invoicesMatchingBill();
    h.billing = { data: undefined, isPending: false, isError: true, refetch };
    renderTab();
    const order = within(screen.getByTestId('customer-order-wo-1'));
    expect(order.getByText("Couldn't load billing for these work orders")).toBeInTheDocument();
    expect(within(screen.getByTestId('wo-money-wo-1')).queryByText('Invoiced')).toBeNull();
    await userEvent.click(order.getByRole('button', { name: 'Retry invoice figures' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('AC-BWO-004 (SUB-C) "excl. PPN" is said once, on the Customer orders heading — never per order', () => {
    h.invoices = invoicesMatchingBill();
    renderTab();
    const basis = screen.getAllByTestId('wo-billing-basis');
    expect(basis).toHaveLength(1);
    expect(basis[0]).toHaveClass('whitespace-nowrap');
    expect(screen.getByRole('heading', { name: 'Customer orders' }).parentElement).toContainElement(basis[0]);
    expect(within(screen.getByTestId('customer-order-wo-1')).queryByTestId('wo-billing-basis')).toBeNull();
  });

  it('AC-BWO-004 what is still to invoice leads the order figures, ahead of invoiced and paid', () => {
    h.invoices = invoicesMatchingBill();
    renderTab();
    const text = screen.getByTestId('wo-money-wo-1').textContent ?? '';
    expect(text.indexOf('Still to invoice')).toBeGreaterThan(-1);
    expect(text.indexOf('Still to invoice')).toBeLessThan(text.indexOf('Invoiced'));
  });

  it('SUB-C invoiced, paid and unpaid appear only once something has been invoiced', () => {
    h.billing.data = [bill({ invoiced: 0, pending: 0, paid: 0, remaining: 500_000, lineCount: 0, unpaidCount: 0 })];
    renderTab();
    const figures = screen.getByTestId('wo-money-wo-1');
    expect(figures).toHaveTextContent('Still to invoice 500,000');
    expect(within(figures).queryByText('Invoiced')).toBeNull();
    expect(within(figures).queryByText('Paid')).toBeNull();
    expect(within(figures).queryByText('Unpaid')).toBeNull();
  });

  it('AC-BWO-003 the summary says nothing about drafts when nothing awaits submission', () => {
    h.billing.data = [bill({ pending: 0 })];
    renderTab();
    expect(screen.getByTestId('wo-billing-summary')).not.toHaveTextContent('Not yet submitted');
    expect(screen.queryByTestId('wo-billing-total-draft')).toBeNull();
  });

});

describe('WorkOrdersTab — billing actions', () => {







  it('AC-BWO-004 Raise invoice remains reachable in a narrow customer-order block', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ width: 346, height: 0, top: 0, left: 0, right: 346, bottom: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect,
    );
    try {
      renderTab();
      expect(screen.getAllByRole('button', { name: /^Raise invoice/ })).toHaveLength(1);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('AC-1402 / AC-CQ-020 exposes accepted quantity and opens history to prefill the claim flow', async () => {
    const allocation = { workOrderId: 'wo-1', boqItemId: 'boq-1', quantity: 100, claimedQuantity: 20, acceptedQuantity: 98, final: true };
    h.boq = { data: [{ id: 'boq-1', item_code: 'SURVEY', description: 'Survey route', unit: 'km', quantity: 100, rate: 1_000, earning_basis: 'unit_rate' }], isPending: false, isError: false, refetch: vi.fn() };
    h.orderLines = { data: [{ id: 'line-1', work_order_id: 'wo-1', boq_item_id: 'boq-1', quantity: 100 }], isPending: false, isError: false, refetch: vi.fn() };
    h.projectBilling = { data: {
      currency: 'USD', contractNet: 100_000, workBilled: 0, dpBilled: 0, dpRecovered: 0, notSubmitted: 0,
      assessment: null, claimedByBoqItem: { 'boq-1': 20 }, assessedByBoqItem: {}, earnedValue: 98_000,
      contractLines: [{ boqItemId: 'boq-1', earningBasis: 'unit_rate', lineNo: 1, orderedQuantity: 100,
        acceptedQuantity: 98, closedFinal: 0, earnedQuantity: 98, contractBalance: 0, allocations: [allocation] }],
    }, isPending: false, isError: false, refetch: vi.fn() };
    renderTab();
    expect(screen.getByTestId('contract-accepted-boq-1')).toHaveTextContent(/98\s*km/);
    const lineTrigger = screen.getByRole('button', { name: 'Open Survey route quantity history' });
    await userEvent.click(lineTrigger);
    const drawer = screen.getByRole('dialog');
    expect(screen.getByTestId('route-search')).toHaveTextContent('open=boq-1-wo-1&openType=workOrderLine');
    expect(within(drawer).getByText('Quantity history')).toBeInTheDocument();
    expect(drawer).toHaveTextContent(/Ordered\s*100 km/);
    expect(drawer).toHaveTextContent(/Delivered\s*98 km/);
    expect(drawer).toHaveTextContent(/Invoiced\s*20 km/);
    expect(drawer).toHaveTextContent(/Can invoice\s*78 km/);
    await userEvent.keyboard('{Escape}');
    expect(screen.getByTestId('route-search')).not.toHaveTextContent('open=');
    await userEvent.click(within(screen.getByTestId('customer-order-wo-1')).getByRole('button', { name: /^Raise invoice/ }));
    expect(await screen.findByLabelText('Bills')).toHaveTextContent('WO-1');
    expect(screen.getByLabelText(/SURVEY/)).toHaveValue('78');
  });

  it('AC-1402 starting from a confirmed BAST selects that work order and its accepted quantity', async () => {
    h.list.data = [wo(), wo({ id: 'wo-2', wo_number: 'WO-2', title: 'Phase 2 install' })];
    h.billing.data = [bill(), bill({ workOrderId: 'wo-2' })];
    h.boq = { data: [
      { id: 'boq-1', item_code: 'SURVEY', description: 'Survey route', unit: 'km', quantity: 1900, rate: 1000, earning_basis: 'unit_rate' },
      { id: 'boq-unallocated', item_code: 'MOB', description: 'Mobilisation', unit: 'lot', quantity: 1, rate: 1000, earning_basis: 'unit_rate' },
    ], isPending: false, isError: false, refetch: vi.fn() };
    h.orderLines = { data: [
      { id: 'allocation-a', work_order_id: 'wo-1', boq_item_id: 'boq-1', quantity: 1000 },
      { id: 'allocation-b', work_order_id: 'wo-2', boq_item_id: 'boq-1', quantity: 500 },
    ], isPending: false, isError: false, refetch: vi.fn() };
    const confirmedBast = (id: string, workOrderId: string, quantity: number) => ({
      id, org_id: 'org-1', project_id: 'p1', work_order_id: workOrderId,
      acceptance_date: '2026-11-01', is_final: false, prepared_by: 'u-pm', prepared_at: '2026-11-02T00:00:00Z',
      document_id: null, status: 'Confirmed', confirmed_by: 'u-finance', confirmed_at: '2026-11-03T00:00:00Z',
      confirm_basis: 'standard', withdrawn_at: null, note: null,
      lines: [{ acceptance_id: id, boq_item_id: 'boq-1', quantity }],
    }) as WorkOrderAcceptanceWithLines;
    h.acceptances = [confirmedBast('bast-a', 'wo-1', 997), confirmedBast('bast-b', 'wo-2', 200)];
    h.projectBilling = { data: {
      currency: 'USD', contractNet: 1_000_000, workBilled: 0, dpBilled: 0, dpRecovered: 0, notSubmitted: 0,
      assessment: null, claimedByBoqItem: { 'boq-1': 150 }, assessedByBoqItem: {}, earnedValue: 1_197_000,
      contractLines: [
        { boqItemId: 'boq-1', earningBasis: 'unit_rate', lineNo: 1, orderedQuantity: 1500,
          acceptedQuantity: 1197, closedFinal: 0, earnedQuantity: 1197, contractBalance: 400,
          allocations: [
            { workOrderId: 'wo-1', boqItemId: 'boq-1', quantity: 1000, claimedQuantity: 100, acceptedQuantity: 997, final: false },
            { workOrderId: 'wo-2', boqItemId: 'boq-1', quantity: 500, claimedQuantity: 50, acceptedQuantity: 200, final: false },
          ] },
        { boqItemId: 'boq-unallocated', earningBasis: 'unit_rate', lineNo: 2, orderedQuantity: 0,
          acceptedQuantity: 0, closedFinal: 0, earnedQuantity: 0, contractBalance: 0, allocations: [] },
      ],
    }, isPending: false, isError: false, refetch: vi.fn() };

    const user = userEvent.setup();
    renderTab();
    const orderA = within(screen.getByTestId('customer-order-wo-1'));
    await user.click(orderA.getByRole('button', { name: 'Start a claim from this BAST' }));

    expect(await screen.findByLabelText('Bills')).toHaveTextContent('WO-1');
    expect(screen.getByLabelText(/SURVEY/)).toHaveValue('897');

    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await user.click(within(screen.getByRole('alertdialog', { name: 'Discard your changes?' })).getByRole('button', { name: 'Discard' }));
    await user.click(screen.getByRole('button', { name: 'New claim' }));
    expect(screen.getByLabelText('Bills')).toHaveValue('');
    expect(screen.getByLabelText(/MOB/)).toHaveValue('');

    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await user.click(orderA.getByRole('button', { name: 'Start a claim from this BAST' }));
    expect(await screen.findByLabelText('Bills')).toHaveTextContent('WO-1');
    expect(screen.getByLabelText(/SURVEY/)).toHaveValue('897');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create claim' }));
    await waitFor(() => expect(h.m.createClaim.mutateAsync).toHaveBeenCalledWith({
      kind: 'progress', workOrderId: 'wo-1', lines: [{ boqItemId: 'boq-1', quantity: 897 }], recoverRemaining: false,
    }));
  });
});

describe('WorkOrdersTab — arriving from a dashboard link to one work order (#786 Discover)', () => {
  it('AC-UNB-005 the linked work order is highlighted, scrolled into view and focused', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    h.list.data = [wo(), wo({ id: 'wo-2', wo_number: 'WO-2', title: 'Phase 2 install' })];
    h.billing.data = [bill(), bill({ workOrderId: 'wo-2' })];
    renderTab('Finance', 'c-1', 'wo-2');
    const target = screen.getByRole('button', { name: 'View details for WO-2' }).closest('[data-wo-anchor]') as HTMLElement;
    await vi.waitFor(() => expect(target).toHaveFocus());
    expect(scrollIntoView).toHaveBeenCalled();
    expect(target).toHaveTextContent('WO-2');
    expect(screen.getByTestId('customer-order-wo-1')).toBeInTheDocument();
  });

  it('AC-UNB-005 an unknown or absent work order id leaves focus alone', () => {
    renderTab('Finance', 'c-1', 'wo-missing');
    expect(document.activeElement).toBe(document.body);
  });

  it('M15 gives dashboard links an anchor for Draft work orders too', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    h.list.data = [wo({ status: 'Draft' })];
    renderTab('Finance', 'c-1', 'wo-1');
    const target = screen.getByRole('link', { name: 'WO-1' }).closest('[data-wo-anchor]') as HTMLElement;
    await vi.waitFor(() => expect(target).toHaveFocus());
    expect(scrollIntoView).toHaveBeenCalled();
  });
});

describe('WorkOrdersTab — billing summary disclosure (M19)', () => {
  it('M19 shows the full billing summary and explicit no-assessment state on demand', async () => {
    h.projectBilling.data = {
      currency: 'USD', contractNet: 1_000_000, workBilled: 250_000, dpBilled: 100_000, dpRecovered: 25_000, notSubmitted: 40_000,
      assessment: null, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 0, contractLines: [],
    };
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByText('Billing summary details'));
    const disclosure = screen.getByTestId('work-orders-billing-detail');
    expect(disclosure).toHaveTextContent('Billed to date');
    expect(disclosure).toHaveTextContent('Contract value');
    expect(disclosure).toHaveTextContent('Contract not yet billed');
    expect(disclosure).toHaveTextContent('Claims raised, not yet submitted');
    expect(within(disclosure).getByText('No assessment yet')).toBeInTheDocument();
  });

  it('AC-CQ-020 exposes earned to date separately from the work-done gap when some work is billed', async () => {
    h.projectBilling.data = {
      currency: 'USD', contractNet: 200_000, workBilled: 30_000, dpBilled: 0, dpRecovered: 0, notSubmitted: 0,
      assessment: null, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 100_000,
      contractLines: [{
        boqItemId: 'boq-1', earningBasis: 'unit_rate', lineNo: 1, orderedQuantity: 10, acceptedQuantity: 2,
        closedFinal: 0, earnedQuantity: 2, contractBalance: 8, allocations: [],
      }],
    };
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByText('Billing summary details'));

    const gap = screen.getByTestId('claims-gap');
    expect(gap).toHaveTextContent('70,000');
    expect(screen.getByTestId('work-orders-earned')).toHaveTextContent('100,000');
    expect(screen.getByTestId('work-orders-earned')).toHaveTextContent('Earned to date');
    expect(gap).not.toHaveTextContent('100,000');
  });

  it('N13 billing ahead of the assessed work reads "Billed ahead of progress" with a positive amount, never a negative gap', () => {
    h.projectBilling.data = {
      currency: 'USD', contractNet: 1_000_000, workBilled: 310_000, dpBilled: 0, dpRecovered: 0, notSubmitted: 0,
      assessment: { month: '2026-10-01', pctComplete: 10 }, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 0, contractLines: [],
    };
    renderTab();
    const gap = screen.getByTestId('claims-gap');
    expect(gap).toHaveTextContent('Billed ahead of progress');
    expect(gap).toHaveTextContent('210,000');
    expect(gap).not.toHaveTextContent('-');
  });

  it('C4 (AC-PB-016) without an assessment the claims summary leaves the gap out — no "—" placeholder', () => {
    h.projectBilling.data = {
      currency: 'USD', contractNet: 1_000_000, workBilled: 250_000, dpBilled: 100_000, dpRecovered: 25_000, notSubmitted: 0,
      assessment: null, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 0, contractLines: [],
    };
    renderTab();
    expect(screen.queryByTestId('claims-gap')).toBeNull();
    expect(screen.getByText('Down payment held')).toBeInTheDocument();
  });
});

describe('WorkOrdersTab — days since acceptance (#1640)', () => {
  it('AC-WOMS-011 an aged work order card shows days since acceptance with its source; others show none', () => {
    h.list.data = [wo(), wo({ id: 'wo-2', wo_number: 'WO-2' })];
    h.billing.data = [bill(), bill({ workOrderId: 'wo-2' })];
    h.age = { data: [{ workOrderId: 'wo-1', anchorDate: '2026-10-22', days: 10 }], isPending: false, isError: false, refetch: vi.fn() };
    renderTab();
    expect(within(screen.getByTestId('customer-order-wo-1')).getByText('Days since acceptance, not invoiced: 10')).toBeInTheDocument();
    expect(within(screen.getByTestId('customer-order-wo-2')).queryByText(/Days since acceptance/)).toBeNull();
  });

  it('AC-WOMS-011 a role without billing visibility sees no age', () => {
    h.age = { data: [{ workOrderId: 'wo-1', anchorDate: '2026-10-22', days: 10 }], isPending: false, isError: false, refetch: vi.fn() };
    renderTab('Engineer');
    expect(screen.queryByText(/Days since acceptance/)).toBeNull();
  });
});

describe('WorkOrdersTab — #2103 per-row contract scans', () => {
  it('reads each contract line’s allocations a bounded number of times per render, not once per work order', () => {
    const ORDERS = 8;
    const LINES = 20;
    let allocationReads = 0;
    const contractLines = Array.from({ length: LINES }, (_, i) => {
      const allocations = [{ workOrderId: `wo-${i % ORDERS}`, boqItemId: `boq-${i % 5}`, quantity: 10, claimedQuantity: 0, acceptedQuantity: null, final: false }];
      const line: Record<string, unknown> = {
        boqItemId: `boq-${i % 5}`, earningBasis: 'unit_rate', lineNo: i + 1,
        orderedQuantity: 10, acceptedQuantity: 0, closedFinal: 0, earnedQuantity: 0, contractBalance: 10,
      };
      // The old render re-read every contract line's allocations once per visible order (ORDERS × LINES).
      Object.defineProperty(line, 'allocations', { get: () => { allocationReads += 1; return allocations; }, enumerable: true });
      return line;
    });
    h.list.data = Array.from({ length: ORDERS }, (_, i) => wo({ id: `wo-${i}`, wo_number: `WO-${i}` }));
    h.projectBilling = {
      data: {
        currency: 'USD', contractNet: 100_000, workBilled: 0, dpBilled: 0, dpRecovered: 0, notSubmitted: 0,
        assessment: null, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 0, contractLines,
      },
      isPending: false, isError: false, refetch: vi.fn(),
    };
    allocationReads = 0;
    renderTab('Finance');
    expect(screen.getAllByText('WO-7').length).toBeGreaterThan(0);
    expect(allocationReads).toBeLessThanOrEqual(LINES * 6);
  });
});

describe('WorkOrdersTab — Invoice this from the plan (#1640)', () => {
  const REFUSAL = "This work order can't be invoiced from here right now.";
  const NO_RIGHT = '“Raise invoice” did not open. Your role may not do it. Ask the project manager or an Admin.';
  const arrive = (role: Role = 'Finance', clientId: string | null = 'c-1', arrange: () => void = () => {}) => {
    h.list.data = [wo(), wo({ id: 'wo-2', wo_number: 'WO-2' })];
    h.billing.data = [bill(), bill({ workOrderId: 'wo-2', remaining: 40_000 })];
    arrange();
    return renderTab(role, clientId, 'wo-2', '/?wo=wo-2&invoice=1', 'wo-2');
  };

  const BOQ = [{ id: 'boq-1', item_code: 'SURVEY', description: 'Survey route', unit: 'km', quantity: 100, rate: 1_000, earning_basis: 'unit_rate' }];
  const LINE = { id: 'line-1', work_order_id: 'wo-2', boq_item_id: 'boq-1', quantity: 100 };
  const billingWith = (contractLines: unknown[]) => ({ data: {
    currency: 'USD', contractNet: 100_000, workBilled: 0, dpBilled: 0, dpRecovered: 0, notSubmitted: 0,
    assessment: null, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 98_000, contractLines,
  }, isPending: false, isError: false, refetch: vi.fn() });
  const ALLOCATED = [{ boqItemId: 'boq-1', earningBasis: 'unit_rate', lineNo: 1, orderedQuantity: 100,
    acceptedQuantity: 98, closedFinal: 0, earnedQuantity: 98, contractBalance: 0,
    allocations: [{ workOrderId: 'wo-2', boqItemId: 'boq-1', quantity: 100, claimedQuantity: 20, acceptedQuantity: 98, final: true }] }];
  const withContractLines = () => {
    h.boq = { data: BOQ, isPending: false, isError: false, refetch: vi.fn() };
    h.orderLines = { data: [LINE], isPending: false, isError: false, refetch: vi.fn() };
    h.projectBilling = billingWith(ALLOCATED);
  };

  it('AC-WOMS-013 ?invoice=1 opens the shipped invoice dialog for that work order with what is left, then clears the flag', async () => {
    arrive();
    expect(await screen.findByTestId('invoice-modal')).toHaveTextContent('wo-2|40000|c-1');
    await vi.waitFor(() => expect(screen.getByTestId('route-search')).toHaveTextContent('?wo=wo-2'));
    expect(screen.getByTestId('route-search')).not.toHaveTextContent('invoice=1');
  });

  it('AC-WOMS-013 a work order with contract lines opens the claim dialog with it preselected', async () => {
    h.boq = { data: [{ id: 'boq-1', item_code: 'SURVEY', description: 'Survey route', unit: 'km', quantity: 100, rate: 1_000, earning_basis: 'unit_rate' }], isPending: false, isError: false, refetch: vi.fn() };
    h.orderLines = { data: [{ id: 'line-1', work_order_id: 'wo-2', boq_item_id: 'boq-1', quantity: 100 }], isPending: false, isError: false, refetch: vi.fn() };
    h.projectBilling = { data: {
      currency: 'USD', contractNet: 100_000, workBilled: 0, dpBilled: 0, dpRecovered: 0, notSubmitted: 0,
      assessment: null, claimedByBoqItem: {}, assessedByBoqItem: {}, earnedValue: 98_000,
      contractLines: [{ boqItemId: 'boq-1', earningBasis: 'unit_rate', lineNo: 1, orderedQuantity: 100,
        acceptedQuantity: 98, closedFinal: 0, earnedQuantity: 98, contractBalance: 0,
        allocations: [{ workOrderId: 'wo-2', boqItemId: 'boq-1', quantity: 100, claimedQuantity: 20, acceptedQuantity: 98, final: true }] }],
    }, isPending: false, isError: false, refetch: vi.fn() };
    arrive();
    expect(await screen.findByLabelText('Bills')).toHaveTextContent('WO-2');
    expect(screen.queryByTestId('invoice-modal')).toBeNull();
  });

  it.each([
    ['a Project Manager', () => {}, 'Project Manager' as Role, 'c-1', NO_RIGHT],
    ['nothing left', () => { h.billing.data = [bill(), bill({ workOrderId: 'wo-2', remaining: 0, pending: 0 })]; }, 'Finance' as Role, 'c-1', '“Raise invoice” did not open. Customer order value is already invoiced.'],
    ['a revenue route that is not ready', () => { h.routeReady = false; }, 'Finance' as Role, 'c-1', '“Raise invoice” did not open. The ERP connection is not switched on. An Admin sets it.'],
    ['a draft work order', () => { h.list.data = [wo({ id: 'wo-2', wo_number: 'WO-2', status: 'Draft' })]; }, 'Finance' as Role, 'c-1', '“Raise invoice” did not open. Work order WO-2 is Draft. “Raise invoice” is for Issued and Closed.'],
    ['figures that cannot be totalled', () => { h.billing.data = [bill({ workOrderId: 'wo-2', figuresComplete: false })]; }, 'Finance' as Role, 'c-1', REFUSAL],
    ['no project client', () => {}, 'Finance' as Role, null, '“Raise invoice” did not open. This project has no client to invoice. Set the client on the project first.'],
    ['a work order that is not in this project', () => { h.list.data = [wo()]; }, 'Finance' as Role, 'c-1', 'This work order is not in this project, or your role does not see it.'],
  ])('AC-WOMS-013 when the shipped gate refuses (%s) nothing opens, the cause is announced and the flag is cleared', async (_label, arrange, role, clientId, cause) => {
    arrive(role, clientId, arrange);
    expect((await screen.findByText(cause)).closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByTestId('invoice-modal')).toBeNull();
    expect(screen.getByTestId('route-search')).not.toHaveTextContent('invoice=1');
  });

  it('AC-WOMS-013 the dialog opens once: closing it does not reopen it', async () => {
    const user = userEvent.setup();
    arrive();
    const modal = await screen.findByTestId('invoice-modal');
    await vi.waitFor(() => expect(screen.getByTestId('route-search')).not.toHaveTextContent('invoice=1'));
    // The mock modal's only exit is the created callback, which closes it exactly as the real one does.
    await user.click(within(modal).getByRole('button', { name: 'modal-created-unnamed' }));
    expect(screen.queryByTestId('invoice-modal')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId('invoice-modal')).toBeNull();
  });

  it('AC-WOMS-013 a Project Manager arriving at a work order with contract lines gets the refusal, never the claim dialog', async () => {
    withContractLines();
    arrive('Project Manager');
    expect(await screen.findByText(NO_RIGHT)).toBeInTheDocument();
    expect(screen.queryByLabelText('Bills')).toBeNull();
    expect(screen.queryByTestId('invoice-modal')).toBeNull();
  });

  it('AC-WOMS-013 it waits for the contract lines: pending first, then the claim dialog opens — never the direct invoice dialog', async () => {
    h.boq = { data: BOQ, isPending: false, isError: false, refetch: vi.fn() };
    h.projectBilling = billingWith([]);
    h.orderLines = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    const view = arrive();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId('invoice-modal')).toBeNull();
    expect(screen.queryByText(REFUSAL)).toBeNull();
    expect(screen.getByTestId('route-search')).toHaveTextContent('invoice=1');
    h.orderLines = { data: [LINE], isPending: false, isError: false, refetch: vi.fn() };
    h.projectBilling = billingWith(ALLOCATED);
    view.rerender(
      <MemoryRouter initialEntries={['/?wo=wo-2&invoice=1']}><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" focusWorkOrderId="wo-2" autoInvoiceWorkOrderId="wo-2" /><RouteSearch /></ToastProvider></MemoryRouter>,
    );
    expect(await screen.findByLabelText('Bills')).toHaveTextContent('WO-2');
    expect(screen.queryByTestId('invoice-modal')).toBeNull();
  });

  it('AC-WOMS-013 the hand-off acts once: re-rendering with the flag still present does not reopen the dialog', async () => {
    const user = userEvent.setup();
    const view = arrive();
    const modal = await screen.findByTestId('invoice-modal');
    await user.click(within(modal).getByRole('button', { name: 'modal-created-unnamed' }));
    expect(screen.queryByTestId('invoice-modal')).toBeNull();
    // Same arrival props, flag still handed in by the parent: the one shot is spent.
    h.list = { ...h.list, data: [...(h.list.data as unknown[])] };
    view.rerender(
      <MemoryRouter initialEntries={['/?wo=wo-2&invoice=1']}><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" focusWorkOrderId="wo-2" autoInvoiceWorkOrderId="wo-2" /><RouteSearch /></ToastProvider></MemoryRouter>,
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId('invoice-modal')).toBeNull();
  });

  it.each([
    ['the contract-lines read fails', () => { h.orderLines = { data: undefined, isPending: false, isError: true, refetch: vi.fn() }; }],
    ['the project-billing read fails', () => { h.projectBilling = { data: null, isPending: false, isError: true, refetch: vi.fn() }; }],
  ])('AC-WOMS-013 fails closed when %s: the error card with Retry shows, no reason and no direct invoice dialog (hand-off and card button)', async (_label, arrange) => {
    arrive('Finance', 'c-1', arrange);
    expect((await screen.findAllByText('The contract could not be loaded.')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/did not open/)).toBeNull();
    expect(screen.queryByText(REFUSAL)).toBeNull();
    expect(screen.queryByTestId('invoice-modal')).toBeNull();
    expect(screen.queryByLabelText('Bills')).toBeNull();
    expect(screen.queryAllByRole('button', { name: /^Raise invoice/ })).toHaveLength(0);
  });

  it('AC-WOMS-013 it waits for the revenue route to sync: no refusal is announced while the route is still settling', async () => {
    h.synced = false;
    h.routeReady = false;
    const view = arrive();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId('invoice-modal')).toBeNull();
    expect(screen.queryByText(REFUSAL)).toBeNull();
    expect(screen.getByTestId('route-search')).toHaveTextContent('invoice=1');
    h.synced = true;
    h.routeReady = true;
    view.rerender(
      <MemoryRouter initialEntries={['/?wo=wo-2&invoice=1']}><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" focusWorkOrderId="wo-2" autoInvoiceWorkOrderId="wo-2" /><RouteSearch /></ToastProvider></MemoryRouter>,
    );
    expect(await screen.findByTestId('invoice-modal')).toHaveTextContent('wo-2|40000|c-1');
  });

  it('#3845 a reader without billing figures gets the reason without waiting for them', async () => {
    arrive('Engineer', 'c-1', () => { h.billing = { data: undefined, isPending: true, isError: false, refetch: vi.fn() }; });
    expect(await screen.findByText(NO_RIGHT)).toBeInTheDocument();
  });
});

describe('WorkOrdersTab — a work order link that did not open says why (#3845)', () => {
  const follow = (role: Role, action: string) => renderTab(role, 'c-1', null, `/?wo=wo-1&action=${action}`);

  it.each([
    ['Engineer', 'delivery', '“Record delivery” did not open. Your role may not do it. Ask the project manager or an Admin.'],
    ['Finance', 'edit', '“Edit work order” did not open. Work order WO-1 is Issued. “Edit work order” is for Draft.'],
    ['Finance', 'claim', '“Start a claim from this BAST” did not open. No accepted quantities.'],
    ['Finance', 'editAcceptance', '“Edit draft BAST” did not open. This BAST is no longer a draft.'],
    ['Finance', 'something-else', 'This work order action is unavailable here.'],
  ] as [Role, string, string][])('%s follows %s', async (role, action, text) => {
    follow(role, action);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    await vi.waitFor(() => expect(screen.getByTestId('route-search')).not.toHaveTextContent('action='));
  });

  it('says the work order is not here, and the line closes', async () => {
    h.list.data = [wo({ id: 'another' })];
    follow('Finance', 'edit');
    const text = 'This work order is not in this project, or your role does not see it.';
    expect(await screen.findByText(text)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(text)).toBeNull();
  });

  it('gives no reason when the order list itself failed to load', async () => {
    h.list = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    follow('Finance', 'edit');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText(/did not open|not in this project/)).toBeNull();
  });

  it('a read that failed shows Retry, and the action opens once the read arrives', async () => {
    const refetch = vi.fn();
    const orderLines = h.orderLines;
    h.orderLines = { data: undefined, isPending: false, isError: true, refetch };
    const view = follow('Finance', 'close');
    await userEvent.click((await screen.findAllByRole('button', { name: 'Retry' }))[0]);
    expect(refetch).toHaveBeenCalled();
    expect(screen.queryByText(/did not open/)).toBeNull();
    h.orderLines = orderLines;
    view.rerender(<MemoryRouter><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" clientId="c-1" /><RouteSearch /></ToastProvider></MemoryRouter>);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
});
