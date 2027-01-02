import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BahasaProvider } from '@/test/bahasa';
import { formatCurrency, formatDay, formatDateTime } from '@/src/lib/format';

const { repo, listProcurementsByProject, listBudgetVersions, procDetail, authState } = vi.hoisted(() => {
  const listBudgetVersions = vi.fn();
  const listProcurementsByProject = vi.fn();
  return {
    repo: {
      recordHistory: { list: vi.fn(), lookupNames: vi.fn(), lookupProfiles: vi.fn(), lookupMilestones: vi.fn(), lookupWorkOrders: vi.fn(), lookupProcurements: vi.fn(), lookupBudgetVersions: vi.fn(), lookupBudgetLines: vi.fn() },
      profile: { listOrgProfiles: vi.fn() },
      company: { listOptions: vi.fn(), getMany: vi.fn() },
      task: { list: vi.fn(), listByIds: vi.fn() },
      milestone: { list: vi.fn() },
      workOrder: { list: vi.fn() },
      // PR-2 (7b63bc389 "Refresh budget and timesheet query consumers") moved useBudgetVersions onto
      // the repository seam, so the versions read arrives here; the journey is unchanged.
      budget: { listVersions: listBudgetVersions },
      procurement: { listByProject: listProcurementsByProject },
    },
    listProcurementsByProject,
    listBudgetVersions,
    procDetail: { data: undefined as Record<string, unknown> | undefined },
    authState: { orgId: 'org-1' },
  };
});
const priceAccess = vi.hoisted(() => ({ visible: true }));
vi.mock('@/src/hooks/useHidePrices', () => ({ useMaySeePrices: () => priceAccess.visible }));
vi.mock('@/src/lib/repositories', () => ({ repositories: repo }));
vi.mock('@/src/lib/db/procurements', () => ({ listProcurementsByProject }));
// #878: the procurement History names its document children (PR / RFQ / PO / payment) from the SAME
// cached detail query the page itself uses — the hook stays disabled off a procurement History.
vi.mock('@/src/hooks/useProcurementDetail', () => ({
  useProcurementDetail: (id: string | undefined) => ({
    data: id ? procDetail.data : undefined,
    isPending: false,
    isError: false,
  }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: authState.orgId } }) }));

const workOrderTypes = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/repositories/workOrderLists', () => ({ workOrderListRepository: { types: workOrderTypes } }));

import { RecordHistory } from '../RecordHistory';
import { redactWorkOrderHistory } from '../workOrderHistoryPrivacy';

const ev = (n: number, over: Record<string, unknown> = {}) => ({
  id: `e${n}`, source: 'change', seq: n, entityType: 'project', entityId: 'p1', op: 'update', action: null,
  actorId: 'u1', changes: {}, detail: null, currency: 'USD', createdAt: new Date(Date.now() - n * 60_000).toISOString(),
  ...over,
});

const renderIt = (props: Partial<React.ComponentProps<typeof RecordHistory>> = {}, wrap = false) => {
  const ui = (
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RecordHistory entityType="project" entityId="p1" {...props} />
      </QueryClientProvider>
    </MemoryRouter>
  );
  return render(wrap ? <BahasaProvider>{ui}</BahasaProvider> : ui);
};

beforeEach(() => {
  vi.resetAllMocks();
  authState.orgId = 'org-1';
  priceAccess.visible = true;
  repo.recordHistory.lookupNames.mockResolvedValue({});
  repo.recordHistory.lookupProfiles.mockImplementation(async (ids: string[]) => [
    { id: 'u1', full_name: 'Dana PM' }, { id: 'u2', full_name: 'Sam Lead' },
  ].filter((profile) => ids.includes(profile.id)));
  repo.recordHistory.lookupMilestones.mockImplementation(async (_projectId: string, ids: string[]) => [
    { id: 'm1', name: 'Design freeze' }, { id: 'm2', name: 'Handover' },
  ].filter((milestone) => ids.includes(milestone.id)));
  repo.recordHistory.lookupWorkOrders.mockImplementation(async (_projectId: string, ids: string[]) => [
    { id: 'wo1', wo_number: 'WO-001', title: 'Phase 1' },
  ].filter((order) => ids.includes(order.id)));
  repo.recordHistory.lookupProcurements.mockImplementation(async (_projectId: string, ids: string[]) => [
    { id: 'pr1', code: 'PR-0007', title: 'Valves' }, { id: 'pr2', code: null, title: 'Gaskets' },
  ].filter((purchase) => ids.includes(purchase.id)));
  repo.recordHistory.lookupBudgetVersions.mockImplementation(async (_projectId: string, ids: string[]) => [
    { id: 'bv1', name: 'Baseline', version: 1 },
  ].filter((version) => ids.includes(version.id)));
  repo.recordHistory.lookupBudgetLines.mockImplementation(async (_projectId: string, ids: string[]) => [
    { id: 'li1', description: 'Site crew', category: 'Labor' },
  ].filter((line) => ids.includes(line.id)));
  repo.profile.listOrgProfiles.mockResolvedValue([
    { id: 'u1', full_name: 'Dana PM' }, { id: 'u2', full_name: 'Sam Lead' },
  ]);
  repo.company.listOptions.mockResolvedValue([{ id: 'c1', name: 'Acme Corp' }, { id: 'c2', name: 'Globex' }]);
  repo.company.getMany.mockImplementation(async (ids: string[]) => [
    { id: 'c1', name: 'Acme Corp' }, { id: 'c2', name: 'Globex' },
  ].filter((company) => ids.includes(company.id)));
  repo.task.list.mockResolvedValue([
    { id: 't1', name: 'Install pump' }, { id: 't2', name: 'Commission pump' },
  ]);
  repo.task.listByIds.mockImplementation(async (ids: string[]) => [
    { id: 't1', name: 'Install pump', project_id: 'p1' }, { id: 't2', name: 'Commission pump', project_id: 'p1' },
  ].filter((task) => ids.includes(task.id)));
  repo.milestone.list.mockResolvedValue([{ id: 'm1', name: 'Design freeze' }, { id: 'm2', name: 'Handover' }]);
  repo.workOrder.list.mockResolvedValue([{ id: 'wo1', wo_number: 'WO-001', title: 'Phase 1' }]);
  listProcurementsByProject.mockResolvedValue([
    { id: 'pr1', code: 'PR-0007', title: 'Valves' }, { id: 'pr2', code: null, title: 'Gaskets' },
  ]);
  listBudgetVersions.mockResolvedValue([
    { id: 'bv1', name: 'Baseline', version: 1, line_items: [{ id: 'li1', description: 'Site crew', category: 'Labor' }] },
  ]);
});

afterEach(() => vi.useRealTimers());

describe('#3952 the short name and the type of a work order', () => {
  const OLD_TYPE = '31830000-0000-4000-8000-000000000001';
  const NEW_TYPE = '31830000-0000-4000-8000-000000000002';
  const change = ev(1, { entityType: 'work_order', entityId: 'w1', changes: { short_name: { old: null, new: 'Jetty fab' }, work_order_type_id: { old: OLD_TYPE, new: NEW_TYPE } } });
  const order = { entityType: 'work_order', entityId: 'w1' } as const;
  const lines = async (button: string) => {
    const row = await screen.findByTestId('history-event');
    await userEvent.click(within(row).getByRole('button', { name: button }));
    return () => within(row).getAllByRole('listitem').map((item) => item.textContent);
  };
  beforeEach(() => {
    repo.recordHistory.list.mockResolvedValue({ events: [change], nextCursor: null });
    workOrderTypes.mockResolvedValue([{ id: NEW_TYPE, label: 'Fabrication', archived_at: null }, { id: OLD_TYPE, label: 'Retired type', archived_at: '2026-01-01' }]);
  });

  it('one save reads as one entry with the old and the new value of both, an archived type by its name too', async () => {
    renderIt({ ...order, hideAmounts: false });
    const read = await lines('View details');
    await waitFor(() => expect(read()).toEqual(['Short name: empty → Jetty fab', 'Type: Retired type → Fabrication']));
  });

  it('a person who may not see prices reads both values too: the page shows them both', async () => {
    priceAccess.visible = false;
    renderIt(order);
    const read = await lines('View details');
    await waitFor(() => expect(read()).toEqual(['Short name: empty → Jetty fab', 'Type: Retired type → Fabrication']));
  });

  it('reads in Indonesian', async () => {
    renderIt({ ...order, hideAmounts: false }, true);
    const read = await lines('Lihat detail perubahan');
    await waitFor(() => expect(read()).toEqual(['Nama singkat: kosong → Jetty fab', 'Jenis: Retired type → Fabrication']));
  });

  it('the list of types is read only for a history that names one', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [ev(1, { ...order, changes: { short_name: { old: null, new: 'Jetty fab' } } })], nextCursor: null });
    renderIt({ ...order, hideAmounts: false });
    await screen.findByTestId('history-event');
    expect(workOrderTypes).not.toHaveBeenCalled();
  });

  it('keeps a value that is not plain text or an id behind the word changed', () => {
    const projected = redactWorkOrderHistory(ev(1, { ...order, changes: { short_name: { old: null, new: { amount: 123456 } }, work_order_type_id: { old: 'Budget 123456', new: null } } }) as Parameters<typeof redactWorkOrderHistory>[0]);
    expect(JSON.stringify(projected)).not.toContain('123456');
    expect(projected.changes).toEqual({ short_name: { changed: true }, work_order_type_id: { changed: true } });
  });
});

describe('work order history with hidden prices', () => {
  it('keeps status but masks known and unknown values throughout the rendered history', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [ev(1, { entityType: 'work_order', entityId: 'w1', changes: { status: { old: 'Draft', new: 'Issued' }, order_value: { old: 123456, new: 987654 }, future_total: { old: 555123, new: 888123 } } })], nextCursor: null });
    const view = renderIt({ entityType: 'work_order', entityId: 'w1' });
    const row = await screen.findByTestId('history-event');
    await userEvent.click(within(row).getByRole('button', { name: 'View details' }));
    expect(row).toHaveTextContent('Draft → Issued');
    for (const amount of ['123456', '987654', '555123', '888123', '123,456', '987,654']) expect(view.container).not.toHaveTextContent(amount);
  });

  it('removes values and arbitrary audit details from the projection used by display and export', () => {
    const input = ev(1, { entityType: 'work_order', action: 'amount_123456', detail: { amount: 123456 }, changes: { status: { old: 'Draft', new: 'Issued', extra: 123456 }, future_123456: { new: 123456 }, title: { new: 'Budget 123456' } } });
    const projected = redactWorkOrderHistory(input as Parameters<typeof redactWorkOrderHistory>[0]);
    expect(JSON.stringify(projected)).not.toContain('123456');
    expect(projected.changes.status).toEqual({ old: 'Draft', new: 'Issued' });
    const unsafe = redactWorkOrderHistory(ev(2, { entityType: 'work_order', changes: { status: { old: 'Draft', new: 'Issued for 123456' } } }) as Parameters<typeof redactWorkOrderHistory>[0]);
    expect(JSON.stringify(unsafe)).not.toContain('123456');
    expect(unsafe.changes.status).toEqual({ changed: true });
  });

  it('does not trust an opt-out while the viewer cannot see prices', async () => {
    priceAccess.visible = false;
    repo.recordHistory.list.mockResolvedValue({ events: [ev(1, { entityType: 'work_order', entityId: 'w1', changes: { order_value: { old: 123456, new: 987654 } } })], nextCursor: null });
    const view = renderIt({ entityType: 'work_order', entityId: 'w1', hideAmounts: false });
    const row = await screen.findByTestId('history-event');
    await userEvent.click(within(row).getByRole('button', { name: 'View details' }));
    expect(view.container).not.toHaveTextContent('123,456');
    expect(view.container).not.toHaveTextContent('987,654');
  });

  it('retains money details for a viewer with price access', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [ev(1, { entityType: 'work_order', entityId: 'w1', changes: { order_value: { old: 1000, new: 2500 } } })], nextCursor: null });
    renderIt({ entityType: 'work_order', entityId: 'w1', hideAmounts: false });
    const row = await screen.findByTestId('history-event');
    await userEvent.click(within(row).getByRole('button', { name: 'View details' }));
    expect(row).toHaveTextContent('1,000');
    expect(row).toHaveTextContent('2,500');
  });
});

describe('RecordHistory — formatting (AC-CHG-015)', () => {
  it('does not announce a history placeholder as busy when the read is disabled', () => {
    vi.useFakeTimers();
    authState.orgId = '';
    renderIt();
    expect(repo.recordHistory.list).not.toHaveBeenCalled();
    expect(screen.getByTestId('liststate-loading')).toHaveAttribute('aria-busy', 'false');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts a fresh slow wait when a different history read replaces a pending one', async () => {
    vi.useFakeTimers();
    let finishFirst: (page: unknown) => void = () => undefined;
    let finishSecond: (page: unknown) => void = () => undefined;
    repo.recordHistory.list
      .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishSecond = resolve; }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = (entityId: string) => (
      <MemoryRouter><QueryClientProvider client={client}><RecordHistory entityType="project" entityId={entityId} /></QueryClientProvider></MemoryRouter>
    );
    const view = render(tree('project-one'));
    const slow = 'This section is taking longer than usual…';
    await act(async () => { vi.advanceTimersByTime(4_999); });
    view.rerender(tree('project-two'));
    expect(repo.recordHistory.list).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(slow)).not.toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(screen.queryAllByText(slow)).toHaveLength(0);
    await act(async () => { vi.advanceTimersByTime(4_999); });
    expect(screen.getAllByText(slow)).toHaveLength(2);
    await act(async () => { finishFirst({ events: [], nextCursor: null }); finishSecond({ events: [], nextCursor: null }); });
  });

  it('reads only the people named by each visible history page', async () => {
    repo.recordHistory.list
      .mockResolvedValueOnce({ events: [ev(2, { actorId: 'u1', changes: { project_manager_id: { old: 'u2', new: 'u1' } } })], nextCursor: { seq: 2, at: '2026-10-06T09:00:00Z' } })
      .mockResolvedValueOnce({ events: [ev(1, { actorId: 'u3', changes: {} })], nextCursor: null });
    repo.recordHistory.lookupProfiles.mockImplementation(async (ids: string[]) => ids.map((id) => ({ id, full_name: `Person ${id}` })));
    renderIt();
    expect(await screen.findByText('Person u1')).toBeInTheDocument();
    expect(screen.getByText('Person u2 → Person u1')).toBeInTheDocument();
    expect(repo.profile.listOrgProfiles).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Load older' }));
    expect(await screen.findByText('Person u3')).toBeInTheDocument();
    expect(repo.recordHistory.lookupProfiles.mock.calls.map(([ids]) => ids)).toEqual([['u1', 'u2'], ['u3']]);
  });
  it('reports the loaded event count and uses the shared record empty state in activity mode', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [], nextCursor: null });
    const count = vi.fn();
    renderIt({ activity: true, onCountChange: count });
    expect(await screen.findByTestId('record-empty-state')).toHaveTextContent('No changes recorded yet');
    await waitFor(() => expect(count).toHaveBeenLastCalledWith(0, false));
  });

  it('uses the shared empty state when an activity filter has no matches', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [], nextCursor: null });
    renderIt({ activity: true, kind: 'tasks' });
    expect(await screen.findByTestId('record-empty-state')).toBeInTheDocument();
  });
  it('the entry title keeps its compact box and shared phone hit-area target', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [ev(1, { op: 'insert' })], nextCursor: null });
    renderIt();

    const row = await screen.findByTestId('history-event');
    const title = within(row).getByRole('button', { name: 'Project created' });
    expect(title).toHaveClass('touch-target', 'touch-target-overlay');
  });

  it('AC-CHG-015 retains earlier names while resolving more than fifty appended child events', async () => {
    const first = Array.from({ length: 40 }, (_, i) => ev(i + 1, { entityType: 'purchase_request', entityId: `child-${i + 1}`, op: 'insert' }));
    const second = Array.from({ length: 35 }, (_, i) => ev(i + 41, { entityType: 'purchase_request', entityId: `child-${i + 41}`, op: 'insert' }));
    const cursor = { seq: 1, at: '2026-10-06T09:00:00Z' };
    repo.recordHistory.list.mockResolvedValueOnce({ events: first, nextCursor: cursor }).mockResolvedValueOnce({ events: second, nextCursor: null });
    let release: (value: unknown) => void = () => {};
    repo.recordHistory.lookupNames.mockImplementation(({ purchase_request }: { purchase_request: string[] }) => {
      const names = { purchase_request: new Map(purchase_request.map((id) => [id, `PR-${id}`])) };
      return purchase_request.includes('child-75') ? new Promise((resolve) => { release = resolve; }) : Promise.resolve(names);
    });
    renderIt({ includeChildren: true });
    expect(await screen.findByText('Purchase request · PR-child-1')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load older' }));
    await waitFor(() => expect(repo.recordHistory.lookupNames).toHaveBeenLastCalledWith({ purchase_request: second.map((event) => event.entityId) }));
    expect(screen.getByText('Purchase request · PR-child-1')).toBeInTheDocument();
    release({ purchase_request: new Map(second.map((event) => [event.entityId, `PR-${event.entityId}`])) });
    expect(await screen.findByText('Purchase request · PR-child-75')).toBeInTheDocument();
    expect(screen.getByText('Purchase request · PR-child-1')).toBeInTheDocument();
  });

  it('keeps reference lookups scoped to the current organization and history record', async () => {
    const event = ev(1, { entityType: 'purchase_request', entityId: 'shared-child', op: 'insert' });
    repo.recordHistory.list.mockResolvedValue({ events: [event], nextCursor: null });
    let resolveSecond: (value: unknown) => void = () => {};
    repo.recordHistory.lookupNames
      .mockResolvedValueOnce({ purchase_request: new Map([['shared-child', 'First record name']]) })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }))
      .mockResolvedValueOnce({ purchase_request: new Map([['shared-child', 'Second organization name']]) });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = (entityId: string) => (
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <RecordHistory entityType="project" entityId={entityId} includeChildren />
        </QueryClientProvider>
      </MemoryRouter>
    );
    const view = render(tree('project-one'));

    expect(await screen.findByText('Purchase request · First record name')).toBeInTheDocument();
    view.rerender(tree('project-two'));
    await waitFor(() => expect(repo.recordHistory.lookupNames).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Purchase request · First record name')).not.toBeInTheDocument();
    expect(screen.getByText('Purchase request · Unavailable')).toBeInTheDocument();
    resolveSecond({ purchase_request: new Map([['shared-child', 'Second record name']]) });
    expect(await screen.findByText('Purchase request · Second record name')).toBeInTheDocument();

    authState.orgId = 'org-2';
    view.rerender(tree('project-two'));
    expect(await screen.findByText('Purchase request · Second organization name')).toBeInTheDocument();
    expect(repo.recordHistory.lookupNames).toHaveBeenCalledTimes(3);
  });

  it('reports a failed appended name lookup without replacing known names or inventing new ones', async () => {
    const first = Array.from({ length: 40 }, (_, i) => ev(i + 1, { entityType: 'purchase_request', entityId: `child-${i + 1}`, op: 'insert' }));
    const second = Array.from({ length: 35 }, (_, i) => ev(i + 41, { entityType: 'purchase_request', entityId: `child-${i + 41}`, op: 'insert' }));
    repo.recordHistory.list.mockResolvedValueOnce({ events: first, nextCursor: { seq: 1, at: '2026-10-06T09:00:00Z' } })
      .mockResolvedValueOnce({ events: second, nextCursor: null });
    repo.recordHistory.lookupNames
      .mockImplementationOnce(({ purchase_request }: { purchase_request: string[] }) => Promise.resolve({
        purchase_request: new Map(purchase_request.map((id) => [id, `PR-${id}`])),
      }))
      .mockRejectedValueOnce(new Error('later name chunk diagnostic'));
    renderIt({ includeChildren: true });

    expect(await screen.findByText('Purchase request · PR-child-1')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load older' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Some record names could not be loaded.');
    expect(screen.getByText('Purchase request · PR-child-1')).toBeInTheDocument();
    expect(screen.getAllByText('Purchase request · Unavailable').length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/later name chunk diagnostic/);
  });

  it('HI-1: resolves only procurement child event IDs on the loaded History page', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [
      ev(4, { entityType: 'purchase_request', entityId: 'pr-child', changes: {} }),
      ev(3, { entityType: 'rfq', entityId: 'rfq-child', changes: {} }),
      ev(2, { entityType: 'purchase_order', entityId: 'po-child', changes: {} }),
      ev(1, { entityType: 'payment', entityId: 'pay-child', changes: {} }),
    ], nextCursor: null });
    repo.recordHistory.lookupNames.mockResolvedValue({
      purchase_request: new Map([['pr-child', 'PR-0001']]),
      rfq: new Map([['rfq-child', 'RFQ-0001']]),
      purchase_order: new Map([['po-child', 'PO-0001']]),
      payment: new Map([['pay-child', 'PAY-0001']]),
    });
    renderIt({ includeChildren: true });
    expect(await screen.findByText('Purchase request · PR-0001')).toBeInTheDocument();
    expect(screen.getByText('RFQ · RFQ-0001')).toBeInTheDocument();
    expect(screen.getByText('Purchase order · PO-0001')).toBeInTheDocument();
    expect(screen.getByText('Payment · PAY-0001')).toBeInTheDocument();
    expect(repo.recordHistory.lookupNames).toHaveBeenCalledWith({
      purchase_request: ['pr-child'], rfq: ['rfq-child'], purchase_order: ['po-child'], payment: ['pay-child'],
    });
  });

  it('#961 history-bill-label shows Unavailable without leaking a hidden bill number or id', async () => {
    const hiddenLinkId = 'private-link-id-42';
    const hiddenBillNumber = 'PRIVATE-VI-987';
    repo.recordHistory.list.mockResolvedValue({ events: [
      ev(1, { entityType: 'vendor_withholding_slip_bill', entityId: hiddenLinkId, op: 'insert', changes: {} }),
    ], nextCursor: null });
    // RLS can hide the linked invoice, leaving the joined invoice absent in lookupNames.
    repo.recordHistory.lookupNames.mockResolvedValue({ vendor_withholding_slip_bill: new Map() });

    renderIt({ entityType: 'vendor_withholding_slip', entityId: 'slip-1', includeChildren: true });

    const label = await screen.findByText('Bukti potong bill link · Unavailable');
    const history = screen.getByTestId('record-history');
    expect(label).toBeInTheDocument();
    expect(history).not.toHaveTextContent(hiddenLinkId);
    expect(history).not.toHaveTextContent(hiddenBillNumber);
  });

  it('#961 history-bill-label names a linked withholding bill', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [
      ev(1, { entityType: 'vendor_withholding_slip_bill', entityId: 'link-1', op: 'insert', changes: {} }),
    ], nextCursor: null });
    repo.recordHistory.lookupNames.mockResolvedValue({
      vendor_withholding_slip_bill: new Map([['link-1', 'VI-2026-01']]),
    });

    renderIt({ entityType: 'vendor_withholding_slip', entityId: 'slip-1', includeChildren: true });

    expect(await screen.findByText('Bukti potong bill link · VI-2026-01')).toBeInTheDocument();
    expect(screen.queryByText(/Unavailable/)).not.toBeInTheDocument();
    expect(repo.recordHistory.lookupNames).toHaveBeenCalledWith({ vendor_withholding_slip_bill: ['link-1'] });
  });

  it('AC-PFIN-008 resolves old and new invoice project references to names without exposing UUIDs', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [
      ev(1, { entityType: 'sales_invoice', entityId: 'si-1', changes: {
        project_id: { old: 'project-old', new: 'project-new' },
      } }),
    ], nextCursor: null });
    repo.recordHistory.lookupNames.mockResolvedValue({ project: new Map([
      ['project-old', 'Old project'], ['project-new', 'New project'],
    ]) });
    renderIt({ includeChildren: true });
    expect(await screen.findByText('Old project → New project')).toBeInTheDocument();
    expect(repo.recordHistory.lookupNames).toHaveBeenCalledWith({ project: ['project-old', 'project-new'], sales_invoice: ['si-1'] });
    expect(document.body.textContent).not.toMatch(/project-old|project-new/);
  });

  it('HI-2: names invoice event records from only the event IDs on the visible page', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [
      ev(2, { entityType: 'sales_invoice', entityId: 'si-1', changes: {} }),
      ev(1, { entityType: 'procurement_invoice', entityId: 'vi-1', changes: {} }),
    ], nextCursor: null });
    repo.recordHistory.lookupNames.mockResolvedValue({
      sales_invoice: new Map([['si-1', 'SI-2026-01']]),
      procurement_invoice: new Map([['vi-1', 'VI-2026-01']]),
    });
    renderIt({ includeChildren: true, kindFilters: true });
    expect(await screen.findByText('Sales invoice · SI-2026-01')).toBeInTheDocument();
    expect(screen.getByText('Supplier invoice · VI-2026-01')).toBeInTheDocument();
    expect(repo.recordHistory.lookupNames).toHaveBeenCalledWith({
      sales_invoice: ['si-1'], procurement_invoice: ['vi-1'],
    });
  });

  it('M7 names each actor\'s job role beside the name, with the date and time', async () => {
    repo.recordHistory.lookupProfiles.mockResolvedValueOnce([
      { id: 'u1', full_name: 'Dana PM', role: 'Project Manager', built_in_role: 'project_manager' },
    ]);
    const createdAt = '2026-10-06T09:41:00.000Z';
    repo.recordHistory.list.mockResolvedValue({ events: [ev(1, { op: 'insert', createdAt })], nextCursor: null });
    renderIt();

    const row = await screen.findByTestId('history-event');
    expect(within(row).getByText('Dana PM')).toBeInTheDocument();
    expect(within(row).getByTestId('history-actor-role')).toHaveTextContent('Project Manager');
    expect(row.querySelector('time')).toHaveAttribute('datetime', createdAt);
  });

  it('AC-S23-001 leads with the business event and keeps actor and exact time secondary', async () => {
    const createdAt = '2026-10-06T09:41:00.000Z';
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, { op: 'insert', createdAt })],
      nextCursor: null,
    });
    const english = renderIt();

    const row = await screen.findByTestId('history-event');
    const summary = within(row).getByText('Project created');
    const actor = within(row).getByText('Dana PM');
    const time = row.querySelector('time');

    expect(summary.compareDocumentPosition(actor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(time).toHaveAttribute('datetime', createdAt);
    expect(summary.compareDocumentPosition(time!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    english.unmount();
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, { op: 'insert', createdAt })],
      nextCursor: null,
    });
    renderIt({}, true);
    const indonesianRow = await screen.findByTestId('history-event');
    expect(within(indonesianRow).getByText('Proyek dibuat')).toBeVisible();
    expect(within(indonesianRow).getByRole('button', { name: 'Lihat detail perubahan' })).toBeVisible();
  });

  it('AC-S23-002 exposes all captured values through a keyboard-operable details disclosure', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, {
        changes: {
          status: { old: 'Leads', new: 'Ongoing Project' },
          name: { old: 'East Quay survey', new: 'North Dock survey' },
        },
      })],
      nextCursor: null,
    });
    renderIt();

    const row = await screen.findByTestId('history-event');
    expect(screen.getByText('Leads → Ongoing Project')).not.toBeVisible();
    const disclosure = within(row).getByText('View details');
    disclosure.focus();
    expect(disclosure).toHaveFocus();

    await userEvent.keyboard('{Enter}');
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Leads → Ongoing Project')).toBeVisible();
    expect(screen.getByText('East Quay survey → North Dock survey')).toBeVisible();

    await userEvent.keyboard('{Enter}');
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Leads → Ongoing Project')).not.toBeVisible();
    expect(within(row).getByTestId('history-summary')).toBeVisible();
  });

  it('AC-S23-003 keeps rendered system batches page-local and keyboard-expandable', async () => {
    const createdAt = '2026-10-06T09:41:00.000Z';
    const cursor = { seq: 2, at: createdAt };
    repo.recordHistory.list
      .mockResolvedValueOnce({
        events: [
          ev(4, { actorId: null, op: 'insert', createdAt }),
          ev(3, { actorId: null, op: 'insert', createdAt }),
        ],
        nextCursor: cursor,
      })
      .mockResolvedValueOnce({
        events: [
          ev(2, { actorId: null, op: 'insert', createdAt }),
          ev(1, { actorId: null, op: 'insert', createdAt }),
        ],
        nextCursor: null,
      });
    renderIt();

    await userEvent.click(await screen.findByRole('button', { name: 'Load older' }));
    await waitFor(() => expect(screen.getAllByTestId('history-group')).toHaveLength(2));
    const groups = screen.getAllByTestId('history-group');
    const firstGroup = within(groups[0]).getByRole('button', { name: /created · 2 records$/ });
    const secondGroup = within(groups[1]).getByRole('button', { name: /created · 2 records$/ });
    expect(firstGroup).toHaveAttribute('aria-expanded', 'false');
    expect(secondGroup).toHaveAttribute('aria-expanded', 'false');

    firstGroup.focus();
    await userEvent.keyboard('{Enter}');
    expect(firstGroup).toHaveAttribute('aria-expanded', 'true');
    expect(within(groups[0]).getAllByRole('button', { name: 'View details' })).toHaveLength(2);
    expect(within(groups[1]).queryByRole('button', { name: 'View details' })).toBeNull();
  });

  const events = [
    ev(6, { actorId: null, changes: { status: { old: 'Leads', new: 'Ongoing Project' } } }),
    ev(5, { actorId: 'ghost', op: 'insert', changes: {} }),
    ev(4, { entityType: 'contact', changes: { phone: { changed: true } } }),
    ev(3, {
      changes: {
        contract_value: { old: 1000, new: 2500 },
        end_date: { old: '2026-01-05', new: '2026-02-10' },
        client_id: { old: 'c1', new: 'c2' },
        project_manager_id: { old: 'u2', new: 'zzz' },
        subject_to_vat: { old: null, new: true },
      },
    }),
    ev(2, { changes: { archived_at: { old: null, new: '2026-10-06T00:00:00Z' } } }),
    ev(1, { changes: { archived_at: { old: '2026-10-06T00:00:00Z', new: null } } }),
  ];

  it('renders actor, Label: old → new per kind, flagged, created, archived/restored, system and unknown actors', async () => {
    repo.recordHistory.list.mockResolvedValue({ events, nextCursor: null });
    renderIt();
    const money = await screen.findByText(`${formatCurrency(1000, 'USD')} → ${formatCurrency(2500, 'USD')}`);
    expect(money.closest('li')).toHaveTextContent('Contract value');
    expect(money.closest('[data-testid="history-event"]')).toHaveTextContent('Dana PM');
    expect(screen.getByText(`${formatDay('2026-01-05')} → ${formatDay('2026-02-10')}`)).toBeInTheDocument();
    expect(await screen.findByText('Acme Corp → Globex')).toBeInTheDocument();
    expect(screen.getByText('Sam Lead → Unavailable')).toBeInTheDocument();
    expect(screen.getByText('empty → Yes')).toBeInTheDocument();
    expect(screen.getByText('Leads → Ongoing Project')).toBeInTheDocument();
    expect(screen.getByText('Phone changed')).toBeInTheDocument();
    expect(screen.getByText('Created')).toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();
    expect(screen.getByText('Restored')).toBeInTheDocument();
    expect(screen.getByText('System')).toBeInTheDocument();
    expect(screen.getByText('Unknown user')).toBeInTheDocument();
    // old/new conveyed as text, not colour alone: the arrow is part of the text node
    expect(screen.queryByText(/raw-uuid|c1|c2/)).toBeNull();
  });

  it('renders in Bahasa Indonesia with localized labels, enum values and fixed-copy names', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [events[0], events[1], events[3]], nextCursor: null });
    renderIt({}, true);
    expect(await screen.findByText('Sistem')).toBeInTheDocument();
    expect(screen.getByText('Pengguna tidak dikenal')).toBeInTheDocument();
    expect(screen.getByText('Dibuat')).toBeInTheDocument();
    const money = screen.getByText(`${formatCurrency(1000, 'USD')} → ${formatCurrency(2500, 'USD')}`);
    expect(money.closest('li')).toHaveTextContent('Nilai kontrak');
    expect(await screen.findByText('Sam Lead → Tidak tersedia')).toBeInTheDocument();
    expect(screen.getByText('Prospek → Proyek berjalan')).toBeInTheDocument();
  });

  it('a flagged field never renders its values, even when the event carries them', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, { entityType: 'contact', changes: { phone: { changed: true, old: 'x-old-secret', new: 'y-new-secret' } } })],
      nextCursor: null,
    });
    renderIt({ entityType: 'contact' });
    const line = await screen.findByText('Phone changed');
    expect(line.closest('li')).toHaveTextContent(/^Phone changed$/);
    expect(screen.queryByText(/x-old-secret|y-new-secret/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/x-old-secret|y-new-secret/);
  });

  it('never leaks a raw uuid or blank label for an unlabelled column', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, { changes: { some_new_column: { old: 'a', new: 'b' } } })], nextCursor: null,
    });
    renderIt();
    expect(await screen.findByText('a → b')).toBeInTheDocument();
    expect(screen.getByText('Some new column')).toBeInTheDocument();
  });

  it('renders an audit line as a translated "did X" label; an unknown code reads humanised, never raw (#880, AC-CHG-024)', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [
        ev(2, { source: 'audit', seq: null, op: null, action: 'project_document.create', actorId: 'u2', changes: {} }),
        ev(1, { source: 'audit', seq: null, op: null, action: 'brand_new.code_here', actorId: 'u2', changes: {} }),
      ],
      nextCursor: null,
    });
    renderIt();
    expect(await screen.findByText('Project document created')).toBeInTheDocument();
    expect(screen.getByText('Brand new code here')).toBeInTheDocument();
    // both audit rows name their actor (same actor on each row → getAllByText)
    expect(screen.getAllByText('Sam Lead')).toHaveLength(2);
    // the internal codes themselves never render — not for known actions, not for unknown ones
    expect(screen.queryByText(/project_document\.create|brand_new\.code_here/)).toBeNull();
  });

  it('a known audit action reads in Bahasa too (#880, AC-CHG-024)', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, { source: 'audit', seq: null, op: null, action: 'procurement.approval_route', actorId: 'u2', changes: {} })],
      nextCursor: null,
    });
    renderIt({}, true);
    expect(await screen.findByText('Rute persetujuan dicatat')).toBeInTheDocument();
    expect(screen.queryByText(/procurement\.approval_route/)).toBeNull();
  });

  it('2910 a spending decision taken by a stand-in names the person they stood in for', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, {
        source: 'audit', seq: null, op: null, action: 'procurement.approval_route', actorId: 'u2', changes: {},
        detail: { route: 'project', acting_for: ['u1'] },
      })],
      nextCursor: null,
    });
    renderIt();
    const row = await screen.findByTestId('history-event');
    expect(await within(row).findByText('Sam Lead for Dana PM')).toBeInTheDocument();
  });

  it('keeps an audit action, actor, and exact time without an empty details disclosure', async () => {
    const createdAt = '2026-10-06T09:41:00.000Z';
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, {
        source: 'audit', seq: null, op: null, action: 'procurement.approval_route', actorId: 'u2', changes: {}, createdAt,
      })],
      nextCursor: null,
    });
    renderIt();

    const row = await screen.findByTestId('history-event');
    expect(within(row).getByTestId('history-summary')).toHaveTextContent('Approval route recorded');
    expect(within(row).getByText('Sam Lead')).toBeInTheDocument();
    const time = row.querySelector('time');
    expect(time).toBeVisible();
    expect(time).toHaveAttribute('datetime', createdAt);
    expect(time).toHaveTextContent(formatDateTime(new Date(createdAt)));
    expect(within(row).queryByRole('button', { name: 'View details' })).toBeNull();
  });

  it('M7 shows the exact date and time in the row itself, not only on hover (a phone has no hover)', async () => {
    const at = '2026-10-06T09:41:00Z';
    repo.recordHistory.list.mockResolvedValue({ events: [ev(1, { op: 'insert', createdAt: at })], nextCursor: null });
    renderIt();
    await screen.findByText('Created');
    const time = screen.getByTestId('history-event').querySelector('time')!;
    expect(time).toHaveTextContent(formatDateTime(new Date(at)));
    expect(time).toHaveAttribute('dateTime', at);
  });
});

describe('RecordHistory — enum values use the module label helpers (AC-CHG-015)', () => {
  const enumEvents = [
    ev(9, { changes: { award_type: { old: 'direct', new: 'tender' }, bidding_entity: { old: 'alone', new: 'consortium' } } }),
    ev(8, { entityType: 'procurement', entityId: 'pr1', changes: { status: { old: 'Ordered', new: 'Received' } } }),
    ev(7, { entityType: 'work_order', entityId: 'wo1', changes: { status: { old: 'Draft', new: 'Issued' } } }),
    ev(6, { entityType: 'budget_version', entityId: 'bv1', changes: { status: { old: 'Draft', new: 'Active' } } }),
    ev(5, { entityType: 'budget_line_item', entityId: 'li1', changes: { category: { old: 'Labor', new: 'Materials' } } }),
    ev(4, { changes: { tax_treatment: { old: 'exclusive', new: 'inclusive' } } }),
    ev(3, { entityType: 'procurement', entityId: 'pr1', changes: { status: { old: 'Vendor Invoiced', new: 'Paid' } } }),
  ];

  it('en: award type, procurement stage, work order / budget statuses, budget category and tax treatment read as the app labels them', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: enumEvents, nextCursor: null });
    renderIt({ includeChildren: true });
    expect(await screen.findByText('Direct award → Tender')).toBeInTheDocument();
    expect(screen.getByText('Alone → Consortium')).toBeInTheDocument();
    // the same stage word the procurement header pill shows for Received
    expect(screen.getByText('Purchase Order → Goods Receipt')).toBeInTheDocument();
    expect(screen.getByText('Supplier Invoice → Paid')).toBeInTheDocument();
    expect(screen.getByText('Draft → Issued')).toBeInTheDocument();
    expect(screen.getByText('Draft → Active')).toBeInTheDocument();
    expect(screen.getByText('Labor → Materials')).toBeInTheDocument();
    expect(
      screen.getByText('Exclusive: tax is on top of the amount → Inclusive: the amount already includes tax'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/tender → |direct|Received/)).toBeNull();
  });

  it('id: the same values read in Bahasa', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: enumEvents, nextCursor: null });
    renderIt({ includeChildren: true }, true);
    expect(await screen.findByText('Penunjukan langsung → Tender')).toBeInTheDocument();
    expect(screen.getByText('Sendiri → Konsorsium')).toBeInTheDocument();
    expect(screen.getByText('Pesanan pembelian → Penerimaan Barang')).toBeInTheDocument();
    expect(screen.getByText('Invoice supplier → Lunas')).toBeInTheDocument();
    // C4 (fan-out round 1): the work-order status now reads ONE name per state in Bahasa — "Draf"
    // matches status:workOrder.draft and the other three work-order states, where this key alone
    // still said "Draft". Wording changed on purpose; the assertion itself is unchanged.
    expect(screen.getByText('Draf → Diterbitkan')).toBeInTheDocument();
    expect(screen.getByText('Draf → Aktif')).toBeInTheDocument();
  });
});

describe('RecordHistory — child records and references on the project History (AC-CHG-015, FR-CHG-012)', () => {
  it('AC-S23-004 names the child record each event belongs to; a procurement links to its page; an unknown one reads Unavailable', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [
        ev(6, { entityType: 'task', entityId: 't1', changes: { name: { old: 'Pump', new: 'Install pump' } } }),
        ev(5, { entityType: 'procurement', entityId: 'pr1', op: 'insert' }),
        ev(4, { entityType: 'work_order', entityId: 'wo1', op: 'insert' }),
        ev(3, { entityType: 'budget_line_item', entityId: 'li1', op: 'insert' }),
        ev(2, { entityType: 'budget_version', entityId: 'bv1', op: 'insert' }),
        ev(1, { entityType: 'task', entityId: 'gone', op: 'insert' }),
      ],
      nextCursor: null,
    });
    renderIt({ includeChildren: true, kindFilters: true });
    expect(await screen.findByText('Task · Install pump')).toBeInTheDocument();
    const link = await screen.findByRole('link', { name: 'PR-0007 Valves' });
    expect(link).toHaveAttribute('href', '/procurement/pr1');
    expect(link.closest('[data-testid="history-event"]')).toHaveTextContent('Procurement · PR-0007 Valves');
    expect(await screen.findByText('Work order · WO-001 Phase 1')).toBeInTheDocument();
    expect(repo.recordHistory.lookupWorkOrders).toHaveBeenCalledWith('p1', ['wo1']);
    expect(repo.workOrder.list).not.toHaveBeenCalled();
    expect(await screen.findByText('Budget line · Site crew')).toBeInTheDocument();
    expect(await screen.findByText('Budget version · Baseline')).toBeInTheDocument();
    expect(repo.recordHistory.lookupBudgetVersions).toHaveBeenCalledWith('p1', ['bv1']);
    expect(repo.recordHistory.lookupBudgetLines).toHaveBeenCalledWith('p1', ['li1']);
    expect(listBudgetVersions).not.toHaveBeenCalled();
    expect(screen.getByText('Task · Unavailable')).toBeInTheDocument();
    expect(listProcurementsByProject).not.toHaveBeenCalled();
    expect(repo.recordHistory.lookupProcurements).toHaveBeenCalledWith('p1', ['pr1']);
    expect(repo.task.list).not.toHaveBeenCalled();
    expect(repo.task.listByIds).toHaveBeenCalledWith(['gone', 't1'], 'p1');
  });

  it('keeps the existing budget label fallbacks without loading all versions', async () => {
    repo.recordHistory.lookupBudgetVersions.mockResolvedValue([{ id: 'bv1', name: '', version: 1 }]);
    repo.recordHistory.lookupBudgetLines.mockResolvedValue([{ id: 'li1', description: null, category: 'Labor' }]);
    repo.recordHistory.list.mockResolvedValue({ events: [
      ev(2, { entityType: 'budget_version', entityId: 'bv1', op: 'insert' }),
      ev(1, { entityType: 'budget_line_item', entityId: 'li1', op: 'insert' }),
    ], nextCursor: null });
    renderIt({ includeChildren: true });
    expect(await screen.findByText('Budget version · v1')).toBeInTheDocument();
    expect(await screen.findByText('Budget line · Labor')).toBeInTheDocument();
    expect(listBudgetVersions).not.toHaveBeenCalled();
  });

  it('loads only task IDs mentioned on each project history page', async () => {
    repo.recordHistory.list
      .mockResolvedValueOnce({ events: [ev(2, { entityType: 'task', entityId: 't1', changes: {} })], nextCursor: { seq: 2, at: '2026-10-06T09:00:00Z' } })
      .mockResolvedValueOnce({ events: [ev(1, { entityType: 'task', entityId: 't2', changes: {} })], nextCursor: null });
    renderIt({ includeChildren: true });
    expect(await screen.findByText('Task · Install pump')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load older' }));
    expect(await screen.findByText('Task · Commission pump')).toBeInTheDocument();
    expect(repo.task.list).not.toHaveBeenCalled();
    expect(repo.task.listByIds.mock.calls.map(([ids]) => ids)).toEqual([['t1'], ['t2']]);
  });

  it('does not name a task outside this project even if a lookup returns it', async () => {
    repo.task.listByIds.mockResolvedValue([{ id: 't1', name: 'Other project task', project_id: 'p2' }]);
    repo.recordHistory.list.mockResolvedValue({ events: [ev(1, { entityType: 'task', entityId: 't1', changes: {} })], nextCursor: null });
    renderIt({ includeChildren: true });
    expect(await screen.findByText('Task · Unavailable')).toBeInTheDocument();
    await waitFor(() => expect(repo.task.listByIds).toHaveBeenCalledWith(['t1'], 'p1'));
    expect(screen.queryByText(/Other project task/)).not.toBeInTheDocument();
  });

  it('resolves milestone / procurement / parent-task refs; refs it cannot resolve read "<Field> changed"', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [
        ev(3, {
          entityType: 'task', entityId: 't2',
          changes: {
            milestone_id: { old: 'm1', new: 'm2' },
            parent_task_id: { old: null, new: 't1' },
            meeting_id: { old: 'mt1', new: 'mt2' },
          },
        }),
        ev(2, {
          entityType: 'payment', entityId: 'pay1',
          changes: { procurement_id: { old: 'pr2', new: 'pr1' }, invoice_id: { old: null, new: 'i1' } },
        }),
        ev(1, {
          entityType: 'budget_line_item', entityId: 'li1',
          changes: { budget_version_id: { old: 'bv1', new: 'bv2' } },
        }),
      ],
      nextCursor: null,
    });
    renderIt({ includeChildren: true });
    expect(await screen.findByText('Design freeze → Handover')).toBeInTheDocument();
    expect(repo.recordHistory.lookupMilestones).toHaveBeenCalledWith('p1', ['m1', 'm2']);
    expect(repo.milestone.list).not.toHaveBeenCalled();
    expect(await screen.findByText('empty → Install pump')).toBeInTheDocument();
    expect(await screen.findByText('Gaskets → PR-0007 Valves')).toBeInTheDocument();
    expect(repo.recordHistory.lookupProcurements).toHaveBeenCalledWith('p1', ['pr1', 'pr2']);
    expect(screen.getByText('Meeting changed')).toBeInTheDocument();
    expect(screen.getByText('Invoice changed')).toBeInTheDocument();
    expect(screen.getByText('Budget version changed')).toBeInTheDocument();
    expect(screen.queryByText(/Unavailable → Unavailable/)).toBeNull();
  });

  it('AC-PFIN-008 an unresolved project ref stays unavailable and never leaks its ids', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, { entityType: 'procurement', entityId: 'pr1', changes: { project_id: { old: 'p0', new: 'p1' } } })],
      nextCursor: null,
    });
    renderIt({ entityType: 'procurement', entityId: 'pr1' });
    expect(await screen.findByText('Unavailable → Unavailable')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/p0|p1/);
    // a procurement's own History does not load the project lists
    expect(repo.task.list).not.toHaveBeenCalled();
    expect(listProcurementsByProject).not.toHaveBeenCalled();
  });

  it('resolves active and archived companies by the IDs in the visible events', async () => {
    repo.company.getMany.mockImplementation(async (ids: string[]) =>
      [{ id: 'c9', name: 'Former Client Ltd', archived_at: '2026-10-01T00:00:00Z' }, { id: 'c1', name: 'Acme Corp' }].filter((company) => ids.includes(company.id)),
    );
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, { changes: { client_id: { old: 'c9', new: 'c1' } } })], nextCursor: null,
    });
    renderIt();
    expect(await screen.findByText('Former Client Ltd → Acme Corp')).toBeInTheDocument();
    expect(repo.company.getMany).toHaveBeenCalledTimes(1);
    expect(repo.company.getMany).toHaveBeenCalledWith(['c1', 'c9']);
    expect(repo.company.listOptions).not.toHaveBeenCalled();
  });

  it('several archived companies resolve in ONE batched read, not one request each', async () => {
    repo.company.getMany.mockImplementation(async (ids: string[]) => ids.map((id) => ({ id, name: `Former ${id}` })));
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, { changes: { client_id: { old: 'c8', new: 'c9' } } })], nextCursor: null,
    });
    renderIt();
    expect(await screen.findByText('Former c8 → Former c9')).toBeInTheDocument();
    expect(repo.company.getMany).toHaveBeenCalledTimes(1);
    expect(repo.company.getMany.mock.calls[0]![0]).toEqual(expect.arrayContaining(['c8', 'c9']));
  });

  it('looks up only each loaded page’s company references', async () => {
    repo.company.getMany.mockImplementation(async (ids: string[]) => ids.map((id) => ({ id, name: `Company ${id}` })));
    repo.recordHistory.list
      .mockResolvedValueOnce({ events: [ev(2, { changes: { client_id: { old: 'c1', new: 'c2' } } })], nextCursor: { seq: 2, at: '2026-10-06T09:00:00Z' } })
      .mockResolvedValueOnce({ events: [ev(1, { changes: { client_id: { old: 'c3', new: 'c4' } } })], nextCursor: null });
    renderIt();
    expect(await screen.findByText('Company c1 → Company c2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load older' }));
    expect(await screen.findByText('Company c3 → Company c4')).toBeInTheDocument();
    expect(repo.company.getMany.mock.calls.map(([ids]) => ids)).toEqual([['c1', 'c2'], ['c3', 'c4']]);
    expect(repo.company.listOptions).not.toHaveBeenCalled();
  });

  it('a company reads by the display name the pickers show (short name when set)', async () => {
    repo.company.getMany.mockResolvedValue([
      { id: 'c1', name: 'Acme Corp', short_name: null },
      { id: 'c3', name: 'Perusahaan Listrik Negara', short_name: 'PLN' },
    ]);
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, { changes: { client_id: { old: 'c1', new: 'c3' } } })], nextCursor: null,
    });
    renderIt();
    expect(await screen.findByText('Acme Corp → PLN')).toBeInTheDocument();
  });
});

describe('RecordHistory — purchase documents on the procurement History (#878, AC-CHG-023)', () => {
  it('names each document child from the procurement detail; the project lists stay unloaded', async () => {
    procDetail.data = {
      purchase_requests: [{ id: 'doc1', pr_number: 'PR-878', reference_number: 'Ref A' }],
      rfqs: [],
      purchase_orders: [{ id: 'doc2', po_number: 'PO-878', reference_number: null }],
      payments: [{ id: 'doc3', pay_number: null, reference_number: 'PAY-1' }],
    };
    repo.recordHistory.list.mockResolvedValue({
      events: [
        ev(3, { entityType: 'purchase_order', entityId: 'doc2', op: 'insert', changes: { amount: { old: 1, new: 2 } } }),
        ev(2, { entityType: 'purchase_request', entityId: 'doc1', op: 'insert' }),
        ev(1, { entityType: 'payment', entityId: 'doc3', op: 'insert' }),
      ],
      nextCursor: null,
    });
    renderIt({ entityType: 'procurement', entityId: 'proc1', includeChildren: true });
    expect(await screen.findByText('Purchase order · PO-878')).toBeInTheDocument();
    expect(screen.getByText('Purchase request · PR-878 Ref A')).toBeInTheDocument();
    // no pay_number: the reference alone names it — never a bare "Unavailable" when a number exists
    expect(screen.getByText('Payment · PAY-1')).toBeInTheDocument();
    // a procurement History does not load the project's own lists
    expect(repo.task.list).not.toHaveBeenCalled();
    expect(listProcurementsByProject).not.toHaveBeenCalled();
  });
});

describe('RecordHistory — field labels reuse the forms\' own words (AC-CHG-015)', () => {
  const labelEvent = ev(1, {
    changes: {
      code: { old: 'A', new: 'B' },
      end_client_id: { old: 'c1', new: 'c2' },
      customer_contract_ref: { old: 'PO-1', new: 'PO-2' },
      award_type: { old: null, new: 'tender' },
    },
  });

  it('en: Client Project Code, End customer, Customer PO ref, Award type; a procurement code stays "Code"', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [labelEvent, ev(2, { entityType: 'procurement', entityId: 'pr1', changes: { code: { old: 'X1', new: 'X2' } } })],
      nextCursor: null,
    });
    renderIt({ includeChildren: true });
    expect((await screen.findByText('A → B')).closest('li')).toHaveTextContent('Client Project Code');
    expect((await screen.findByText('Acme Corp → Globex')).closest('li')).toHaveTextContent('End customer');
    expect(screen.getByText('PO-1 → PO-2').closest('li')).toHaveTextContent('Customer PO ref');
    expect(screen.getByText('empty → Tender').closest('li')).toHaveTextContent('Award type');
    expect(screen.getByText('X1 → X2').closest('li')).toHaveTextContent(/^Code: X1 → X2$/);
  });

  it('id: Kode Proyek Klien, Pelanggan akhir, Ref PO klien, Jenis perolehan; the Work orders chip matches its tab', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [labelEvent, ev(2, { entityType: 'work_order', entityId: 'wo1', op: 'insert' })], nextCursor: null });
    renderIt({ includeChildren: true, kindFilters: true }, true);
    expect((await screen.findByText('A → B')).closest('li')).toHaveTextContent('Kode Proyek Klien');
    expect(screen.getByText('PO-1 → PO-2').closest('li')).toHaveTextContent('Ref PO klien');
    expect(screen.getByText('kosong → Tender').closest('li')).toHaveTextContent('Jenis perolehan');
    expect((await screen.findByText('Acme Corp → Globex')).closest('li')).toHaveTextContent('Pelanggan akhir');
    expect(screen.getByRole('button', { name: 'Perintah kerja' })).toBeInTheDocument();
  });
});

describe('RecordHistory — states (AC-CHG-016)', () => {
  it('shows a skeleton while loading', () => {
    repo.recordHistory.list.mockReturnValue(new Promise(() => {}));
    renderIt();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
  });

  it('empty copy says the month history begins and that deletes and earlier edits are not shown', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [], nextCursor: null });
    renderIt();
    expect(await screen.findByText('No changes recorded yet')).toBeInTheDocument();
    expect(screen.getByText(/History begins October 2026\..*deletions.*not shown/s)).toBeInTheDocument();
  });

  it('marks only the rendered history result as ready in the route drawer, including a verified empty page', async () => {
    repo.recordHistory.list.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ events: [], nextCursor: null });
    renderIt({ deferReferences: true });
    const history = screen.getByTestId('record-history');
    expect(history).toHaveAttribute('data-first-content', 'pending');
    const retry = await screen.findByRole('button', { name: /retry/i });
    expect(history).toHaveAttribute('data-first-content', 'error');
    await userEvent.click(retry);
    expect(await within(history).findByText('No changes recorded yet')).toBeVisible();
    expect(history).toHaveAttribute('data-first-content', 'ready');
  });

  it('error state offers retry that refetches', async () => {
    repo.recordHistory.list.mockRejectedValueOnce(new Error('boom'));
    repo.recordHistory.list.mockResolvedValueOnce({ events: [ev(1, { op: 'insert' })], nextCursor: null });
    renderIt();
    await userEvent.click(await screen.findByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Created')).toBeInTheDocument();
  });

  it('"Load older" fetches the next page by the seq cursor and appends it', async () => {
    const cursor = { seq: 2, at: '2026-10-06T09:00:00Z' };
    repo.recordHistory.list
      .mockResolvedValueOnce({ events: [ev(3, { op: 'insert' })], nextCursor: cursor })
      .mockResolvedValueOnce({ events: [ev(2, { changes: { name: { old: 'A', new: 'B' } } })], nextCursor: null });
    renderIt();
    await userEvent.click(await screen.findByRole('button', { name: 'Load older' }));
    expect(await screen.findByText('A → B')).toBeInTheDocument();
    expect(repo.recordHistory.list).toHaveBeenLastCalledWith(expect.objectContaining({ cursor }));
    expect(screen.queryByRole('button', { name: 'Load older' })).toBeNull();
  });

  it('"Load older" keeps keyboard focus while fetching (aria-disabled, never disabled) and ignores repeat presses', async () => {
    const cursor = { seq: 2, at: '2026-10-06T09:00:00Z' };
    let release: (v: unknown) => void = () => {};
    repo.recordHistory.list
      .mockResolvedValueOnce({ events: [ev(3, { op: 'insert' })], nextCursor: cursor })
      .mockReturnValueOnce(new Promise((r) => { release = r; }));
    renderIt();
    const button = await screen.findByRole('button', { name: 'Load older' });
    button.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'true'));
    expect(button).not.toBeDisabled();
    expect(button).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(repo.recordHistory.list).toHaveBeenCalledTimes(2);
    release({ events: [ev(2, { changes: { name: { old: 'A', new: 'B' } } })], nextCursor: { seq: 1, at: cursor.at } });
    expect(await screen.findByText('A → B')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load older' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Load older' })).not.toHaveAttribute('aria-disabled', 'true');
  });
});

describe('RecordHistory — project kind filter (FR-CHG-012)', () => {
  const TWO_KINDS = [ev(2, { op: 'insert' }), ev(1, { op: 'insert', entityType: 'task', entityId: 't1' })];

  it('SUB-G chips are hidden when every event is of one kind and no filter is active', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [ev(2, { op: 'insert' }), ev(1, { op: 'insert' })], nextCursor: null });
    renderIt({ includeChildren: true, kindFilters: true });
    await screen.findAllByText('Created');
    expect(screen.queryByRole('group', { name: 'Filter by record kind' })).toBeNull();
  });

  it('SUB-G chips are hidden on an empty history', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: [], nextCursor: null });
    renderIt({ includeChildren: true, kindFilters: true });
    await screen.findByText('No changes recorded yet');
    expect(screen.queryByRole('group', { name: 'Filter by record kind' })).toBeNull();
  });

  it('SUB-G chips show once the events span two kinds, and stay while a filter narrows them to one', async () => {
    repo.recordHistory.list.mockImplementation(async (q: { entityTypes: string[] | null }) => ({
      events: q.entityTypes ? [TWO_KINDS[1]] : TWO_KINDS, nextCursor: null,
    }));
    renderIt({ includeChildren: true, kindFilters: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Tasks' }));
    await waitFor(() => expect(repo.recordHistory.list).toHaveBeenLastCalledWith(expect.objectContaining({ entityTypes: ['task'] })));
    expect(screen.getByRole('group', { name: 'Filter by record kind' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All' })).toBeInTheDocument();
  });

  it('requests children and narrows by the chosen kind', async () => {
    repo.recordHistory.list.mockImplementation(async (q: { entityTypes: string[] | null }) => ({
      events: q.entityTypes ? [] : TWO_KINDS, nextCursor: null,
    }));
    renderIt({ includeChildren: true, kindFilters: true });
    await screen.findByRole('group', { name: 'Filter by record kind' });
    expect(repo.recordHistory.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ includeChildren: true, entityTypes: null }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Tasks' }));
    await waitFor(() =>
      expect(repo.recordHistory.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ includeChildren: true, entityTypes: ['task'] }),
      ),
    );
    expect(screen.getByRole('button', { name: 'Tasks' })).toHaveAttribute('aria-pressed', 'true');
    const group = screen.getByRole('group', { name: 'Filter by record kind' });
    expect(within(group).getAllByRole('button')).toHaveLength(6);
  });

  it('a kind with no events says so, not the "history begins" copy', async () => {
    repo.recordHistory.list.mockImplementation(async (q: { entityTypes: string[] | null }) =>
      q.entityTypes ? { events: [], nextCursor: null } : { events: [ev(2, { op: 'insert' }), ev(1, { op: 'insert', entityType: 'task', entityId: 't1' })], nextCursor: null },
    );
    renderIt({ includeChildren: true, kindFilters: true });
    await screen.findAllByText('Created');
    await userEvent.click(screen.getByRole('button', { name: 'Work order' }));
    expect(await screen.findByText('No work order changes')).toBeInTheDocument();
    expect(screen.queryByText('No changes recorded yet')).toBeNull();
    expect(screen.queryByText(/History begins/)).toBeNull();
  });

  it('chips use the list chip size and the active nav tokens', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: TWO_KINDS, nextCursor: null });
    renderIt({ includeChildren: true, kindFilters: true });
    await screen.findByRole('group', { name: 'Filter by record kind' });
    const all = screen.getByRole('button', { name: 'All' });
    expect(all).toHaveClass('h-7', 'text-sm', 'rounded-badge', 'bg-secondary', 'text-foreground');
    expect(screen.getByRole('button', { name: 'Tasks' })).toHaveClass('h-7', 'text-sm', 'text-muted-foreground');
  });
});

// Move 1 (ruled): the project Activity's long feed of near-identical "Task updated · System" lines is
// one system save over several child records at one instant — the same shape the creates already fold
// into. Display only: the group names its count and opens to every entry, each entry keeps its own
// details control, and no entry is dropped or reordered.
describe('RecordHistory — a system run of updates folds into one entry', () => {
  const at = '2026-10-06T09:41:00.000Z';
  const runOfUpdates = [
    ev(3, { actorId: null, op: 'update', entityType: 'task', entityId: 't1', createdAt: at, changes: { name: { old: 'Install pump', new: 'Install pump A' } } }),
    ev(2, { actorId: null, op: 'update', entityType: 'task', entityId: 't2', createdAt: at, changes: { name: { old: 'Commission pump', new: 'Commission pump A' } } }),
    ev(1, { actorId: null, op: 'update', entityType: 'task', entityId: 't1', createdAt: at, changes: { name: { old: 'Install pump A', new: 'Install pump B' } } }),
  ];

  it('names the count on one entry and opens to every entry, each still opening its own evidence', async () => {
    repo.recordHistory.list.mockResolvedValue({ events: runOfUpdates, nextCursor: null });
    renderIt({ includeChildren: true });

    const group = await screen.findByTestId('history-group');
    const header = within(group).getByRole('button', { name: 'Task updated · 3 records' });
    expect(header).toHaveAttribute('aria-expanded', 'false');

    header.focus();
    expect(header).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(header).toHaveAttribute('aria-expanded', 'true');

    // Every entry of the run is reachable, in the same order the read returned.
    const rows = within(group).getAllByTestId('history-event');
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => within(row).getByTestId('history-summary').textContent)).toEqual([
      'Task updated', 'Task updated', 'Task updated',
    ]);
    expect(within(group).getAllByRole('button', { name: 'View details' })).toHaveLength(3);
    // …and the child-record names still say which task each line changed (t1 appears twice in the run).
    expect(within(group).getAllByText('Task · Install pump')).toHaveLength(2);
    expect(within(group).getByText('Task · Commission pump')).toBeInTheDocument();
  });

  it('leaves a person\'s updates and a different instant outside the fold', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [
        ...runOfUpdates,
        ev(0, { actorId: 'u2', op: 'update', entityType: 'task', entityId: 't2', createdAt: at, changes: { name: { old: 'A', new: 'B' } } }),
      ],
      nextCursor: null,
    });
    renderIt({ includeChildren: true });

    const group = await screen.findByTestId('history-group');
    expect(within(group).getAllByTestId('history-event')).toHaveLength(3);
    // The person's own save stays a row of its own, named by its actor.
    expect(screen.getAllByTestId('history-event')).toHaveLength(4);
  });
});

// Move 2 (ruled): the entry row itself opens its evidence. It ADDS to the explicit View details
// control (kept, same name), the row keeps ONE accessible name and a keyboard path, and a row with
// nothing to open stays inert.
describe('RecordHistory — the entry row opens its own details', () => {
  it('opens the same evidence from the row and from View details, by keyboard and by pointer', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, { entityType: 'task', entityId: 't1', changes: { name: { old: 'Install pump', new: 'Install pump 2' } } })],
      nextCursor: null,
    });
    renderIt({ includeChildren: true });

    const row = await screen.findByTestId('history-event');
    const evidence = screen.getByText('Install pump → Install pump 2');
    expect(evidence).not.toBeVisible();

    // One accessible name for the row's own control, and it names the entry it opens.
    const rowControl = within(row).getByRole('button', { name: 'Task updated' });
    expect(within(row).getAllByRole('button', { name: /Task updated/ })).toHaveLength(1);
    rowControl.focus();
    expect(rowControl).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(evidence).toBeVisible();
    expect(rowControl).toHaveAttribute('aria-expanded', 'true');

    // A pointer anywhere on the row's own surface (here the actor line) opens and closes the same region.
    await userEvent.click(within(row).getByText('Dana PM'));
    expect(evidence).not.toBeVisible();
    await userEvent.click(within(row).getByText('Dana PM'));
    expect(evidence).toBeVisible();

    // The explicit control is still there, still named View details, and still governs the same region.
    const disclosure = within(row).getByRole('button', { name: 'View details' });
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(disclosure);
    expect(evidence).not.toBeVisible();
    expect(rowControl).toHaveAttribute('aria-expanded', 'false');
  });

  it('leaves a row with nothing to open inert', async () => {
    repo.recordHistory.list.mockResolvedValue({
      events: [ev(1, { source: 'audit', seq: null, op: null, action: 'procurement.approval_route', actorId: 'u2', changes: {} })],
      nextCursor: null,
    });
    renderIt();

    const row = await screen.findByTestId('history-event');
    expect(within(row).queryByRole('button', { name: /Approval route recorded/ })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'View details' })).toBeNull();
  });
});

// Move 3 (ruled): the Activity drawer owns ONE filter row whose chips include the comment view, so
// this component reads the kind the caller names and draws no chips of its own. Uncontrolled callers
// (the deal Overview card, every other record) keep today's chips untouched.
describe('RecordHistory — the caller owns the kind filter', () => {
  const TWO_KINDS = [ev(2, { op: 'insert' }), ev(1, { op: 'insert', entityType: 'task', entityId: 't1' })];

  it('reads the kind the caller names and draws no chips of its own', async () => {
    repo.recordHistory.list.mockImplementation(async (q: { entityTypes: string[] | null }) => ({
      events: q.entityTypes ? [TWO_KINDS[1]] : TWO_KINDS, nextCursor: null,
    }));
    renderIt({ includeChildren: true, kindFilters: true, kind: 'tasks' });

    await waitFor(() => expect(repo.recordHistory.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ includeChildren: true, entityTypes: ['task'] }),
    ));
    expect(screen.queryByRole('group', { name: 'Filter by record kind' })).toBeNull();
    // The filtered list is still the list: the caller's row stays the way back to every kind.
    expect(await screen.findByText('Created')).toBeInTheDocument();
  });

  it('follows the caller when the chosen kind changes, and keeps the read at every kind for All', async () => {
    repo.recordHistory.list.mockImplementation(async (q: { entityTypes: string[] | null }) => ({
      events: q.entityTypes ? [TWO_KINDS[1]] : TWO_KINDS, nextCursor: null,
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = (kind: string) => (
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <RecordHistory entityType="project" entityId="p1" includeChildren kindFilters kind={kind} />
        </QueryClientProvider>
      </MemoryRouter>
    );
    const view = render(tree('all'));
    await waitFor(() => expect(repo.recordHistory.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ entityTypes: null }),
    ));

    view.rerender(tree('tasks'));
    await waitFor(() => expect(repo.recordHistory.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ entityTypes: ['task'] }),
    ));

    view.rerender(tree('all'));
    await waitFor(() => expect(repo.recordHistory.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ entityTypes: null }),
    ));
  });
});
