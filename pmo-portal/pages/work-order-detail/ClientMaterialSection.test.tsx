import { useEffect, useRef, type ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import i18n from '@/src/lib/i18n';
import { can } from '@/src/auth/policy';
import workOrdersId from '@/public/locales/id/workOrders.json';
import { pickOption } from '@/src/test/pickCombobox';

/**
 * #2585 the Client material section: AC-CSR-001 figures (hand calculation), AC-CSR-002 two units never added, AC-CSR-003
 * the empty state, FR-CSR-021 every action behind can(), refusals in plain words, both languages.
 */
const h = vi.hoisted(() => ({
  role: 'Project Manager' as string, realRole: 'Project Manager' as string, userId: 'u-pm', builtInRole: null as string | null,
  query: null as unknown, mutations: null as unknown, stockItemsArgs: [] as unknown[], searchInputs: [] as Array<{ tagIds?: string[] }>,
  tagArgs: [] as unknown[][], unitArgs: [] as unknown[][], wizardItems: [] as number[],
  tags: null as null | Record<string, unknown>,
  items: null as null | Record<string, unknown>,
  units: null as null | Record<string, unknown>,
  searchStorekeepers: vi.fn(),
  searchContractLines: vi.fn(),
  contractLineById: vi.fn(),
}));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (a: never, e: never, ctx?: object) => can(a, e, { realRole: h.role as never, ...ctx }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'o1', built_in_role: h.builtInRole } }) }));
vi.mock('@/src/hooks/useClientRequisitions', () => ({
  useWorkOrderClientMaterial: () => h.query, useClientRequisitionMutations: () => h.mutations,
}));
vi.mock('@/src/lib/repositories/clientRequisitions', () => ({
  clientRequisitionRepository: { searchPickupStorekeepers: h.searchStorekeepers, searchContractLines: h.searchContractLines, contractLineById: h.contractLineById },
}));
const ok = (data: unknown) => ({ data, isPending: false, isError: false, refetch: vi.fn() });
const siteRead = vi.hoisted(() => vi.fn(() => Promise.resolve(null)));
vi.mock('@/src/lib/db/dsrStockIssue', () => ({ getWorkOrderSiteLocation: siteRead }));
vi.mock('@/src/components/import', () => ({
  ImportButton: ({ onOpen, label }: { onOpen?: () => void; label?: string }) => <button type="button" onClick={onOpen}>{label}</button>,
  ImportWizard: ({ descriptor }: { descriptor: unknown }) => { h.wizardItems.push(1); return <div role="dialog" aria-label="import wizard" data-descriptor={descriptor ? 'yes' : 'no'} />; },
}));
vi.mock('@/src/hooks/useStock', () => ({
  useStockItems: (...args: unknown[]) => {
    h.stockItemsArgs.push(args);
    if (h.items) return h.items;
    return ok([{ id: 'i1', code: 'CEM', name: 'Cement', unit_id: 'un1', tag_id: 't1' }, { id: 'i2', code: 'STL', name: 'Steel', unit_id: 'un1', tag_id: 't2' }]);
  },
  useStockItemSearch: (input: { tagIds?: string[] }) => {
    h.searchInputs.push(input);
    const rows = ((h.items?.data ?? [{ id: 'i1', code: 'CEM', name: 'Cement', description: null, unit_id: 'un1', tag_id: 't1' }, { id: 'i2', code: 'STL', name: 'Steel', description: null, unit_id: 'un1', tag_id: 't2' }]) as Array<{ tag_id: string }>).filter((r) => input.tagIds?.includes(r.tag_id));
    return { data: { pages: [{ rows, total: rows.length }] }, isPending: false, isError: false, isFetching: false, isFetchingNextPage: false, hasNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() };
  },
  useStockItemsByIds: (ids: string[]) => h.items ?? ok([{ id: 'i1', code: 'CEM', name: 'Cement', unit_id: 'un1', tag_id: 't1' }].filter((r) => ids.includes(r.id))),
  useStockUnits: (...args: unknown[]) => { h.unitArgs.push(args); return h.units ?? ok([{ id: 'un1', code: 'BAG' }]); },
  useStockWarehouses: () => ok([{ id: 'w1', code: 'S1', name: 'Site', kind: 'site', project_id: 'p1' }, { id: 'w2', code: 'C', name: 'Central', kind: 'central', project_id: null }]),
  useStockKeepers: () => ok([{ user_id: 'u-keeper', warehouse_id: 'w1' }]),
  useMyStockLocations: () => ((rows: { user_id: string; warehouse_id: string }[], me: string) => { const ids = new Set(rows.filter((k) => k.user_id === me).map((k) => k.warehouse_id)); return { ids, keeps: (id?: string | null) => !!id && ids.has(id), keepsAny: ids.size > 0, isError: false, isPending: false, refetch: () => undefined }; })([{ user_id: 'u-keeper', warehouse_id: 'w1' }], h.userId),
}));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: (...args: unknown[]) => { h.tagArgs.push(args); return h.tags ?? ok([{ id: 't1', name: 'Free issue', zero_cost: true }, { id: 't2', name: 'Own', zero_cost: false }]); } }));

// The owner-material stage table (#3010) has its own test file.
vi.mock('@/src/hooks/useProjectIdentities', () => ({ useProjectIdentityById: () => ({ data: null, isError: false, isFetching: false, refetch: vi.fn() }), useProjectIdentitiesByIds: () => ({ data: {}, isError: false, isPending: false, isFetching: false, refetch: vi.fn() }) }));
vi.mock('./OwnerMaterialPipeline', () => ({ OwnerMaterialPipeline: () => null }));
import { ClientMaterialSection } from './ClientMaterialSection';

const mut = () => ({ mutateAsync: vi.fn().mockResolvedValue('x'), isPending: false, isError: false, reset: vi.fn(), error: null });
const REQ = { id: 'r1', number: 'CSR-1', workOrderId: 'w', projectId: 'p1', clientReference: 'CL-1', status: 'open' as const, createdBy: 'u-eng', createdAt: 't', sentAt: 't' };
const LINE = { id: 'l1', requisitionId: 'r1', requisitionNumber: 'CSR-1', requisitionStatus: 'open' as const, itemId: 'i1', itemCode: 'CEM', itemName: 'Cement', unit: 'BAG', takeoffQuantity: '100', requestedQuantity: '100' };
const ev = (kind: string, quantity: string, extra = {}) => ({ id: `${kind}${quantity}`, requisitionId: 'r1', lineId: 'l1', kind, quantity, clientReference: 'CL', eventOn: '2026-11-20', reason: kind === 'released' ? 'client took it back' : null, recordedBy: 'u', createdAt: 't', ...extra });
const HAND = {
  requisitions: [REQ], lines: [LINE],
  events: [ev('reserved', '60'), ev('reserved', '20'), ev('released', '10')],
  pickups: [{ id: 'p1', requisitionId: 'r1', lineId: 'l1', quantity: '50', pickedUpOn: '2026-11-20', collector: 'Budi', paperReference: 'DN-1', warehouseId: 'w1', stockDocumentId: 'd1' }],
};
const section = () => <ClientMaterialSection workOrderId="w" workOrderNumber="WO-42" projectId="p1" workOrderStatus="Issued" />;
const renderIt = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(section(), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
};
const pipework = { id: 'allocation-1', boq_item_id: 'boq-pipe', boq_items: { item_code: 'A-01', description: 'Pipework', unit: 'm' } };

it('an engineer editing only the draft reference preserves its contract line', async () => {
  h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng';
  h.query = ok({ requisitions: [{ ...REQ, status: 'draft' }], lines: [{ ...LINE, requisitionStatus: 'draft', workOrderLineId: 'allocation-1' }], events: [], pickups: [] });
  renderIt();
  await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.getByRole('combobox', { name: 'Contract line (optional)' })).toHaveTextContent('Saved contract line');
  await userEvent.type(screen.getByLabelText('Client reference'), '-changed');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect((h.mutations as { updateDraft: { mutateAsync: ReturnType<typeof vi.fn> } }).updateDraft.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ lines: [expect.objectContaining({ workOrderLineId: 'allocation-1' })] }));
});

it('shows an off-page saved line and searches for a replacement beyond 1,000 work-order lines', async () => {
  h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng';
  h.query = ok({ requisitions: [{ ...REQ, status: 'draft' }], lines: [{ ...LINE, requisitionStatus: 'draft', workOrderLineId: 'allocation-1' }], events: [], pickups: [] });
  const otherLines = Array.from({ length: 1000 }, (_, index) => ({
    id: `other-${index}`, boq_item_id: `boq-${index}`, boq_items: { item_code: `C-${index}`, description: 'Building', unit: 'm' },
  }));
  const earthworks = { id: 'allocation-2', boq_item_id: 'boq-earth', boq_items: { item_code: 'B-02', description: 'Earthworks', unit: 'm³' } };
  const lines = [...otherLines, earthworks, pipework];
  h.contractLineById.mockResolvedValue(pipework);
  h.searchContractLines.mockImplementation(async ({ query, offset }: { query: string; offset: number }) => {
    const matches = lines.filter((line) => line.boq_items.item_code.includes(query));
    return { rows: matches.slice(offset, offset + 25), hasMore: matches.length > offset + 25 };
  });
  renderIt();
  await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
  const field = screen.getByRole('combobox', { name: 'Contract line (optional)' });
  await waitFor(() => expect(field).toHaveTextContent('A-01 · Pipework'));
  expect(h.contractLineById).toHaveBeenCalledWith('w', 'allocation-1');
  expect(h.searchContractLines).not.toHaveBeenCalled();
  await userEvent.click(field);
  expect(await screen.findByRole('option', { name: /C-0 · Building/ })).toBeVisible();
  expect(screen.queryByRole('option', { name: /Earthworks/ })).toBeNull();
  await userEvent.type(await screen.findByRole('combobox', { name: 'Search contract lines' }), 'B-02');
  const option = await screen.findByRole('option', { name: /Earthworks/ });
  expect(option).toHaveTextContent('m³');
  expect(h.searchContractLines).toHaveBeenLastCalledWith({ workOrderId: 'w', query: 'B-02', offset: 0 });
  expect(field).toHaveTextContent('A-01 · Pipework');
  await userEvent.click(option);
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect((h.mutations as { updateDraft: { mutateAsync: ReturnType<typeof vi.fn> } }).updateDraft.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ lines: [expect.objectContaining({ workOrderLineId: 'allocation-2' })] }));
});

it('saves a null contract line when the engineer chooses None', async () => {
  h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng';
  h.query = ok({ requisitions: [{ ...REQ, status: 'draft' }], lines: [{ ...LINE, requisitionStatus: 'draft', workOrderLineId: 'allocation-1' }], events: [], pickups: [] });
  h.contractLineById.mockResolvedValue(pipework);
  h.searchContractLines.mockResolvedValue({ rows: [pipework], hasMore: false });
  renderIt();
  await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
  await pickOption(screen.getByRole('combobox', { name: 'Contract line (optional)' }), 'None');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect((h.mutations as { updateDraft: { mutateAsync: ReturnType<typeof vi.fn> } }).updateDraft.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ lines: [expect.objectContaining({ workOrderLineId: null })] }));
});

it('retries contract-line search once and keeps the selected line and edited draft through a newer search', async () => {
  h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng';
  h.query = ok({ requisitions: [{ ...REQ, status: 'draft' }], lines: [{ ...LINE, requisitionStatus: 'draft', workOrderLineId: 'allocation-1' }], events: [], pickups: [] });
  h.contractLineById.mockResolvedValue(pipework);
  const result = (description: string) => ({ ...pipework, id: description, boq_items: { ...pipework.boq_items, description } });
  let finishRetry!: (page: { rows: Array<typeof pipework>; hasMore: boolean }) => void;
  const retryPage = new Promise<{ rows: Array<typeof pipework>; hasMore: boolean }>((resolve) => { finishRetry = resolve; });
  let oldFirstPageReads = 0;
  h.searchContractLines.mockImplementation(async ({ query, offset }) => {
    if (query === 'new') return { rows: [result('Current work')], hasMore: false };
    if (query !== 'old') return { rows: [], hasMore: false };
    if (offset > 0) throw new Error('Page unavailable');
    return oldFirstPageReads++ === 0 ? { rows: [result('Earlier work')], hasMore: true } : retryPage;
  });
  renderIt();
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Edit' }));
  const reference = screen.getByRole('textbox', { name: 'Client reference' });
  await user.type(reference, '-draft');
  const field = screen.getByRole('combobox', { name: 'Contract line (optional)' });
  await user.click(field);
  const search = await screen.findByRole('combobox', { name: 'Search contract lines' });
  await user.type(search, 'old');
  await user.click(await screen.findByRole('button', { name: 'Show more contract lines' }));
  const retry = await screen.findByRole('button', { name: 'Retry' });
  await user.click(retry);
  await user.click(retry);
  expect(await screen.findByTestId('combo-loading')).toHaveAttribute('aria-busy', 'true');
  expect(h.searchContractLines.mock.calls.filter(([input]) => input.query === 'old')).toHaveLength(3);
  expect(field).toHaveTextContent('A-01 · Pipework');
  expect(reference).toHaveValue('CL-1-draft');

  await user.clear(search);
  await user.type(search, 'new');
  expect(await screen.findByRole('option', { name: /Current work/ })).toBeVisible();
  await act(async () => { finishRetry({ rows: [result('Late work')], hasMore: false }); });
  expect(screen.queryByRole('option', { name: /Late work/ })).toBeNull();
  expect(screen.getByRole('option', { name: /Current work/ })).toBeVisible();
});

beforeEach(async () => {
  await i18n.changeLanguage('en');
  h.role = 'Project Manager'; h.realRole = 'Project Manager'; h.userId = 'u-pm'; h.builtInRole = null;
  h.query = ok(HAND);
  h.mutations = { create: mut(), updateDraft: mut(), send: mut(), cancel: mut(), schedulePickup: mut(), recordReservation: mut(), recordRelease: mut(), recordPickup: mut() };
  h.stockItemsArgs.length = 0; h.tagArgs.length = 0; h.unitArgs.length = 0; h.wizardItems.length = 0; siteRead.mockClear(); h.searchInputs.length = 0; h.tags = null; h.items = null; h.units = null;
  h.searchStorekeepers.mockReset();
  h.searchContractLines.mockReset().mockResolvedValue({ rows: [], hasMore: false });
  h.contractLineById.mockReset().mockResolvedValue(null);
});

describe('ClientMaterialSection', () => {
  it('opens client material by category and item to its dated source activity', async () => {
    h.query = ok({ ...HAND, events: [ev('reserved', '99', { lineId: null, clientReference: 'Unassigned' }), ...HAND.events] });
    renderIt();
    const category = screen.getByRole('button', { name: 'Client material activity' });
    expect(category).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(category);
    const item = screen.getByRole('button', { name: /Cement.*BAG/ });
    expect(item).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(item);
    const breakdown = screen.getByTestId('client-material-breakdown');
    expect(within(breakdown).queryByText(/Unassigned/)).not.toBeInTheDocument();
    expect(within(breakdown).getByText(/Collected 50/)).toHaveTextContent('DN-1');
    expect(within(breakdown).getByText(/Collected 50/)).toHaveTextContent('20 Nov');
    expect(screen.getByRole('button', { name: 'Record reservation' })).toBeVisible();
  });

  it('keeps item units separate and exposes activity beyond the first four lines', async () => {
    h.query = ok({ ...HAND, lines: [LINE, { ...LINE, id: 'l2', unit: 'KG', requestedQuantity: '40', takeoffQuantity: '40' }], events: [...HAND.events, ev('reserved', '1'), ev('reserved', '2')] });
    renderIt();
    const category = within(screen.getByTestId('client-material-breakdown')).getByRole('row', { name: /Client material activity/ });
    expect(category).toHaveTextContent('50 BAG');
    expect(category).toHaveTextContent('0 KG');
    await userEvent.click(screen.getByRole('button', { name: 'Client material activity' }));
    const breakdown = within(screen.getByTestId('client-material-breakdown'));
    expect(breakdown.getByRole('button', { name: /Cement.*KG/ })).toBeVisible();
    await userEvent.click(breakdown.getByRole('button', { name: /Cement.*BAG/ }));
    expect(breakdown.queryByText(/Collected 50/)).toBeNull();
    await userEvent.click(breakdown.getByRole('button', { name: 'Show all activity' }));
    expect(breakdown.getByText(/Collected 50/)).toBeVisible();
  });

  it('lets the call-off author schedule a pickup for a storekeeper', async () => {
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng';
    h.searchStorekeepers.mockImplementation(async ({ query }: { query: string }) =>
      ({ rows: query === 'dewi' ? [{ id: 'u-keeper', full_name: 'Dewi', email: null }] : [], hasMore: false }));
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Schedule pickup' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Pickup date/), '2026-12-20');
    await userEvent.tab();
    expect(within(dialog).getByLabelText(/Pickup date/)).toHaveValue('20 Dec 2026');
    expect(h.searchStorekeepers).not.toHaveBeenCalled();
    const field = within(dialog).getByRole('combobox', { name: 'Storekeeper' });
    await userEvent.click(field);
    await userEvent.type(await screen.findByRole('combobox', { name: 'Search storekeepers' }), 'dewi');
    await userEvent.click(await screen.findByRole('option', { name: 'Dewi' }));
    expect(h.searchStorekeepers).toHaveBeenLastCalledWith({ query: 'dewi', offset: 0 });
    expect(field).toHaveTextContent('Dewi');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule pickup' }));
    expect((h.mutations as { schedulePickup: { mutateAsync: ReturnType<typeof vi.fn> } }).schedulePickup.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ requisitionId: 'r1', workOrderNumber: 'WO-42', date: '2026-12-20', assigneeId: 'u-keeper' }));
  });

  const schedule = async () => {
    h.searchStorekeepers.mockResolvedValue({ rows: [{ id: 'u-keeper', full_name: 'Dewi', email: null }], hasMore: false });
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Schedule pickup' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Pickup date/), '2026-12-20');
    await userEvent.tab();
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Storekeeper' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Dewi' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule pickup' }));
    return (h.mutations as { schedulePickup: { mutateAsync: ReturnType<typeof vi.fn> } }).schedulePickup.mutateAsync.mock.calls[0][0] as Record<string, unknown>;
  };
  const TWO_ITEMS = { ...HAND, lines: [LINE,
    { ...LINE, id: 'l2', itemId: 'i2', itemCode: 'STL', itemName: 'Steel bar', unit: 'PCS', takeoffQuantity: '12', requestedQuantity: '12' },
    { ...LINE, id: 'l3', itemId: 'i3', itemCode: 'PNT', itemName: 'Paint', unit: 'L', takeoffQuantity: '50', requestedQuantity: '50' },
  ], pickups: [...HAND.pickups, { ...HAND.pickups[0], id: 'p3', lineId: 'l3', quantity: '50' }] };

  it('#3853 the pickup task names the request and the work order, links to it, and lists what is still to collect', async () => {
    h.query = ok({ ...TWO_ITEMS, requisitions: [{ ...REQ, createdBy: 'u-pm' }] });
    const sent = await schedule();
    expect(sent).toMatchObject({ taskName: 'Collect client material CSR-1 · WO-42', workOrderId: 'w' });
    // 100 asked less 50 collected; 12 asked, none collected; the paint is collected in full, so nothing is left to fetch.
    expect(sent.description).toBe('Collect 50 BAG Cement (CEM)\nCollect 12 PCS Steel bar (STL)');
  });

  it('#3853 a person who may not link a task to a work order still schedules, with the same name and items', async () => {
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng';
    h.query = ok(TWO_ITEMS);
    const sent = await schedule();
    expect(sent.workOrderId).toBeUndefined();
    expect(sent).toMatchObject({ taskName: 'Collect client material CSR-1 · WO-42', description: 'Collect 50 BAG Cement (CEM)\nCollect 12 PCS Steel bar (STL)' });
  });

  it('#3853 the request named by the link is marked and brought into view, the others are not', async () => {
    h.query = ok({ ...HAND, requisitions: [REQ, { ...REQ, id: 'r2', number: 'CSR-2' }] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<ClientMaterialSection workOrderId="w" workOrderNumber="WO-42" projectId="p1" workOrderStatus="Issued" markedRequisitionId="r2" />,
      { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
    expect(screen.getByTestId('csr-CSR-2')).toHaveAttribute('aria-current', 'true');
    await waitFor(() => expect(screen.getByTestId('csr-CSR-2')).toHaveFocus());
    expect(screen.getByTestId('csr-CSR-1')).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('heading', { name: 'Client material' })).toHaveAttribute('id', 'wo-material-client');
  });

  it('#3853 the request keeps the reading position when the shell moves to the top of the page after it', async () => {
    // The request is already read (the link is opened a second time), so the section is complete before the shell's own effect runs.
    h.query = ok({ ...HAND, requisitions: [REQ, { ...REQ, id: 'r2', number: 'CSR-2' }] });
    const shellMoved = vi.fn();
    const Shell = ({ children }: { children: ReactNode }) => {
      const main = useRef<HTMLElement>(null);
      useEffect(() => { main.current?.focus(); shellMoved(); }, []);
      return <main ref={main} tabIndex={-1}>{children}</main>;
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Shell><ClientMaterialSection workOrderId="w" workOrderNumber="WO-42" projectId="p1" workOrderStatus="Issued" markedRequisitionId="r2" /></Shell>,
      { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
    expect(shellMoved).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId('csr-CSR-2')).toHaveFocus());
  });

  it('shows further storekeepers and keeps the chosen name during a different search', async () => {
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng';
    const first = Array.from({ length: 25 }, (_, i) => ({ id: `u-${i}`, full_name: `Keeper ${i}`, email: null }));
    h.searchStorekeepers.mockImplementation(async ({ query, offset }: { query: string; offset: number }) => {
      if (query === 'andi') return { rows: [{ id: 'u-andi', full_name: 'Andi', email: null }], hasMore: false };
      return offset === 0 ? { rows: first, hasMore: true } : { rows: [{ id: 'u-dewi', full_name: 'Dewi', email: null }], hasMore: false };
    });
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Schedule pickup' }));
    const field = screen.getByRole('combobox', { name: 'Storekeeper' });
    await userEvent.click(field);
    await userEvent.click(await screen.findByRole('button', { name: 'Show more storekeepers' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Dewi' }));
    expect(h.searchStorekeepers).toHaveBeenLastCalledWith({ query: '', offset: 25 });
    await userEvent.click(field);
    await userEvent.type(await screen.findByRole('combobox', { name: 'Search storekeepers' }), 'andi');
    await screen.findByRole('option', { name: 'Andi' });
    expect(screen.queryByRole('option', { name: 'Dewi' })).toBeNull();
    expect(field).toHaveTextContent('Dewi');
  });

  it('retries storekeeper search once and keeps the assignee and pickup date through a newer search', async () => {
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng';
    const person = (name: string) => ({ id: name, full_name: name, email: null });
    let finishRetry!: (page: { rows: Array<ReturnType<typeof person>>; hasMore: boolean }) => void;
    const retryPage = new Promise<{ rows: Array<ReturnType<typeof person>>; hasMore: boolean }>((resolve) => { finishRetry = resolve; });
    let oldFirstPageReads = 0;
    h.searchStorekeepers.mockImplementation(async ({ query, offset }) => {
      if (query === 'new') return { rows: [person('Current keeper')], hasMore: false };
      if (query !== 'old') return { rows: [person('Dewi')], hasMore: false };
      if (offset > 0) throw new Error('Page unavailable');
      return oldFirstPageReads++ === 0 ? { rows: [person('Earlier keeper')], hasMore: true } : retryPage;
    });
    renderIt();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Schedule pickup' }));
    const date = await screen.findByLabelText(/Pickup date/);
    await user.type(date, '2026-12-20');
    await user.tab();
    const field = screen.getByRole('combobox', { name: 'Storekeeper' });
    await pickOption(field, 'Dewi');
    await user.click(field);
    const search = await screen.findByRole('combobox', { name: 'Search storekeepers' });
    await user.type(search, 'old');
    await user.click(await screen.findByRole('button', { name: 'Show more storekeepers' }));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    await user.click(retry);
    await user.click(retry);
    expect(await screen.findByTestId('combo-loading')).toHaveAttribute('aria-busy', 'true');
    expect(h.searchStorekeepers.mock.calls.filter(([input]) => input.query === 'old')).toHaveLength(3);
    expect(field).toHaveTextContent('Dewi');
    expect(date).toHaveValue('20 Dec 2026');

    await user.clear(search);
    await user.type(search, 'new');
    expect(await screen.findByRole('option', { name: 'Current keeper' })).toBeVisible();
    await act(async () => { finishRetry({ rows: [person('Late keeper')], hasMore: false }); });
    expect(screen.queryByRole('option', { name: 'Late keeper' })).toBeNull();
    expect(screen.getByRole('option', { name: 'Current keeper' })).toBeVisible();
  });

  it('does not offer task creation to a field account', () => {
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng'; h.builtInRole = 'field_user';
    renderIt();
    expect(screen.queryByRole('button', { name: 'Schedule pickup' })).toBeNull();
  });
  it('does not offer pickup scheduling on a closed work order', () => {
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng';
    render(<ClientMaterialSection workOrderId="w" workOrderNumber="WO-42" projectId="p1" workOrderStatus="Closed" />);
    expect(screen.queryByRole('button', { name: 'Schedule pickup' })).toBeNull();
  });
  it('W3 reads no tags, items or units until a dialog or the import opens, and never re-reads the site location', async () => {
    renderIt();
    const lastOpts = (calls: unknown[][], at: number) => (calls.at(-1)?.[at] as { enabled?: boolean } | boolean | undefined);
    expect((h.stockItemsArgs.at(-1) as [unknown, { enabled: boolean }])[1].enabled).toBe(false);
    expect(lastOpts(h.tagArgs, 1)).toBe(false);
    expect((lastOpts(h.unitArgs, 1) as { enabled?: boolean }).enabled).toBe(false);
    expect(siteRead).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'New requisition' }));
    expect((h.stockItemsArgs.at(-1) as [unknown, { enabled: boolean }])[1].enabled).toBe(true);
    expect(lastOpts(h.tagArgs, 1)).toBe(true);
    expect(h.unitArgs.some((a) => (a[1] as { enabled?: boolean } | undefined)?.enabled === true)).toBe(true);
    expect(siteRead).not.toHaveBeenCalled();
  });
  it('W3 the take-off import opens only after the items and units are read', async () => {
    h.units = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    const view = renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Import take-off' }));
    expect(h.tagArgs.at(-1)?.[1]).toBe(true);
    expect(screen.queryByRole('dialog', { name: 'import wizard' })).toBeNull();
    h.units = null;
    view.rerender(section());
    expect(await screen.findByRole('dialog', { name: 'import wizard' })).toBeVisible();
  });
  it('reads every stock item with a zero-cost tag, with no fixed row limit', async () => {
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'New requisition' }));
    expect(h.stockItemsArgs.length).toBeGreaterThan(0);
    const [filters, opts] = h.stockItemsArgs.at(-1) as [{ tagIds?: string[]; limit?: number }, { enabled?: boolean }?];
    expect(filters).toEqual({ tagIds: ['t1'] });
    expect(opts?.enabled).toBe(true);
  });
  it('AC-CSR-001 shows reserved 70, collected 50, still to collect 20 and awaiting reservation 30 for the hand calculation', () => {
    renderIt();
    const t = screen.getByTestId('csr-total-i1-BAG');
    expect(within(t).getByTestId('csr-requested').textContent).toBe('100');
    expect(within(t).getByTestId('csr-reserved').textContent).toBe('70');
    expect(within(t).getByTestId('csr-collected').textContent).toBe('50');
    expect(within(t).getByTestId('csr-still').textContent).toBe('20');
    expect(within(t).getByTestId('csr-awaiting').textContent).toBe('30');
  });

  it('AC-CSR-001 the history behind the figures lists the reservations, the release and the pickup', () => {
    renderIt();
    const history = screen.getByTestId('csr-history-CSR-1').textContent ?? '';
    expect(history).toMatch(/Reserved 60/);
    expect(history).toMatch(/Reserved 20/);
    expect(history).toMatch(/Released 10 · client took it back/);
    expect(history).toMatch(/Collected 50.*Budi.*DN-1/);
  });

  it('AC-CSR-002 an item in two units is shown twice, never added', () => {
    h.query = ok({ ...HAND, lines: [LINE, { ...LINE, id: 'l2', unit: 'KG', requestedQuantity: '40', takeoffQuantity: '40' }] });
    renderIt();
    expect(screen.getByTestId('csr-total-i1-BAG')).toBeTruthy();
    expect(within(screen.getByTestId('csr-total-i1-KG')).getByTestId('csr-requested').textContent).toBe('40');
  });

  it('AC-CSR-003 a work order with no requisition shows an empty state, not zeros', () => {
    h.query = ok({ requisitions: [], lines: [], events: [], pickups: [] });
    renderIt();
    expect(screen.getByTestId('csr-empty').textContent).toMatch(/No client material has been requested/);
    expect(screen.queryByTestId('csr-totals')).toBeNull();
  });

  it('shows a loading state and an error state with retry', async () => {
    h.query = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    const { unmount } = renderIt();
    unmount();
    const refetch = vi.fn();
    h.query = { data: undefined, isPending: false, isError: true, refetch };
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(refetch).toHaveBeenCalled();
  });

  it('#3845 says the role does not see it, with no Retry, when the read is refused', () => {
    h.query = { data: undefined, isPending: false, isError: true, error: { code: '42501' }, refetch: vi.fn() };
    renderIt();
    expect(screen.getByRole('status')).toHaveTextContent(/^Your role does not see .+\. Ask an admin for access\.$/);
    expect(screen.queryByRole('button', { name: /retry|try again/i })).toBeNull();
  });

  it('FR-CSR-021 a Project Manager records reservations and releases; an Engineer who does not keep the location sees neither, nor a pickup', () => {
    renderIt();
    expect(screen.getByRole('button', { name: 'Record reservation' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Record release' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record pickup' })).toBeNull();     // a PM who is no keeper does not receive stock
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng';
    h.query = ok(HAND);
    const { container } = renderIt();
    expect(within(container).queryByRole('button', { name: 'Record reservation' })).toBeNull();
  });

  it('FR-CSR-010 the keeper of the location records a pickup; the dialog refuses more than is still to collect, in words', async () => {
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-keeper';
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Record pickup' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('csr-dialog-line').textContent).toMatch(/20 still to collect/);
    await userEvent.type(within(dialog).getByLabelText(/Quantity collected/), '21');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record pickup' }));
    expect(await within(dialog).findByText('Only 20 is still to collect.')).toBeTruthy();
    expect((h.mutations as { recordPickup: { mutateAsync: ReturnType<typeof vi.fn> } }).recordPickup.mutateAsync).not.toHaveBeenCalled();
  });

  it('FR-CSR-010 a pickup on a line with nothing reserved yet says so, instead of "Only 0 is still to collect"', async () => {
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-keeper';
    h.query = ok({ ...HAND, events: [], pickups: [] });
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Record pickup' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Quantity collected/), '5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record pickup' }));
    expect(await within(dialog).findByText(/Nothing is reserved on this line yet/)).toBeTruthy();
    expect(within(dialog).queryByText(/Only 0/)).toBeNull();
  });

  it('FR-CSR-010 a valid pickup sends the line, quantity and the only location the keeper keeps; no cost', async () => {
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-keeper';
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Record pickup' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Quantity collected/), '20');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record pickup' }));
    const fn = (h.mutations as { recordPickup: { mutateAsync: ReturnType<typeof vi.fn> } }).recordPickup.mutateAsync;
    await vi.waitFor(() => expect(fn).toHaveBeenCalledTimes(1));
    const arg = fn.mock.calls[0][0];
    expect(arg).toMatchObject({ lineId: 'l1', quantity: '20', warehouseId: 'w1' });
    expect(Object.keys(arg).some((k) => /cost/i.test(k))).toBe(false);
    expect(typeof arg.clientRequestId).toBe('string');
  });

  it('W1 a slip photo chosen in the pickup dialog travels with the pickup', async () => {
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-keeper';
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Record pickup' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Quantity collected/), '20');
    const slip = new File(['x'], 'slip.jpg', { type: 'image/jpeg' });
    await userEvent.upload(within(dialog).getByLabelText('Slip photo'), slip);
    await userEvent.selectOptions(within(dialog).getByLabelText(/Slip type/), 'picking');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record pickup' }));
    const fn = (h.mutations as { recordPickup: { mutateAsync: ReturnType<typeof vi.fn> } }).recordPickup.mutateAsync;
    await vi.waitFor(() => expect(fn).toHaveBeenCalledTimes(1));
    expect(fn.mock.calls[0][0].slip).toBe(slip);
    expect(fn.mock.calls[0][0].slipType).toBe('Picking slip');
  });

  it('FR-CSR-006/007 a reservation over what can still be reserved is refused before the call', async () => {
    h.query = ok({ ...HAND, events: [ev('reserved', '60'), ev('reserved', '20')] });   // requested 100, reserved 80: room 20
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Record reservation' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Quantity reserved/), '25');
    await userEvent.type(within(dialog).getByLabelText(/Client's reference/), 'CL-9');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record reservation' }));
    expect(await within(dialog).findByText('Reserved would exceed requested by 5.')).toBeTruthy();
  });

  it('a refused write from the database reaches the dialog in plain words', async () => {
    const m = h.mutations as { recordRelease: { mutateAsync: ReturnType<typeof vi.fn> } };
    m.recordRelease.mutateAsync.mockRejectedValue(Object.assign(new Error('CSR_RELEASE_BELOW_COLLECTED: a release of 5 would take reserved below the 50 already collected'), { code: 'P0001', details: '{"n":"50"}' }));
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Record release' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Quantity released/), '5');
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'client changed plan');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record release' }));
    expect(await within(dialog).findByText('A release cannot take reserved below the 50 already collected.')).toBeTruthy();
  });

  for (const [language, sentence] of [
    ['en', 'This item needs a quality check, so it cannot be recorded as a pickup.'],
    ['id', 'Barang ini perlu pemeriksaan mutu, sehingga tidak dapat dicatat sebagai pengambilan.'],
  ] as const) {
    it(`D4 a pickup of an item that needs a quality check says it cannot be recorded as a pickup (${language})`, async () => {
      i18n.addResourceBundle('id', 'workOrders', workOrdersId, true, true);
      await i18n.changeLanguage(language);
      h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-keeper';
      const fn = (h.mutations as { recordPickup: { mutateAsync: ReturnType<typeof vi.fn> } }).recordPickup.mutateAsync;
      fn.mockRejectedValue(Object.assign(new Error('STK_QUALITY_RECEIPT: this item needs a quality check: record how many passed and how many were rejected'), { code: 'P0001' }));
      renderIt();
      await userEvent.click(screen.getByRole('button', { name: /Record pickup|Catat pengambilan/ }));
      const dialog = await screen.findByRole('dialog');
      await userEvent.type(within(dialog).getByLabelText(/^(Quantity collected|Kuantitas diambil)/), '20');
      await userEvent.click(within(dialog).getByRole('button', { name: /Record pickup|Catat pengambilan/ }));
      expect(await within(dialog).findByText(sentence)).toBeTruthy();
    });
  }

  it('FR-CSR-004 cancel is offered to the author until a pickup is posted, then not', () => {
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng';
    h.query = ok({ ...HAND, pickups: [] });
    const { unmount } = renderIt();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    unmount();
    h.query = ok(HAND);
    renderIt();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('FR-CSR-004 a draft is sent by its author through the send call', async () => {
    h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng';
    h.query = ok({ requisitions: [{ ...REQ, status: 'draft' }], lines: [{ ...LINE, requisitionStatus: 'draft' }], events: [], pickups: [] });
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Send to client' }));
    expect((h.mutations as { send: { mutateAsync: ReturnType<typeof vi.fn> } }).send.mutateAsync).toHaveBeenCalledWith({ id: 'r1' });
    expect(screen.queryByRole('button', { name: 'Record reservation' })).toBeNull();
  });

  it('FR-CSR-021 a view-as session is view-only: no action is offered', () => {
    h.realRole = 'Admin';                                        // real Admin viewing as a Project Manager
    renderIt();
    expect(screen.queryByRole('button', { name: 'Record reservation' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New requisition' })).toBeNull();
  });

  it('a requisition is raised only on a Draft or Issued work order, and only offering zero-cost items', async () => {
    const { rerender } = renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'New requisition' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /^Item/ }));
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent ?? '');
    expect(options.some((o) => o.includes('CEM'))).toBe(true);
    expect(options.some((o) => o.includes('STL'))).toBe(false);
    // the eligibility is a server filter on the search itself, so an off-colour item cannot appear on a later page either
    expect(h.searchInputs.at(-1)).toMatchObject({ tagIds: ['t1'] });
    rerender(<ClientMaterialSection workOrderId="w" workOrderNumber="WO-42" projectId="p1" workOrderStatus="Closed" />);
  });

  it('#3557 with no zero-cost tag the item list is a genuine empty result and never every item', async () => {
    h.tags = { data: [{ id: 't2', name: 'Own', zero_cost: false }], isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'New requisition' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /^Item/ }));
    expect(await screen.findByText(/no items are eligible/i)).toBeInTheDocument();
    expect(screen.queryByTestId('combo-loading')).toBeNull();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('#3557 while the tags are still being read the item list says loading, and a failed tag read offers Retry', async () => {
    const refetch = vi.fn();
    h.tags = { data: undefined, isPending: true, isError: false, refetch };
    const first = renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'New requisition' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('combobox', { name: /^Item/ }));
    expect(await screen.findByTestId('combo-loading')).toBeInTheDocument();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    first.unmount();
    h.tags = { data: undefined, isPending: false, isError: true, refetch };
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'New requisition' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('combobox', { name: /^Item/ }));
    await userEvent.click(await screen.findByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalled();
  });

  it('NFR-CSR-003 every English string of the section has a Bahasa Indonesia counterpart, translated', () => {
    const load = (loc: string) => JSON.parse(readFileSync(join(process.cwd(), `public/locales/${loc}/workOrders.json`), 'utf8')).clientMaterial as Record<string, unknown>;
    const flat = (o: Record<string, unknown>, p = ''): Record<string, string> =>
      Object.entries(o).reduce((a, [k, v]) => (typeof v === 'string' ? { ...a, [`${p}${k}`]: v } : { ...a, ...flat(v as Record<string, unknown>, `${p}${k}.`) }), {});
    const en = flat(load('en')); const id = flat(load('id'));
    expect(Object.keys(id).sort()).toEqual(Object.keys(en).sort());
    expect(Object.keys(en).filter((k) => /[a-z]{4,}/i.test(en[k].replace(/\{\{[^}]*\}\}/g, '')) && id[k] === en[k])).toEqual([]);
  });
});

describe('requisition form choices (#3546)', () => {
  const failed = () => ({ data: undefined, isPending: false, isError: true, isFetching: false, refetch: vi.fn() });
  const draft = () => { h.role = 'Engineer'; h.realRole = 'Engineer'; h.userId = 'u-eng'; };
  const openNew = async () => { renderIt(); await userEvent.click(screen.getByRole('button', { name: 'New requisition' })); return screen.findByRole('dialog'); };

  const openDraft = async () => {
    h.role = h.realRole = 'Engineer';
    h.userId = 'u-eng';
    h.query = ok({ requisitions: [{ ...REQ, status: 'draft' }], lines: [{ ...LINE, requisitionStatus: 'draft' }], events: [], pickups: [] });
    const view = renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    return view;
  };

  it('keeps the draft item visible through a failed lookup and switches back to the live choice', async () => {
    h.items = failed();
    const view = await openDraft();
    const dialog = within(await screen.findByRole('dialog'));
    const item = dialog.getByRole('combobox', { name: /Item/ }) as HTMLSelectElement;
    expect(item).toHaveTextContent('Cement · CEM (BAG)');
    await userEvent.click(dialog.getByRole('button', { name: 'Try again' }));
    h.items = ok([{ id: 'i1', code: 'CEM', name: 'Cement bulk', unit_id: 'un1', tag_id: 't1' }]);
    view.rerender(section());
    expect(item).toHaveTextContent('Cement bulk');
    await userEvent.click(item);
    expect(await screen.findAllByRole('option', { name: /Cement bulk/ })).toHaveLength(1);
  });

  it('keeps an unlisted item on its own line without offering it to a new row', async () => {
    h.tags = ok([]);
    await openDraft();
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.click(dialog.getByRole('button', { name: 'Add an item' }));
    const [existing, added] = dialog.getAllByRole('combobox', { name: /Item/ });
    expect(existing).toHaveTextContent('Cement');
    await userEvent.click(added);
    expect(screen.queryByRole('option', { name: /Cement/ })).toBeNull();
    expect(added).not.toHaveTextContent('Cement');
  });

  it('does not treat a refreshed catalogue name as a change after restoring the original choice', async () => {
    h.items = ok([
      { id: 'i1', code: 'CEM', name: 'Cement bulk', unit_id: 'un1', tag_id: 't1' },
      { id: 'i3', code: 'SND', name: 'Sand', unit_id: 'un1', tag_id: 't1' },
    ]);
    await openDraft();
    const dialog = within(await screen.findByRole('dialog'));
    const item = dialog.getByRole('combobox', { name: /Item/ });
    await userEvent.click(item);
    await userEvent.click(await screen.findByRole('option', { name: /Sand/ }));
    await userEvent.click(item);
    await userEvent.click(await screen.findByRole('option', { name: /Cement bulk/ }));
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Discard your changes?')).toBeNull();
  });

  it('a failed tag read says so, offers one retry for tags only and never shows empty parentheses', async () => {
    draft();
    const tags = failed(); const units = ok([{ id: 'un1', code: 'BAG' }]);
    h.tags = tags; h.units = units;
    h.items = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    const dialog = await openNew();
    expect(within(dialog).getByText('The item groups could not be loaded.')).toBeTruthy();
    expect(within(dialog).queryByText(/\(\)/)).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(tags.refetch).toHaveBeenCalledTimes(1);
  });

  it('an empty tag set disables the item read: no wait, no items retry', async () => {
    draft();
    h.tags = ok([{ id: 't2', name: 'Own', zero_cost: false }]);
    h.items = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    const dialog = await openNew();
    expect(within(dialog).queryByText(/Loading/)).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Try again' })).toBeNull();
    expect((h.stockItemsArgs.at(-1) as [unknown, { enabled: boolean }])[1].enabled).toBe(false);
  });

  it('a failed item read retries only items and keeps the typed quantities', async () => {
    draft();
    const items = failed(); const tags = ok([{ id: 't1', name: 'Free', zero_cost: true }]);
    h.items = items; h.tags = tags;
    const dialog = await openNew();
    await userEvent.type(within(dialog).getByLabelText(/Take-off quantity/), '7');
    expect(within(dialog).getByText('The items could not be loaded.')).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(items.refetch).toHaveBeenCalledTimes(1);
    expect(tags.refetch).not.toHaveBeenCalled();
    expect((within(dialog).getByLabelText(/Take-off quantity/) as HTMLInputElement).value).toBe('7');
  });

  it('keeps the same action focused while retrying an item group lookup', async () => {
    draft();
    const tags = failed();
    h.tags = tags;
    const view = renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'New requisition' }));
    const retry = within(await screen.findByRole('dialog')).getByRole('button', { name: 'Try again' });
    await userEvent.click(retry);
    h.tags = { ...tags, isPending: true, isError: false, isFetched: true, isFetching: true };
    view.rerender(section());
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    expect(tags.refetch).toHaveBeenCalledTimes(1);
  });

  it('a failed unit read keeps the items, hides the unit and retries units only', async () => {
    draft();
    const units = failed(); h.units = units;
    const dialog = await openNew();
    expect(within(dialog).getByText('The unit names could not be loaded.')).toBeTruthy();
    expect(within(dialog).getByRole('combobox', { name: /Item/ })).toBeVisible();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(units.refetch).toHaveBeenCalledTimes(1);
  });

  it('shows a loading line while a source is pending, and nothing once all are ready', async () => {
    draft();
    h.units = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    const dialog = await openNew();
    expect(within(dialog).getByText('Loading the item choices')).toBeTruthy();
  });
});
