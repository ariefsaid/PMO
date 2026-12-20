import React from 'react';
import { beforeAll, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
const h = vi.hoisted(() => ({ mode: 'two_step', tag: vi.fn().mockResolvedValue(undefined), item: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/src/hooks/useStockTransfers', () => ({ useTransferSettings: () => ({ data: { mode: h.mode } }), useTransferRefresh: () => async () => {} }));
vi.mock('@/src/hooks/useStock', () => ({ useStockItems: () => ({ data: [{ id: 'i', code: 'P', name: 'Pipe', needs_quality_check: false }] }) }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: () => ({ data: [{ id: 't', name: 'Tag', zero_cost: true, paper_required: false }] }) }));
vi.mock('@/src/lib/repositories/stockTransfers', () => ({ stockTransfersRepository: { settings: { setTagProof: h.tag, setItemQuality: h.item } } }));
vi.mock('@/src/components/stock/ReservationSettings', () => ({ ReservationSettings: () => null }));
vi.mock('@/src/components/stock/DsrStockIssueSetting', () => ({ DsrStockIssueSetting: () => null }));
import { StockTransferSettings } from './StockTransferSettings';
beforeAll(() => i18next.addResourceBundle('en', 'stock', stockEn, true, true));
it('stages proof and quality rows until the shared save', async () => {
  render(<QueryClientProvider client={new QueryClient()}><SettingsSaveProvider><StockTransferSettings deferred /><SettingsSaveAction /></SettingsSaveProvider></QueryClientProvider>);
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Tag' }), 'paper');
  await userEvent.click(screen.getByRole('checkbox', { name: 'P - Pipe' }));
  expect(h.tag).not.toHaveBeenCalled(); expect(h.item).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.tag).toHaveBeenCalledWith('t', 'paper')); expect(h.item).toHaveBeenCalledWith('i', true);
});

it('keeps a failed quality change available for retry after switching to one step', async () => {
  h.item.mockClear().mockRejectedValueOnce(new Error('failed'));
  const client = new QueryClient();
  const view = () => <QueryClientProvider client={client}><SettingsSaveProvider><StockTransferSettings deferred /><SettingsSaveAction /></SettingsSaveProvider></QueryClientProvider>;
  const { rerender } = render(view());
  const quality = () => screen.getByRole('checkbox', { name: 'P - Pipe' });
  await userEvent.click(quality());
  try {
    h.mode = 'one_step';
    rerender(view());
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.item).toHaveBeenCalledWith('i', true);
    expect(quality()).toBeChecked();
    expect(await screen.findByText('Update failed')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.item).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'P - Pipe' })).toBeNull());
  } finally { h.mode = 'two_step'; }
});
