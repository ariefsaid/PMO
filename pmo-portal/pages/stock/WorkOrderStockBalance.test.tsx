import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { render as rtlRender, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  client: { lines: [], events: [], pickups: [] } as unknown, data: [] as unknown[], isLoading: false, isError: false, ownership: 'pmo', synced: true, wo: false, woQuery: null as unknown,
  movements: null as unknown, sources: [] as unknown[], clientPending: false, keeper: true, mayCreate: true, viewOnly: false, create: vi.fn(),
}));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => h.woQuery ?? { data: h.wo }, useModuleOn: () => false }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.mayCreate }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: h.viewOnly ? 'Admin' : 'Engineer' }) }));
vi.mock('@/src/hooks/useStock', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/hooks/useStock')>();
  return {
    ...actual,
    useMyStockLocations: () => ({ keeps: () => h.keeper, keepsAny: h.keeper, isPending: false, isError: false, refetch: vi.fn() }),
    useStockDocumentMutations: () => ({ create: { mutateAsync: h.create, isPending: false } }),
  };
});

const render = (ui: ReactElement) => rtlRender(ui, { wrapper: QueryClientTestProvider });
vi.mock('@/src/hooks/useClientRequisitions', () => ({ useWorkOrderClientMaterial: () => (h.clientPending ? { data: undefined, isPending: true, isError: false } : { data: h.client, isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({
  useWorkOrderMovements: () => h.movements,
  useWorkOrderStockBalance: () => ({ data: h.data, isLoading: h.isLoading, isError: h.isError, refetch: vi.fn() }),
  useWorkOrderReturnSources: () => ({ data: h.sources, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ routeDomainWrite: () => h.ownership, isOwnershipCacheSynced: () => h.synced, subscribeOwnershipCache: () => () => {} }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }) }));

import { WorkOrderStockBalance } from './WorkOrderStockBalance';

const row = (extra: Record<string, unknown> = {}) => ({
  workOrderId: 'wo1', itemId: 'i', itemName: 'Valve', unitCode: 'pc', warehouseId: 'w', warehouseCode: 'YARD1', tagName: 'Owner supplied',
  receivedQty: '6', movedOutQty: '4', issuedQty: '0', onSiteQty: '2', ...extra,
});

describe('WorkOrderStockBalance', () => {
  it('shows balances by unit while movement detail is restricted', async () => {
    h.data = [row(), row({ itemId: 'j', unitCode: 'kg', onSiteQty: '3' })]; h.mayCreate = false;
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    const category = within(screen.getByTestId('wo-stock-breakdown')).getByRole('row', { name: /siteWork.balance.activity/ });
    expect(category).toHaveTextContent('2 pc');
    expect(category).toHaveTextContent('3 kg');
    await userEvent.click(within(category).getByRole('button'));
    await userEvent.click(screen.getByRole('button', { name: /Valve.*pc/ }));
    expect(screen.getByText('siteWork.balance.activityUnavailable')).toBeVisible();
    h.mayCreate = true;
  });

  it('opens dated mixed movements without hiding the authoritative balance', async () => {
    h.data = [row()];
    h.movements = { data: [{ id: 'a', occurredOn: '2026-11-20', kind: 'transfer', quantity: '6', documentNumber: 'ST-1' }, { id: 'b', occurredOn: '2026-11-21', kind: 'issue', quantity: '-2', documentNumber: 'SI-2' }], isPending: false, isError: false };
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    await userEvent.click(screen.getByRole('button', { name: 'siteWork.balance.activity' }));
    await userEvent.click(screen.getByRole('button', { name: /Valve.*YARD1/ }));
    expect(screen.getByText(/ST-1/)).toBeVisible();
    expect(screen.getByText(/SI-2/)).toBeVisible();
    expect(within(screen.getByRole('table', { name: 'siteWork.balance.title' })).getByText('2')).toBeVisible();
  });
  it('#3866 names the transfer and its request under the document, and nothing for a document without one', async () => {
    h.data = [row()]; h.movements = { data: [{ id: 'a', occurredOn: '2026-11-20', kind: 'transfer', quantity: '6', documentNumber: 'ST-1', transferNumber: 'TRF-0012', requestNumber: 'MR-0031' }, { id: 'b', occurredOn: '2026-11-21', kind: 'transfer', quantity: '2', documentNumber: 'ST-2' }], isPending: false, isError: false };
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    await userEvent.click(screen.getByRole('button', { name: 'siteWork.balance.activity' }));
    await userEvent.click(screen.getByRole('button', { name: /Valve.*YARD1/ }));
    expect(screen.getByText(/ST-1/)).toHaveTextContent('siteWork.balance.fromRequest');
    expect(screen.getByText(/ST-2/)).not.toHaveTextContent('siteWork.balance.fromRequest');
  });
  it('shows transfer direction for both work-order halves', async () => {
    h.data = [row()]; h.movements = { data: [{ id: 'out', occurredOn: '2026-11-20', kind: 'woTransferOut', quantity: '3', documentNumber: 'RET-1' }, { id: 'in', occurredOn: '2026-11-21', kind: 'woTransferIn', quantity: '3', documentNumber: 'ISS-1' }], isPending: false, isError: false };
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    await userEvent.click(screen.getByRole('button', { name: 'siteWork.balance.activity' }));
    await userEvent.click(screen.getByRole('button', { name: /Valve.*YARD1/ }));
    expect(screen.getByText(/RET-1/)).toHaveTextContent('siteWork.balance.movementKind.woTransferOut');
    expect(screen.getByText(/ISS-1/)).toHaveTextContent('siteWork.balance.movementKind.woTransferIn');
  });
  it('shows signed adjustment movements so an increase and a decrease differ', async () => {
    h.data = [row()]; h.movements = { data: [{ id: 'in', occurredOn: '2026-11-21', kind: 'adjustment', quantity: '3', documentNumber: 'ADJ-1' }, { id: 'out', occurredOn: '2026-11-22', kind: 'adjustment', quantity: '-2', documentNumber: 'ADJ-2' }], isPending: false, isError: false };
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    await userEvent.click(screen.getByRole('button', { name: 'siteWork.balance.activity' }));
    await userEvent.click(screen.getByRole('button', { name: /Valve.*YARD1/ }));
    expect(screen.getByText(/ADJ-1/)).toHaveTextContent('+3 pc');
    expect(screen.getByText(/ADJ-2/)).toHaveTextContent('-2 pc');
  });
  it('distinguishes unavailable movement details from an empty result', async () => {
    h.data = [row()]; h.movements = { data: undefined, isPending: false, isError: true };
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    await userEvent.click(screen.getByRole('button', { name: 'siteWork.balance.activity' }));
    await userEvent.click(screen.getByRole('button', { name: /Valve.*YARD1/ }));
    expect(screen.getByText('siteWork.balance.activityUnavailable')).toBeVisible();
  });

  it('reports no visible movement separately from a failed read', async () => {
    h.data = [row()]; h.movements = { data: [], isPending: false, isError: false };
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    await userEvent.click(screen.getByRole('button', { name: 'siteWork.balance.activity' }));
    await userEvent.click(screen.getByRole('button', { name: /Valve.*YARD1/ }));
    expect(screen.getByText('siteWork.balance.activityEmpty')).toBeVisible();
    expect(screen.queryByText('siteWork.balance.activityUnavailable')).toBeNull();
  });
  it('shows an error rather than claiming no stock when the read fails', () => {
    h.isError = true; h.data = [];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    // The failed table names itself and offers Retry (E02-REQ-11/12).
    expect(screen.getByRole('alert')).toHaveTextContent('siteWork.balance.title');
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByText('siteWork.balance.empty')).toBeNull();
    h.isError = false;
  });

  it('shows loading instead of an empty table while stock is being fetched', () => {
    h.isLoading = true; h.data = [];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(screen.getByText('siteWork.balance.loading')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    h.isLoading = false;
  });

  it('waits for inventory ownership before showing a balance', () => {
    h.synced = false; h.data = [];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(screen.getByText('siteWork.balance.loading')).toBeTruthy();
    expect(screen.queryByText('siteWork.balance.empty')).toBeNull();
    h.synced = true;
  });

  it('does not claim no movements when inventory is owned by Odoo', () => {
    h.ownership = 'external'; h.data = [];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(screen.getByText('siteWork.balance.connectedUnavailable')).toBeTruthy();
    expect(screen.queryByText('siteWork.balance.empty')).toBeNull();
    h.ownership = 'pmo';
  });

  it('AC-SSW-010 no ledger rows shows an empty state and no table of zeros', () => {
    h.data = [];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(screen.getByText('siteWork.balance.empty')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows the uncollected client reservation for an item in its balance', () => {
    h.data = [row()];
    h.client = { lines: [{ id: 'line', requisitionId: 'req', itemId: 'i', itemName: 'Valve', unit: 'pc', requestedQuantity: '20', requisitionStatus: 'open' }], events: [{ lineId: 'line', kind: 'reserved', quantity: '12' }], pickups: [{ lineId: 'line', quantity: '5' }] };
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(within(screen.getByRole('row', { name: /Valve/ })).getByText('7')).toBeTruthy();
    h.client = { lines: [], events: [], pickups: [] };
  });

  it('shows an outstanding item even before any stock reaches a location', () => {
    h.data = [];
    h.client = { lines: [{ id: 'line', requisitionId: 'req', itemId: 'i', itemName: 'Valve', unit: 'pc', requestedQuantity: '20', requisitionStatus: 'open' }], events: [{ lineId: 'line', kind: 'reserved', quantity: '12' }], pickups: [] };
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(within(screen.getByRole('row', { name: /Valve/ })).getByText('12')).toBeTruthy();
    h.client = { lines: [], events: [], pickups: [] };
  });

  it('E02-REQ-03 shows the stock rows while the client requisitions read is held, and never claims no stock meanwhile', () => {
    h.clientPending = true;
    h.data = [row()];
    const { unmount } = render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(within(screen.getByRole('row', { name: /Valve/ })).getByText('2')).toBeTruthy();
    unmount();
    h.data = [];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(screen.getByText('siteWork.balance.loading')).toBeTruthy();
    expect(screen.queryByText('siteWork.balance.empty')).toBeNull();
    h.clientPending = false;
  });

  it('AC-SSW-011 shows the org\'s own tag name from data', () => {
    h.data = [row()];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(screen.getByText('Owner supplied')).toBeTruthy();
  });

  it('shows the stock unit once beside the item in the table', () => {
    h.data = [row({ unitCode: 'LONG-UNIT' })];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    const table = screen.getByRole('table', { name: 'siteWork.balance.title' });
    expect(table.textContent?.match(/LONG-UNIT/g)).toHaveLength(1);
  });

  it('retains exact value for large ledger amounts', () => {
    h.data = [row({ onSiteValue: '9007199254740993.00' })];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="USD" />);
    expect(screen.getByText(/9,007,199,254,740,993/)).toBeTruthy();
  });

  it('shows issued value separately from stock remaining on site', () => {
    h.data = [row({ onSiteValue: '8.00', issuedValue: '20.00' })];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="USD" />);
    expect(screen.getByText('$20.00')).toBeTruthy();
    expect(screen.getByText('$8.00')).toBeTruthy();
  });

  it('shows client-supplied zero-cost rows as such, not a bare $0.00', () => {
    h.data = [row({ zeroCost: true, onSiteValue: '0.00', issuedValue: '0.00' })];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="USD" />);
    expect(screen.getAllByText('siteWork.balance.zeroCost').length).toBeGreaterThan(0);
    expect(screen.queryByText('$0.00')).toBeNull();
  });

  it('shows the on-site quantity and its unit in the same row, and one panel heading only', () => {
    h.data = [row({ onSiteQty: '3', unitCode: 'pc' })];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    const stockRow = screen.getByRole('row', { name: /Valve/ });
    expect(within(stockRow).getByText('pc')).toBeTruthy();
    expect(within(stockRow).getByText('3')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'siteWork.balance.title' })).toBeNull();
  });

  it('the move link carries the work order page entry so the transfer page can come back to it', async () => {
    h.data = [row()]; h.wo = true;
    const Seen = () => <p data-testid="seen">{JSON.stringify((useLocation().state as Record<string, unknown> | null) ?? null)}</p>;
    render(<MemoryRouter initialEntries={['/work-orders/wo1']}><Routes>
      <Route path="/work-orders/wo1" element={<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />} />
      <Route path="/stock/work-order-transfer" element={<Seen />} />
    </Routes></MemoryRouter>);
    await userEvent.click(screen.getByRole('link', { name: 'workOrderTransfer.entry' }));
    expect(JSON.parse((await screen.findByTestId('seen')).textContent ?? 'null')).toHaveProperty('pmoRowReturn');
    h.wo = false; h.data = [];
  });

  it('FR-SSW-031 has no value column when the server sent no value', () => {
    h.data = [row()];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(screen.queryByText('siteWork.balance.value')).toBeNull();
  });

  it('says the work-order transfer setting is being read, and offers Retry when that read fails', async () => {
    h.data = [row()];
    const refetch = vi.fn();
    h.woQuery = { data: undefined, isPending: true, isError: false, isFetching: true, refetch };
    const { unmount } = render(<MemoryRouter><WorkOrderStockBalance workOrderId="wo1" currency="IDR" /></MemoryRouter>);
    expect(screen.queryByRole('link', { name: 'workOrderTransfer.entry' })).toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    unmount();
    h.woQuery = { data: undefined, isPending: false, isError: true, isFetching: false, refetch };
    render(<MemoryRouter><WorkOrderStockBalance workOrderId="wo1" currency="IDR" /></MemoryRouter>);
    expect(screen.getByText('workOrderTransfer.settingError')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
    h.woQuery = null; h.data = [];
  });

  it('JOB-1122-6 with transfers between work orders on, the work order stock offers a visible start for the move', () => {
    h.data = [row()]; h.wo = true;
    render(<MemoryRouter><WorkOrderStockBalance workOrderId="wo1" currency="IDR" /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'workOrderTransfer.entry' })).toHaveAttribute('href', '/stock/work-order-transfer');
    h.wo = false; h.data = [];
  });
});

describe('WorkOrderStockBalance return flow (#3105)', () => {
  const issued = () => row({ issuedQty: '2', onSiteQty: '2' });
  beforeEach(() => {
    h.data = [issued()];
    h.sources = [{ sourceLineId: 's1', itemId: 'i', warehouseId: 'w', remainingQty: '2' }];
    h.keeper = true; h.mayCreate = true; h.viewOnly = false; h.ownership = 'pmo';
    h.create = vi.fn(async () => 'doc1');
  });

  it('offers a keeper the return from the balance', () => {
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(screen.getByRole('button', { name: 'siteWork.balance.returnAction' })).toBeTruthy();
  });

  it('does not offer the return to someone who does not keep the location', () => {
    h.keeper = false; h.mayCreate = false;
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(screen.queryByRole('button', { name: 'siteWork.balance.returnAction' })).toBeNull();
  });

  it('does not offer the return when nothing is still issued to the work order', () => {
    h.data = [row({ issuedQty: '0', onSiteQty: '6' })];
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(screen.queryByRole('button', { name: 'siteWork.balance.returnAction' })).toBeNull();
  });

  it('does not offer the return while an ERP owns the inventory', () => {
    h.ownership = 'external';
    render(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />);
    expect(screen.queryByRole('button', { name: 'siteWork.balance.returnAction' })).toBeNull();
  });

  it('posts the return citing the issue line, then closes onto the refreshed balance', async () => {
    const user = userEvent.setup();
    rtlRender(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />, {
      wrapper: ({ children }) => <QueryClientTestProvider><ToastProvider>{children}</ToastProvider></QueryClientTestProvider>,
    });
    await user.click(screen.getByRole('button', { name: 'siteWork.balance.returnAction' }));

    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('siteWork.balance.returnQty', { exact: false }), '2');
    await user.click(within(dialog).getByRole('button', { name: 'siteWork.balance.returnSubmit' }));

    await waitFor(() => expect(h.create).toHaveBeenCalledTimes(1));
    expect(h.create.mock.calls[0][0]).toMatchObject({
      post: true,
      input: { kind: 'return', warehouseId: 'w', lines: [{ itemId: 'i', sourceLineId: 's1', quantity: '2' }] },
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  const typeReturn = async (typed: string) => {
    h.data = [row({ issuedQty: '2000', onSiteQty: '2000' })];
    h.sources = [{ sourceLineId: 's1', itemId: 'i', warehouseId: 'w', remainingQty: '2000' }];
    const user = userEvent.setup();
    rtlRender(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />, {
      wrapper: ({ children }) => <QueryClientTestProvider><ToastProvider>{children}</ToastProvider></QueryClientTestProvider>,
    });
    await user.click(screen.getByRole('button', { name: 'siteWork.balance.returnAction' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('siteWork.balance.returnQty', { exact: false }), typed);
    await user.click(within(dialog).getByRole('button', { name: 'siteWork.balance.returnSubmit' }));
    return dialog;
  };
  it.each([['id-ID', '1.000', '1000'], ['id-ID', '1,5', '1.5'], ['en-US', '1,000.5', '1000.5']])('%s: a returned quantity typed "%s" is posted as %s', async (numberLocale, typed, posted) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    await typeReturn(typed);
    await waitFor(() => expect(h.create).toHaveBeenCalledTimes(1));
    expect(h.create.mock.calls[0][0].input.lines[0].quantity).toBe(posted);
  });
  it.each([['id-ID', '1.5'], ['en-US', '1,5']])('%s: a returned quantity typed in the other convention ("%s") is refused at the field', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    const dialog = await typeReturn(typed);
    await waitFor(() => expect(within(dialog).getByText('siteWork.balance.returnErrQuantity')).toBeTruthy());
    expect(h.create).not.toHaveBeenCalled();
  });

  it('refuses a quantity above what the balance can give back, before posting', async () => {
    const user = userEvent.setup();
    rtlRender(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />, {
      wrapper: ({ children }) => <QueryClientTestProvider><ToastProvider>{children}</ToastProvider></QueryClientTestProvider>,
    });
    await user.click(screen.getByRole('button', { name: 'siteWork.balance.returnAction' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('siteWork.balance.returnQty', { exact: false }), '5');
    await user.click(within(dialog).getByRole('button', { name: 'siteWork.balance.returnSubmit' }));

    await waitFor(() => expect(within(dialog).getByText('siteWork.balance.returnErrExceeds')).toBeTruthy());
    expect(h.create).not.toHaveBeenCalled();
  });

  it('tells the keeper when no issue line can still be returned', async () => {
    h.sources = [];
    const user = userEvent.setup();
    rtlRender(<WorkOrderStockBalance workOrderId="wo1" currency="IDR" />, {
      wrapper: ({ children }) => <QueryClientTestProvider><ToastProvider>{children}</ToastProvider></QueryClientTestProvider>,
    });
    await user.click(screen.getByRole('button', { name: 'siteWork.balance.returnAction' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('siteWork.balance.returnNothing')).toBeTruthy();
  });
});
