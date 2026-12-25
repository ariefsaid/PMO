import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import i18next from 'i18next';
import { pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';
import stockId from '@/public/locales/id/stock.json';

const { master, documents, project } = vi.hoisted(() => ({
  master: { listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn() },
  documents: { create: vi.fn(), issuableWorkItems: vi.fn(), issueLines: vi.fn(), issueLinesPage: vi.fn() },
  project: { list: vi.fn(), searchPickerOptions: vi.fn(), getWithRefs: vi.fn(), identitiesByIds: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, documents }, project } }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({ CostAttributionFields: () => null }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-01' }) }));

import StockMovementForm from './StockMovementForm';
import { parseUnitCost } from '@/src/lib/stockFormat';

const wh = (id: string, code: string) => ({ id, code, name: `${code} store`, kind: 'site', project_id: null, archived_at: null });
const renderReceive = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider>
      <MemoryRouter initialEntries={['/stock/new/receive']}>
        <Routes>
          <Route path="/stock/new/:kind" element={<StockMovementForm />} />
          <Route path="/stock/documents" element={<p>stock documents</p>} />
          <Route path="/stock/documents/:documentId" element={<p>document page</p>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>
  </QueryClientProvider>,
);
beforeAll(() => {
  i18next.addResourceBundle('en', 'stock', stockEn, true, true);
  i18next.addResourceBundle('id', 'stock', stockId, true, true);
});
beforeEach(() => {
  vi.clearAllMocks();
  master.listUnits.mockResolvedValue([{ id: 'u1', code: 'bag', name: 'Bag', whole_only: true, archived_at: null }]);
  master.listItems.mockResolvedValue([{ id: 'i1', code: 'CEM', name: 'Cement 50kg', unit_id: 'u1', archived_at: null }]);
  master.listWarehouses.mockResolvedValue([wh('w1', 'SITE-A'), wh('w2', 'SITE-B')]);
  master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
  project.searchPickerOptions.mockResolvedValue({ rows: [], hasMore: false });
  project.identitiesByIds.mockResolvedValue([]);
  documents.issuableWorkItems.mockResolvedValue([]);
  documents.issueLines.mockResolvedValue([]);
  documents.issueLinesPage.mockResolvedValue({ rows: [], hasMore: false, nextCursor: null });
  documents.create.mockResolvedValue('doc-1');
});

async function fillReceipt(qty: string, cost: string) {
  await pickOption(await screen.findByLabelText(/^(Warehouse|Gudang)/), /SITE-A/);
  await userEvent.click(screen.getByRole('combobox', { name: /^(Item|Barang)/ }));
  await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
  await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
  await userEvent.type(screen.getByLabelText(/^(Quantity|Kuantitas)/), qty);
  await userEvent.type(screen.getByLabelText(/^(Unit cost|Biaya satuan)/), cost);
}


describe('form bar: the receive form as the approved picture draws it', () => {
  it('draws the form in one card with the bar at its foot', async () => {
    renderReceive();
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    const card = screen.getByTestId('stock-form-card');
    const bar = screen.getByTestId('form-bar');
    expect(card).toContainElement(bar);
    expect(card).toContainElement(screen.getByTestId('stock-lines-region'));
    expect(bar.className).toContain('sticky');
    expect(bar.className).not.toContain('fixed');
  });

  it('keeps the posting confirmation and the line count on the primary', async () => {
    renderReceive();
    await fillReceipt('4', '25');
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    expect(await screen.findByRole('button', { name: 'Post' })).toBeInTheDocument();
  });

  it('shows the line number once, on the item: quantity and unit cost keep it only for a screen reader', async () => {
    renderReceive();
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('button', { name: 'Add another line' }));
    const label = (field: HTMLElement) => document.querySelector(`label[for="${field.id}"]`)!;
    const qty = screen.getByLabelText(/^Quantity 2/);
    const cost = screen.getByLabelText(/^Unit cost 2/);
    expect(label(qty).querySelector('.sr-only')).toHaveTextContent('2');
    expect(label(cost).querySelector('.sr-only')).toHaveTextContent('2');
    expect(screen.getByLabelText(/^Item 2/)).toBeInTheDocument();
  });

  it('puts Remove line at the top right of its line card at every width', async () => {
    renderReceive();
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('button', { name: 'Add another line' }));
    const remove = screen.getAllByRole('button', { name: 'Remove line' })[0];
    expect(remove.className).toMatch(/(^|\s)absolute(\s|$)/);
    expect(remove.className).toContain('end-2');
    expect(remove.className).not.toContain('sm:absolute');
  });

  it('keeps quantity and unit cost side by side on a phone', async () => {
    renderReceive();
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    const grid = screen.getByLabelText(/^Quantity/).closest('[class*="grid"]')!;
    expect(grid.className).toMatch(/(^|\s)grid-cols-2(\s|$)/);
    expect(grid).toContainElement(screen.getByLabelText(/^Unit cost/));
  });

  it('says a failed save in a bold title, then the sentence, with Retry on its own line inside the box', async () => {
    documents.create.mockRejectedValueOnce(new Error('boom'));
    renderReceive();
    await fillReceipt('4', '25');
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    const alert = retry.closest('[role="alert"]') as HTMLElement;
    expect(within(alert).getByText('The receipt was not saved.').tagName).toBe('STRONG');
    expect(retry.parentElement).not.toBe(alert);
    expect(retry.parentElement!.className).toContain('mt-2');
  });

  it('names the item list while it loads and holds the bar disabled with its reason', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      master.listItems.mockReturnValue(new Promise(() => {}));
      renderReceive();
      await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
      await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
      expect(screen.getAllByText('Still loading the item list…').length).toBeGreaterThan(0);
      expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Items are still loading');
      expect(screen.getByRole('button', { name: 'Receive items' })).toBeDisabled();
      expect(screen.getByTestId('stock-lines-loading').className).not.toContain('border');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says a failed item list without a box: title, cause, Retry, and the bar reason', async () => {
    master.listItems.mockRejectedValue(new Error('down'));
    renderReceive();
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    const region = await screen.findByTestId('stock-lines-region');
    const alert = await within(region).findByRole('alert');
    expect(alert).toHaveTextContent('The item list could not be loaded.');
    expect(alert).toHaveTextContent('The connection or the server has a problem.');
    expect(alert.className).not.toMatch(/border|bg-destructive/);
    expect(within(alert).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Items have not loaded');
  });

  it('shows thousands separators in the unit cost once it is left, and the typed text again while editing', async () => {
    renderReceive();
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    const cost = screen.getByLabelText(/^Unit cost/);
    await userEvent.type(cost, '85000');
    expect(cost).toHaveValue('85000');
    await userEvent.tab();
    expect(cost).toHaveValue('85,000');
    await userEvent.click(cost);
    expect(cost).toHaveValue('85000');
  });

  it.each([
    ['id', 'id-ID', '85.000', '85.000', '85000'],
    ['id', 'id-ID', '85.000,50', '85.000,5', '85000.5'],
    ['id', 'id-ID', '85,5', '85,5', '85.5'],
    ['en', 'en-US', '85,000.50', '85,000.5', '85000.5'],
    ['en', 'en-US', '85,000', '85,000', '85000'],
  ])('in %s (%s) a unit cost typed as "%s" shows "%s" after leaving the field and posts %s: the shown number is the posted number', async (lng, numberLocale, typed, shown, posted) => {
    await i18next.changeLanguage(lng);
    setActiveLocale({ locale: lng, numberLocale, timezone: 'Asia/Jakarta' });
    try {
      renderReceive();
      await pickOption(await screen.findByLabelText(/^(Warehouse|Gudang)/), /SITE-A/);
      await userEvent.click(screen.getByRole('combobox', { name: /^(Item|Barang)/ }));
      await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
      await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
      await userEvent.type(screen.getByLabelText(/^(Quantity|Kuantitas)/), '4');
      const cost = screen.getByLabelText(/^(Unit cost|Biaya satuan)/);
      await userEvent.type(cost, typed);
      await userEvent.tab();
      expect(cost).toHaveValue(shown);
      await userEvent.click(screen.getByRole('button', { name: /^(Receive 1 item|Terima 1 barang)/ }));
      await userEvent.click(await screen.findByRole('button', { name: /^(Post|Posting)/ }));
      await vi.waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
      expect(documents.create.mock.calls[0][0].lines[0].unitCost).toBe(posted);
      // the shown text, read by the same parser, is the posted number
      expect(parseUnitCost(shown)).toBe(posted);
    } finally {
      await i18next.changeLanguage('en');
      resetActiveLocale();
    }
  });

  it.each([
    ['id', 'id-ID', '1250,1250', '1.250,125', '1250.125'],
    ['en', 'en-US', '1250.1250', '1,250.125', '1250.125'],
    ['id', 'id-ID', '0,0001', '0,0001', '0.0001'],
  ])('in %s a unit cost with four decimals typed as "%s" shows "%s" on leaving the field and posts %s', async (lng, numberLocale, typed, shown, posted) => {
    await i18next.changeLanguage(lng);
    setActiveLocale({ locale: lng, numberLocale, timezone: 'Asia/Jakarta' });
    try {
      renderReceive();
      await pickOption(await screen.findByLabelText(/^(Warehouse|Gudang)/), /SITE-A/);
      await userEvent.click(screen.getByRole('combobox', { name: /^(Item|Barang)/ }));
      await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
      await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
      await userEvent.type(screen.getByLabelText(/^(Quantity|Kuantitas)/), '4');
      const cost = screen.getByLabelText(/^(Unit cost|Biaya satuan)/);
      await userEvent.type(cost, typed);
      await userEvent.tab();
      expect(cost).toHaveValue(shown);
      await userEvent.click(screen.getByRole('button', { name: /^(Receive 1 item|Terima 1 barang)/ }));
      await userEvent.click(await screen.findByRole('button', { name: /^(Post|Posting)/ }));
      await vi.waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
      expect(documents.create.mock.calls[0][0].lines[0].unitCost).toBe(posted);
      expect(parseUnitCost(shown)).toBe(posted);
    } finally {
      await i18next.changeLanguage('en');
      resetActiveLocale();
    }
  });

  it.each([['en', 'en-US', 'abc'], ['id', 'id-ID', 'abc'], ['id', 'id-ID', '1,2,3']])(
    'in %s (%s) keeps the primary enabled for a unit cost typed as "%s", shows the message beside the field on the press and posts nothing', async (lng, numberLocale, typed) => {
      await i18next.changeLanguage(lng);
      setActiveLocale({ locale: lng, numberLocale, timezone: 'Asia/Jakarta' });
      try {
        renderReceive();
        await pickOption(await screen.findByLabelText(/^(Warehouse|Gudang)/), /SITE-A/);
        await userEvent.click(screen.getByRole('combobox', { name: /^(Item|Barang)/ }));
        await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
        await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
        await userEvent.type(screen.getByLabelText(/^(Quantity|Kuantitas)/), '4');
        const cost = screen.getByLabelText(/^(Unit cost|Biaya satuan)/);
        await userEvent.type(cost, typed);
        const primary = screen.getByRole('button', { name: /^(Receive 1 item|Terima 1 barang)/ });
        expect(primary).toBeEnabled();
        await userEvent.click(primary);
        expect(await screen.findByText(lng === 'id' ? stockId.form.errors.unitCost : stockEn.form.errors.unitCost)).toBeInTheDocument();
        expect(cost).toHaveAccessibleDescription(lng === 'id' ? stockId.form.errors.unitCost : stockEn.form.errors.unitCost);
        await vi.waitFor(() => expect(cost).toHaveFocus());
        expect(documents.create).not.toHaveBeenCalled();
      } finally {
        await i18next.changeLanguage('en');
        resetActiveLocale();
      }
    });
});
