import React from 'react';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
const h = vi.hoisted(() => ({ setMode: vi.fn(), setTiming: vi.fn(), setScope: vi.fn(), setPhotos: vi.fn(), data: { mode: 'one_step', proofTiming: 'before_posting', handoverScope: 'transfers', receiptPhotosRequired: true } }));
vi.mock('@/src/hooks/useStockTransfers', () => ({ useTransferSettings: () => ({ data: h.data, isError: false }), useStockTransfers: () => ({ data: [] }), useTransferRefresh: () => async () => {} }));
vi.mock('@/src/lib/repositories/stockTransfers', () => ({ stockTransfersRepository: { settings: { setMode: h.setMode, setTiming: h.setTiming, setScope: h.setScope, setReceiptPhotos: h.setPhotos } } }));
import { TransferModeSettings } from './TransferModeSettings';
beforeAll(() => i18next.addResourceBundle('en', 'stock', stockEn, true, true));
beforeEach(() => { vi.resetAllMocks(); h.setMode.mockResolvedValue(undefined); h.setTiming.mockResolvedValue(undefined); h.setScope.mockResolvedValue(undefined); h.setPhotos.mockResolvedValue(undefined); });
function mount() { return render(<QueryClientProvider client={new QueryClient()}><SettingsSaveProvider><TransferModeSettings deferred /><SettingsSaveAction /></SettingsSaveProvider></QueryClientProvider>); }
it('holds changes, discards them and retries a failed row without repeating successful writes', async () => {
  h.setMode.mockRejectedValueOnce(new Error('failed'));
  mount();
  const mode = screen.getByRole('combobox', { name: /How stock transfers are made/ });
  const timing = screen.getByRole('combobox', { name: /When proof is demanded/ });
  await userEvent.selectOptions(mode, 'two_step');
  expect(h.setMode).not.toHaveBeenCalled();
  expect(screen.getByText('Changed')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText('Changed')).not.toBeInTheDocument();
  expect(mode).toHaveValue('one_step');
  await userEvent.selectOptions(mode, 'two_step');
  await userEvent.selectOptions(timing, 'may_follow');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.setTiming).toHaveBeenCalledTimes(1));
  expect(mode).toHaveValue('two_step');
  expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.setMode).toHaveBeenCalledTimes(2));
  expect(h.setTiming).toHaveBeenCalledTimes(1);
});

it('guards leaving with a draft and allows staying or discarding', async () => {
  const { MemoryRouter, Link } = await import('react-router');
  render(<MemoryRouter initialEntries={['/administration/stock-transfers']}><QueryClientProvider client={new QueryClient()}><SettingsSaveProvider administration><TransferModeSettings deferred /><SettingsSaveAction /><Link to="/administration/users">Users</Link></SettingsSaveProvider></QueryClientProvider></MemoryRouter>);
  const mode = screen.getByRole('combobox', { name: /How stock transfers are made/ });
  await userEvent.selectOptions(mode, 'two_step');
  await userEvent.click(screen.getByRole('link', { name: 'Users' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Stay on this page' }));
  expect(mode).toHaveValue('two_step');
  await userEvent.click(screen.getByRole('link', { name: 'Users' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
  expect(mode).toHaveValue('one_step'); expect(h.setMode).not.toHaveBeenCalled();
});

it('locks draft controls during a save so later edits cannot be discarded', async () => {
  let finish!: () => void;
  h.setMode.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  mount();
  const mode = screen.getByRole('combobox', { name: /How stock transfers are made/ });
  await userEvent.selectOptions(mode, 'two_step');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(mode).toBeDisabled();
  finish();
  await waitFor(() => expect(mode).not.toBeDisabled());
});
