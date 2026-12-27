import React from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
const h = vi.hoisted(() => ({ setKeeper: vi.fn(), refetch: vi.fn(), failLoad: false, people: [{ id: 'p', full_name: 'Person' }], warehouses: [{ id: 'w', code: 'W1', name: 'Warehouse' }] }));
vi.mock('@/src/hooks/useStock', () => ({
  useStockWarehouses: () => ({ data: h.warehouses, isError: h.failLoad, refetch: h.refetch }),
  useStockKeepers: () => ({ data: [], isError: false, refetch: h.refetch }),
  useStockKeeperCandidates: () => ({ data: h.people, isError: false, refetch: h.refetch }),
  useStockMasterMutations: () => ({ setKeeper: { mutateAsync: h.setKeeper } }),
}));
import StockKeepers from './StockKeepers';
afterEach(() => { vi.unstubAllGlobals(); h.warehouses = h.warehouses.slice(0, 1); h.people = h.people.slice(0, 1); });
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
const observeByHand = () => {
  const observed: (() => void)[] = [];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private readonly tell: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() { observed.push(() => this.tell([{ isIntersecting: true }])); }
    disconnect() {}
  });
  h.warehouses = [...h.warehouses, { id: 'w2', code: 'W2', name: 'Second' }];
  return observed;
};
// 35 warehouses with 511 people each made 18,000 tick boxes, and the page stood still for 20 seconds (#3785).
it('in a large organisation, draws the people of a warehouse only when it comes near the screen', async () => {
  const observed = observeByHand();
  h.people = Array.from({ length: 501 }, (_, i) => ({ id: `p${i}`, full_name: `Person ${i}` }));
  mount();
  expect(await screen.findByText(/W2/)).toBeInTheDocument();
  expect(document.querySelectorAll('[role="checkbox"]')).toHaveLength(0);
  act(() => observed[0]());
  await waitFor(() => expect(document.querySelectorAll('[role="checkbox"]')).toHaveLength(501));
});
it('otherwise draws every warehouse without a scroll', async () => {
  observeByHand();
  mount();
  await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2));
});
