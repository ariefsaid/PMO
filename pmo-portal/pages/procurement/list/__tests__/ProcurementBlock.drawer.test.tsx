import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { setHidePricesActive, setPricesHidden } from '@/src/lib/priceReadPath';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import { ProcurementBlock } from '@/src/components/procurement/ProcurementBlock';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'p-1', code: 'PR-1', title: 'Inverters', status: 'Vendor Invoiced', total_value: 62_000, approved_total_value: null, currency: 'USD',
  project_id: 'proj-1', budget_category: 'Materials', requested_by_id: 'u-requester', approved_by_id: 'u-approver', vendor_id: 'v-1',
  created_at: '2026-10-27T00:00:00.000Z', updated_at: '2026-10-27T00:00:00.000Z', status_events: [],
  project: { name: 'Site', code: 'P1' }, vendor: { name: 'Acme Supply' }, requested_by: { full_name: 'Rina Requester' },
  purchase_requests: [], purchase_orders: [], receipts: [],
  procurement_invoices: [{ amount: 62_000, erp_outstanding_amount: 62_000, invoice_date: '2026-10-20' }],
  payments: [],
  ...over,
});

const detailFor = (r: ReturnType<typeof row>) => ({
  ...r,
  items: [{ id: 'i-1', name: 'Inverter', description: null, quantity: 2 }],
  quotations: [],
  invoices: r.procurement_invoices,
});

const procState = { data: [row()] as unknown[], isPending: false, isError: false, refetch: vi.fn() };
const detailState = { isPending: false, isError: false, refetch: vi.fn() };
const authState = { userId: 'u-finance', role: 'Finance' };
const budgetState = { rows: [] as unknown[], hasBudget: false, isPending: false, actualsPending: false };

const transitionSpy = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { ...actual, repositories: { ...actual.repositories, procurement: { ...actual.repositories.procurement, transition: transitionSpy } } };
});
const orderGate = vi.hoisted(() => ({ enabled: [] as boolean[] }));
vi.mock('@/src/hooks/useOrderJobRoles', () => ({ useMayOrderPurchases: (enabled = true) => { orderGate.enabled.push(enabled); return false; } }));
vi.mock('@/src/components/history/RecordHistory', () => ({ RecordHistory: ({ entityType, entityId, hideAmounts, includeChildren }: { entityType: string; entityId: string; hideAmounts?: boolean; includeChildren?: boolean }) => (
  <p>History of {entityType} {entityId}{includeChildren ? ' children' : ''}{hideAmounts ? ' hidden' : ''}</p>
) }));
const erpGate = vi.hoisted(() => ({ enabled: [] as (boolean | undefined)[] }));
vi.mock('@/src/hooks/useErpPurchaseLinks', () => ({ useLinkErpDocuments: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: (_projectId?: string, opts?: { enabled?: boolean }) => { erpGate.enabled.push(opts?.enabled); return { data: [], isError: false, refetch: vi.fn() }; },
  useErpOrphans: () => ({ data: [], isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => procState, useProjectProcurements: () => procState }));
// The drawer's budget block reads project budget data; its own tests cover it.
vi.mock('@/src/components/procurement/DecisionSupportPanel', () => ({ DecisionSupportPanel: () => <div data-testid="decision-support-panel">Budget impact</div> }));
vi.mock('@/src/hooks/useProjects', () => ({ useProject: () => ({ data: { id: 'proj-1', currency: 'USD' } }) }));
vi.mock('@/src/hooks/useProcurementDetail', () => ({
  useProcurementDetail: (id?: string) => {
    const found = (procState.data as Array<ReturnType<typeof row>>).find((candidate) => candidate.id === id);
    return { data: found ? detailFor(found) : undefined, ...detailState };
  },
}));
vi.mock('@/src/hooks/useProjectPosition', () => ({ useBudgetPosition: () => budgetState }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: authState.role, effectiveRole: authState.role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: authState.userId, org_id: 'org-1' }, role: authState.role }) }));

const RouteProbe = () => {
  const location = useLocation();
  return <output data-testid="route-probe" data-state={JSON.stringify(location.state ?? null)}>{location.pathname}</output>;
};

const renderBlock = (path = '/procurement?open=p-1', block = <ProcurementBlock />) => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <Routes>
          <Route path="/procurement" element={block} />
          <Route path="/procurement/:procurementId" element={<RouteProbe />} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>
  </QueryClientProvider>,
);

describe('Procurement drawer header (B4)', () => {
  beforeEach(() => {
    procState.data = [row()];
    detailState.isPending = false;
    detailState.isError = false;
    detailState.refetch.mockClear();
    authState.userId = 'u-finance';
    authState.role = 'Finance';
    budgetState.rows = [];
    budgetState.hasBudget = false;
  });

  it('carries the state main action, Open full page and a more-actions menu', async () => {
    renderBlock();
    const drawer = screen.getByRole('dialog');

    const main = within(drawer).getByRole('button', { name: 'Record payment' });
    expect(within(drawer).getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/procurement/p-1');
    expect(within(drawer).getByRole('button', { name: 'More procurement actions' })).toBeInTheDocument();

    await userEvent.click(main);
    const probe = screen.getByTestId('route-probe');
    expect(probe).toHaveTextContent('/procurement/p-1');
    expect(JSON.parse(probe.getAttribute('data-state') ?? 'null')).toMatchObject({ runMainAction: 'Paid' });
  });

  it('QM-9 removes the duplicate Next action row-menu item', async () => {
    renderBlock('/procurement');
    await userEvent.click(screen.getAllByRole('button', { name: 'Row actions' })[0]!);
    expect(await screen.findByRole('menuitem', { name: 'Open procurement' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Next action' })).not.toBeInTheDocument();
  });

  it('offers Approve to a viewer who may decide a waiting procurement', () => {
    procState.data = [row({ status: 'Requested', procurement_invoices: [], approved_by_id: null })];
    renderBlock();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  it('QM-1 keeps the drawer next step specific to the routed approver', () => {
    procState.data = [row({ status: 'Requested', procurement_invoices: [], approved_by_id: null, approvalRoute: { route: 'assigned', approvers: [{ id: 'u-other' }] } })];
    renderBlock();
    const drawer = screen.getByRole('dialog', { name: /Inverters/ });
    expect(within(drawer).getByText('Waiting on approver')).toBeInTheDocument();
    expect(within(drawer).queryByText('Approve or return')).not.toBeInTheDocument();
  });

  it('OD-UX-1: Approve from the drawer confirms against the amount before anything is written', async () => {
    transitionSpy.mockClear();
    procState.data = [row({ status: 'Requested', procurement_invoices: [], approved_by_id: null })];
    renderBlock();
    fireEvent.click(within(screen.getByRole('dialog', { name: /Inverters/ })).getByRole('button', { name: 'Approve' }));
    const confirm = await screen.findByRole('dialog', { name: 'Approve this procurement?' });
    expect(confirm).toHaveTextContent('Approve this procurement?');
    expect(confirm).toHaveTextContent('$62,000');
    expect(transitionSpy).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(transitionSpy).toHaveBeenCalledWith('p-1', 'Approved'));
  });

  it('shows Return as a visible drawer button beside Approve, not only in the menu, and it returns the request', async () => {
    transitionSpy.mockClear();
    procState.data = [row({ status: 'Requested', procurement_invoices: [], approved_by_id: null })];
    renderBlock();
    const drawer = screen.getByRole('dialog', { name: /Inverters/ });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Return' }));
    const confirm = await screen.findByRole('dialog', { name: 'Return procurement' });
    await userEvent.type(within(confirm).getByLabelText(/Reason for returning/), 'Needs revising');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Return' }));
    await waitFor(() => expect(transitionSpy).toHaveBeenCalledWith('p-1', 'Rejected', 'Needs revising'));
  });

  it('AC-1578: Return from the list needs a comment and sends it with the rejection', async () => {
    transitionSpy.mockClear();
    procState.data = [row({ status: 'Requested', procurement_invoices: [], approved_by_id: null })];
    renderBlock('/procurement');
    await userEvent.click(screen.getAllByRole('button', { name: 'Row actions' })[0]!);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Return' }));
    const confirm = await screen.findByRole('dialog', { name: 'Return procurement' });
    const send = within(confirm).getByRole('button', { name: 'Return' });
    expect(send).toBeDisabled();
    await userEvent.type(within(confirm).getByLabelText(/Reason for returning/), '   ');
    expect(send).toBeDisabled();
    await userEvent.type(within(confirm).getByLabelText(/Reason for returning/), 'Quantities need revising');
    expect(send).toBeEnabled();
    fireEvent.click(send);
    await waitFor(() => expect(transitionSpy).toHaveBeenCalledWith('p-1', 'Rejected', 'Quantities need revising'));
  });

  it('shows no main action when the viewer has no step to take', () => {
    authState.role = 'Engineer';
    authState.userId = 'u-engineer';
    procState.data = [row({ requested_by_id: 'u-engineer' })];
    renderBlock();
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Open full page' })).toBeInTheDocument();
  });
});

describe('Procurement drawer body', () => {
  beforeEach(() => {
    procState.data = [row()];
    detailState.isPending = false;
    detailState.isError = false;
    detailState.refetch.mockClear();
    authState.userId = 'u-finance';
    authState.role = 'Finance';
    budgetState.rows = [];
    budgetState.hasBudget = false;
  });

  it('L12: dates the Request step from the purchase request document, as the record page does', () => {
    renderBlock();
    const timeline = screen.getByRole('region', { name: 'Step timeline' });
    const request = within(timeline).getByText('Request').closest('li')!;
    expect(request).toHaveTextContent('Not recorded');
    expect(request).not.toHaveTextContent('27 Oct');
  });

  it('QM-2 treats a scheduled payment as invoiced until it is paid', () => {
    procState.data = [row({ payments: [{ amount: 5_000, status: 'Scheduled', date: '2026-10-22' }] })];
    renderBlock();
    const timeline = screen.getByRole('region', { name: 'Step timeline' });
    const pay = within(timeline).getByText('Invoiced').closest('li')!;
    expect(pay).toHaveTextContent('20 Oct');
    expect(pay).not.toHaveTextContent('22 Oct');
    expect(within(timeline).queryByText('Paid')).not.toBeInTheDocument();
  });

  it('C4: leaves out the category budget figure when it is unknown, never "Not available"', () => {
    renderBlock();
    const drawer = screen.getByRole('dialog');
    expect(drawer).not.toHaveTextContent('Not available');
    expect(within(drawer).queryByText('Budget left in category')).not.toBeInTheDocument();
  });

  it('C4: shows the category budget left when it is known', () => {
    budgetState.hasBudget = true;
    budgetState.rows = [{ category: 'Materials', budget: 100_000, actual: 10_000 }];
    renderBlock();
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText('Budget left in category')).toBeInTheDocument();
    expect(drawer).toHaveTextContent('$28,000');
  });

  it('shows the unpaid balance once, without repeating the same figure', () => {
    renderBlock();
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getAllByText('$62,000')).toHaveLength(1);
    expect(within(drawer).getByText('Unpaid in full')).toBeInTheDocument();
  });

  it('C1: gives the failed line-item read its own retry', async () => {
    detailState.isError = true;
    renderBlock();

    const section = within(screen.getByRole('dialog')).getByRole('region', { name: 'Line items' });
    expect(within(section).getByRole('alert')).toHaveTextContent('Line items could not be loaded.');
    await userEvent.click(within(section).getByRole('button', { name: 'Retry' }));
    expect(detailState.refetch).toHaveBeenCalledTimes(1);
  });

  it("C1: the drawer's two failed reads share one error anatomy", async () => {
    detailState.isError = true;
    renderBlock();

    const drawer = within(screen.getByRole('dialog'));
    const documents = drawer.getByRole('region', { name: 'Documents' });
    const items = drawer.getByRole('region', { name: 'Line items' });

    // Both failures are the shared error card: one alert region, one alert icon, one Retry each.
    for (const section of [documents, items]) {
      expect(within(section).getByRole('alert')).toBeInTheDocument();
    }
    expect(within(documents).getByRole('alert')).toHaveTextContent('Linked documents could not be loaded.');
    expect(drawer.getAllByRole('alert')).toHaveLength(2);
    for (const section of [documents, items]) {
      expect(within(section).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    }
    // Inside a panel the shared failure is plain, with no tinted frame, and both sections draw it the same.
    expect(within(documents).getByRole('alert').className).toBe(within(items).getByRole('alert').className);
    expect(within(documents).getByRole('alert').className).not.toContain('border-destructive');

    await userEvent.click(within(documents).getByRole('button', { name: 'Retry' }));
    expect(detailState.refetch).toHaveBeenCalledTimes(1);
  });
});

describe('Procurement list rows', () => {
  beforeEach(() => {
    procState.data = [row()];
    authState.userId = 'u-finance';
    authState.role = 'Finance';
  });

  // #2497: the company list uses the project tab's band: four fixed quarters, so each figure sits over its own bar.
  it('B7: the stage band names the four stages in Request · Order · Receive · Pay words, empty ones at zero', () => {
    procState.data = [row({ id: 'o', status: 'Ordered', procurement_invoices: [] }), row({ id: 'r', status: 'Received', procurement_invoices: [] })];
    renderBlock('/procurement');
    const band = screen.getByRole('region', { name: 'Procurement stages' });
    const labels = within(band).getAllByRole('button').map((button) => button.textContent ?? '');
    expect(labels).toHaveLength(4);
    expect(labels[0]).toMatch(/^Request0/);
    expect(labels[1]).toMatch(/^Order1/);
    expect(labels[2]).toMatch(/^Receive1/);
    expect(labels[3]).toMatch(/^Pay0/);
    expect(band).not.toHaveTextContent(/Ordered|Received/);
  });

  it('B7: each row shows one amount; the unpaid balance moves to its tooltip', () => {
    renderBlock('/procurement');
    const table = screen.getByRole('table');
    expect(within(table).getAllByText('$62,000')).toHaveLength(1);
    expect(table).not.toHaveTextContent(/Unpaid/);
  });
});

describe('Procurement list rows on a phone (L3)', () => {
  const original = window.matchMedia;
  beforeEach(() => {
    procState.data = [row()];
    authState.userId = 'u-finance';
    authState.role = 'Finance';
    window.matchMedia = ((query: string) => ({
      matches: false, media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => { window.matchMedia = original; });

  it('#2061 shows title and stage, then number and one amount; the next step and requester are in the drawer it opens', async () => {
    renderBlock('/procurement');
    const card = screen.getByRole('button', { name: 'Open Inverters' }).closest('li')!;
    expect(within(card).getByText('Supplier invoice')).toBeInTheDocument();
    expect(within(card).getAllByText('$62,000')).toHaveLength(1);
    expect(card.querySelectorAll('[data-card-line]')).toHaveLength(2);
    expect(card).not.toHaveTextContent(/Category|Materials|Paid \/ invoiced|Rina Requester/);
    expect(within(card).queryByRole('button', { name: 'Pay' })).not.toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'Open Inverters' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Inverters' }));
    expect(drawer.getByRole('button', { name: 'Record payment' })).toBeInTheDocument();
    expect(drawer.getByText('Rina Requester')).toBeInTheDocument();
  });

  it('#2061 a person whose prices are hidden gets no amount on the phone row', () => {
    act(() => setPricesHidden(true));
    renderBlock('/procurement');
    const card = screen.getByRole('button', { name: 'Open Inverters' }).closest('li')!;
    expect(card).not.toHaveTextContent(/62,000|Value/);
  });
});

describe('#2054 the drawer alone, for the Board and Grouped views', () => {
  const host = () => <ProcurementBlock drawerOnly providedRows={procState.data as ProcurementWithRefs[]} />;
  beforeEach(() => {
    procState.data = [row()];
    authState.userId = 'u-finance';
    authState.role = 'Finance';
    orderGate.enabled = [];
    erpGate.enabled = [];
  });

  it('draws the drawer and no table, summary or toolbar; the table view still draws both', () => {
    const { unmount } = renderBlock('/procurement?open=p-1', host());
    expect(screen.getByRole('dialog', { name: 'Inverters' })).toBeInTheDocument();
    expect(screen.queryByRole('table', { hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Procurement stages', hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { hidden: true })).not.toBeInTheDocument();
    unmount();
    renderBlock('/procurement');
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Procurement stages' })).toBeInTheDocument();
  });

  it('shows the action of its host for the purchase that is open, before the link to the full page', () => {
    renderBlock('/procurement?open=p-1', <ProcurementBlock drawerOnly providedRows={procState.data as ProcurementWithRefs[]} quickViewAction={(purchase) => <button type="button">{`Ask for ${purchase.id}`}</button>} />);
    const drawer = within(screen.getByRole('dialog', { name: 'Inverters' }));
    const action = drawer.getByRole('button', { name: 'Ask for p-1' });
    expect(action.compareDocumentPosition(drawer.getByRole('link', { name: 'Open full page' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('asks for nothing while it is closed, and for the order right once a purchase is open', () => {
    const { unmount } = renderBlock('/procurement', host());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(orderGate.enabled).not.toContain(true);
    expect(erpGate.enabled).not.toContain(true);
    unmount();
    renderBlock('/procurement?open=p-1', host());
    expect(orderGate.enabled.at(-1)).toBe(true);
  });

  it('opens every row the host lists: the host has already applied the role scope', () => {
    authState.role = 'Engineer';
    authState.userId = 'u-someone-else';
    renderBlock('/procurement?open=p-1', host());
    expect(screen.getByRole('dialog', { name: 'Inverters' })).toBeInTheDocument();
  });
});

describe('#2054 Full history in the drawer', () => {
  beforeEach(() => {
    procState.data = [row()];
    authState.userId = 'u-finance';
    authState.role = 'Finance';
    setHidePricesActive(false);
    setPricesHidden(false);
  });
  afterEach(() => act(() => setPricesHidden(false)));

  it('reads nothing before the press, then opens a second drawer that Escape closes alone', async () => {
    renderBlock();
    const timeline = screen.getByRole('region', { name: 'Step timeline' });
    expect(screen.queryByText(/History of/)).not.toBeInTheDocument();
    await userEvent.click(within(timeline).getByRole('button', { name: 'Full history' }));
    expect(await screen.findByText('History of procurement p-1 children')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByText(/History of/)).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: 'Inverters' })).toBeInTheDocument();
  });

  it('hides the amounts from a person who may not see prices', async () => {
    act(() => setPricesHidden(true));
    renderBlock();
    await userEvent.click(screen.getByRole('button', { name: 'Full history' }));
    expect(await screen.findByText('History of procurement p-1 children hidden')).toBeInTheDocument();
  });
});
