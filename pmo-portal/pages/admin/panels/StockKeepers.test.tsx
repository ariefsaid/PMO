import React from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
const h = vi.hoisted(() => ({ setKeeper: vi.fn(), refetch: vi.fn(), failLoad: false, warehouses: [{ id: 'w', code: 'W1', name: 'Warehouse' }] }));
vi.mock('@/src/hooks/useStock', () => ({
  useStockWarehouses: () => ({ data: h.warehouses, isError: h.failLoad, refetch: h.refetch }),
  useStockKeepers: () => ({ data: [], isError: false, refetch: h.refetch }),
  useStockKeeperCandidates: () => ({ data: [{ id: 'p', full_name: 'Person' }], isError: false, refetch: h.refetch }),
  useStockMasterMutations: () => ({ setKeeper: { mutateAsync: h.setKeeper } }),
}));
import StockKeepers from './StockKeepers';
afterEach(() => { vi.unstubAllGlobals(); h.warehouses = h.warehouses.slice(0, 1); });
beforeAll(() => i18next.addResourceBundle('en', 'stock', stockEn, true, true));
beforeEach(() => { vi.clearAllMocks(); h.failLoad = false; h.setKeeper.mockResolvedValue(undefined); });
const mount = () => render(<QueryClientProvider client={new QueryClient()}><SettingsSaveProvider><StockKeepers /><SettingsSaveAction /></SettingsSaveProvider></QueryClientProvider>);
it('stages keeper assignments, retains failures, retries and can discard', async () => {
  h.setKeeper.mockRejectedValueOnce(new Error('failed'));
  mount();
  const box = screen.getByRole('checkbox', { name: /Person/ });
  await userEvent.click(box); expect(h.setKeeper).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' })); expect(box).not.toBeChecked();
  await userEvent.click(box); await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Update failed')).toBeInTheDocument(); expect(box).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.setKeeper).toHaveBeenCalledTimes(2));
  expect(h.setKeeper).toHaveBeenLastCalledWith({ warehouseId: 'w', userId: 'p', assigned: true });
});
it('retries a failed list read', async () => {
  h.failLoad = true; mount(); await userEvent.click(screen.getByRole('button', { name: 'Retry' })); expect(h.refetch).toHaveBeenCalled();
});
// 35 warehouses with 511 people each made 18,000 tick boxes, and the page stood still for 20 seconds (#3785).
it('draws the people of a warehouse only when the warehouse comes near the screen', async () => {
  const observed: { el: Element; near: () => void }[] = [];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private readonly tell: (entries: { isIntersecting: boolean }[]) => void) {}
    observe(el: Element) { observed.push({ el, near: () => this.tell([{ isIntersecting: true }]) }); }
    disconnect() {}
  });
  h.warehouses = [...h.warehouses, { id: 'w2', code: 'W2', name: 'Second' }];
  mount();
  expect(await screen.findByText(/W2/)).toBeInTheDocument();
  expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  act(() => observed[0].near());
  expect(await screen.findAllByRole('checkbox')).toHaveLength(1);
  act(() => observed[1].near());
  await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2));
});
