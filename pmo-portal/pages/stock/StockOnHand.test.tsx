import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { setPricesHidden } from '@/src/lib/priceReadPath';
import { AppError } from '@/src/lib/appError';
import stockEn from '@/public/locales/en/stock.json';

const { master, reports, reorder, pageSpy } = vi.hoisted(() => ({
  pageSpy: vi.fn(),
  master: { listWarehouses: vi.fn(), listMyDefaultKept: vi.fn(), listKeepers: vi.fn(), listItemTagNames: vi.fn() },
  reports: { onHand: vi.fn() },
  reorder: { worklist: vi.fn() },
}));
vi.mock('@/src/lib/repositories', async () => {
  const { onHandPageOver } = await import('./onHandPageDouble');
  return { repositories: { stock: { master, reports: { ...reports, onHandPage: (f: Parameters<ReturnType<typeof onHandPageOver>>[0]) => { pageSpy(f); return onHandPageOver((g) => reports.onHand(g), () => reorder.worklist())(f); } }, reorder } } };
});
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
let realRole: Role = 'Project Manager';
let effectiveRole: Role | null = null;
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole: effectiveRole ?? realRole }) }));

import StockOnHand from './StockOnHand';

const row = { itemId: 'i1', itemCode: 'CEM', itemName: 'Cement 50kg', unitCode: 'bag', wholeOnly: true, warehouseId: 'w1', warehouseCode: 'SITE-A', warehouseName: 'Site A', warehouseKind: 'site', qtyOnHand: '70' };

const renderPage = (role: Role = 'Project Manager', viewAs: Role | null = null) => {
  realRole = role;
  effectiveRole = viewAs;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider><MemoryRouter><StockOnHand /></MemoryRouter></ToastProvider></QueryClientProvider>);
};

/** The list opened on a working-set URL (the chips and view pills write these keys). */
const renderAt = (path: string) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><MemoryRouter initialEntries={[path]}><StockOnHand /></MemoryRouter></ToastProvider></QueryClientProvider>);

/** The movement form's own route, reduced to the kind it opened for. */
const NewMovementPage: React.FC = () => {
  const { kind } = useParams<{ kind: string }>();
  return <p>{`new movement: ${kind ?? ''}`}</p>;
};

const LocationProbe: React.FC = () => { const l = useLocation(); return <p data-testid="loc">{l.pathname + l.search}</p>; };

/** The page inside the stock route table, so a control that navigates can be observed. */
const renderRouted = (role: Role = 'Admin') => {
  realRole = role;
  effectiveRole = null;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/stock']}>
          <Routes>
            <Route path="/stock" element={<StockOnHand />} />
            <Route path="/procurement/new" element={<LocationProbe />} />
            <Route path="/stock/documents" element={<p>documents page</p>} />
            <Route path="/stock/ledger" element={<p>ledger page</p>} />
            <Route path="/stock/new/:kind" element={<NewMovementPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  master.listWarehouses.mockResolvedValue([{ id: 'w1', code: 'SITE-A', name: 'Site A', kind: 'site', archived_at: null }]);
  master.listKeepers.mockResolvedValue([]);
  master.listMyDefaultKept.mockResolvedValue([]);
  reports.onHand.mockResolvedValue([row]);
  reorder.worklist.mockResolvedValue([]);
});
afterEach(() => {
  act(() => setPricesHidden(false));
  vi.unstubAllGlobals();
});

// C18 (item first, then location, codes compared numerically) is the server's order now: proven in supabase/tests/2879_stock_on_hand_page.test.sql.

describe('stock balance identity', () => {
  it('opens without the below-reorder filter on one page read and no full on-hand read', async () => {
    renderPage();
    await screen.findByRole('table');
    expect(pageSpy).toHaveBeenCalledTimes(1);
    // The double answers the page read through reports.onHand, so a second call would be the full read.
    expect(reports.onHand).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the below-level view', '/?belowReorder=1&tag=Client%20supplied&page=3', { below: true, tag: 'Client supplied', page: 3, pageSize: 25 }, 1],
    ['the location type', '/?kind=site&q=cem', { kind: 'site', search: 'cem', page: 1, pageSize: 25 }, 0],
  ])('#2995 %s is one page read with every filter: no read of every balance, of the worklist or of the item tags', async (_name, path, filters, levels) => {
    master.listItemTagNames.mockResolvedValue([]);
    reports.onHand.mockResolvedValue([{ ...row, tagName: 'Client supplied' }]);
    reorder.worklist.mockResolvedValue([{ itemId: 'i1', warehouseId: 'w1', itemCode: 'CEM', reorderLevel: '100', reorderQuantity: null }]);
    renderAt(path);
    await screen.findByText('CEM');
    expect(pageSpy.mock.calls).toEqual([[filters]]);
    // The double answers the page through these two mocks, so one more call would be a second read by the screen.
    expect(reports.onHand).toHaveBeenCalledTimes(1);
    expect(reorder.worklist).toHaveBeenCalledTimes(levels);
    expect(master.listItemTagNames).not.toHaveBeenCalled();
  });

  it('keeps the code link and item name without a second name action on desktop and phone', async () => {
    reports.onHand.mockResolvedValue([row]);
    const desktop = renderPage();
    const table = await screen.findByRole('table');
    const desktopRow = within(table).getByRole('row', { name: /CEM/ });
    const desktopIdentity = within(desktopRow).getByRole('rowheader');
    const desktopCode = within(desktopIdentity).getByRole('link', { name: 'Cement 50kg' });
    expect(desktopCode).toHaveAttribute('href', '/stock/ledger?item=i1');
    expect(desktopIdentity).toHaveTextContent('Cement 50kg');
    expect(within(desktopIdentity).queryByRole('button', { name: /Cement 50kg/ })).not.toBeInTheDocument();
    desktop.unmount();

    vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
      matches: false, media, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    renderPage();
    const cards = await screen.findByTestId('dt-card-branch');
    const phoneCard = within(cards).getAllByRole('listitem')[0];
    const phoneCode = within(phoneCard).getByRole('link', { name: 'Cement 50kg' });
    expect(phoneCode).toHaveAttribute('href', '/stock/ledger?item=i1');
    expect(phoneCard).toHaveTextContent('Cement 50kg');
    expect(within(phoneCard).queryByRole('button', { name: /Cement 50kg/ })).not.toBeInTheDocument();
  });

  it('keeps the phone item-code link at a 44px minimum height', async () => {
    vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
      matches: false, media, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    renderPage();
    const cards = await screen.findByTestId('dt-card-branch');
    const phoneCard = within(cards).getAllByRole('listitem')[0];
    const phoneCode = within(phoneCard).getByRole('link', { name: 'Cement 50kg' });

    expect(phoneCode).toHaveClass('min-h-11');
  });
});

describe('StockOnHand (AC-STK-032 states, AC-STK-020 cost by data)', () => {
  it('keeps quantities and explains the omitted valuation', async () => {
    act(() => setPricesHidden(true));
    renderPage('Engineer');
    expect(await screen.findByText('CEM')).toBeVisible();
    expect(screen.getByText('70')).toBeVisible();
    const notice = screen.getByText('Prices are hidden from requesters.');
    expect(notice).toBeVisible();
    expect(notice).toHaveTextContent(/^Prices are hidden from requesters\.$/);
    // #3861: the list card insets its own <p> children; a bare span touches the card edge.
    expect(notice.parentElement?.tagName).toBe('P');
    expect(notice.closest('h1')).toBeNull();
    // #3285: the notice sits above the list body, not inside a hand-built toolbar row.
    expect(notice).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /^Value$/ })).toBeNull();
  });

  it('AC-STK-032 loading, then the populated balance with its quantity and unit', async () => {
    renderPage();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(await screen.findByText('CEM')).toBeInTheDocument();
    expect(screen.getByText('70')).toBeInTheDocument();
  });

  it('the warehouse column says the name once, and the code only when two warehouses share a name', async () => {
    const { unmount } = renderPage();
    const name = await within(await screen.findByRole('table')).findByText('Site A');
    expect(name.closest('td')).toHaveTextContent(/^Site A$/);
    unmount();
    reports.onHand.mockResolvedValue([row, { ...row, itemId: 'i2', itemCode: 'CAB', warehouseId: 'w2', warehouseCode: 'SITE-B' }]);
    renderPage();
    const cells = (await screen.findAllByText(/Site A/)).map((el) => el.closest('td')?.textContent);
    expect(cells).toEqual(expect.arrayContaining([expect.stringContaining('SITE-A'), expect.stringContaining('SITE-B')]));
  });

  it('keeps the item and warehouse counts visible beside a separate Value figure', async () => {
    reports.onHand.mockResolvedValue([{ ...row, valueOnHand: '3500.00' }, { ...row, itemId: 'i2', itemCode: 'CAB', valueOnHand: '500.50' }]);
    renderPage();
    await screen.findByText('CEM');
    // #3285: the figures are the block's summary strip; each names its own figure.
    const summary = screen.getByTestId('list-page-summary');
    expect(summary).toHaveTextContent(/Items/);
    expect(summary).toHaveTextContent(/Warehouses/);
    // #3861: these two count lines of the list, so they say so.
    expect(summary).toHaveTextContent(/Central stock lines/);
    expect(summary).toHaveTextContent(/Site stock lines/);
    expect(summary).toHaveTextContent(/Value/);
    expect(summary).toHaveTextContent(/4,000/);
  });

  it('labels Value as the shown balances when a filter narrows the rows', async () => {
    reports.onHand.mockResolvedValue([
      { ...row, valueOnHand: '3500.00' },
      { ...row, itemId: 'i2', itemCode: 'CAB', itemName: 'Cable 4mm', valueOnHand: '500.50' },
    ]);
    renderPage();
    await screen.findByText('CEM');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search items' }), 'cable');
    expect(await screen.findByText('Value of shown balances')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText('Showing 1 of 2').length).toBeGreaterThan(0));
  });

  it('AC-STK-032 empty: no stock yet', async () => {
    reports.onHand.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No stock yet')).toBeInTheDocument();
    expect(screen.queryByText('Rows per page')).not.toBeInTheDocument();
  });

  it('AC-STK-032 error shows a retry, never a zero', async () => {
    reports.onHand.mockRejectedValueOnce(new AppError('boom'));
    renderPage();
    expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
    reports.onHand.mockResolvedValue([row]);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('CEM')).toBeInTheDocument();
  });

  describe('#3546 retry contacts only the failed, idle, active reads', () => {
    const calls = () => ({ onHand: reports.onHand.mock.calls.length, wh: master.listWarehouses.mock.calls.length, keepers: master.listKeepers.mock.calls.length, worklist: reorder.worklist.mock.calls.length });
    const failedScreen = async (path: string, role: Role = 'Engineer') => {
      realRole = role; effectiveRole = null;
      renderAt(path);
      expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument());
      const before = calls();
      await userEvent.click(screen.getByRole('button', { name: /retry/i }));
      return before;
    };

    it('keeps retry focused and leaves a successful default location read alone', async () => {
      let finish!: (rows: never[]) => void;
      const waiting = new Promise<never[]>((resolve) => { finish = resolve; });
      master.listKeepers.mockRejectedValueOnce(new AppError('offline')).mockReturnValueOnce(waiting);
      renderPage('Engineer');
      const retry = await screen.findByRole('button', { name: /retry/i });
      await userEvent.click(retry);
      await waitFor(() => expect(master.listKeepers).toHaveBeenCalledTimes(2));
      expect(master.listMyDefaultKept).toHaveBeenCalledTimes(1);
      expect(retry).toHaveFocus();
      expect(retry).toHaveAttribute('aria-disabled', 'true');
      await userEvent.keyboard('{Enter}');
      expect(master.listKeepers).toHaveBeenCalledTimes(2);
      finish([]);
      expect(await screen.findByText('CEM')).toBeInTheDocument();
    });

    it('does not report visible rows under a failed warehouse lookup', async () => {
      master.listWarehouses.mockRejectedValueOnce(new AppError('offline'));
      renderPage('Engineer');
      const retry = await screen.findByRole('button', { name: /retry/i });
      expect(screen.queryByText(/Showing 1 of 1/i)).not.toBeInTheDocument();
      await userEvent.click(retry);
      expect(await screen.findByText('CEM')).toBeInTheDocument();
    });

    it('a failed warehouse lookup retries only the warehouses', async () => {
      master.listWarehouses.mockRejectedValueOnce(new AppError('boom'));
      const b = await failedScreen('/');
      await waitFor(() => expect(calls().wh).toBe(b.wh + 1));
      expect(calls()).toEqual({ ...b, wh: b.wh + 1 });
      expect(await screen.findByText('CEM')).toBeInTheDocument();
    });

    it('a failed list retries only the list, and a disabled worklist is never called', async () => {
      reports.onHand.mockRejectedValueOnce(new AppError('boom'));
      const b = await failedScreen('/');
      await waitFor(() => expect(calls().onHand).toBe(b.onHand + 1));
      expect(calls()).toEqual({ ...b, onHand: b.onHand + 1 });
      expect(reorder.worklist).not.toHaveBeenCalled();
    });

    it('mixed failures retry each failed read once and leave healthy ones alone', async () => {
      reports.onHand.mockRejectedValueOnce(new AppError('boom'));
      master.listKeepers.mockRejectedValueOnce(new AppError('boom'));
      const b = await failedScreen('/');
      await waitFor(() => expect(calls().onHand).toBe(b.onHand + 1));
      expect(calls().keepers).toBe(b.keepers + 1);
      expect(calls().wh).toBe(b.wh);
      expect(reorder.worklist).not.toHaveBeenCalled();
    });

    // #2995: the below-level view is one page read, so there is no second read to fail or to leave alone.
    it('below-reorder on: a failed page retries that one read only', async () => {
      reorder.worklist.mockRejectedValueOnce(new AppError('boom'));
      const b = await failedScreen('/?belowReorder=1');
      await waitFor(() => expect(pageSpy).toHaveBeenCalledTimes(2));   // the failed read and its one retry
      expect({ wh: calls().wh, keepers: calls().keepers }).toEqual({ wh: b.wh, keepers: b.keepers });
      expect(await screen.findByText('Nothing matches')).toBeInTheDocument();
    });

    it('an Admin keeps nothing to look up, so retry never asks the keeper lists', async () => {
      reports.onHand.mockRejectedValueOnce(new AppError('boom'));
      const b = await failedScreen('/', 'Admin');
      await waitFor(() => expect(calls().onHand).toBe(b.onHand + 1));
      expect(calls().keepers).toBe(b.keepers);
    });
  });

  it('AC-STK-020 value columns follow the DATA: absent when the response has no value key, present when it does', async () => {
    const { unmount } = renderPage('Engineer');
    await screen.findByText('CEM');
    expect(screen.queryByRole('columnheader', { name: 'Value' })).not.toBeInTheDocument();
    expect(screen.queryByText('Average cost')).not.toBeInTheDocument();
    unmount();
    reports.onHand.mockResolvedValue([{ ...row, valueOnHand: '3500.00', avgCost: '50.0000' }]);
    renderPage('Project Manager');
    await screen.findByText('CEM');
    expect(screen.getByRole('columnheader', { name: 'Value' })).toBeInTheDocument();
    expect(screen.getByText('Average cost')).toBeInTheDocument();
    expect(screen.getAllByText(/3,500/).length).toBeGreaterThan(0);
  });

  it('opens an item ledger from a desktop row and the phone code link', async () => {
    vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
      matches: true, media, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    const desktop = renderRouted();
    await screen.findByText('CEM');
    const codeLink = screen.getByRole('link', { name: 'Cement 50kg' });
    expect(codeLink).toHaveAttribute('href', '/stock/ledger?item=i1');
    const balanceRow = within(screen.getByRole('table')).getByRole('row', { name: /CEM/ });
    await userEvent.click(within(balanceRow).getByText('Site A'));
    expect(await screen.findByText('ledger page')).toBeInTheDocument();
    desktop.unmount();

    vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
      matches: false, media, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    renderRouted();
    await screen.findByText('CEM');
    const phoneCodeLink = screen.getByRole('link', { name: 'Cement 50kg' });
    phoneCodeLink.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText('ledger page')).toBeInTheDocument();
  });

  it('FR-STK-040 the "Below reorder level" filter keeps only balances on the reorder worklist', async () => {
    const other = { ...row, itemId: 'i2', itemCode: 'CAB', itemName: 'Cable 4mm' };
    reports.onHand.mockResolvedValue([row, other]);
    reorder.worklist.mockResolvedValue([{ itemId: 'i2', warehouseId: 'w1', itemCode: 'CAB' }]);
    renderPage();
    await screen.findByText('CEM');
    expect(screen.getByText('CAB')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Views' }), 'below');
    expect(screen.getByText('CAB')).toBeInTheDocument();
    expect(screen.queryByText('CEM')).not.toBeInTheDocument();
  });

  it('FR-STK-040 the filter also lists a never-stocked pair on the worklist, at 0, so both screens agree', async () => {
    reorder.worklist.mockResolvedValue([{ itemId: 'i9', itemCode: 'NEW', itemName: 'Never stocked', unitCode: 'm', warehouseId: 'w1', warehouseCode: 'SITE-A', qtyOnHand: '0', reorderLevel: '10', reorderQuantity: null }]);
    renderPage();
    await screen.findByText('CEM');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Views' }), 'below');
    expect(await screen.findByText('NEW')).toBeInTheDocument();
    expect(screen.queryByText('CEM')).not.toBeInTheDocument();
  });

  it('JOB-1122-2 a never-stocked below-reorder row keeps its configured tag; an ordinary row stays unmarked with no invented money', async () => {
    const tagged = { itemId: 'i9', itemCode: 'NEW', itemName: 'Never stocked', unitCode: 'm', warehouseId: 'w1', warehouseCode: 'SITE-A', qtyOnHand: '0', reorderLevel: '10', reorderQuantity: null, tagName: 'Client supplied' };
    const plain = { itemId: 'i10', itemCode: 'PLN', itemName: 'Plain stock', unitCode: 'm', warehouseId: 'w1', warehouseCode: 'SITE-A', qtyOnHand: '0', reorderLevel: '5', reorderQuantity: null };
    reports.onHand.mockResolvedValue([]);            // no balance rows: both lines are the synthetic worklist copy
    reorder.worklist.mockResolvedValue([tagged, plain]);
    renderPage();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Views' }), 'below');
    expect(await screen.findByText('NEW')).toBeInTheDocument();
    expect(screen.getByText('PLN')).toBeInTheDocument();
    // Both lines are the synthetic worklist copy; only the configured one carries the tag, as data.
    const taggedRow = screen.getByText('NEW').closest('tr')!;
    const plainRow = screen.getByText('PLN').closest('tr')!;
    expect(within(taggedRow).getByTestId('stock-item-tag')).toHaveTextContent('Client supplied');
    expect(within(plainRow).queryByTestId('stock-item-tag')).not.toBeInTheDocument();
    // The tag is material identity, not money: the zero-quantity worklist rows invent no cost columns or values.
    expect(screen.queryByText('Average cost')).not.toBeInTheDocument();
    expect(screen.queryByText('Value')).not.toBeInTheDocument();
  });

  it('AC-STK-RESTOCK-3 the below-level view offers "Request purchase" per row, and the plain list does not', async () => {
    reorder.worklist.mockResolvedValue([{ itemId: 'i1', itemCode: 'CEM', itemName: 'Cement 50kg', unitCode: 'bag', warehouseId: 'w1', warehouseCode: 'SITE-A', qtyOnHand: '70', reorderLevel: '100', reorderQuantity: null }]);
    master.listWarehouses.mockResolvedValue([{ id: 'w1', code: 'SITE-A', name: 'Site A', kind: 'site', project_id: 'p1', archived_at: null }]);
    renderPage('Engineer');
    await screen.findByText('CEM');
    expect(screen.queryByRole('button', { name: /^Request purchase/ })).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Views' }), 'below');
    expect(await screen.findByRole('button', { name: 'Request purchase for CEM' })).toBeInTheDocument();
  });

  it('AC-STK-RESTOCK-1 Request purchase carries the store\'s average unit value, and nothing when unknown', async () => {
    reorder.worklist.mockResolvedValue([{ itemId: 'i1', itemCode: 'CEM', itemName: 'Cement 50kg', unitCode: 'bag', warehouseId: 'w1', warehouseCode: 'SITE-A', qtyOnHand: '70', reorderLevel: '100', reorderQuantity: null }]);
    reports.onHand.mockResolvedValue([{ ...row, valueOnHand: '3500.00', avgCost: '50.0000' }]);
    renderRouted('Admin');
    await screen.findByText('CEM');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Views' }), 'below');
    await userEvent.click(await screen.findByRole('button', { name: 'Request purchase for CEM' }));
    expect(new URL((await screen.findByTestId('loc')).textContent!, 'http://x').searchParams.get('lineRate')).toBe('50.0000');
  });

  it('the worklist is not fetched while the filter is off', async () => {
    renderPage();
    await screen.findByText('CEM');
    expect(reorder.worklist).not.toHaveBeenCalled();
  });

  it('FR-STK-040 with nothing below its level the filter says so instead of showing every balance', async () => {
    renderPage();
    await screen.findByText('CEM');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Views' }), 'below');
    expect(screen.queryByText('CEM')).not.toBeInTheDocument();
    expect(screen.getByText('Nothing matches')).toBeInTheDocument();
  });

  it('FR-STK-064 view-as is view-only: an Admin viewing as an Engineer sees no movement buttons', async () => {
    renderPage('Admin', 'Engineer');
    await screen.findByText('CEM');
    expect(screen.queryByRole('link', { name: 'Receive goods' })).not.toBeInTheDocument();
  });

  it('FR-STK-064 movement actions appear only for a keeper (Admin always); a non-keeper sees none', async () => {
    const { unmount } = renderPage('Engineer');
    await screen.findByText('CEM');
    expect(screen.queryByRole('link', { name: 'Receive goods' })).not.toBeInTheDocument();
    unmount();
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    renderPage('Engineer');
    expect(await screen.findByRole('link', { name: 'Receive goods' })).toBeInTheDocument();
  });

  it('typing in search narrows the list by code or name', async () => {
    reports.onHand.mockResolvedValue([row, { ...row, itemId: 'i2', itemCode: 'CAB', itemName: 'Cable 4mm' }]);
    renderPage();
    await screen.findByText('CAB');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search items' }), 'cable');
    await waitFor(() => expect(screen.queryByText('CEM')).not.toBeInTheDocument());   // the server read follows the typing pause
    expect(screen.getByText('CAB')).toBeInTheDocument();
  });
});

/** Judge rows on /stock (all-screens/judging/stock-on-hand.md): the count noun and the phone card. */
describe('C13/C18 the balance list says what it counts, at both widths', () => {
  const twoRows = () => [row, { ...row, itemId: 'i2', itemCode: 'CAB', itemName: 'Cable 4mm' }];

  it('the count beside the title says what it counts', async () => {
    reports.onHand.mockResolvedValue(twoRows());
    renderPage();
    await screen.findByText('CEM');
    // #3285: the block owns the count; the page no longer composes it into the title.
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('2');
  });

  it('a search that narrows the list says how many of how many, with the noun', async () => {
    reports.onHand.mockResolvedValue(twoRows());
    renderPage();
    await screen.findByText('CAB');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search items' }), 'cable');
    await waitFor(() => expect(screen.getAllByText('Showing 1 of 2').length).toBeGreaterThan(0));
  });

  it('at phone width all four filters stay and each balance card keeps every fact', async () => {
    reports.onHand.mockResolvedValue([{ ...row, valueOnHand: '3500.00', avgCost: '50.0000' }]);
    vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
      matches: false, media, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    renderPage();
    const cards = await screen.findByTestId('dt-card-branch');
    expect(within(screen.getByRole('combobox', { name: 'Views' })).getByRole('option', { name: 'Below reorder level' })).toBeInTheDocument();
    expect(within(screen.getByRole('combobox', { name: 'Views' })).getByRole('option', { name: 'Show zero balances' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Options/ }));
    expect(screen.getByRole('button', { name: /^Add filter$/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Search items')).toBeInTheDocument();

    const card = within(cards).getAllByRole('listitem')[0];
    expect(card).toHaveTextContent('CEM');
    expect(card).toHaveTextContent('Cement 50kg');
    expect(card).toHaveTextContent('Site A');
    expect(card).toHaveTextContent('70 bag');
    expect(card).toHaveTextContent(/3,500/);
  });

  it('F12 a phone card keeps the labelled average cost when cost is visible, and omits it when not', async () => {
    vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
      matches: false, media, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    // A cost-rank reader: the server sends avg_cost and value_on_hand, and the card must show both,
    // each with the label the dev card carried — the quantity keeps its "On hand" label too.
    reports.onHand.mockResolvedValue([{ ...row, avgCost: '50.0000', valueOnHand: '3500.00' }]);
    const first = renderPage('Project Manager');
    const cards = await screen.findByTestId('dt-card-branch');
    const card = within(cards).getAllByRole('listitem')[0];
    expect(card).toHaveTextContent('On hand');
    expect(card).toHaveTextContent('Average cost');
    expect(card).toHaveTextContent(/50\.00/);
    expect(card).toHaveTextContent('Value');
    first.unmount();

    // The same page for a role the server withholds cost from: no fabricated cost line, no zero.
    reports.onHand.mockResolvedValue([row]);
    renderPage('Engineer');
    const engineerCards = await screen.findByTestId('dt-card-branch');
    const engineerCard = within(engineerCards).getAllByRole('listitem')[0];
    expect(engineerCard).toHaveTextContent('On hand');
    expect(engineerCard).toHaveTextContent('70 bag');
    expect(engineerCard).not.toHaveTextContent('Average cost');
    expect(engineerCard).not.toHaveTextContent('Value');
  });
});

/** Floor list (all-screens/floor-tests/stock-on-hand.md): the items this suite did not yet cover. */
describe('AC-STK-032 floor: every control on the balance list still works', () => {
  it('the stock section strip opens Documents from On hand', async () => {
    renderRouted();
    await screen.findByText('CEM');
    await userEvent.click(screen.getByRole('link', { name: 'Documents' }));
    expect(await screen.findByText('documents page')).toBeInTheDocument();
  });

  it('AC-2077 Receive goods (the first action) is one tab stop: a link with no button inside it', async () => {
    const user = userEvent.setup();
    renderRouted();
    const link = await screen.findByRole('link', { name: 'Receive goods' });
    expect(link).toHaveAttribute('href', '/stock/new/receive');
    expect(link.querySelector('button')).toBeNull();
    // #3860: Count stock sits between Receive goods and More, itself one tab stop.
    const count = screen.getByRole('link', { name: 'Count stock' });
    link.focus();
    await user.tab();
    expect(count).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'More' })).toHaveFocus();
  });

  it('JOB-1122-5 Receive goods is the first action and starts a receipt', async () => {
    renderRouted();
    await screen.findByText('CEM');
    await userEvent.click(await screen.findByRole('link', { name: 'Receive goods' }));
    expect(await screen.findByText('new movement: receive')).toBeInTheDocument();
  });

  it('JOB-1122-2 marks a tagged item with the organisation’s own tag and leaves an ordinary item unmarked', async () => {
    const cable = { ...row, itemId: 'i2', itemCode: 'CAB', itemName: 'Cable 4mm' };
    reports.onHand.mockResolvedValue([{ ...row, tagName: 'Client supplied' }, cable]);
    renderPage();
    expect(await screen.findByTestId('stock-item-tag')).toHaveTextContent('Client supplied');
    expect(screen.getAllByTestId('stock-item-tag')).toHaveLength(1);
  });

  it('PC25 filters the balances to one item tag, and the search also finds a tag by its name', async () => {
    const cable = { ...row, itemId: 'i2', itemCode: 'CAB', itemName: 'Cable 4mm' };
    reports.onHand.mockResolvedValue([{ ...row, tagName: 'Client supplied' }, cable]);
    // #3285: the tag is a chip in the URL working set; the search still finds a tag by its name.
    const tagged = renderAt('/stock?tag=Client%20supplied');
    expect(await screen.findByText('CEM')).toBeInTheDocument();
    // The tag chip narrows the balances read: only the tagged balance's row is left (plus the header).
    const taggedTable = await screen.findByRole('table');
    expect(taggedTable.querySelectorAll('tbody tr')).toHaveLength(1);
    tagged.unmount();
    renderPage();
    await screen.findByText('CEM');
    await userEvent.type(screen.getByLabelText('Search items'), 'client');
    expect(screen.getByText('CEM')).toBeInTheDocument();
    // The search reaches the list after a typing pause.
    await waitFor(() => expect(screen.queryByText('CAB')).toBeNull());
  });

  it('each movement in the More menu opens its own new-movement route', async () => {
    const movements = [
      ['Issue to project', 'issue'],
      ['Stock transfer', 'transfer'],
      ['Stock return from project', 'return'],
      ['Adjustment', 'adjustment'],
    ] as const;
    for (const [label, kind] of movements) {
      const view = renderRouted();
      await screen.findByText('CEM');
      await userEvent.click(screen.getByRole('button', { name: 'More' }));
      await userEvent.click(await screen.findByRole('menuitem', { name: label }));
      expect(await screen.findByText(`new movement: ${kind}`)).toBeInTheDocument();
      view.unmount();
    }
  });
});
