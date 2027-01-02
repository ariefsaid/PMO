import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';
import { addBuilderFilter, removeBuilderFilter } from '../__tests__/projectFilterBuilder.helpers';
import { jobTap, resetJobTap } from '@/src/test/jobTap';

/**
 * R2 (ux/1110): the on-hand filters (warehouse, zero balances, search, below-reorder worklist)
 * live in the URL, so a filtered view survives the item-code drill to the ledger and Back,
 * or a refresh.
 */

const { master, reports, reorder } = vi.hoisted(() => ({
  master: { listWarehouses: vi.fn(), listKeepers: vi.fn() },
  reports: { onHand: vi.fn() },
  reorder: { worklist: vi.fn() },
}));
vi.mock('@/src/lib/repositories', async () => {
  const { onHandPageOver } = await import('./onHandPageDouble');
  return { repositories: { stock: { master, reports: { ...reports, onHandPage: onHandPageOver((f) => reports.onHand(f), () => reorder.worklist()) }, reorder } } };
});
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
let realRole: Role = 'Project Manager';
let effectiveRole: Role | null = null;
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole: effectiveRole ?? realRole }) }));

import StockOnHand from './StockOnHand';

const row = { itemId: 'i1', itemCode: 'CEM', itemName: 'Cement 50kg', unitCode: 'bag', wholeOnly: true, warehouseId: 'w1', warehouseCode: 'SITE-A', warehouseName: 'Site A', warehouseKind: 'site', qtyOnHand: '70' };

const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="location-probe" data-search={location.search} />;
};

const renderPage = (initialEntry = '/stock') => {
  realRole = 'Project Manager';
  effectiveRole = null;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <LocationProbe />
          <StockOnHand />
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
  reports.onHand.mockResolvedValue([row]);
  reorder.worklist.mockResolvedValue([]);
});

describe('R2 — on-hand filters live in the URL', () => {
  it('keeps the item visible without reporting previous balance figures for a new search', async () => {
    const user = userEvent.setup();
    renderPage('/stock');
    await screen.findByText('CEM');
    const summary = screen.getByTestId('list-page-summary');
    expect(summary).toHaveTextContent(/1/);
    let release!: (rows: (typeof row)[]) => void;
    reports.onHand.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const search = screen.getByLabelText('Search items');
    await user.type(search, 'pipe');
    await vi.waitFor(() => expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?q=pipe'));
    expect(screen.getByText('CEM')).toBeInTheDocument();
    expect(search).toHaveFocus();
    expect(screen.getByTestId('list-page-summary')).not.toHaveTextContent(/[0-9]/);
    expect(screen.getByTestId('list-page-summary')).toHaveTextContent('Items');
    expect(screen.getByRole('button', { name: 'Site stock lines' })).toBeEnabled();
    expect(screen.getByText('Updating results…')).toBeInTheDocument();
    expect(screen.queryByText(/^Showing /)).toBeNull();
    release([{ ...row, itemCode: 'PIPE', itemName: 'Pipe' }]);
    await screen.findByText('PIPE');
    expect(screen.getByText('1 stock balance')).toBeInTheDocument();
    expect(screen.queryByText('Updating results…')).toBeNull();
    expect(screen.getByTestId('list-page-summary')).toHaveTextContent(/1/);
    expect(search).toHaveFocus();
  });

  it('a refresh of ?warehouse=w1&zero=1 reopens that warehouse with zero balances shown', async () => {
    renderPage('/stock?warehouse=w1&zero=1');
    // The chip builder carries the warehouse and the zero view pill is the selected one.
    await screen.findByText('CEM');
    expect(document.querySelector('[data-slot="filter-chip"]')).not.toBeNull();
    expect(screen.getByRole('combobox', { name: 'Views' })).toHaveValue('zero');
    await vi.waitFor(() => expect(reports.onHand.mock.calls.at(-1)?.[0]).toMatchObject({ warehouseId: 'w1', includeZero: true }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?warehouse=w1&zero=1');
  });

  it('ticking the below-reorder worklist writes it into the URL and loads its rows', async () => {
    const user = userEvent.setup();
    renderPage('/stock');
    await screen.findByText('CEM');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Views' }), 'below');
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?belowReorder=1');
    expect(reorder.worklist).toHaveBeenCalled();
  });

  it('typing in the search box writes the query into the URL', async () => {
    const user = userEvent.setup();
    renderPage('/stock');
    await screen.findByText('CEM');
    await user.type(screen.getByLabelText('Search items'), 'cem');
    await vi.waitFor(() => expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?q=cem'));   // written after the typing pause
  });
});

describe('floor: the balance filters and the item drill still work', () => {
  it('a warehouse chip in the URL narrows the balances read (#3285: the chip is the control)', async () => {
    master.listWarehouses.mockResolvedValue([
      { id: 'w1', code: 'SITE-A', name: 'Site A', kind: 'site', archived_at: null },
      { id: 'w2', code: 'SITE-B', name: 'Site B', kind: 'site', archived_at: null },
    ]);
    renderPage('/stock?warehouse=w2');
    await screen.findByText('CEM');
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?warehouse=w2');
    await vi.waitFor(() => expect(reports.onHand.mock.calls.at(-1)?.[0]).toMatchObject({ warehouseId: 'w2' }));
    // The one chip builder carries the choice, with a Remove filter control on the chip.
    expect(screen.getByRole('button', { name: /^Add filter$/ })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="filter-chip"]')).not.toBeNull();
  });

  it('ticking Show zero balances writes zero=1 and the zero balance arrives', async () => {
    const zeroRow = { ...row, itemId: 'i2', itemCode: 'CAB', itemName: 'Cable 4mm', qtyOnHand: '0' };
    reports.onHand.mockImplementation((f?: { includeZero?: boolean }) => Promise.resolve(f?.includeZero ? [row, zeroRow] : [row]));
    const user = userEvent.setup();
    renderPage('/stock');
    await screen.findByText('CEM');
    expect(screen.queryByText('CAB')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Views' }), 'zero');
    expect(await screen.findByText('CAB')).toBeInTheDocument();
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?zero=1');
    await vi.waitFor(() => expect(reports.onHand.mock.calls.at(-1)?.[0]).toMatchObject({ includeZero: true }));
  });

  it('the item code opens the ledger for that item', async () => {
    renderPage('/stock');
    const link = await screen.findByRole('link', { name: 'Cement 50kg' });
    expect(link).toHaveAttribute('href', '/stock/ledger?item=i1');
  });

  it('the view picker writes the URL key for each named view (#3285)', async () => {
    const user = userEvent.setup();
    renderPage('/stock');
    await screen.findByText('CEM');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Views' }), 'below');
    expect(screen.getByRole('combobox', { name: 'Views' })).toHaveValue('below');
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?belowReorder=1');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Views' }), 'zero');
    expect(screen.getByRole('combobox', { name: 'Views' })).toHaveValue('zero');
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?zero=1');
  });
});

describe('E13 CF-SK-3 job events (partly)', () => {
  const both = ['started:CF-SK-3', 'done:CF-SK-3'];
  const plain = { ...row, itemId: 'i2', itemCode: 'PIPE', itemName: 'Pipe' };
  beforeEach(() => { resetJobTap(); reports.onHand.mockResolvedValue([{ ...row, tagName: 'Client supplied' }, plain]); });

  it('sends nothing at the opening, and start and done together at the first use of the tag filter', async () => {
    const user = userEvent.setup();
    renderPage('/stock');
    await screen.findByText('CEM');
    expect(jobTap()).toEqual([]);
    await addBuilderFilter(user, 'Tag', { value: 'Client supplied' });
    expect(jobTap()).toEqual(both);
  });

  it('sends them once for each page visit', async () => {
    const user = userEvent.setup();
    const first = renderPage('/stock');
    await screen.findByText('CEM');
    await addBuilderFilter(user, 'Tag', { value: 'Client supplied' });
    await removeBuilderFilter(user, 'Tag');
    await addBuilderFilter(user, 'Tag', { value: 'Client supplied' });
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?tag=Client+supplied');
    expect(jobTap()).toEqual(both);
    first.unmount();
    renderPage('/stock');
    await screen.findByText('CEM');
    await addBuilderFilter(user, 'Tag', { value: 'Client supplied' });
    expect(jobTap()).toEqual([...both, ...both]);
  });

  it('a tag already in the URL is not a use of the filter', async () => {
    renderPage('/stock?tag=Client%20supplied');
    await screen.findByText('CEM');
    expect(jobTap()).toEqual([]);
  });

  it('a warehouse change while a tag is already set is not the first use of the tag filter', async () => {
    const user = userEvent.setup();
    renderPage('/stock?tag=Client%20supplied');
    await screen.findByText('CEM');
    await addBuilderFilter(user, /Warehouse/, { value: /SITE-A/ });
    expect(jobTap()).toEqual([]);
  });

  it('opening client-supplied material from its name sends start and done together, once', async () => {
    const user = userEvent.setup();
    renderPage('/stock');
    await user.click(await screen.findByRole('link', { name: 'Cement 50kg' }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?item=i1');
    expect(jobTap()).toEqual(both);
    await addBuilderFilter(user, 'Tag', { value: 'Client supplied' });
    expect(jobTap()).toEqual(both);
  });

  it('opening client-supplied material from its row sends start and done together', async () => {
    const user = userEvent.setup();
    renderPage('/stock');
    await user.click(await screen.findByText('70', { exact: false, selector: 'tr:has([data-testid="stock-item-tag"]) span' }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?item=i1');
    expect(jobTap()).toEqual(both);
  });

  it('opening an ordinary item sends nothing', async () => {
    const user = userEvent.setup();
    renderPage('/stock');
    await user.click(await screen.findByRole('link', { name: 'Pipe' }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?item=i2');
    expect(jobTap()).toEqual([]);
  });
});
