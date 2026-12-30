/**
 * WorkOrdersTab — the client's inbound POs and the controls around them (#566).
 *
 * What is worth pinning here, in order of consequence:
 *   1. The over-commitment path. Issuing goes out with NO acknowledgement; the server's refusal is
 *      put in front of the user; only a SECOND, separate confirm sends the acknowledgement. An
 *      auto-retry would turn `over_commit_ack_by` from "a person chose this" into a formality.
 *   2. Nothing writes on a single click — every status move is one-way and there is no undo.
 *   3. The affordances match what the server will actually honour: no Edit or Set value on a row
 *      that has left Draft (the body freezes, DD-WO-5), nothing at all for an Engineer.
 *   4. OD-TAX-1: no bare money figure — every order value renders with its tax basis.
 */
import { pickOption } from '@/src/test/pickCombobox';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setPricesHidden } from '@/src/lib/priceReadPath';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import type { Role } from '@/src/auth/AuthContext';
import type { WorkOrderRow } from '@/src/lib/db/workOrders';

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { listState, drawdownState, mutations, lineState, boqState, quantityMutations } = vi.hoisted(() => ({
  listState: {
    data: [] as unknown[],
    isPending: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  },
  boqState: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  quantityMutations: { createLine: { mutateAsync: vi.fn() }, updateLine: { mutateAsync: vi.fn() }, deleteLine: { mutateAsync: vi.fn() } },
  lineState: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  drawdownState: {
    data: { committed: 0, draft: 0, ceiling: 1_000_000, currency: 'USD', basis: 'net' } as unknown,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    setValue: { mutateAsync: vi.fn(), isPending: false },
    transition: { mutateAsync: vi.fn(), isPending: false },
  },
}));

// #1457: the invoice-overdue figure is bounded by the org's business day (fixed here per test file).
vi.mock('@/src/components/tasks/WorkOrderOpenTasks', () => ({ WorkOrderOpenTasks: () => null }));
const checksState = vi.hoisted(() => ({ data: [] as { name: string; status: string }[], isPending: false }));
vi.mock('@/src/hooks/useWorkOrderChecks', () => ({ useWorkOrderChecks: () => ({ data: checksState.isPending ? undefined : checksState.data, isPending: checksState.isPending }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-06-01', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useProjectWorkOrders: () => listState,
  useProjectDrawdown: () => drawdownState,
  useWorkOrderMutations: () => mutations,
}));
vi.mock('@/src/hooks/useSubcontract', () => ({
  useWorkOrderCostVariations: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
// OD-BILL-1: the tab now reads work-order billing through react-query. These specs predate it and mount without a
// QueryClientProvider, so the hook is held in its loading state and contributes no figures; billing is covered in
// WorkOrdersTab.billing.test.tsx.
vi.mock('@/src/hooks/useProgressBilling', () => ({
  useBoqItems: () => boqState,
  useProjectBilling: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
  useProjectClaims: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProgressBillingMutations: () => ({}),
}));
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({
  useWorkOrderLines: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectWorkOrderLines: () => lineState,
  useWorkOrderAcceptances: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useWorkOrderAcceptanceMutations: () => quantityMutations,
}));
vi.mock('@/src/hooks/useDocuments', () => ({ useDocuments: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({
  useWorkOrderBilling: () => ({ data: undefined, isPending: true, isError: false, refetch: vi.fn() }),
  useWorkOrderAcceptanceAge: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useRevenue', () => ({ useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useErpItemOptions', () => ({ useErpItemOptions: () => ({ connected: true }) }));
// #913: the Invoice gate reads the revenue mode through a hook. These specs predate it and mount without a
// QueryClientProvider; the revenue-mode gating is covered in WorkOrdersTab.billing.test.tsx. 'erp' is the mode these
// specs were written under.
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => 'erp' as const }));

let realRole: Role = 'Project Manager';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-1', org_id: 'org-1', role: realRole }, role: realRole }),
}));

vi.mock('../tabs/BillingReconciliation', () => ({ BillingReconciliation: () => null }));
import WorkOrdersTab from '../tabs/WorkOrdersTab';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
// C11: WorkOrderListsProvider loads the organisation's lists for real now, so the tab renders
// inside the shared test query client; the lists themselves read quiet defaults here.
vi.mock('@/src/lib/repositories/workOrderLists', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories/workOrderLists')>();
  return { ...actual, workOrderListRepository: { ...actual.workOrderListRepository, list: async () => [] } };
});
const WorkOrdersTabInClient = (props: React.ComponentProps<typeof WorkOrdersTab>) => (
  <QueryClientTestProvider><WorkOrdersTab {...props} /></QueryClientTestProvider>
);

import { formatDay } from '@/src/lib/format';
import { findToastAnnouncement, queryToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';

// ── Fixtures ──────────────────────────────────────────────────────────────────

const row = (over: Partial<WorkOrderRow> = {}): WorkOrderRow =>
  ({
    id: 'wo-1',
    org_id: 'org-1',
    project_id: 'p1',
    wo_number: null,
    client_po_number: 'PO-77',
    title: 'Phase 1 fabrication',
    description: null,
    status: 'Draft',
    order_value: 250_000,
    currency: 'USD',
    tax_treatment: 'exclusive',
    tax_amount: 27_500,
    tax_rate: 11,
    tax_template: null,
    order_date: '2026-08-01',
    start_date: null,
    end_date: null,
    order_value_set_by: 'u-2',
    issue_eligibility: 'allowed',
    value_author: { role: 'Finance', manager_id: null, status: 'active' },
    order_value_set_at: '2026-08-01T00:00:00Z',
    issued_by: null,
    issued_at: null,
    over_commit_ack_by: null,
    over_commit_ack_at: null,
    closed_at: null,
    cancelled_at: null,
    created_at: '2026-08-01T00:00:00Z',
    ...over,
  }) as WorkOrderRow;

const Address = () => { const { pathname, search } = useLocation(); return <><div data-testid="address">{search}</div><div data-testid="route">{pathname}{search}</div></>; };
const renderTab = (role: Role = 'Project Manager', initialEntry = '/') => {
  realRole = role;
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ToastProvider>
        <WorkOrdersTabInClient projectId="p1" currency="USD" />
      </ToastProvider>
      <Address />
    </MemoryRouter>,
  );
};

beforeEach(() => {
  checksState.data = []; checksState.isPending = false;
  listState.data = [];
  listState.isPending = false;
  listState.isFetching = false;
  listState.isError = false;
  listState.refetch.mockClear();
  for (const m of Object.values(mutations)) {
    m.mutateAsync.mockReset();
    m.mutateAsync.mockResolvedValue(undefined);
    m.isPending = false;
  }
  realRole = 'Project Manager';
  boqState.data = []; boqState.isPending = false; boqState.isError = false; boqState.refetch.mockClear();
  Object.values(quantityMutations).forEach((m) => { m.mutateAsync.mockReset(); m.mutateAsync.mockResolvedValue(undefined); });
  lineState.data = []; lineState.isPending = false; lineState.isError = false; lineState.refetch.mockClear();
});

// ── List states ───────────────────────────────────────────────────────────────

describe('list states', () => {
  it('keeps both customer-order filters discoverable and applying to the register', async () => {
    listState.data = [
      row({ status: 'Closed' }),
      row({ id: 'wo-2', wo_number: 'WO-02', title: 'Phase 2 fabrication', status: 'Issued' }),
    ];
    const user = userEvent.setup();
    renderTab();

    const orderFilter = screen.getByRole('combobox', { name: 'Order' });
    const statusFilter = screen.getByRole('combobox', { name: 'Status' });
    expect(orderFilter).toHaveTextContent('All orders');
    expect(statusFilter).toHaveValue('all');
    expect(screen.getByTestId('customer-order-wo-1')).toBeInTheDocument();
    expect(screen.getByTestId('customer-order-wo-2')).toBeInTheDocument();

    await pickOption(orderFilter, /WO-02/);
    expect(screen.queryByTestId('customer-order-wo-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('customer-order-wo-2')).toBeInTheDocument();

    await user.selectOptions(statusFilter, 'Closed');
    expect(screen.queryByTestId('customer-order-wo-2')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /clear/i }));
    expect(screen.getByTestId('customer-order-wo-1')).toBeInTheDocument();
    await user.selectOptions(statusFilter, 'Issued');
    expect(screen.queryByTestId('customer-order-wo-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('customer-order-wo-2')).toBeInTheDocument();
  });

  it('M17 empty register says where work orders are created and that they draw down the contract', () => {
    renderTab();
    expect(screen.getByText(/No work orders yet\. Create one on the Work orders tab/)).toBeInTheDocument();
  });

  it('shows quantity source failure and retry even when no orders or lines loaded', async () => {
    lineState.isError = true;
    renderTab();
    expect(screen.getByText(/The contract could not be loaded/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(lineState.refetch).toHaveBeenCalled();
  });

  it('shows a retry for unavailable quantities even with a draft order', async () => {
    listState.data = [row()];
    lineState.isError = true;
    renderTab();
    expect(screen.getByText(/The contract could not be loaded/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(lineState.refetch).toHaveBeenCalled();
  });

  it('withholds the allocation editor until its source reads are confirmed', async () => {
    listState.data = [row()];
    lineState.isPending = true;
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Phase 1 fabrication' }));
    expect(screen.queryByRole('menuitem', { name: 'Allocate contract lines' })).not.toBeInTheDocument();
  });

  it('renders a loading state, not an empty one, while the list is in flight', () => {
    listState.isPending = true;
    renderTab();
    expect(screen.queryByText(/No customer orders yet\. Client purchase orders/)).not.toBeInTheDocument();
  });

  it('renders an error with a retry when the list fails', async () => {
    listState.isError = true;
    renderTab();
    expect(screen.getByText('Couldn’t load the work orders')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(listState.refetch).toHaveBeenCalled();
  });
});

// ── The rows ──────────────────────────────────────────────────────────────────

describe('the rows', () => {
  it('OD-TAX-1: an order value in the customer-order drawer carries its tax basis', async () => {
    listState.data = [
      row({ id: 'wo-1', status: 'Issued', tax_treatment: 'exclusive' }),
      row({ id: 'wo-2', tax_treatment: 'inclusive', order_value: 111_000, wo_number: 'WO-0001', status: 'Issued' }),
    ];
    const user = userEvent.setup();
    renderTab('Finance');
    await user.click(screen.getByRole('button', { name: 'View details for Phase 1 fabrication' }));
    const firstDrawer = screen.getByRole('dialog');
    expect(firstDrawer).toHaveTextContent('$250,000 · excl. tax');
    await user.click(within(firstDrawer).getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'View details for WO-0001' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('$111,000 · incl. tax');
  });

  it('SUB-C: rate and DPP details remain available in the customer-order drawer', async () => {
    listState.data = [
      row({ id: 'wo-1', title: 'Standard tax', status: 'Issued', tax_rate: 11, tax_base_numerator: 1, tax_base_denominator: 1 }),
      row({ id: 'wo-2', title: 'Reduced tax base', status: 'Issued', wo_number: 'WO-2', tax_rate: 11, tax_base_numerator: 11, tax_base_denominator: 12 }),
      row({ id: 'wo-3', title: 'Unknown tax rate', status: 'Issued', tax_rate: null }),
    ];
    const user = userEvent.setup();
    renderTab('Finance');
    await user.click(screen.getByRole('button', { name: 'View details for Standard tax' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('excl. tax');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('11%');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'View details for WO-2' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('excl. tax 11% · DPP 11/12');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'View details for Unknown tax rate' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('rate not recorded');
  });

  it('AC-1402 keeps draft orders in their quiet section with the order title', () => {
    listState.data = [row({ wo_number: null })];
    renderTab();
    expect(screen.getByRole('heading', { name: 'Draft orders' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Draft orders' })).getByRole('link', { name: 'Phase 1 fabrication' })).toHaveAttribute('href', '/work-orders/wo-1');
    expect(screen.queryByText('Not issued yet')).not.toBeInTheDocument();
  });

  it('#3179: an issued draft order\'s number is the link to its page', () => {
    listState.data = [row({ wo_number: 'WO-2026-0042' })];
    renderTab();
    expect(within(screen.getByRole('region', { name: 'Draft orders' })).getByRole('link', { name: 'WO-2026-0042' })).toHaveAttribute('href', '/work-orders/wo-1');
  });

  it('draft table: one column per field, value column only for a person who may see prices', () => {
    listState.data = [row({ order_date: '2026-08-01', client_po_number: 'PO-77' })];
    const view = renderTab('Finance');
    const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers()).toEqual(expect.arrayContaining(['Order', 'Status', 'Customer PO', 'Order date', 'Order value']));
    view.unmount();
    // Owner ruling, 30 Dec 2026: a role without the invoice right sees the order value too, unless prices are hidden from it.
    const engineer = renderTab('Engineer');
    expect(headers()).toContain('Order value');
    engineer.unmount();
    setPricesHidden(true);
    renderTab('Engineer');
    expect(headers()).not.toContain('Order value');
  });

  it('M15 shows the order date on a draft order card and in its details drawer', async () => {
    listState.data = [row({ order_date: '2026-08-01' })];
    const user = userEvent.setup();
    renderTab();
    expect(within(screen.getByRole('columnheader', { name: 'Order date' }).closest('table') as HTMLElement).getByText(formatDay('2026-08-01'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Actions for Phase 1 fabrication' }));
    await user.click(await screen.findByRole('menuitem', { name: 'View customer PO' }));
    expect(within(screen.getByRole('dialog')).getByText(formatDay('2026-08-01'))).toBeInTheDocument();
  });

  it('retains an allocation draft while a required source fails and recovers', async () => {
    listState.data = [row()];
    boqState.data = [{ id: 'b1', item_code: 'SURVEY', description: 'Route survey', unit: 'km', quantity: 10, earning_basis: 'unit_rate' }];
    const user = userEvent.setup();
    const tree = () => <MemoryRouter><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" /></ToastProvider></MemoryRouter>;
    const view = render(tree());
    await user.click(screen.getByRole('button', { name: 'Actions for Phase 1 fabrication' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Allocate contract lines' }));
    await user.type(await within(await screen.findByRole('dialog')).findByLabelText(/SURVEY.*Route survey/), '3.5');
    lineState.isPending = true;
    view.rerender(tree());
    expect(within(screen.getByRole('dialog')).getByLabelText(/SURVEY.*Route survey/)).toHaveValue('3.5');
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add SURVEY' })).toBeDisabled();
    lineState.isPending = false;
    lineState.isError = true;
    view.rerender(tree());
    expect(within(screen.getByRole('dialog')).getByLabelText(/SURVEY.*Route survey/)).toHaveValue('3.5');
    expect(within(screen.getByRole('dialog')).getByText(/couldn.t load order allocations/i)).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add SURVEY' })).toBeDisabled();
    expect(quantityMutations.createLine.mutateAsync).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /retry/i }));
    expect(lineState.refetch).toHaveBeenCalled();
    lineState.isError = false;
    view.rerender(tree());
    expect(within(screen.getByRole('dialog')).getByLabelText(/SURVEY.*Route survey/)).toHaveValue('3.5');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add SURVEY' }));
    // A staged line waits for the source too, and its quantity is still there when the source is back.
    lineState.isError = true;
    view.rerender(tree());
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save 1 change' })).toBeDisabled();
    lineState.isError = false;
    view.rerender(tree());
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save 1 change' }));
    expect(quantityMutations.createLine.mutateAsync).toHaveBeenCalledWith({ workOrderId: 'wo-1', boqItemId: 'b1', quantity: 3.5 });
  });

  it('blocks removing an allocation when a source fails while confirmation is open', async () => {
    listState.data = [row()];
    boqState.data = [{ id: 'b1', item_code: 'SURVEY', description: 'Route survey', unit: 'km', quantity: 10, earning_basis: 'unit_rate' }];
    lineState.data = [{ id: 'allocation-1', work_order_id: 'wo-1', boq_item_id: 'b1', quantity: 2 }];
    const user = userEvent.setup();
    const tree = () => <MemoryRouter><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" /></ToastProvider></MemoryRouter>;
    const view = render(tree());
    await user.click(screen.getByRole('button', { name: 'Actions for Phase 1 fabrication' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Allocate contract lines' }));
    await user.click(within(screen.getByRole('dialog', { name: /Contract lines/ })).getByRole('tab', { name: /On this work order/ }));
    await user.click(within(screen.getByRole('dialog', { name: /Contract lines/ })).getByRole('button', { name: 'Remove SURVEY' }));
    lineState.isError = true;
    view.rerender(tree());
    const confirmation = screen.getByRole('alertdialog', { name: 'Remove this allocation?' });
    expect(within(confirmation).getByRole('button', { name: 'Remove allocation' })).toBeDisabled();
    expect(quantityMutations.deleteLine.mutateAsync).not.toHaveBeenCalled();
    lineState.isError = false;
    view.rerender(tree());
    await user.click(within(screen.getByRole('alertdialog', { name: 'Remove this allocation?' })).getByRole('button', { name: 'Remove allocation' }));
    expect(quantityMutations.deleteLine.mutateAsync).toHaveBeenCalledWith('allocation-1');
  });

  it('M16 lets Admin, Project Manager, and Finance allocate lines on a Draft work order', async () => {
    listState.data = [row({ status: 'Draft' })];
    for (const role of ['Admin', 'Project Manager', 'Finance'] as const) {
      const user = userEvent.setup();
      const view = renderTab(role);
      await user.click(screen.getByRole('button', { name: 'Actions for Phase 1 fabrication' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Allocate contract lines' }));
      expect(screen.getByRole('dialog', { name: 'Contract lines: Phase 1 fabrication' })).toBeInTheDocument();
      view.unmount();
    }
  });
});

// ── Affordances match what the server will honour ─────────────────────────────

describe('authorization (UX gate; the RPCs are the authority)', () => {
  it('AC-UXS-010 blocks only a positive-value self-authored issue for a below-Finance issuer', () => {
    listState.data = [row({ order_value: 250_000, order_value_set_by: 'u-1', issue_eligibility: 'self' })];
    renderTab('Project Manager');
    expect(screen.queryByRole('button', { name: 'Issue' })).not.toBeInTheDocument();
    // SUB-C: the blocked-draft notice is the sentence alone — no bold restating title.
    expect(screen.queryByText('Another reviewer must issue this order')).toBeNull();
    const issueGate = screen.getAllByRole('alert').find((el) => el.textContent?.includes('You set its value'));
    expect(issueGate).toHaveTextContent('You set its value. Ask another authorized reviewer to review and issue it.');
    expect(screen.queryByText('Issue this work order?')).not.toBeInTheDocument();
  });

  it('blocks a positive-value draft with no value-set stamp, matching the RPC gate', () => {
    listState.data = [row({ order_value_set_at: null, issue_eligibility: 'missing_witness' })];
    renderTab('Project Manager');
    expect(screen.queryByRole('button', { name: 'Issue' })).not.toBeInTheDocument();
    expect(screen.getByText('The value must be set by an authorized reviewer before this order can be issued.')).toBeInTheDocument();
  });

  it.each(['Finance', 'Executive', 'Admin'] as const)(
    'allows a %s value author to issue their own positive-value draft (0197 §8 exemption)',
    (role) => {
      listState.data = [row({ order_value: 250_000, order_value_set_by: 'u-1' })];
      renderTab(role);
      expect(screen.getByRole('button', { name: 'Issue' })).toBeInTheDocument();
      expect(screen.queryByText(/You set its value|must be set by/)).not.toBeInTheDocument();
    },
  );

  it('allows any author to issue a zero-value draft because there is no value to ratify', () => {
    listState.data = [row({ order_value: 0, order_value_set_by: 'u-1' })];
    renderTab('Project Manager');
    expect(screen.getByRole('button', { name: 'Issue' })).toBeInTheDocument();
    expect(screen.queryByText(/You set its value|must be set by/)).not.toBeInTheDocument();
  });

  it('blocks a PM when a peer author does not outrank them per the server predicate', () => {
    listState.data = [row({
      order_value_set_by: 'u-2',
      issue_eligibility: 'reviewer_required',
      value_author: { role: 'Project Manager', manager_id: null, status: 'active' },
    })];
    renderTab('Project Manager');
    expect(screen.queryByRole('button', { name: 'Issue' })).not.toBeInTheDocument();
    const issueGate = screen.getAllByRole('alert').find((el) => el.textContent?.includes('your supervisor'));
    expect(issueGate).toHaveTextContent('The value must be set by your supervisor or a more senior active reviewer before it can be issued.');
  });

  it('AC-WOC-003 the list\'s Issue confirm names the checks still open and still issues', async () => {
    listState.data = [row()];
    checksState.data = [{ name: 'Drawings checked', status: 'Done' }, { name: 'Permit checked', status: 'To Do' }];
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole('button', { name: /^Issue$/i }));
    expect(screen.getByTestId('wo-issue-open-checks')).toHaveTextContent('Still open: Permit checked');
    await user.click(screen.getByRole('button', { name: /Issue work order/i }));
    expect(mutations.transition.mutateAsync).toHaveBeenCalledOnce();
  });

  it('#3847 the list\'s Issue confirm stays disabled with a loading line until the checks have loaded', async () => {
    listState.data = [row()];
    checksState.isPending = true;
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole('button', { name: /^Issue$/i }));
    expect(screen.getByText('Loading the checks…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Issue work order/i })).toBeDisabled();
  });

  it('requires a current decision while an issue confirmation is open', async () => {
    listState.data = [row()];
    const user = userEvent.setup();
    const view = renderTab();
    await user.click(screen.getByRole('button', { name: /^Issue$/i }));
    const refresh = () => view.rerender(<MemoryRouter><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" /></ToastProvider></MemoryRouter>);
    listState.isFetching = true; refresh();
    expect(screen.getByText('Checking issue eligibility…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Issue work order/i })).toBeDisabled();
    listState.isFetching = false; listState.isError = true; refresh();
    expect(screen.getByRole('button', { name: /Issue work order/i })).toBeDisabled();
    listState.isError = false; listState.data = [row({ issue_eligibility: 'self' })]; refresh();
    expect(screen.getByRole('button', { name: /Issue work order/i })).toBeDisabled();
    expect(mutations.transition.mutateAsync).not.toHaveBeenCalled();
    listState.data = [row()]; refresh();
    await user.click(screen.getByRole('button', { name: /Issue work order/i }));
    expect(mutations.transition.mutateAsync).toHaveBeenCalledOnce();
  });

  it('offers issue when the server authorizes the manager-authored order', () => {
    listState.data = [row({ issue_eligibility: 'allowed' })];
    renderTab('Project Manager');
    expect(screen.getByRole('button', { name: 'Issue' })).toBeInTheDocument();
  });

  it('hides issue when the server denies a report-authored order', () => {
    listState.data = [row({ issue_eligibility: 'reviewer_required' })];
    renderTab('Project Manager');
    expect(screen.queryByRole('button', { name: 'Issue' })).not.toBeInTheDocument();
  });

  it('does not offer issue when the server reports an inactive witness', () => {
    listState.data = [row({ issue_eligibility: 'inactive_reviewer' })];
    renderTab('Project Manager');
    expect(screen.queryByRole('button', { name: 'Issue' })).not.toBeInTheDocument();
    expect(screen.getByText('The value must be set by your supervisor or a more senior active reviewer before it can be issued.')).toBeInTheDocument();
  });

  it('does not offer issue when eligibility is unavailable', () => {
    listState.data = [row({ issue_eligibility: null })];
    renderTab('Project Manager');
    expect(screen.queryByRole('button', { name: 'Issue' })).not.toBeInTheDocument();
    expect(screen.getByText('Issue eligibility could not be checked. Refresh this page and try again.')).toBeInTheDocument();
  });

  it('blocks an inactive senior value author', () => {
    listState.data = [row({ issue_eligibility: 'inactive_reviewer', value_author: { role: 'Finance', manager_id: null, status: 'disabled' } })];
    renderTab('Project Manager');
    expect(screen.queryByRole('button', { name: 'Issue' })).not.toBeInTheDocument();
  });

  it('a PM gets edit, set-value, issue and cancel on a draft set by a senior user; creating lives on the Work orders tab', async () => {
    listState.data = [row({ order_value_set_by: 'u-2' })];
    renderTab('Project Manager');
    expect(screen.queryByRole('button', { name: 'New work order' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Work orders' })).toHaveAttribute('href', '/projects/p1/orders');
    expect(screen.getByRole('button', { name: 'Issue' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Phase 1 fabrication' }));
    for (const name of ['Edit order', 'Set value', 'Cancel']) {
      expect(await screen.findByRole('menuitem', { name })).toBeInTheDocument();
    }
  });

  it('opens the existing order editor from the project SPK action link', async () => {
    listState.data = [row({ status: 'Draft' })];
    renderTab('Project Manager', '/?wo=wo-1&action=edit');

    expect(await screen.findByRole('heading', { name: 'Edit work order' })).toBeInTheDocument();
  });

  it('opens the existing Issue confirmation from the project SPK action link', async () => {
    listState.data = [row({ status: 'Draft', issue_eligibility: 'allowed' })];
    renderTab('Project Manager', '/?wo=wo-1&action=issue');

    expect(await screen.findByText('Issue this work order?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Issue work order' })).toBeInTheDocument();
  });

  it('#953 shows a rejected Set value save in the modal without an unreachable warning toast', async () => {
    listState.data = [row()];
    mutations.setValue.mutateAsync.mockRejectedValueOnce(new Error('Could not save'));
    renderTab();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Actions for Phase 1 fabrication' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Set value' }));

    const dialog = await screen.findByRole('dialog');
    await user.type(await within(dialog).findByTestId('wo-value-input'), '300000');
    await user.selectOptions(within(dialog).getByTestId('wo-value-tax-treatment'), 'inclusive');
    await user.type(within(dialog).getByTestId('wo-value-tax-amount'), '30000');
    await user.click(within(dialog).getByRole('button', { name: 'Set value' }));

    const saveError = await within(dialog).findByTestId('entity-modal-save-error');
    await waitFor(() => expect(saveError).toHaveFocus());
    // The locale-aware NumberField displays the entered digits with en-US grouping.
    expect(within(dialog).getByTestId('wo-value-input')).toHaveValue('300,000');
    expect(mutations.setValue.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      value: 300_000,
      taxTreatment: 'inclusive',
    }));
    expect(document.querySelector('[data-toast="visible"]')).toBeNull();
  });

  it('an Engineer may READ work orders but gets no write affordance anywhere', () => {
    listState.data = [row()];
    renderTab('Engineer');
    expect(screen.getByRole('link', { name: 'Phase 1 fabrication' })).toBeInTheDocument();
    for (const name of ['New work order', 'Edit order', 'Set value', 'Issue', 'Cancel']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('an ISSUED row offers Close and Cancel in its action menu but neither Edit nor Set value (the body freezes)', async () => {
    listState.data = [row({ status: 'Issued', wo_number: 'WO-0001' })];
    renderTab('Project Manager');
    await userEvent.click(screen.getByRole('button', { name: 'Actions for WO-0001' }));
    expect(await screen.findByRole('menuitem', { name: 'Close order' })).toBeInTheDocument();
    expect(await screen.findByRole('menuitem', { name: 'Cancel order' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit order' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set value' })).not.toBeInTheDocument();
    // The frozen body offers neither edit nor value change from the action menu either.
    expect(screen.queryByRole('menuitem', { name: /^Edit/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Set value/ })).not.toBeInTheDocument();
  });

  it('a terminal row keeps only the view-only customer-PO action', async () => {
    listState.data = [
      row({ id: 'wo-1', status: 'Closed', wo_number: 'WO-0001' }),
      row({ id: 'wo-2', status: 'Cancelled', wo_number: 'WO-0002' }),
    ];
    const user = userEvent.setup();
    renderTab('Project Manager');
    for (const id of ['wo-1', 'wo-2']) {
      const order = within(screen.getByTestId(`customer-order-${id}`));
      await user.click(order.getByRole('button', { name: /Actions for/ }));
      const menu = await screen.findByRole('menu');
      expect(within(menu).getByRole('menuitem', { name: 'View customer PO' })).toBeInTheDocument();
      for (const label of ['Close order', 'Cancel order', 'Edit order', 'Set value']) {
        expect(within(menu).queryByRole('menuitem', { name: label })).not.toBeInTheDocument();
      }
    }
  });
});

// ── Confirm-before-write ──────────────────────────────────────────────────────

describe('nothing writes on a single click', () => {
  it('Issue asks first, and only the confirm sends the transition', async () => {
    listState.data = [row()];
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: 'Issue' }));
    expect(mutations.transition.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByText('Issue this work order?')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Issue work order' }));
    await waitFor(() =>
      expect(mutations.transition.mutateAsync).toHaveBeenCalledWith({ id: 'wo-1', to: 'Issued' }),
    );
  });

  it('Cancel asks first and sends no acknowledgement with the cancel', async () => {
    listState.data = [row()];
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Phase 1 fabrication' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Cancel' }));
    expect(mutations.transition.mutateAsync).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel work order' }));
    await waitFor(() =>
      expect(mutations.transition.mutateAsync).toHaveBeenCalledWith({ id: 'wo-1', to: 'Cancelled' }),
    );
    // DD-WO-10: the RPC refuses an acknowledgement on a non-issue transition.
    expect(mutations.transition.mutateAsync.mock.calls[0][0]).not.toHaveProperty(
      'overCommitAck',
      true,
    );
  });

  it('abandoning the confirm writes nothing', async () => {
    listState.data = [row()];
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: 'Issue' }));
    // Scoped to the dialog: the row's own destructive "Cancel" carries the same accessible name,
    // and clicking THAT would open a second confirm rather than dismissing this one.
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.click(dialog.getByRole('button', { name: /^Cancel$/ }));
    expect(mutations.transition.mutateAsync).not.toHaveBeenCalled();
    expect(screen.queryByText('Issue this work order?')).not.toBeInTheDocument();
  });
});

// ── The over-commitment path ──────────────────────────────────────────────────

const OVER_COMMIT_REFUSAL = new AppError(
  'issuing this work order would commit 1200000 against a contract ceiling of 1000000 ' +
    '(already committed: 900000): this is allowed, but it must be acknowledged explicitly — ' +
    're-issue with the over-commitment acknowledgement so the decision is recorded against your name',
  'P0001',
);

describe('over-commitment: the server refuses, the human answers, nothing auto-retries', () => {
  beforeEach(() => {
    listState.data = [row()];
  });

  it('shows the server’s own refusal — the figures come from the authority, not from a stale cache', async () => {
    mutations.transition.mutateAsync.mockRejectedValueOnce(OVER_COMMIT_REFUSAL);
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: 'Issue' }));
    await userEvent.click(screen.getByRole('button', { name: 'Issue work order' }));

    await waitFor(() =>
      expect(screen.getByText('This would go past the contract ceiling')).toBeInTheDocument(),
    );
    expect(screen.getByTestId('wo-over-commit-message')).toHaveTextContent(
      'must be acknowledged explicitly',
    );
    // The first attempt carried NO acknowledgement — the RPC is asked, never assumed.
    expect(mutations.transition.mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutations.transition.mutateAsync).toHaveBeenCalledWith({ id: 'wo-1', to: 'Issued' });
  });

  it('sends the acknowledgement only after a SECOND, explicit confirm', async () => {
    mutations.transition.mutateAsync.mockRejectedValueOnce(OVER_COMMIT_REFUSAL);
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: 'Issue' }));
    await userEvent.click(screen.getByRole('button', { name: 'Issue work order' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Acknowledge and issue' })).toBeInTheDocument(),
    );
    // Still exactly one call: showing the dialog is not a retry.
    expect(mutations.transition.mutateAsync).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: 'Acknowledge and issue' }));
    await waitFor(() =>
      expect(mutations.transition.mutateAsync).toHaveBeenLastCalledWith({
        id: 'wo-1',
        to: 'Issued',
        overCommitAck: true,
      }),
    );
  });

  it('requires the current decision before acknowledging an over-ceiling issue', async () => {
    mutations.transition.mutateAsync.mockRejectedValueOnce(OVER_COMMIT_REFUSAL);
    const user = userEvent.setup();
    const view = renderTab();
    await user.click(screen.getByRole('button', { name: 'Issue' }));
    await user.click(screen.getByRole('button', { name: 'Issue work order' }));
    await screen.findByRole('button', { name: 'Acknowledge and issue' });
    const refresh = () => view.rerender(<MemoryRouter><ToastProvider><WorkOrdersTabInClient projectId="p1" currency="USD" /></ToastProvider></MemoryRouter>);
    listState.isFetching = true; refresh();
    expect(screen.getByRole('button', { name: 'Acknowledge and issue' })).toBeDisabled();
    listState.isFetching = false; listState.isError = true; refresh();
    expect(screen.getByRole('button', { name: 'Acknowledge and issue' })).toBeDisabled();
    listState.isError = false; listState.data = [row({ issue_eligibility: 'self' })]; refresh();
    expect(screen.getByRole('button', { name: 'Acknowledge and issue' })).toBeDisabled();
    expect(mutations.transition.mutateAsync).toHaveBeenCalledTimes(1);
    listState.data = [row()]; refresh();
    await user.click(screen.getByRole('button', { name: 'Acknowledge and issue' }));
    expect(mutations.transition.mutateAsync).toHaveBeenLastCalledWith({ id: 'wo-1', to: 'Issued', overCommitAck: true });
  });

  it('declining the acknowledgement issues nothing', async () => {
    mutations.transition.mutateAsync.mockRejectedValueOnce(OVER_COMMIT_REFUSAL);
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: 'Issue' }));
    await userEvent.click(screen.getByRole('button', { name: 'Issue work order' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Acknowledge and issue' })).toBeInTheDocument(),
    );

    const ack = within(screen.getByRole('alertdialog'));
    await userEvent.click(ack.getByRole('button', { name: /^Cancel$/ }));
    expect(mutations.transition.mutateAsync).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Acknowledge and issue' })).not.toBeInTheDocument();
  });

  it('a DIFFERENT refusal is reported, not dressed up as an over-commitment', async () => {
    mutations.transition.mutateAsync.mockRejectedValueOnce(
      new AppError(
        'you set this work order’s value yourself, so you cannot also issue it',
        '42501',
      ),
    );
    renderTab();
    await userEvent.click(screen.getByRole('button', { name: 'Issue' }));
    await userEvent.click(screen.getByRole('button', { name: 'Issue work order' }));

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Acknowledge and issue' })).not.toBeInTheDocument(),
    );
    expect(mutations.transition.mutateAsync).toHaveBeenCalledTimes(1);
  });
});

describe('#2079 the order and status filters live in the address', () => {
  const twoOrders = () => { listState.data = [row({ status: 'Closed' }), row({ id: 'wo-2', wo_number: 'WO-02', title: 'Phase 2 fabrication', status: 'Issued' })]; };

  it('a link reopens the status and the order, and All leaves the address', async () => {
    twoOrders();
    const { unmount } = renderTab('Project Manager', '/?status=Issued');
    expect(screen.queryByTestId('customer-order-wo-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('customer-order-wo-2')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'all');
    expect(screen.getByTestId('address')).toBeEmptyDOMElement();
    unmount();
    renderTab('Project Manager', '/?order=wo-1');
    expect(screen.getByTestId('customer-order-wo-1')).toBeInTheDocument();
    expect(screen.queryByTestId('customer-order-wo-2')).not.toBeInTheDocument();
  });

  it('an unknown status or order shows every order', () => {
    twoOrders();
    renderTab('Project Manager', '/?status=Nope&order=gone');
    expect(screen.getByTestId('customer-order-wo-1')).toBeInTheDocument();
    expect(screen.getByTestId('customer-order-wo-2')).toBeInTheDocument();
  });
});

describe('#3846 an action from the list returns to where it started and names the work order', () => {
  const ORDERS = '/projects/p1/orders?wo=wo-1';
  const arrive = (action: string, from = 'orders') => renderTab('Project Manager', `/projects/p1/contract?wo=wo-1&action=${action}&from=${from}`);
  const route = () => screen.getByTestId('route').textContent;
  const LINE = { id: 'line-1', work_order_id: 'wo-1', boq_item_id: 'boq-1', quantity: 5 };

  it('issues, returns to the list, and says the number the order just got', async () => {
    listState.data = [row()];
    listState.refetch.mockResolvedValueOnce({ data: [row({ status: 'Issued', wo_number: 'WO-0042' })] });
    arrive('issue');
    await userEvent.click(await screen.findByRole('button', { name: 'Issue work order' }));
    await waitFor(() => expect(route()).toBe(ORDERS));
    expect(await findToastAnnouncement('status', 'WO-0042 issued')).toHaveTextContent('Status: Draft → Issued');
  });

  it('uses the title when the order has no number', async () => {
    listState.data = [row()];
    arrive('issue');
    await userEvent.click(await screen.findByRole('button', { name: 'Issue work order' }));
    await findToastAnnouncement('status', 'Phase 1 fabrication issued');
  });

  it.each([['orders', ORDERS], ['wo', '/work-orders/wo-1']])('a cancelled action from "%s" returns there without a message', async (from, back) => {
    listState.data = [row()];
    arrive('issue', from);
    const dialog = await screen.findByRole('dialog');
    expect(route()).toBe('/projects/p1/contract?wo=wo-1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(route()).toBe(back));
    queryToastAnnouncement('status', /\S/);
    expect(mutations.transition.mutateAsync).not.toHaveBeenCalled();
  });

  it('stays on the Contract tab with the dialog open when the action fails', async () => {
    listState.data = [row()];
    mutations.transition.mutateAsync.mockRejectedValueOnce(new AppError('no', '42501'));
    arrive('issue');
    await userEvent.click(await screen.findByRole('button', { name: 'Issue work order' }));
    await findToastAnnouncement('alert', /\S/);
    expect(screen.getByRole('button', { name: 'Issue work order' })).toBeInTheDocument();
    expect(route()).toBe('/projects/p1/contract?wo=wo-1');
  });

  it('waits for the over-ceiling answer before it returns', async () => {
    listState.data = [row()];
    listState.refetch.mockResolvedValueOnce({ data: [row({ status: 'Issued', wo_number: 'WO-0042' })] });
    mutations.transition.mutateAsync.mockRejectedValueOnce(OVER_COMMIT_REFUSAL);
    arrive('issue');
    await userEvent.click(await screen.findByRole('button', { name: 'Issue work order' }));
    const acknowledge = await screen.findByRole('button', { name: 'Acknowledge and issue' });
    expect(route()).toBe('/projects/p1/contract?wo=wo-1');
    await userEvent.click(acknowledge);
    await waitFor(() => expect(route()).toBe(ORDERS));
    await findToastAnnouncement('status', 'WO-0042 issued over the ceiling');
  });

  it('edits, returns to the list, and names the fields that changed', async () => {
    listState.data = [row({ wo_number: 'WO-0042' })];
    arrive('edit');
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(await within(dialog).findByLabelText(/^Title/), ' B');
    await userEvent.clear(within(dialog).getByLabelText(/^Client reference/));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save work order' }));
    await waitFor(() => expect(route()).toBe(ORDERS));
    expect(await findToastAnnouncement('status', 'WO-0042 changed')).toHaveTextContent('Title, client reference');
  });

  it('keeps the edit window open after a failed save', async () => {
    listState.data = [row()];
    mutations.update.mutateAsync.mockRejectedValueOnce(new Error('no'));
    arrive('edit');
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(await within(dialog).findByLabelText(/^Title/), ' B');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save work order' }));
    await within(dialog).findByTestId('entity-modal-save-error');
    expect(route()).toBe('/projects/p1/contract?wo=wo-1');
  });

  it('allocates, returns on Done, and counts the lines that were saved', async () => {
    listState.data = [row({ wo_number: 'WO-0042' })];
    boqState.data = [{ id: 'boq-1', item_code: 'A1', description: 'Steel', unit: 'kg', quantity: 100, rate: 10, sort_order: 1 }];
    lineState.data = [LINE];
    arrive('allocate');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(await within(dialog).findByRole('tab', { name: /On this/i }));
    const field = within(dialog).getByRole('textbox', { name: /Steel|A1/ });
    await userEvent.clear(field);
    await userEvent.type(field, '7');
    await userEvent.click(within(dialog).getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(quantityMutations.updateLine.mutateAsync).toHaveBeenCalledWith({ id: 'line-1', quantity: 7 }));
    expect(route()).toBe('/projects/p1/contract?wo=wo-1');
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(route()).toBe(ORDERS));
    await findToastAnnouncement('status', 'WO-0042: 1 contract line allocated');
  });

  it('returns without a message when the lines window closes with nothing saved', async () => {
    listState.data = [row()];
    boqState.data = [{ id: 'boq-1', item_code: 'A1', description: 'Steel', unit: 'kg', quantity: 100, rate: 10, sort_order: 1 }];
    arrive('allocate');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(route()).toBe(ORDERS));
    queryToastAnnouncement('status', /\S/);
  });

  it('returns after the customer PO is closed', async () => {
    listState.data = [row()];
    arrive('po');
    const dialog = await screen.findByRole('dialog', { name: 'View customer PO' });
    expect(route()).toContain('openType=workOrder');
    await userEvent.click(within(dialog).getByRole('button', { name: /close/i }));
    await waitFor(() => expect(route()).toBe(ORDERS));
  });

  it('without a return place the action ends on the Contract tab, as before', async () => {
    listState.data = [row()];
    renderTab('Project Manager', '/projects/p1/contract?wo=wo-1&action=issue');
    await userEvent.click(await screen.findByRole('button', { name: 'Issue work order' }));
    await findToastAnnouncement('status', 'Phase 1 fabrication issued');
    expect(route()).toBe('/projects/p1/contract?wo=wo-1');
  });

  it('says so and stays when the action is not available', async () => {
    listState.data = [row({ status: 'Issued' })];
    arrive('edit');
    expect(await screen.findByText('“Edit work order” did not open. Work order Phase 1 fabrication is Issued. “Edit work order” is for Draft.')).toBeInTheDocument();
    expect(route()).toBe('/projects/p1/contract?wo=wo-1');
  });
});
