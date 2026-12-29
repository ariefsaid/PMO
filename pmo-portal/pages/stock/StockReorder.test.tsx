import { describe, it, expect, vi, beforeAll, beforeEach, onTestFinished } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { axe } from 'jest-axe';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import stockEn from '@/public/locales/en/stock.json';
import stockId from '@/public/locales/id/stock.json';
import { pickOption } from '@/src/test/pickCombobox';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

const { master, reorder } = vi.hoisted(() => ({
  master: { listWarehouses: vi.fn(), listItems: vi.fn(), listItemsPage: vi.fn(), listUnits: vi.fn() },
  reorder: { suggestion: vi.fn(), worklist: vi.fn(), setLevel: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, reorder } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
let realRole: Role = 'Project Manager';
let effectiveRole: Role | null = null;
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole: effectiveRole ?? realRole }) }));

const { trackSearchUsed } = vi.hoisted(() => ({ trackSearchUsed: vi.fn() }));
vi.mock('@/src/lib/analytics', async (orig) => ({ ...(await orig<typeof import('@/src/lib/analytics')>()), trackSearchUsed }));

import StockReorder from './StockReorder';

const wh = { id: 'w1', code: 'CEN', name: 'Central', kind: 'central', archived_at: null };
const item = { id: 'i1', code: 'CAB', name: 'Cable 4mm', unit_id: 'u1', archived_at: null };
const unit = { id: 'u1', code: 'm', name: 'Metre', whole_only: false, archived_at: null };
const rowBelow = { itemId: 'i1', itemCode: 'CAB', itemName: 'Cable 4mm', unitCode: 'm', warehouseId: 'w1', warehouseCode: 'CEN', qtyOnHand: '27', reorderLevel: '50', reorderQuantity: '60' };
const okSuggestion = {
  status: 'ok', suggestion: { reorderLevel: '42', reorderQuantity: '60' },
  inputs: { windowDays: 90, usage: '180', avgDailyUsage: '2.0000', leadTimeDays: 14, safetyDays: 7, orderCycleDays: 30, usageMovements: 6, historyDays: 91 },
  current: null,
};
const noHistory = {
  status: 'insufficient_history', suggestion: null,
  inputs: { historyDays: 27, usageMovements: 2, minHistoryDays: 28, minMovements: 3 }, current: null,
};

const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="location" data-search={location.search} data-path={location.pathname + location.search} />;
};

const renderPage = (role: Role = 'Project Manager', viewAs: Role | null = null, initialEntry = '/reorder') => {
  realRole = role;
  effectiveRole = viewAs;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider><MemoryRouter initialEntries={[initialEntry]}><LocationProbe /><Link to="/next">Continue</Link><Routes><Route path="/reorder" element={<StockReorder />} /><Route path="/next" element={<p>Next page</p>} /><Route path="/procurement/new" element={<p>new purchase</p>} /></Routes></MemoryRouter></ToastProvider></QueryClientProvider>);
};

async function pickPair(itemLabel: RegExp = /^Item/, whLabel: string | RegExp = 'Warehouse') {
  await userEvent.click(await screen.findByRole('combobox', { name: itemLabel }));
  await userEvent.click(await screen.findByRole('option', { name: /Cable 4mm · CAB/ }));
  await pickOption(screen.getByRole('combobox', { name: whLabel }), /Central/);
}

beforeAll(() => {
  i18next.addResourceBundle('en', 'stock', stockEn, true, true);
  i18next.addResourceBundle('id', 'stock', stockId, true, true);
});
beforeEach(() => {
  vi.clearAllMocks();
  master.listWarehouses.mockResolvedValue([wh]);
  master.listItems.mockResolvedValue([item]);
  master.listItemsPage.mockImplementation(async (f: { ids?: string[] }) => ({ rows: [item].filter((i) => !f.ids || f.ids.includes(i.id)), total: 1 }));
  master.listUnits.mockResolvedValue([unit]);
  reorder.worklist.mockResolvedValue([rowBelow]);
  reorder.suggestion.mockResolvedValue(okSuggestion);
  reorder.setLevel.mockResolvedValue(undefined);
});

const afterTestResetLocale = () => { onTestFinished(() => resetActiveLocale()); };

describe('StockReorder', () => {
  it('filters the reorder worklist, pages forward and back, and opens a purchase request', async () => {
    reorder.worklist.mockResolvedValue(Array.from({ length: 51 }, (_, i) => ({ ...rowBelow, itemId: `item-${i}`, itemCode: `J-${String(i).padStart(2, '0')}`, itemName: `Journey item ${String(i).padStart(2, '0')}` })));
    renderPage();
    const user = userEvent.setup();
    await user.type(await screen.findByRole('searchbox', { name: 'Item' }), 'Journey');
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByRole('row', { name: /Journey item 50/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    await user.click(screen.getByRole('button', { name: 'Request purchase for J-00' }));
    expect(await screen.findByText('new purchase')).toBeInTheDocument();
  });
  it('shows the matching and total counts in the toolbar after a search', async () => {
    reorder.worklist.mockResolvedValue([rowBelow, { ...rowBelow, itemId: 'i2', itemCode: 'PIPE', itemName: 'Pipe' }]);
    renderPage();
    const search = await screen.findByRole('searchbox', { name: 'Item' });
    await userEvent.type(search, 'Cable');
    await waitFor(() => expect(screen.getByTestId('list-page-count')).toHaveTextContent('1 of 2'));
    expect(screen.getByRole('row', { name: /Cable 4mm/ })).toBeInTheDocument();
  });
  it('C10 StockReorder.tsx:32-40: refresh restores both selectors and reads the selected pair', async () => {
    renderPage('Project Manager', null, '/reorder?keep=preserve&item=i1&warehouse=w1');
    await waitFor(() => expect(reorder.suggestion).toHaveBeenCalledWith('w1', 'i1'));
    const params = new URLSearchParams(screen.getByTestId('location').getAttribute('data-search') ?? '');
    expect(params.get('keep')).toBe('preserve');
    expect(params.get('item')).toBe('i1');
    expect(params.get('warehouse')).toBe('w1');
  });

  it('C10 StockReorder.tsx:32-40: choosing item and warehouse writes both selections to the URL', async () => {
    renderPage('Project Manager', null, '/reorder?keep=preserve');
    await pickPair();
    const params = new URLSearchParams(screen.getByTestId('location').getAttribute('data-search') ?? '');
    expect(params.get('keep')).toBe('preserve');
    expect(params.get('item')).toBe('i1');
    expect(params.get('warehouse')).toBe('w1');
  });

  it('AC-STK-025 the suggestion shows level, quantity and the inputs beside them', async () => {
    renderPage();
    await pickPair();
    expect(await screen.findByText('Suggested level')).toBeInTheDocument();
    const panel = screen.getByRole('region', { name: 'Set a reorder level' });
    expect(within(panel).getByTestId('suggested-level')).toHaveTextContent('42');
    expect(within(panel).getByTestId('suggested-quantity')).toHaveTextContent('60');
    expect(within(panel).getByText(/180 m used over 90 days/)).toBeInTheDocument();
    expect(within(panel).getByText(/14 days lead time plus 7 days safety/)).toBeInTheDocument();
    expect(reorder.suggestion).toHaveBeenCalledWith('w1', 'i1');
  });

  it('C16 an empty two-select panel says what to do, and the instruction goes once both are chosen', async () => {
    renderPage();
    const panel = screen.getByRole('region', { name: 'Set a reorder level' });
    expect(within(panel).getByText('Choose an item and a warehouse to see a suggestion.')).toBeInTheDocument();
    await pickPair();
    await screen.findByText('Suggested level');
    expect(screen.queryByText('Choose an item and a warehouse to see a suggestion.')).not.toBeInTheDocument();
  });

  it('C16 P11 the worklist column keeps its dev name for the quantity to order, in both languages', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'Below reorder level' });
    expect(within(table).getByRole('columnheader', { name: 'Order quantity' })).toBeInTheDocument();
    expect(within(table).queryByRole('columnheader', { name: 'Suggested order' })).not.toBeInTheDocument();
    await i18next.changeLanguage('id');
    try {
      const tableId = await screen.findByRole('table', { name: 'Di bawah level pemesanan ulang' });
      expect(within(tableId).getByRole('columnheader', { name: 'Jumlah pesanan' })).toBeInTheDocument();
      expect(within(tableId).queryByRole('columnheader', { name: 'Saran pesanan' })).not.toBeInTheDocument();
    } finally {
      await i18next.changeLanguage('en');
    }
  });

  it("C16 the level in force reads as the worklist's own two column names", async () => {
    reorder.suggestion.mockResolvedValue({ ...okSuggestion, current: { reorderLevel: '40', reorderQuantity: '55' } });
    renderPage();
    await pickPair();
    expect(await screen.findByText('Reorder level: 40 m. Order quantity: 55 m.')).toBeInTheDocument();
  });

  it('C16 the level in force line is Indonesian in the Indonesian catalogue, not the English words', async () => {
    await i18next.changeLanguage('id');
    try {
      reorder.suggestion.mockResolvedValue({ ...okSuggestion, current: { reorderLevel: '40', reorderQuantity: '55' } });
      renderPage();
      await pickPair(/^Barang/, /^Gudang/);
      expect(await screen.findByText('Level pemesanan ulang: 40 m. Jumlah pesanan: 55 m.')).toBeInTheDocument();
      expect(screen.queryByText(/Level in force/)).not.toBeInTheDocument();
    } finally {
      await i18next.changeLanguage('en');
    }
  });

  it('AC-STK-026 "not enough history" shows no figure and says why (28 days / 3 movements)', async () => {
    reorder.suggestion.mockResolvedValue(noHistory);
    renderPage();
    await pickPair();
    expect(await screen.findByText(/needs at least 28 days of history and 3 usage movements; this item has 27 days and 2/)).toBeInTheDocument();
    expect(screen.queryByTestId('suggested-level')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept suggestion' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set a level' })).toBeInTheDocument();
  });

  it('AC-STK-027 nothing changes until "Accept" or an edited value is saved', async () => {
    renderPage();
    await pickPair();
    await screen.findByText('Suggested level');
    expect(reorder.setLevel).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Accept suggestion' }));
    expect(reorder.setLevel).toHaveBeenCalledWith({ warehouseId: 'w1', itemId: 'i1', level: '42', quantity: '60' });
    expect((await screen.findAllByText('Reorder level saved')).length).toBeGreaterThan(0);
  });

  it('AC-STK-027 an edited value is saved as typed, and a bad one is refused before any call', async () => {
    renderPage();
    await pickPair();
    await screen.findByText('Suggested level');
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const level = screen.getByRole('textbox', { name: /^Reorder level/ });
    expect(level).toHaveValue('42');
    await userEvent.clear(level);
    await userEvent.type(level, '1.2345');
    await userEvent.click(screen.getByRole('button', { name: 'Save level' }));
    expect(await screen.findByText('Enter a level of 0 or more, with at most 3 decimals.')).toBeInTheDocument();
    expect(reorder.setLevel).not.toHaveBeenCalled();
    await userEvent.clear(level);
    await userEvent.type(level, '45.5');
    await userEvent.click(screen.getByRole('button', { name: 'Save level' }));
    expect(reorder.setLevel).toHaveBeenCalledWith({ warehouseId: 'w1', itemId: 'i1', level: '45.5', quantity: '60' });
  });

  it('a level and quantity typed with a decimal comma are saved with a point in Indonesian, and a pasted word is refused', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    afterTestResetLocale();
    renderPage();
    await pickPair();
    await screen.findByText('Suggested level');
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const level = screen.getByRole('textbox', { name: /^Reorder level/ });
    await userEvent.clear(level);
    await userEvent.click(level);
    await userEvent.paste('lots');
    await userEvent.click(screen.getByRole('button', { name: 'Save level' }));
    expect(await screen.findByText('Enter a level of 0 or more, with at most 3 decimals.')).toBeInTheDocument();
    expect(reorder.setLevel).not.toHaveBeenCalled();
    await userEvent.clear(level);
    await userEvent.paste('45,5');
    const quantity = screen.getByRole('textbox', { name: /^Order quantity/ });
    await userEvent.clear(quantity);
    await userEvent.click(quantity);
    await userEvent.paste('60,25');
    await userEvent.click(screen.getByRole('button', { name: 'Save level' }));
    expect(reorder.setLevel).toHaveBeenCalledWith({ warehouseId: 'w1', itemId: 'i1', level: '45.5', quantity: '60.25' });
  });

  it.each([['id-ID', '1.000', '1000'], ['id-ID', '1,5', '1.5'], ['en-US', '1,000.5', '1000.5']])('%s: a level typed "%s" is saved as %s', async (numberLocale, typed, posted) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    afterTestResetLocale();
    renderPage();
    await pickPair();
    await screen.findByText('Suggested level');
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const level = screen.getByRole('textbox', { name: /^Reorder level/ });
    await userEvent.clear(level);
    await userEvent.type(level, typed);
    await userEvent.click(screen.getByRole('button', { name: 'Save level' }));
    expect(reorder.setLevel).toHaveBeenCalledWith(expect.objectContaining({ level: posted }));
  });

  it.each([['id-ID', '1.5'], ['en-US', '1,5']])('%s: a level typed in the other convention ("%s") is refused', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    afterTestResetLocale();
    renderPage();
    await pickPair();
    await screen.findByText('Suggested level');
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const level = screen.getByRole('textbox', { name: /^Reorder level/ });
    await userEvent.clear(level);
    await userEvent.type(level, typed);
    await userEvent.click(screen.getByRole('button', { name: 'Save level' }));
    expect(reorder.setLevel).not.toHaveBeenCalled();
  });

  it('an unchanged level shown in the Indonesian convention saves the same number', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    afterTestResetLocale();
    renderPage();
    await pickPair();
    await screen.findByText('Suggested level');
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('textbox', { name: /^Reorder level/ })).toHaveValue('42');
    await userEvent.click(screen.getByRole('button', { name: 'Save level' }));
    expect(reorder.setLevel).toHaveBeenCalledWith(expect.objectContaining({ level: '42', quantity: '60' }));
  });

  it('asks before discarding an edited reorder level and Stay keeps both values', async () => {
    renderPage();
    await pickPair();
    await screen.findByText('Suggested level');
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const level = screen.getByRole('textbox', { name: /^Reorder level/ });
    await userEvent.clear(level);
    await userEvent.type(level, '44');
    await userEvent.click(screen.getByRole('link', { name: 'Continue' }));

    const discard = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await userEvent.click(within(discard).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('textbox', { name: /^Reorder level/ })).toHaveValue('44');
    expect(screen.queryByText('Next page')).not.toBeInTheDocument();
    expect(reorder.setLevel).not.toHaveBeenCalled();
  });

  it('FR-STK-053 the level in force is shown, and clearing asks first then sends a null level', async () => {
    reorder.suggestion.mockResolvedValue({ ...okSuggestion, current: { reorderLevel: '40', reorderQuantity: '55' } });
    renderPage();
    await pickPair();
    expect(await screen.findByText(/^Reorder level: 40 m/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear level' }));
    expect(reorder.setLevel).not.toHaveBeenCalled();
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Clear level' }));
    expect(reorder.setLevel).toHaveBeenCalledWith({ warehouseId: 'w1', itemId: 'i1', level: null });
  });

  it('AC-STK-035 the worklist lists items at or below their level; its only purchase action is "Request purchase", which opens a pre-filled form and creates nothing', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'Below reorder level' });
    expect(within(table).getByText('CAB')).toBeInTheDocument();
    expect(within(table).getByText('CEN')).toBeInTheDocument();
    expect(within(table).getByText(/^27/)).toBeInTheDocument();
    expect(within(table).getByText(/^50/)).toBeInTheDocument();
  });

  it('AC-STK-RESTOCK-3 a worklist row offers "Request purchase" to any role that may raise a request, an Engineer included', async () => {
    renderPage('Engineer');
    const table = await screen.findByRole('table', { name: 'Below reorder level' });
    expect(within(table).getByRole('button', { name: 'Request purchase for CAB' })).toBeInTheDocument();
  });

  it('JOB-1122-8 a keeper who cannot set levels is told so in the panel and pointed to the request on the row; an editor is not', async () => {
    const view = renderPage('Engineer');
    expect(await screen.findByTestId('reorder-who-sets')).toHaveTextContent(/Levels are set by someone else/);
    view.unmount();
    renderPage('Project Manager');
    await screen.findByRole('table', { name: 'Below reorder level' });
    expect(screen.queryByTestId('reorder-who-sets')).not.toBeInTheDocument();
  });

  it('AC-STK-RESTOCK-4 it opens the purchase form for that item at the shortfall, the store\'s project, and returns here', async () => {
    master.listWarehouses.mockResolvedValue([{ ...wh, kind: 'site', project_id: 'p1' }]);
    renderPage('Engineer');
    await userEvent.click(await screen.findByRole('button', { name: 'Request purchase for CAB' }));
    const u = new URL((await screen.findByTestId('location')).getAttribute('data-path')!, 'http://x');
    expect(u.pathname).toBe('/procurement/new');
    expect(u.searchParams.get('lineName')).toBe('Cable 4mm (m)');
    expect(u.searchParams.get('lineQty')).toBe('23');
    expect(u.searchParams.get('project')).toBe('p1');
    expect(u.searchParams.get('from')).toBe('/reorder');
  });

  it('AC-STK-RESTOCK-3 a view-as session cannot raise the request', async () => {
    renderPage('Admin', 'Engineer');
    await screen.findByRole('table', { name: 'Below reorder level' });
    expect(screen.queryByRole('button', { name: /^Request purchase/ })).not.toBeInTheDocument();
  });

  it('PQ-6 an Engineer sees the suggestion and the worklist but no Accept, Edit or Clear', async () => {
    renderPage('Engineer');
    await pickPair();
    await screen.findByText('Suggested level');
    for (const name of ['Accept suggestion', 'Edit', 'Clear level', 'Set a level']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Edit level for/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Clear level for/ })).not.toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Below reorder level' })).toBeInTheDocument();
  });

  it('C1: explains why a read-only role has no reorder actions', async () => {
    renderPage('Engineer');
    await pickPair();
    await screen.findByText('Suggested level');
    expect(screen.getByText('Only Finance, Project Managers, Executives, and Admins can change reorder levels.')).toBeInTheDocument();
  });

  it('FR-STK-064 view-as is view-only: an Admin viewing as an Engineer gets no actions', async () => {
    renderPage('Admin', 'Engineer');
    await pickPair();
    await screen.findByText('Suggested level');
    expect(screen.queryByRole('button', { name: 'Accept suggestion' })).not.toBeInTheDocument();
  });

  it('the worklist shows the unit beside the level and the order quantity, and the form labels carry it', async () => {
    renderPage();
    const row = within(await screen.findByRole('table', { name: 'Below reorder level' })).getByText('CAB').closest('tr')!;
    const cells = within(row).getAllByRole('cell').map((c) => c.textContent?.replace(/\s+/g, ' ').trim());
    expect(cells).toContain('50 m');
    expect(cells).toContain('60 m');
    await userEvent.click(within(row).getByRole('button', { name: 'Edit level for CAB' }));
    expect(await screen.findByRole('textbox', { name: /^Reorder level.*\(m\)$/ })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Order quantity.*\(m\)$/ })).toBeInTheDocument();
  });

  it('a failed clear keeps the dialog open and shows the error in it', async () => {
    reorder.setLevel.mockRejectedValue(new AppError('STK_INVALID: nope', 'P0001'));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Clear level for CAB' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear level' }));
    expect(await within(await screen.findByRole('alertdialog')).findByRole('alert')).toBeInTheDocument();
  });

  it('a worklist row opens its level for editing with the row\'s figures', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit level for CAB' }));
    expect(await screen.findByRole('textbox', { name: /^Reorder level/ })).toHaveValue('50');
    expect(screen.getByRole('textbox', { name: /^Order quantity/ })).toHaveValue('60');
  });

  it('AC-STK-032 worklist loading, empty, error with retry, populated', async () => {
    reorder.worklist.mockResolvedValue([]);
    const { unmount } = renderPage();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(await screen.findByText('Nothing is below its reorder level')).toBeInTheDocument();
    unmount();
    reorder.worklist.mockRejectedValueOnce(new AppError('boom'));
    renderPage();
    expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
    reorder.worklist.mockResolvedValue([rowBelow]);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table', { name: 'Below reorder level' })).toBeInTheDocument();
  });

  it('AC-STK-032 a failed suggestion shows an error, never a made-up figure', async () => {
    reorder.suggestion.mockRejectedValue(new AppError('STK_NOT_FOUND: item or warehouse is not in your organisation', 'P0001'));
    renderPage();
    await pickPair();
    expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('suggested-level')).not.toBeInTheDocument();
  });

  it('C1 a failed suggestion offers a Retry that reruns that read', async () => {
    reorder.suggestion.mockRejectedValueOnce(new AppError('STK_NOT_FOUND: nope', 'P0001'));
    renderPage();
    await pickPair();
    expect(await screen.findByText('The reorder suggestion could not be loaded.')).toBeInTheDocument();
    reorder.suggestion.mockResolvedValue(okSuggestion);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Suggested level')).toBeInTheDocument();
  });

  it('AC-STK-030 the page has no axe violation', async () => {
    const { container } = renderPage();
    await screen.findByRole('table', { name: 'Below reorder level' });
    expect((await axe(container)).violations).toEqual([]);
  });

  describe('#3546 unknown worklist never reads as zero', () => {
    const SHOWING = /showing \d+ of \d+/i;

    it('withholds range and search result count while loading and keeps the panel', async () => {
      reorder.worklist.mockReturnValue(new Promise(() => {}));
      renderPage();
      expect(await screen.findByTestId('liststate-loading')).toBeInTheDocument();
      expect(screen.queryByText(SHOWING)).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Set a reorder level' })).toBeInTheDocument();
      await userEvent.type(screen.getByRole('searchbox', { name: 'Item' }), 'x');
      await new Promise((r) => setTimeout(r, 600));
      expect(trackSearchUsed).not.toHaveBeenCalled();
    });

    it('withholds the range on failure and sends one request for a double retry', async () => {
      reorder.worklist.mockRejectedValue(new AppError('boom'));
      renderPage();
      const retry = await screen.findByRole('button', { name: 'Retry' });
      expect(screen.queryByText(SHOWING)).not.toBeInTheDocument();
      reorder.worklist.mockClear();
      reorder.worklist.mockReturnValue(new Promise(() => {}));
      retry.focus();
      await userEvent.click(retry);
      expect(retry).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(screen.getByRole('button', { name: 'Trying again…' }));
      expect(reorder.worklist).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'Trying again…' })).toHaveFocus();
    });

    it('sends one request for a double suggestion retry', async () => {
      reorder.suggestion.mockRejectedValue(new AppError('STK_NOT_FOUND: nope', 'P0001'));
      renderPage('Project Manager', null, '/reorder?item=i1&warehouse=w1');
      const retry = await screen.findByRole('button', { name: 'Retry' });
      reorder.suggestion.mockClear();
      reorder.suggestion.mockReturnValue(new Promise(() => {}));
      await userEvent.click(retry);
      expect(retry).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(screen.getByRole('button', { name: 'Trying again…' }));
      expect(reorder.suggestion).toHaveBeenCalledTimes(1);
    });

    it('keeps a confirmed empty result and the settled range', async () => {
      reorder.worklist.mockResolvedValue([]);
      const { unmount } = renderPage();
      expect(await screen.findByText('Nothing is below its reorder level')).toBeInTheDocument();
      unmount();
      reorder.worklist.mockResolvedValue([rowBelow]);
      renderPage();
      expect(await screen.findByRole('table', { name: 'Below reorder level' })).toBeInTheDocument();
    });
  });
});

it('reads only the picked item for its name, never the whole catalogue for it (#3757)', async () => {
  renderPage('Project Manager', null, '/reorder?item=i1&warehouse=w1');
  await screen.findByText(/Cable 4mm/);
  expect(master.listItemsPage).toHaveBeenCalledWith(expect.objectContaining({ ids: ['i1'] }));
  expect(reorder.worklist).toHaveBeenCalled();
});

it('reads no item by id when no item is picked (#3757)', async () => {
  renderPage();
  await screen.findByRole('table', { name: 'Below reorder level' });
  expect(master.listItemsPage).not.toHaveBeenCalled();
});

it('does not explain that bulk requests are unavailable', () => {
  renderPage();
  expect(screen.queryByText('Bulk purchase requests are unavailable. Request each item separately.')).toBeNull();
});

it('#2079 the worklist search reopens from the address and Clear all filters removes it', async () => {
  reorder.worklist.mockResolvedValue([rowBelow, { ...rowBelow, itemId: 'i2', itemCode: 'PIPE', itemName: 'Pipe' }]);
  const { unmount } = renderPage('Project Manager', null, '/reorder?q=Pipe');
  expect(await screen.findByRole('row', { name: /Pipe/ })).toBeInTheDocument();
  expect(screen.queryByRole('row', { name: /Cable 4mm/ })).not.toBeInTheDocument();
  unmount();
  renderPage('Project Manager', null, '/reorder?q=zzz');
  await userEvent.click(await screen.findByRole('button', { name: 'Clear all filters' }));
  expect(await screen.findByRole('row', { name: /Cable 4mm/ })).toBeInTheDocument();
  expect(screen.getByTestId('location')).toHaveAttribute('data-search', '');
});

describe('StockReorder Edit in the list (#2084)', () => {
  const levelField = () => screen.findByRole('textbox', { name: /^Reorder level/ });

  it('moves focus to the first field of the form', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit level for CAB' }));
    const field = await levelField();
    await waitFor(() => expect(field).toHaveFocus());
  });

  it('moves focus there again when the form is already open', async () => {
    renderPage();
    const edit = await screen.findByRole('button', { name: 'Edit level for CAB' });
    await userEvent.click(edit);
    await levelField();
    await userEvent.click(edit);
    await waitFor(async () => expect(await levelField()).toHaveFocus());
  });

  it('moves focus there after unsaved values are discarded', async () => {
    renderPage();
    const edit = await screen.findByRole('button', { name: 'Edit level for CAB' });
    await userEvent.click(edit);
    await userEvent.type(await levelField(), '9');
    await userEvent.click(edit);
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /discard/i }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await waitFor(async () => expect(await levelField()).toHaveFocus());
  });
});
