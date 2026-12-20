import React from 'react';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
const h = vi.hoisted(() => ({ set: vi.fn(), flag: vi.fn() }));
vi.mock('@/src/hooks/useDsrStockIssue', () => ({ useDsrStockSettings: () => ({ data: { enabled: false, items: 'all' } }), useConsumableFlags: () => ({ data: [{ id: 'i', code: 'P', name: 'Pipe', consumable: false }] }), useDsrStockMutations: () => ({ setSettings: { mutate: h.set, mutateAsync: h.set }, setConsumable: { mutate: h.flag, mutateAsync: h.flag } }) }));
import { DsrStockIssueSetting } from './DsrStockIssueSetting';
beforeAll(() => i18next.addResourceBundle('en', 'stock', stockEn, true, true));
beforeEach(() => { vi.clearAllMocks(); h.set.mockResolvedValue(undefined); });
it('holds daily report settings until save and supports reset', async () => {
  render(<QueryClientProvider client={new QueryClient()}><SettingsSaveProvider><DsrStockIssueSetting deferred /><SettingsSaveAction /></SettingsSaveProvider></QueryClientProvider>);
  const box = screen.getByRole('checkbox'); await userEvent.click(box); expect(h.set).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' })); expect(box).not.toBeChecked();
  await userEvent.click(box); await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.set).toHaveBeenCalledWith({ enabled: true, items: 'all' }));
});

it('keeps a staged item flag when the report setting is temporarily switched off', async () => {
  render(<QueryClientProvider client={new QueryClient()}><SettingsSaveProvider><DsrStockIssueSetting deferred /><SettingsSaveAction /></SettingsSaveProvider></QueryClientProvider>);
  const setting = screen.getByRole('checkbox'); await userEvent.click(setting);
  await userEvent.selectOptions(screen.getByRole('combobox'), 'consumables');
  await userEvent.click(screen.getByRole('checkbox', { name: 'P - Pipe' }));
  await userEvent.click(setting); await userEvent.click(setting);
  expect(screen.getByRole('checkbox', { name: 'P - Pipe' })).toBeChecked();
});
