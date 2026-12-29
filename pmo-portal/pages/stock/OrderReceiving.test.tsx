import React from 'react';
import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import i18next from 'i18next';
import en from '@/public/locales/en/stock.json';
import type { ReceiptCount } from '@/src/lib/db/orderReceiving';
import { pickOption } from '@/src/test/pickCombobox';
import { tableCell } from '@/src/test/tableCell';

const h = vi.hoisted(() => ({
  purchaser: false, failed: false, flagged: false, viewOnly: false, requests: [] as ReceiptCount[],
  role: 'Engineer' as 'Engineer' | 'Admin',
  receive: vi.fn(), map: vi.fn(), approve: vi.fn(), reverse: vi.fn(), retry: vi.fn(), setEnabled: vi.fn(),
  searchOrders: vi.fn(), orderById: vi.fn(),
}));
vi.mock('@/src/hooks/useProjectIdentities', () => ({ useProjectIdentityById: () => ({ data: undefined }), useProjectIdentitiesByIds: () => ({ data: undefined }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.viewOnly ? 'Admin' : h.role, effectiveRole: h.role }) }));
vi.mock('@/src/lib/refusals', () => ({ useRefusalLine: () => (e: unknown) => e instanceof Error ? e.message : 'Failed' }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-24' }) }));
vi.mock('@/src/hooks/useStock', () => ({
  useStockWarehouses: () => ({ data: [{ id: 'wh', name: 'Warehouse A' }], isPending: false, isError: false, refetch: h.retry }),
  useMyStockLocations: () => ((rows: { user_id: string; warehouse_id: string }[], me: string) => { const ids = new Set(rows.filter((k) => k.user_id === me).map((k) => k.warehouse_id)); return { ids, keeps: (id?: string | null) => !!id && ids.has(id), keepsAny: ids.size > 0, isError: false, isPending: false, refetch: h.retry }; })([{ warehouse_id: 'wh', user_id: 'me' }], 'me'),
}));
vi.mock('@/src/hooks/useOrderReceiving', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/hooks/useOrderReceiving')>(),
  useOrderReceivingEnabled: () => ({ data: true, isPending: false, isError: false }),
  useOrderReceiving: () => ({ data: { purchaser: h.purchaser, lines: [{ id: 'line', name: 'Goods', stock_name: 'Goods', unit: 'pc', stock_item_id: 'stock', needs_quality_check: h.flagged, ...(h.purchaser ? { ordered: '10', received: '4', outstanding: '6', status: 'partly_received' } : {}) }], requests: h.requests }, isPending: false, isError: false, refetch: h.retry }),
}));
vi.mock('@/src/components/stock/ItemPicker', () => ({ ItemPicker: ({ onChange, mayAddMaterial, onAddNew, requestContext }: { onChange: (id: string) => void; mayAddMaterial?: boolean; onAddNew?: (name: string) => void; requestContext?: string }) => <>
  <button onClick={() => onChange('stock-new')}>Map stock</button>
  <button data-context={requestContext} data-may-add={String(mayAddMaterial)} onClick={() => onAddNew?.('PVC pipe')}>Missing item</button>
</> }));
vi.mock('./MaterialForm', () => ({ default: ({ initialName, onDone, onClose }: { initialName?: string; onDone: (isEdit: boolean, id?: string) => void; onClose: () => void }) => <div role="dialog" aria-label={`New item ${initialName}`}><button onClick={() => onDone(false, 'stock-created')}>Create item</button><button onClick={onClose}>Close form</button></div> }));
vi.mock('@/src/lib/repositories/orderReceiving', () => ({
  orderReceivingRepository: { searchOrders: h.searchOrders, orderById: h.orderById, receive: h.receive, map: h.map, approve: h.approve, reverse: h.reverse, setEnabled: h.setEnabled },
}));
import OrderReceiving from './OrderReceiving';

function LocationProbe() {
  const location = useLocation();
  return <><output data-testid="receipt-url">{location.search}</output><output data-testid="receipt-path">{location.pathname}</output></>;
}

let client: QueryClient;
async function mount(orderId = 'po') {
  const instance = i18next.createInstance();
  await instance.init({ lng: 'en', resources: { en: { stock: en } }, defaultNS: 'stock' });
  render(<MemoryRouter initialEntries={[`/stock/new/receive${orderId ? `?order=${orderId}` : ''}`]}><QueryClientProvider client={(client = new QueryClient({ defaultOptions: { queries: { retry: false } } }))}><I18nextProvider i18n={instance}><OrderReceiving /><LocationProbe /></I18nextProvider></QueryClientProvider></MemoryRouter>);
  if (!h.failed) await screen.findByRole('combobox', { name: 'Purchase order' });
  return userEvent.setup();
}
beforeEach(() => {
  vi.clearAllMocks(); h.flagged = false; h.viewOnly = false; h.purchaser = false; h.failed = false; h.requests = []; h.role = 'Engineer';
  h.searchOrders.mockReset().mockResolvedValue({ rows: [{ id: 'po', number: 'PO-1', title: 'PO-1' }], hasMore: false });
  h.orderById.mockReset().mockResolvedValue({ id: 'po', number: 'PO-1', title: 'PO-1' });
  h.receive.mockResolvedValue({ id: 'count', status: 'posted', document_id: 'doc' }); h.map.mockResolvedValue(undefined); h.approve.mockResolvedValue(undefined);
  h.setEnabled.mockResolvedValue(undefined);
});
describe('an item missing from the mapping row (#2793)', () => {
  it('the request names the order, and a person who may not add items is not offered the form', async () => {
    h.purchaser = true;
    await mount();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Missing item' })).toHaveAttribute('data-context', 'Receive against order PO-1'));
    expect(screen.getByRole('button', { name: 'Missing item' })).toHaveAttribute('data-may-add', 'false');
  });
  it('a person who may add items creates it in the form, and the order line is mapped to it', async () => {
    h.purchaser = true; h.role = 'Admin';
    const user = await mount();
    const missing = screen.getByRole('button', { name: 'Missing item' });
    expect(missing).toHaveAttribute('data-may-add', 'true');
    await user.click(missing);
    await user.click(within(await screen.findByRole('dialog', { name: 'New item PVC pipe' })).getByRole('button', { name: 'Create item' }));
    await waitFor(() => expect(h.map).toHaveBeenCalledWith('line', 'stock-created'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('closing the form maps nothing', async () => {
    h.purchaser = true; h.role = 'Admin';
    const user = await mount();
    await user.click(screen.getByRole('button', { name: 'Missing item' }));
    await user.click(await screen.findByRole('button', { name: 'Close form' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(h.map).not.toHaveBeenCalled();
  });
});
describe('receive against order workflow', () => {
  it('shows a disabled bar with view-as guidance', async () => {
    h.viewOnly = true;
    await mount();
    const bar = screen.getByTestId('form-bar');
    const primary = within(bar).getByRole('button', { name: 'Record receipt' });
    expect(primary).toBeDisabled();
    expect(primary).toHaveAccessibleDescription(/view/i);
  });
  it('shows the next step in the bar before an order or warehouse is chosen', async () => {
    await mount('');
    const bar = screen.getByTestId('form-bar');
    expect(within(bar).getByText('Choose an order first')).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'Record receipt' })).toBeDisabled();
    await pickOption(screen.getByLabelText('Purchase order'), /PO-1/);
    expect(within(bar).getByText('Choose a warehouse first')).toBeInTheDocument();
  });
  it('shows a ghost Cancel that leaves the form, beside a primary that names the receipt and its line count once a count is typed', async () => {
    const user = await mount();
    const bar = screen.getByTestId('form-bar');
    expect(within(bar).getByRole('button', { name: 'Record receipt' })).toBeDisabled();
    await pickOption(screen.getByLabelText('Warehouse'), /Warehouse A/);
    await user.type(screen.getByLabelText('Counted quantity · Goods (pc)'), '4');
    expect(within(bar).getByRole('button', { name: 'Record receipt of 1 line' })).toBeEnabled();
    await user.click(within(bar).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('receipt-path')).toHaveTextContent('/stock/documents');
  });
  it.each(['abc', '1.2345', '-3'])('keeps the primary enabled for a counted quantity typed as "%s", shows the message beside the field on the press and records nothing', async (typed) => {
    const user = await mount();
    const bar = screen.getByTestId('form-bar');
    await pickOption(screen.getByLabelText('Warehouse'), /Warehouse A/);
    const counted = screen.getByLabelText('Counted quantity · Goods (pc)');
    await user.type(counted, typed);
    const primary = within(bar).getByRole('button', { name: /^Record receipt/ });
    expect(primary).toBeEnabled();
    await user.click(primary);
    expect(await screen.findByText(/Enter a quantity above zero/)).toBeInTheDocument();
    expect(counted).toHaveAccessibleDescription(/Enter a quantity above zero/);
    await waitFor(() => expect(counted).toHaveFocus());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(h.receive).not.toHaveBeenCalled();
    await user.clear(counted);
    await user.type(counted, '4');
    expect(screen.queryByText(/Enter a quantity above zero/)).not.toBeInTheDocument();
  });
  it('shows the shared action bar', async () => {
    await mount();
    await pickOption(screen.getByLabelText('Warehouse'), /Warehouse A/);
    expect(await screen.findByTestId('form-bar')).toBeInTheDocument();
  });

  it('shows the title of a saved order outside the first page and keeps it named while searching', async () => {
    h.orderById.mockResolvedValue({ id: 'saved', number: 'PO-90', title: 'Roof materials' });
    const user = await mount('saved');
    const picker = screen.getByRole('combobox', { name: 'Purchase order' });
    await waitFor(() => expect(picker).toHaveTextContent('PO-90'));
    expect(picker).toHaveAccessibleDescription('Roof materials');
    expect(screen.getAllByText('Roof materials').length).toBeGreaterThan(0);
    expect(h.orderById).toHaveBeenCalledWith('saved');
    await user.click(picker);
    await user.type(await screen.findByRole('combobox', { name: /Search purchase orders/ }), 'Roof materials');
    await waitFor(() => expect(h.searchOrders).toHaveBeenLastCalledWith({ query: 'Roof materials', offset: 0 }));
    expect(picker).toHaveTextContent('PO-90');
  });

  it('distinguishes look-alike orders by project and supplier in the results and selected order', async () => {
    const matching = [
      { id: 'north', number: 'PO-7', title: 'Roof sheets', project_name: 'North warehouse', supplier_name: 'Summit Metals' },
      { id: 'south', number: 'PO-7', title: 'Roof sheets', project_name: 'South warehouse', supplier_name: 'Valley Metals' },
    ];
    h.searchOrders.mockResolvedValue({ rows: matching, hasMore: false });
    h.orderById.mockResolvedValue({ ...matching[0], id: 'saved', project_name: 'Central warehouse', supplier_name: 'Union Metals' });
    const user = await mount('saved');
    const picker = screen.getByRole('combobox', { name: 'Purchase order' });
    await waitFor(() => expect(picker).toHaveAccessibleDescription('Roof sheets · Central warehouse · Union Metals'));
    expect(screen.getAllByText('Roof sheets · Central warehouse · Union Metals').length).toBeGreaterThan(0);
    expect(h.orderById).toHaveBeenCalledWith('saved');

    await user.click(picker);
    expect(await screen.findByRole('option', { name: /PO-7.*Roof sheets · North warehouse · Summit Metals/ })).toBeVisible();
    await user.click(screen.getByRole('option', { name: /PO-7.*Roof sheets · South warehouse · Valley Metals/ }));
    expect(screen.getByTestId('receipt-url')).toHaveTextContent('?order=south');
    expect(picker).toHaveAccessibleDescription('Roof sheets · South warehouse · Valley Metals');
    expect(screen.getAllByText('Roof sheets · South warehouse · Valley Metals').length).toBeGreaterThan(0);
  });

  it('shows distinguishing titles for duplicate numbers and resets counts when the URL order changes', async () => {
    h.flagged = true;
    const matching = [
      { id: 'north', number: 'PO-7', title: 'North wing supplies' },
      { id: 'south', number: 'PO-7', title: 'South wing supplies' },
      { id: 'fallback', number: 'Site equipment', title: 'Site equipment' },
    ];
    h.searchOrders.mockResolvedValue({ rows: matching, hasMore: false });
    const user = await mount();
    await user.type(screen.getByLabelText('Counted quantity · Goods (pc)'), '5');
    await user.type(screen.getByLabelText(/^Passed/), '4');
    const picker = screen.getByRole('combobox', { name: 'Purchase order' });
    await user.click(picker);
    expect(await screen.findByRole('option', { name: /PO-7.*North wing supplies/ })).toBeVisible();
    expect(await screen.findByRole('option', { name: /^Site equipment$/ })).toBeVisible();
    await user.click(screen.getByRole('option', { name: /PO-7.*South wing supplies/ }));
    expect(screen.getByTestId('receipt-url')).toHaveTextContent('?order=south');
    expect(screen.getByLabelText('Counted quantity · Goods (pc)')).toHaveValue('');
    expect(screen.queryByLabelText(/^Passed/)).toBeNull();
    expect(picker).toHaveAccessibleDescription('South wing supplies');
    expect(screen.getAllByText('South wing supplies').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Clear purchase order' }));
    expect(screen.getByTestId('receipt-url')).toBeEmptyDOMElement();
  });

  it('loads further orders from the next offset', async () => {
    const firstPage = Array.from({ length: 25 }, (_, i) => ({ id: `first-${i}`, number: `PO-${i}`, title: 'Fittings' }));
    h.searchOrders.mockResolvedValueOnce({ rows: firstPage, hasMore: true })
      .mockResolvedValueOnce({ rows: [{ id: 'next', number: 'PO-88', title: 'Plumbing' }], hasMore: false });
    const user = await mount('');
    await user.click(screen.getByRole('combobox', { name: 'Purchase order' }));
    await user.click(await screen.findByRole('button', { name: 'Show more orders' }));
    expect(await screen.findByRole('option', { name: /PO-88.*Plumbing/ })).toBeVisible();
    expect(h.searchOrders).toHaveBeenLastCalledWith({ query: '', offset: 25 });
  });

  it('retries a failed order search once, keeping the receipt draft and the latest search results', async () => {
    const first = { id: 'old', number: 'PO-40', title: 'First match' };
    const late = { id: 'late', number: 'PO-41', title: 'Late match' };
    const current = { id: 'current', number: 'PO-52', title: 'Current match' };
    let finishRetry!: (page: { rows: Array<typeof first>; hasMore: boolean }) => void;
    const retryPage = new Promise<{ rows: Array<typeof first>; hasMore: boolean }>((resolve) => { finishRetry = resolve; });
    let oldFirstPageReads = 0;
    h.searchOrders.mockImplementation(async ({ query, offset }) => {
      if (query === 'new') return { rows: [current], hasMore: false };
      if (query !== 'old') return { rows: [], hasMore: false };
      if (offset > 0) throw new Error('Page unavailable');
      return oldFirstPageReads++ === 0 ? { rows: [first], hasMore: true } : retryPage;
    });
    const user = await mount();
    const counted = screen.getByLabelText('Counted quantity · Goods (pc)');
    await user.type(counted, '5');
    const field = screen.getByRole('combobox', { name: 'Purchase order' });
    await user.click(field);
    const search = await screen.findByRole('combobox', { name: 'Search purchase orders' });
    await user.type(search, 'old');
    await user.click(await screen.findByRole('button', { name: 'Show more orders' }));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    await user.click(retry);
    await user.click(retry);
    expect(await screen.findByTestId('combo-loading')).toHaveAttribute('aria-busy', 'true');
    expect(h.searchOrders.mock.calls.filter(([input]) => input.query === 'old')).toHaveLength(3);
    expect(field).toHaveTextContent('PO-1');
    expect(counted).toHaveValue('5');

    await user.clear(search);
    await user.type(search, 'new');
    expect(await screen.findByRole('option', { name: /Current match/ })).toBeVisible();
    await act(async () => { finishRetry({ rows: [late], hasMore: false }); });
    expect(screen.queryByRole('option', { name: /Late match/ })).toBeNull();
    expect(screen.getByRole('option', { name: /Current match/ })).toBeVisible();
    expect(screen.getByTestId('receipt-url')).toHaveTextContent('?order=po');
  });

  it('keeps the no-orders state when the first page is empty', async () => {
    h.searchOrders.mockResolvedValue({ rows: [], hasMore: false });
    await mount('');
    expect(screen.getByText('No sent orders available.')).toBeVisible();
  });

  it('records only the count after confirmation, without a price or mapping control for the receiver', async () => {
    const user = await mount();
    expect(screen.queryByText('Map stock')).not.toBeInTheDocument();
    expect(screen.queryByText(/Ordered 10/)).not.toBeInTheDocument();
    await pickOption(screen.getByLabelText('Warehouse'), /Warehouse A/);
    await user.type(screen.getByLabelText('Counted quantity · Goods (pc)'), '4');
    await user.click(screen.getByRole('button', { name: /^Record receipt/ }));
    expect(h.receive).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record receipt' }));
    expect(h.receive).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'po', warehouseId: 'wh', lines: [{ item_id: 'line', quantity: '4' }] }));
    expect(await screen.findByText('Receipt posted')).toBeInTheDocument();
  });
  it('#3358 a posted receipt marks the Finance hub list of orders to receive stale, so the order is not offered again', async () => {
    const user = await mount();
    client.setQueryData(['orders-to-receive', 'org-1'], { rows: [], total: 0 });
    await pickOption(screen.getByLabelText('Warehouse'), /Warehouse A/);
    await user.type(screen.getByLabelText('Counted quantity · Goods (pc)'), '4');
    await user.click(screen.getByRole('button', { name: /^Record receipt/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record receipt' }));
    expect(await screen.findByText('Receipt posted')).toBeInTheDocument();
    expect(client.getQueryState(['orders-to-receive', 'org-1'])?.isInvalidated).toBe(true);
  });
  it('a posted receipt refreshes the receiving, orders-to-receive and stock families together', async () => {
    const user = await mount();
    // The first refresh never finishes. A serial refresh would never ask for the rest.
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockImplementation(() => new Promise(() => undefined));
    await pickOption(screen.getByLabelText('Warehouse'), /Warehouse A/);
    await user.type(screen.getByLabelText('Counted quantity · Goods (pc)'), '4');
    await user.click(screen.getByRole('button', { name: /^Record receipt/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record receipt' }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(3));
  });
  it('D4 a line whose item needs a quality check asks how many passed and were rejected before it records, and sends the check with the count', async () => {
    h.flagged = true;
    const user = await mount();
    await pickOption(screen.getByLabelText('Warehouse'), /Warehouse A/);
    expect(screen.queryByLabelText(/^Passed/)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Counted quantity · Goods (pc)'), '6');
    await user.click(screen.getByRole('button', { name: /^Record receipt/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Enter a number, zero or more (3 decimals at most).')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Passed/), '5');
    await user.type(screen.getByLabelText(/^Rejected/), '1');
    await user.click(screen.getByRole('button', { name: /^Record receipt/ }));
    expect(await screen.findByText('Say why some is rejected.')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Why is some rejected/), 'wet');
    await user.click(screen.getByRole('button', { name: /^Record receipt/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record receipt' }));
    expect(h.receive).toHaveBeenCalledWith(expect.objectContaining({ lines: [{ item_id: 'line', quantity: '6', rejected: '1', reject_note: 'wet' }] }));
  });
  it('keeps the action bar before recorded receipts', async () => {
    h.requests = [{ id: 'r', receiver_id: 'me', warehouse_id: 'wh', date: '2026-11-24', lines: [{ item_id: 'line', quantity: '6' }], approved: false, document_id: 'doc', reversed: false }];
    await mount();
    const bar = screen.getByTestId('form-bar');
    const receipts = screen.getByRole('region', { name: 'Receipts' });
    expect(bar.compareDocumentPosition(receipts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('D4 a receipt on record shows what was rejected and why', async () => {
    h.requests = [{ id: 'r', receiver_id: 'me', warehouse_id: 'wh', date: '2026-11-24', lines: [{ item_id: 'line', quantity: '6', rejected: '1', reject_note: 'wet' }], approved: false, document_id: 'doc', reversed: false }];
    await mount();
    expect(tableCell('Receipts', 'Goods', 'Received')).toHaveTextContent('6 pc');
    expect(tableCell('Receipts', 'Goods', 'Rejected')).toHaveTextContent('1wet');
  });
  it('shows a pending excess outcome instead of claiming stock posted', async () => {
    h.requests = [{ id: 'r', receiver_id: 'me', warehouse_id: 'wh', date: '2026-11-24', lines: [{ item_id: 'line', quantity: '7' }], approved: true, document_id: null, reversed: false }];
    const user = await mount();
    await user.click(screen.getByRole('button', { name: 'Post approved count' }));
    expect(h.receive).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'r', lines: [{ item_id: 'line', quantity: '7' }] }));
  });
  it.each([['id-ID', '1,5', '1.5'], ['id-ID', '1.000', '1000'], ['en-US', '1,000.5', '1000.5']])('%s: a counted quantity typed "%s" is sent as the exact decimal string %s', async (numberLocale, typed, sent) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    const user = await mount();
    await pickOption(screen.getByLabelText('Warehouse'), /Warehouse A/);
    await user.type(screen.getByLabelText('Counted quantity · Goods (pc)'), typed);
    expect(screen.getByRole('button', { name: /^Record receipt/ })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: /^Record receipt/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record receipt' }));
    expect(h.receive).toHaveBeenCalledWith(expect.objectContaining({ lines: [{ item_id: 'line', quantity: sent }] }));
  });
  it('D4 in Indonesian a count of 1,5 with passed 1 and rejected 0,5 adds up once and is sent with points', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    h.flagged = true;
    const user = await mount();
    await pickOption(screen.getByLabelText('Warehouse'), /Warehouse A/);
    await user.type(screen.getByLabelText('Counted quantity · Goods (pc)'), '1,5');
    await user.type(screen.getByLabelText(/^Passed/), '1');
    await user.type(screen.getByLabelText(/^Rejected/), '0,5');
    await user.type(screen.getByLabelText(/Why is some rejected/), 'wet');
    await user.click(screen.getByRole('button', { name: /^Record receipt/ }));
    expect(screen.queryByText('Passed and rejected must add up to the quantity received.')).not.toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record receipt' }));
    expect(h.receive).toHaveBeenCalledWith(expect.objectContaining({ lines: [{ item_id: 'line', quantity: '1.5', rejected: '0.5', reject_note: 'wet' }] }));
  });
  it.each([['id-ID', '1.5'], ['en-US', '1,5']])('%s: a counted quantity typed in the other convention ("%s") is refused and nothing is recorded', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    const user = await mount();
    await pickOption(screen.getByLabelText('Warehouse'), /Warehouse A/);
    await user.type(screen.getByLabelText('Counted quantity · Goods (pc)'), typed);
    await user.click(screen.getByRole('button', { name: /^Record receipt/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(h.receive).not.toHaveBeenCalled();
  });
  it('D4 passed and rejected quantities are read in the Indonesian convention and sent with a point', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    h.flagged = true;
    const user = await mount();
    await pickOption(screen.getByLabelText('Warehouse'), /Warehouse A/);
    await user.type(screen.getByLabelText('Counted quantity · Goods (pc)'), '1.000');
    await user.type(screen.getByLabelText(/^Passed/), '999,5');
    await user.type(screen.getByLabelText(/^Rejected/), '0,5');
    await user.type(screen.getByLabelText(/Why is some rejected/), 'wet');
    await user.click(screen.getByRole('button', { name: /^Record receipt/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record receipt' }));
    expect(h.receive).toHaveBeenCalledWith(expect.objectContaining({ lines: [{ item_id: 'line', quantity: '1000', rejected: '0.5', reject_note: 'wet' }] }));
  });
  it('gives purchasing progress and the stock mapping control', async () => {
    h.purchaser = true; const user = await mount();
    expect(tableCell('Order lines', 'Goods', 'Ordered')).toHaveTextContent('10 pc');
    expect(tableCell('Order lines', 'Goods', 'Received')).toHaveTextContent('4 pc');
    expect(tableCell('Order lines', 'Goods', 'Outstanding')).toHaveTextContent('6 pc');
    await user.click(screen.getByText('Map stock'));
    expect(h.map).toHaveBeenCalledWith('line', 'stock-new');
  });
  it('lets a different purchaser approve the exact pending count with a reason', async () => {
    h.purchaser = true;
    h.requests = [{ id: 'r', receiver_id: 'someone-else', warehouse_id: 'wh', date: '2026-11-24', lines: [{ item_id: 'line', quantity: '7' }], approved: false, document_id: null, reversed: false }];
    const user = await mount();
    await user.click(screen.getByRole('button', { name: 'Approve excess' }));
    await user.type(screen.getByLabelText('Reason'), 'Extra goods accepted');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(h.approve).toHaveBeenCalledWith('r', 'Extra goods accepted');
  });
  it('keeps loading and failure states actionable', async () => {
    h.failed = true;
    h.searchOrders.mockRejectedValueOnce(new Error('unavailable'));
    const user = await mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('Receiving could not be loaded.');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.searchOrders).toHaveBeenCalledTimes(2);
  });
  it('confirms an organisation-wide mode change before discarding the current form', async () => {
    h.role = 'Admin'; const user = await mount();
    await user.click(screen.getByRole('checkbox', { name: 'Receive goods against orders' }));
    expect(h.setEnabled).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm' }));
    expect(h.setEnabled).toHaveBeenCalledWith(false);
  });
});

describe('E13 STO-1 job events on the receiving screen', () => {
  type Tap = { event: string; properties: Record<string, unknown> };
  const win = window as unknown as { __pmoAnalyticsTap?: Tap[] };
  const jobEvents = () => (win.__pmoAnalyticsTap ?? []).filter((e) => e.event.startsWith('user_job_')).map((e) => e.event);
  beforeEach(async () => {
    (await import('@/src/lib/analytics/jobs')).__resetJobsForTests();
    win.__pmoAnalyticsTap = [];
  });
  async function record() {
    const user = await mount();
    await pickOption(screen.getByLabelText('Warehouse'), /Warehouse A/);
    await user.type(screen.getByLabelText('Counted quantity · Goods (pc)'), '4');
    await user.click(screen.getByRole('button', { name: /^Record receipt/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record receipt' }));
  }

  it('picking an order starts STO-1 and a posted receipt finishes it', async () => {
    await record();
    expect(await screen.findByText('Receipt posted')).toBeInTheDocument();
    expect(jobEvents()).toEqual(['user_job_started', 'user_job_done']);
  });

  it('a receipt that waits for approval, or a refused receipt, sends no done', async () => {
    h.receive.mockResolvedValueOnce({ id: 'count', status: 'waiting', document_id: null });
    await record();
    await waitFor(() => expect(h.receive).toHaveBeenCalled());
    expect(jobEvents()).toEqual(['user_job_started']);
    cleanup();
    h.receive.mockRejectedValueOnce(new Error('refused'));
    win.__pmoAnalyticsTap = [];
    await record();
    expect(await screen.findByText('refused')).toBeInTheDocument();
    expect(jobEvents()).toEqual(['user_job_started']);
  });
});
