import React from 'react';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
const h = vi.hoisted(() => ({ setKeeper: vi.fn(), refetch: vi.fn(), failLoad: false }));
vi.mock('@/src/hooks/useStock', () => ({
  useStockWarehouses: () => ({ data: [{ id: 'w', code: 'W1', name: 'Warehouse' }], isError: h.failLoad, refetch: h.refetch }),
  useStockKeepers: () => ({ data: [], isError: false, refetch: h.refetch }),
  useStockKeeperCandidates: () => ({ data: [{ id: 'p', full_name: 'Person' }], isError: false, refetch: h.refetch }),
  useStockMasterMutations: () => ({ setKeeper: { mutateAsync: h.setKeeper } }),
}));
import StockKeepers from './StockKeepers';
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
