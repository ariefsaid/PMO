import React from 'react';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { makeTestQueryClient } from '@/test/testQueryClient';
import stockEn from '@/public/locales/en/stock.json';
import { ToastProvider } from '@/src/components/blocks/Toast';
import StockTransferSend from './StockTransferSend';

const h = vi.hoisted(() => ({ settings: vi.fn(), send: vi.fn(), preview: false, list: vi.fn(async () => []) }));
vi.mock('@/src/lib/repositories/stockTransfers', () => ({
  stockTransfersRepository: { settings: { get: h.settings }, send: h.send },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  profile: { listOrgProfiles: h.list },
  stock: { master: {
    listWarehouses: h.list, listItems: h.list, listUnits: h.list, listKeepers: h.list,
    listMyDefaultKept: h.list, listMySupervisedSites: h.list, listKeptLocations: h.list,
  } },
} }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u', org_id: 'o', role: 'Engineer' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: h.preview ? 'Finance' : 'Engineer' }),
}));

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => { vi.clearAllMocks(); h.settings.mockReset(); h.preview = false; });
function mount() {
  const client = makeTestQueryClient();
  render(<QueryClientProvider client={client}><MemoryRouter><ToastProvider><StockTransferSend /></ToastProvider></MemoryRouter></QueryClientProvider>);
  return client;
}
it('waits for the transfer mode before deciding that sending is off, without fetching form lists', async () => {
  let finish!: (answer: { mode: string }) => void;
  h.settings.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  mount();
  expect(screen.queryByText('Two-step stock transfers are off')).not.toBeInTheDocument();
  expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
  expect(h.list).not.toHaveBeenCalled();
  await act(async () => finish({ mode: 'one_step' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Two-step stock transfers are off' })).toBeInTheDocument();
  expect(screen.queryByTestId('liststate-loading')).not.toBeInTheDocument();
  expect(h.list).not.toHaveBeenCalled();
});
it('retries only the failed settings read, then loads the form when sending is available', async () => {
  h.settings.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ mode: 'two_step' });
  mount();
  const retry = await screen.findByRole('button', { name: stockEn.actions.retry });
  expect(screen.queryByText('Two-step stock transfers are off')).not.toBeInTheDocument();
  expect(h.list).not.toHaveBeenCalled();
  await userEvent.click(retry);
  expect(await screen.findByRole('heading', { name: stockEn.transfers.sendTitle })).toBeInTheDocument();
  expect(h.settings).toHaveBeenCalledTimes(2);
  expect(h.list).toHaveBeenCalled();
  expect(h.send).not.toHaveBeenCalled();
});
it('does not start form reads while viewing as another role', async () => {
  h.preview = true;
  h.settings.mockResolvedValue({ mode: 'two_step' });
  mount();
  expect(await screen.findByRole('heading', { level: 1, name: stockEn.transfers.viewOnly })).toBeInTheDocument();
  expect(h.list).not.toHaveBeenCalled();
});
it('preserves a draft while refreshing settings and after a transient refresh failure', async () => {
  h.settings.mockResolvedValueOnce({ mode: 'two_step' }).mockRejectedValueOnce(new Error('offline'));
  const client = mount();
  const input = await screen.findByLabelText(stockEn.form.note);
  await userEvent.type(input, 'Fragile');
  await act(async () => { await client.invalidateQueries({ queryKey: ['stock-transfer-settings', 'o'] }); });
  expect(h.settings).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText(stockEn.form.note)).toHaveValue('Fragile');
  expect(h.send).not.toHaveBeenCalled();
});
it('keeps the draft but blocks sending, with a retry, when a settings refresh fails', async () => {
  h.settings.mockResolvedValueOnce({ mode: 'two_step' }).mockRejectedValueOnce(new Error('Failed to fetch'));
  const client = mount();
  await userEvent.type(await screen.findByLabelText(stockEn.form.note), 'Fragile');
  await act(async () => { await client.invalidateQueries({ queryKey: ['stock-transfer-settings', 'o'] }); });
  // The setting could not be read again, so the form keeps the draft and says so. Send waits for a revalidated setting.
  expect(await screen.findByText(stockEn.transfers.settingsStale.title)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: stockEn.transfers.send })).toBeDisabled();
  expect(screen.getByLabelText(stockEn.form.note)).toHaveValue('Fragile');
  // Enter in a field is the same action: the form's submit must not open the confirmation either.
  fireEvent.submit(screen.getByLabelText(stockEn.form.note).closest('form')!);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  h.settings.mockResolvedValue({ mode: 'two_step' });
  await userEvent.click(screen.getByRole('button', { name: stockEn.actions.retry }));
  await waitFor(() => expect(screen.queryByText(stockEn.transfers.settingsStale.title)).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: stockEn.transfers.send })).toBeEnabled();
  expect(screen.getByLabelText(stockEn.form.note)).toHaveValue('Fragile');
  expect(h.send).not.toHaveBeenCalled();
});
it('a permission refusal on refresh hides the form and starts no further list read', async () => {
  h.settings.mockResolvedValueOnce({ mode: 'two_step' }).mockRejectedValueOnce({ code: '42501', message: 'permission denied for table organizations' });
  const client = mount();
  await screen.findByLabelText(stockEn.form.note);
  const readsBefore = h.list.mock.calls.length;
  await act(async () => { await client.invalidateQueries({ queryKey: ['stock-transfer-settings', 'o'] }); });
  expect(await screen.findByRole('heading', { level: 1, name: "You don't have access to stock transfers" })).toBeInTheDocument();
  expect(screen.queryByLabelText(stockEn.form.note)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: stockEn.transfers.send })).not.toBeInTheDocument();
  expect(h.list.mock.calls.length).toBe(readsBefore);
});
it('a first settings read refused for permission is not reported as a connection problem', async () => {
  h.settings.mockRejectedValue({ code: '42501', message: 'permission denied for table organizations' });
  mount();
  expect(await screen.findByRole('heading', { level: 1, name: "You don't have access to stock transfers" })).toBeInTheDocument();
  expect(screen.queryByText(stockEn.states.errorTitle)).not.toBeInTheDocument();
  expect(h.list).not.toHaveBeenCalled();
});

it('hides the draft and actions when a settings refresh reports an expired session', async () => {
  h.settings.mockResolvedValueOnce({ mode: 'two_step' }).mockRejectedValueOnce({ status: 401 });
  const client = mount();
  await screen.findByLabelText(stockEn.form.note);
  await act(async () => { await client.invalidateQueries({ queryKey: ['stock-transfer-settings', 'o'] }); });
  expect(await screen.findByRole('button', { name: stockEn.actions.retry })).toBeInTheDocument();
  expect(screen.queryByLabelText(stockEn.form.note)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: stockEn.transfers.send })).not.toBeInTheDocument();
});
