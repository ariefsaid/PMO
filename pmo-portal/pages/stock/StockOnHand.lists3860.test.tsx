/** #3860: the count has its own button, the warehouse lists are clean, and goods in transit are not offered as free. */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import type { Role } from '@/src/auth/AuthContext';
import type { StockOnHandRow } from '@/src/lib/db/stockReports';
import { tableCell } from '@/src/test/tableCell';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { addBuilderFilter } from '@/pages/__tests__/projectFilterBuilder.helpers';
import stockEn from '@/public/locales/en/stock.json';
import stockId from '@/public/locales/id/stock.json';

const h = vi.hoisted(() => ({
  master: { listWarehouses: vi.fn(), listKeepers: vi.fn(), listMyDefaultKept: vi.fn() },
  onHand: vi.fn(), page: vi.fn(), identities: vi.fn(), worklist: vi.fn(),
}));
vi.mock('@/src/lib/repositories', async () => {
  const { onHandPageOver } = await import('./onHandPageDouble');
  return { repositories: {
    project: { identitiesByIds: h.identities },
    stock: { master: h.master, reorder: { worklist: h.worklist },
      reports: { onHand: h.onHand, onHandPage: (f: Parameters<ReturnType<typeof onHandPageOver>>[0]) => { h.page(f); const page = onHandPageOver(async () => ROWS)(f); return siteKnown ? page : page.then(({ site: _site, ...older }) => older); } } },
  } };
});
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/hooks/useStockReservations', async (orig) => ({
  ...(await orig<typeof import('@/src/hooks/useStockReservations')>()), useReservationsEnabled: () => true, useFreeReserved: () => ({ data: [] }),
}));
let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole: realRole }) }));

import StockOnHand from './StockOnHand';

const at = (warehouseId: string, warehouseCode: string, warehouseName: string, warehouseKind: StockOnHandRow['warehouseKind'], itemCode = 'CEM') => ({
  itemId: itemCode, itemCode, itemName: `Item ${itemCode}`, unitCode: 'bag', wholeOnly: true, warehouseId, warehouseCode, warehouseName, warehouseKind, qtyOnHand: '40',
});
const STORES = [at('w1', 'CEN-01', 'Central store', 'central'), at('w2', 'SA-01', 'Site A store', 'site'), at('w3', 'YD-02', 'Harbour yard', 'yard'),
  at('w4', 'ST-01', 'Staging', 'staging'), at('w5', 'VN-01', 'Coating shop', 'vendor'), at('t1', 'TRN-0012', 'In transit 0012', 'transit')];
let ROWS = STORES;
let siteKnown = true;

const renderPage = (path = '/stock', role: Role = 'Admin') => {
  realRole = role;
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><MemoryRouter initialEntries={[path]}><StockOnHand /></MemoryRouter></ToastProvider></QueryClientProvider>);
};
const tile = (label: string) => screen.getByText(label).closest('button') as HTMLElement;

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  ROWS = STORES;
  siteKnown = true;
  h.master.listWarehouses.mockResolvedValue([
    { id: 'w3', code: 'YD-02', name: 'Harbour yard', kind: 'yard', project_id: 'p1', archived_at: null }, { id: 'w2', code: 'SA-01', name: 'Site A store', kind: 'site', project_id: 'p1', archived_at: null },
    { id: 'w1', code: 'CEN-01', name: 'Central store', kind: 'central', project_id: null, archived_at: null }, { id: 't1', code: 'TRN-0012', name: 'In transit 0012', kind: 'transit', project_id: null, archived_at: null }]);
  h.master.listKeepers.mockResolvedValue([]);
  h.master.listMyDefaultKept.mockResolvedValue([]);
  h.identities.mockResolvedValue([{ id: 'p1', name: 'Riverside Tower', short_name: null }]);
  h.worklist.mockResolvedValue([]);
  h.onHand.mockImplementation(async () => ROWS);
});

describe('#3860 the count has its own entry', () => {
  it('Count stock is a visible link to the count form, and no longer in the More menu', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: 'Count stock' })).toHaveAttribute('href', '/stock/new/count');
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    const names = (await screen.findAllByRole('menuitem')).map((m) => m.textContent);
    expect(names).toEqual(expect.arrayContaining(['Issue to project', 'Stock transfer', 'Adjustment']));
    expect(names).not.toContain('Stock count');
  });
  it('a person who keeps nothing sees no Count stock, as before', async () => {
    renderPage('/stock', 'Engineer');
    await screen.findByRole('table');
    expect(screen.queryByRole('link', { name: 'Count stock' })).not.toBeInTheDocument();
  });
});

describe('#3860 the warehouse filters', () => {
  it('the second filter is Warehouse type and shows every transfer on its way', async () => {
    renderPage();
    await screen.findByRole('table');
    await addBuilderFilter(userEvent.setup(), 'Warehouse type', { value: 'In transit' });
    await waitFor(() => expect(within(screen.getByRole('table')).queryByText('Central store')).not.toBeInTheDocument());
    expect(within(screen.getByRole('table')).getByText('In transit 0012')).toBeInTheDocument();
  });
  it('the Warehouse list holds stores with their type, code and site, central first, and no transfer', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('table');
    expect(h.identities).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: /^add filter$/i }));
    await user.click(await screen.findByRole('option', { name: 'Warehouse' }));
    expect(await screen.findByRole('option', { name: /Site A store.*SA-01 · Riverside Tower/ })).toBeInTheDocument();
    const offered = () => screen.getAllByRole('option').filter((o) => o.tagName !== 'OPTION').map((o) => o.textContent);
    expect(offered()).toEqual([
      expect.stringMatching(/^Central store.*CEN-01/), expect.stringMatching(/^Site A store/), expect.stringMatching(/^Harbour yard/)]);
    await user.type(screen.getByPlaceholderText('Search by name, code or site'), 'riverside yd');
    await waitFor(() => expect(offered()).toEqual([expect.stringMatching(/^Harbour yard/)]));
  });
  it('a link to one transfer still names it in the filter chip', async () => {
    renderPage('/stock?warehouse=t1');
    await screen.findByRole('table');
    expect(await screen.findByText('In transit 0012 · TRN-0012')).toBeInTheDocument();
  });
});

describe('#3860 goods in transit are not free', () => {
  it('the Free cell says In transit and Reserve is not offered; a store row keeps both', async () => {
    renderPage('/stock', 'Project Manager');
    const table = await screen.findByRole('table');
    const transit = within(table).getByRole('row', { name: /In transit 0012/ });
    expect(within(transit).getByText('In transit', { exact: true })).toBeInTheDocument();
    expect(within(transit).queryByRole('button', { name: 'Reserve' })).not.toBeInTheDocument();
    const central = within(table).getByRole('row', { name: /Central store/ });
    expect(within(central).getByRole('button', { name: 'Reserve' })).toBeInTheDocument();
    expect(tableCell('Stock', 'CEM', 'Free')).toHaveTextContent(/^40 bag$/);
  });
  it('Site stock lines counts site, yard and staging only', async () => {
    renderPage();
    await screen.findByRole('table');
    expect(tile('Site stock lines')).toHaveTextContent('3');
    expect(h.onHand).not.toHaveBeenCalled();
  });
  it('Site stock lines counts the other pages too when transfers are open', async () => {
    ROWS = [...STORES, ...Array.from({ length: 30 }, (_, n) => at('w2', 'SA-01', 'Site A store', 'site', `ITM-${n}`))];
    renderPage();
    await screen.findByRole('table');
    await waitFor(() => expect(tile('Site stock lines')).toHaveTextContent('33'));
    expect(h.onHand).not.toHaveBeenCalled();   // #2995: the page read counts them; no second read of every balance
  });
  it('Site stock lines leaves out a received transfer that shows as a zero balance', async () => {
    h.master.listWarehouses.mockResolvedValue([{ id: 't1', code: 'TRN-0012', name: 'In transit 0012', kind: 'transit', project_id: null, archived_at: '2026-12-01' }]);
    ROWS = [...STORES, ...Array.from({ length: 30 }, (_, n) => at('w2', 'SA-01', 'Site A store', 'site', `ITM-${n}`))];
    renderPage('/stock?zero=1');
    await screen.findByRole('table');
    await waitFor(() => expect(tile('Site stock lines')).toHaveTextContent('33'));
  });
  it('says the Site stock lines are not known when the server does not send the count, never a wrong figure', async () => {
    ROWS = [...STORES, ...Array.from({ length: 30 }, (_, n) => at('w2', 'SA-01', 'Site A store', 'site', `ITM-${n}`))];
    siteKnown = false;
    renderPage();
    await screen.findByRole('table');
    expect(tile('Site stock lines')).toHaveTextContent('—');
  });
});

it('#3860 every new on-hand string exists in both languages', () => {
  for (const s of [stockEn, stockId]) {
    expect(s.onHand.countStock).toBeTruthy();
    expect(s.onHand.filters.warehouseType).toBeTruthy();
    expect(s.onHand.filters.warehouseSearch).toBeTruthy();
  }
});
