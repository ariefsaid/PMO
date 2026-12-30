import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ProcurementBlock } from '@/src/components/procurement/ProcurementBlock';

const makeRow = (over: Record<string, unknown> = {}) => ({
  id: 'p-1', code: 'PR-1', title: 'Inverters', status: 'Vendor Invoiced', total_value: 62_000, approved_total_value: null, currency: 'USD',
  project_id: 'proj-1', budget_category: 'Materials', requested_by_id: 'u-requester', approved_by_id: 'u-approver', vendor_id: 'v-1',
  created_at: '2026-10-27T00:00:00.000Z', updated_at: '2026-10-27T00:00:00.000Z', status_events: [],
  project: { name: 'Site', code: 'P1' }, vendor: { name: 'Acme Supply' }, requested_by: { full_name: 'Rina Requester' },
  purchase_requests: [], purchase_orders: [], receipts: [], procurement_invoices: [{ amount: 62_000, erp_outstanding_amount: 62_000, invoice_date: '2026-10-20' }], payments: [],
  ...over,
});

const procState = { data: [makeRow()] as unknown[], isPending: false, isError: false, refetch: vi.fn() };
const authState = { userId: 'u-finance', role: 'Finance' };
const transitionSpy = vi.hoisted(() => vi.fn(async () => undefined));
const exportSpy = vi.hoisted(() => vi.fn(async (_rows: unknown[], ..._args: unknown[]) => undefined));
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { ...actual, repositories: { ...actual.repositories, procurement: { ...actual.repositories.procurement, transition: transitionSpy } } };
});
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: exportSpy, busy: false }) }));
vi.mock('@/src/hooks/useErpPurchaseLinks', () => ({ useLinkErpDocuments: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: () => ({ data: [], isError: false, isPending: false, refetch: vi.fn() }),
  useErpOrphans: () => ({ data: [], isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => procState, useProjectProcurements: () => procState }));
vi.mock('@/src/hooks/useProjects', () => ({ useProject: () => ({ data: null }) }));
vi.mock('@/src/hooks/useProcurementDetail', () => ({
  useProcurementDetail: (id?: string) => {
    const found = (procState.data as Array<ReturnType<typeof makeRow>>).find((candidate) => candidate.id === id);
    return { data: found ? { ...found, items: [{ id: 'item-1', name: 'Inverter', quantity: 2 }], quotations: [], invoices: found.procurement_invoices } : undefined, isPending: false, isError: false, refetch: vi.fn() };
  },
}));
vi.mock('@/src/hooks/useProjectPosition', () => ({ useBudgetPosition: () => ({ rows: [], hasBudget: false, isPending: false, actualsPending: false }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: authState.role, effectiveRole: authState.role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: authState.userId, org_id: 'org-1' }, role: authState.role }) }));

const RouteProbe = () => {
  const location = useLocation();
  return <output data-testid="route-probe" data-state={JSON.stringify(location.state ?? null)}>{location.pathname + location.search}</output>;
};
const renderBlock = (path = '/procurement', projectId?: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><ToastProvider><Routes>
      <Route path="/procurement" element={<><RouteProbe /><ProcurementBlock showCreate={false} projectId={projectId} /></>} />
      <Route path="/procurement/:procurementId" element={<RouteProbe />} />
      <Route path="*" element={<RouteProbe />} />
    </Routes></ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);
const select = async (title: string) => userEvent.click(screen.getByRole('checkbox', { name: `Select ${title}` }));
const openFirstRowMenu = async () => {
  await userEvent.click(screen.getAllByRole('button', { name: 'Row actions' })[0]!);
};

beforeEach(() => {
  procState.data = [makeRow()];
  authState.userId = 'u-finance';
  authState.role = 'Finance';
  transitionSpy.mockClear();
  exportSpy.mockClear();
  sessionStorage.clear();
  window.matchMedia = ((query: string) => ({ matches: query.includes('min-width:'), media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
});

describe('ProcurementBlock floor controls', () => {
  it('floor: Select visible checks every filtered row and updates the selected count', async () => {
    procState.data = [makeRow(), makeRow({ id: 'p-2', code: 'PR-2', title: 'Batteries' })];
    renderBlock();
    await select('Inverters');
    expect(within(screen.getByRole('group', { name: '1 selected' })).getByRole('button', { name: 'Export' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Select visible' }));
    expect(screen.getByRole('checkbox', { name: 'Select Inverters' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select Batteries' })).toBeChecked();
    expect(screen.getByText('2 selected')).toBeInTheDocument();
  });

  it('floor: Clear visible unchecks visible rows and preserves hidden selections', async () => {
    procState.data = [
      makeRow({ status: 'Requested', approved_by_id: null }),
      makeRow({ id: 'p-2', code: 'PR-2', title: 'Batteries', status: 'Ordered' }),
    ];
    renderBlock();
    const stageBand = screen.getByRole('region', { name: 'Procurement stages' });
    const requestStage = within(stageBand).getByRole('button', { name: /^Request/ });
    const orderStage = within(stageBand).getByRole('button', { name: /^Order/ });

    await userEvent.click(requestStage);
    await select('Inverters');
    await userEvent.click(orderStage);
    await userEvent.click(screen.getByRole('button', { name: 'Select visible' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear visible' }));
    expect(screen.getByRole('checkbox', { name: 'Select Batteries' })).not.toBeChecked();
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    await userEvent.click(requestStage);
    expect(screen.getByRole('checkbox', { name: 'Select Inverters' })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Clear visible' }));
    expect(screen.getByRole('checkbox', { name: 'Select Inverters' })).not.toBeChecked();
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument();
  });

  it('floor: Bulk Approve confirms then transitions only selected procurement ids', async () => {
    procState.data = [makeRow({ status: 'Requested', approved_by_id: null }), makeRow({ id: 'p-2', title: 'Batteries', status: 'Requested', approved_by_id: null })];
    await renderBlock();
    await select('Inverters');
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const confirm = await screen.findByRole('dialog', { name: 'Approve this procurement?' });
    expect(transitionSpy).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(transitionSpy).toHaveBeenCalledTimes(1));
    expect(transitionSpy).toHaveBeenCalledWith('p-1', 'Approved');
  });

  it('approves both eligible selections and excludes an ineligible own request', async () => {
    procState.data = [makeRow({ status: 'Requested', approved_by_id: null }), makeRow({ id: 'p-2', title: 'Batteries', status: 'Requested', approved_by_id: null }), makeRow({ id: 'p-3', title: 'Own request', status: 'Requested', requested_by_id: 'u-finance', approved_by_id: null })];
    renderBlock();
    await select('Inverters');
    await select('Batteries');
    await select('Own request');
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const confirm = await screen.findByRole('dialog', { name: 'Approve 2 procurements?' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(transitionSpy).toHaveBeenCalledTimes(2));
    expect(transitionSpy).toHaveBeenCalledWith('p-1', 'Approved');
    expect(transitionSpy).toHaveBeenCalledWith('p-2', 'Approved');
  });

  it('floor: Bulk Return sends the entered reason with only selected procurement ids', async () => {
    procState.data = [makeRow({ status: 'Requested', approved_by_id: null }), makeRow({ id: 'p-2', title: 'Batteries', status: 'Requested', approved_by_id: null })];
    renderBlock();
    await select('Inverters');
    await userEvent.click(screen.getByRole('button', { name: 'Return' }));
    const dialog = await screen.findByRole('dialog', { name: 'Return procurement' });
    await userEvent.type(within(dialog).getByLabelText(/Reason for returning/i), 'Update the quantity');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Return' }));
    await waitFor(() => expect(transitionSpy).toHaveBeenCalledWith('p-1', 'Rejected', 'Update the quantity'));
    expect(transitionSpy).toHaveBeenCalledTimes(1);
  });

  it('floor: Bulk Export passes only selected rows to the export action', async () => {
    procState.data = [makeRow(), makeRow({ id: 'p-2', code: 'PR-2', title: 'Batteries' })];
    renderBlock();
    await select('Inverters');
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(exportSpy).toHaveBeenCalledTimes(1);
    expect(exportSpy.mock.calls[0]?.[0]).toEqual([expect.objectContaining({ id: 'p-1' })]);
  });

  it('floor: Clear selection unchecks rows and closes the selection bar', async () => {
    renderBlock();
    await select('Inverters');
    await userEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(screen.getByRole('checkbox', { name: 'Select Inverters' })).not.toBeChecked();
    expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
  });

  it('keeps selection and export in the project tab', async () => {
    renderBlock('/procurement', 'proj-1');
    await select('Inverters');
    const bar = screen.getByRole('group', { name: '1 selected' });
    await userEvent.click(within(bar).getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(exportSpy).toHaveBeenCalled());
    expect((exportSpy.mock.calls[0]![0] as Array<{ id: string }>).map((row) => row.id)).toEqual(['p-1']);
  });

  it('floor: a phone row opens its drawer, which reaches the matching procurement record', async () => {
    window.matchMedia = ((query: string) => ({ matches: query.includes('max-width: 639px'), media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
    renderBlock();
    await userEvent.click(within(screen.getByTestId('dt-card-branch')).getByRole('button', { name: 'Open Inverters' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('link', { name: 'Open full page' }));
    expect(screen.getByTestId('route-probe')).toHaveTextContent('/procurement/p-1');
  });

  it('floor: Row menu Open procurement opens that record', async () => {
    renderBlock();
    await openFirstRowMenu();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Open procurement' }));
    expect(screen.getByTestId('route-probe')).toHaveTextContent('/procurement/p-1');
  });

  it('floor: Row menu Record another document opens that procurement record', async () => {
    renderBlock();
    await openFirstRowMenu();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Record another document' }));
    expect(screen.getByTestId('route-probe')).toHaveTextContent('/procurement/p-1');
  });

  it('floor: Row menu Approve confirms the selected procurement id', async () => {
    procState.data = [makeRow({ status: 'Requested', approved_by_id: null })];
    renderBlock();
    await openFirstRowMenu();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Approve' }));
    const confirm = await screen.findByRole('dialog', { name: 'Approve this procurement?' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(transitionSpy).toHaveBeenCalledWith('p-1', 'Approved'));
  });

  it('floor: Row menu Link a file opens the document surface for that procurement', async () => {
    renderBlock();
    await openFirstRowMenu();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Link a file' }));
    expect(screen.getByTestId('route-probe')).toHaveTextContent('/procurement/p-1/documents');
  });

  it('floor: Row menu Export passes just that row to the export action', async () => {
    renderBlock();
    await openFirstRowMenu();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Export' }));
    expect(exportSpy).toHaveBeenCalledTimes(1);
    expect(exportSpy.mock.calls[0]?.[0]).toEqual([expect.objectContaining({ id: 'p-1' })]);
  });

  it('floor: Copy link writes the selected procurement URL and announces success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderBlock();
    await openFirstRowMenu();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/procurement/p-1`));
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
  });

  it('#3135: a Draft the person raised offers Submit for approval in the row menu; once submitted it does not', async () => {
    authState.userId = 'u-inspector';
    authState.role = 'Engineer';
    procState.data = [makeRow({ status: 'Draft', approved_by_id: null, requested_by_id: 'u-inspector' })];
    const { unmount } = renderBlock();
    await openFirstRowMenu();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Submit for approval' }));
    await waitFor(() => expect(transitionSpy).toHaveBeenCalledWith('p-1', 'Requested'));
    unmount();
    procState.data = [makeRow({ status: 'Requested', approved_by_id: null, requested_by_id: 'u-inspector' })];
    renderBlock();
    await openFirstRowMenu();
    await screen.findByRole('menuitem', { name: 'Copy link' });
    expect(screen.queryByRole('menuitem', { name: 'Submit for approval' })).not.toBeInTheDocument();
  });

  it('floor: Cancel procurement confirms then transitions that row to Cancelled', async () => {
    procState.data = [makeRow({ status: 'Requested', approved_by_id: null })];
    renderBlock();
    await openFirstRowMenu();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Cancel procurement' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Cancel this procurement?' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel procurement' }));
    await waitFor(() => expect(transitionSpy).toHaveBeenCalledWith('p-1', 'Cancelled'));
  });

  it('floor: Drawer More procurement actions opens its action menu', async () => {
    renderBlock('/procurement?open=p-1');
    const drawer = screen.getByRole('dialog');
    await userEvent.click(within(drawer).getByRole('button', { name: 'More procurement actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Record another document' })).toBeInTheDocument();
  });

  it('floor: Procurement sort orders titles ascending then descending', async () => {
    procState.data = [makeRow({ id: 'p-b', title: 'Bravo' }), makeRow({ id: 'p-a', title: 'Alpha' }), makeRow({ id: 'p-c', title: 'Charlie' })];
    renderBlock();
    const order = () => screen.getAllByRole('button', { name: /^Open / }).map((button) => button.getAttribute('aria-label')!.replace('Open ', ''));
    await userEvent.click(screen.getByRole('button', { name: /^Procurement/ }));
    expect(order()).toEqual(['Alpha', 'Bravo', 'Charlie']);
    await userEvent.click(screen.getByRole('button', { name: /^Procurement/ }));
    expect(order()).toEqual(['Charlie', 'Bravo', 'Alpha']);
  });

  // #2497: the company list names the category under the project; a project tab keeps the sortable Category column.
  it('floor: Category sort orders categories ascending then descending', async () => {
    procState.data = [makeRow({ id: 'p-s', title: 'Services row', budget_category: 'Services' }), makeRow({ id: 'p-m', title: 'Materials row', budget_category: 'Materials' })];
    renderBlock('/procurement', 'pr-1');
    const order = () => screen.getAllByRole('button', { name: /^Open / }).map((button) => button.getAttribute('aria-label')!.replace('Open ', ''));
    await userEvent.click(screen.getByRole('button', { name: /^Category/ }));
    expect(order()).toEqual(['Materials row', 'Services row']);
    await userEvent.click(screen.getByRole('button', { name: /^Category/ }));
    expect(order()).toEqual(['Services row', 'Materials row']);
  });

  it('floor: Status sort orders the lifecycle ascending then descending', async () => {
    procState.data = [makeRow({ id: 'p-d', title: 'Draft row', status: 'Draft' }), makeRow({ id: 'p-a', title: 'Approved row', status: 'Approved' })];
    renderBlock();
    const order = () => screen.getAllByRole('button', { name: /^Open / }).map((button) => button.getAttribute('aria-label')!.replace('Open ', ''));
    // #2497: by lifecycle step (Draft before Approved), not by the alphabet of the label.
    await userEvent.click(screen.getByRole('button', { name: /^Status/ }));
    expect(order()).toEqual(['Draft row', 'Approved row']);
    await userEvent.click(screen.getByRole('button', { name: /^Status/ }));
    expect(order()).toEqual(['Approved row', 'Draft row']);
  });

  it('floor: Raised by sort orders owners ascending then descending', async () => {
    procState.data = [makeRow({ id: 'p-r', title: 'Rina row', requested_by: { full_name: 'Rina' } }), makeRow({ id: 'p-a', title: 'Alice row', requested_by: { full_name: 'Alice' } }), makeRow({ id: 'p-z', title: 'Zoe row', requested_by: { full_name: 'Zoe' } })];
    renderBlock();
    const order = () => screen.getAllByRole('button', { name: /^Open / }).map((button) => button.getAttribute('aria-label')!.replace('Open ', ''));
    await userEvent.click(screen.getByRole('button', { name: /^Raised by/ }));
    expect(order()).toEqual(['Alice row', 'Rina row', 'Zoe row']);
    await userEvent.click(screen.getByRole('button', { name: /^Raised by/ }));
    expect(order()).toEqual(['Zoe row', 'Rina row', 'Alice row']);
  });

  it('floor: Request stage chip writes the stage to the URL, filters rows and toggles off', async () => {
    procState.data = [
      makeRow({ status: 'Requested', approved_by_id: null }),
      makeRow({ id: 'p-2', code: 'PR-2', title: 'Batteries', status: 'Ordered' }),
    ];
    renderBlock();
    const requestChip = within(screen.getByRole('region', { name: 'Procurement stages' })).getByRole('button', { name: /^Request/ });
    await userEvent.click(requestChip);
    expect(screen.getByRole('button', { name: 'Open Inverters' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Batteries' })).not.toBeInTheDocument();
    expect(requestChip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('route-probe')).toHaveTextContent('/procurement?stage=request');
    await userEvent.click(requestChip);
    expect(requestChip).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('route-probe')).toHaveTextContent(/^\/procurement$/);
    expect(screen.getByRole('button', { name: 'Open Batteries' })).toBeInTheDocument();
  });

  it('floor: Order stage chip writes the stage to the URL and filters rows', async () => {
    procState.data = [
      makeRow({ status: 'Requested', approved_by_id: null }),
      makeRow({ id: 'p-2', code: 'PR-2', title: 'Batteries', status: 'Ordered' }),
    ];
    renderBlock();
    await userEvent.click(within(screen.getByRole('region', { name: 'Procurement stages' })).getByRole('button', { name: /^Order/ }));
    expect(screen.getByRole('button', { name: 'Open Batteries' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Inverters' })).not.toBeInTheDocument();
    expect(screen.getByTestId('route-probe')).toHaveTextContent('/procurement?stage=order');
  });

  it('floor: Receive stage chip writes the stage to the URL and filters rows', async () => {
    procState.data = [
      makeRow({ status: 'Requested', approved_by_id: null }),
      makeRow({ id: 'p-2', code: 'PR-2', title: 'Batteries', status: 'Received' }),
    ];
    renderBlock();
    await userEvent.click(within(screen.getByRole('region', { name: 'Procurement stages' })).getByRole('button', { name: /^Receive/ }));
    expect(screen.getByRole('button', { name: 'Open Batteries' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Inverters' })).not.toBeInTheDocument();
    expect(screen.getByTestId('route-probe')).toHaveTextContent('/procurement?stage=receive');
  });

  it('floor: Pay stage chip writes the stage to the URL and filters rows', async () => {
    procState.data = [
      makeRow(),
      makeRow({ id: 'p-2', code: 'PR-2', title: 'Batteries', status: 'Draft' }),
    ];
    renderBlock();
    await userEvent.click(within(screen.getByRole('region', { name: 'Procurement stages' })).getByRole('button', { name: /^Pay/ }));
    expect(screen.getByRole('button', { name: 'Open Inverters' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Batteries' })).not.toBeInTheDocument();
    expect(screen.getByTestId('route-probe')).toHaveTextContent('/procurement?stage=pay');
  });

  it('floor: Loading the list with the stage in the URL shows that chip selected and the rows filtered', async () => {
    procState.data = [
      makeRow({ status: 'Requested', approved_by_id: null }),
      makeRow({ id: 'p-2', code: 'PR-2', title: 'Batteries', status: 'Ordered' }),
    ];
    renderBlock('/procurement?stage=request');
    expect(within(screen.getByRole('region', { name: 'Procurement stages' })).getByRole('button', { name: /^Request/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Open Inverters' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Batteries' })).not.toBeInTheDocument();
  });

  it('floor: Drawer Open full page carries the same list-return context a direct row open does', async () => {
    renderBlock('/procurement?open=p-1');
    const drawer = screen.getByRole('dialog');
    await userEvent.click(within(drawer).getByRole('link', { name: 'Open full page' }));
    expect(screen.getByTestId('route-probe')).toHaveTextContent('/procurement/p-1');
    const state = JSON.parse(screen.getByTestId('route-probe').getAttribute('data-state') ?? 'null') as { pmoListReturn?: { list?: string; path?: string } } | null;
    expect(state?.pmoListReturn).toMatchObject({ list: 'procurement', path: '/procurement?open=p-1' });
  });
});
