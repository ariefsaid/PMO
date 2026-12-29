/** #3845: the receiver picker says why a typed person cannot be chosen. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';

const h = vi.hoisted(() => ({ keepsSource: true, profileReads: [] as unknown[] }));
vi.mock('@/src/hooks/useStockTransfers', () => ({ useTransferSettings: () => ({ data: { mode: 'two_step' } }), useDestinationSupervisor: () => ({ data: null }), useTransferRefresh: () => async () => [], useReferenceDocuments: () => ({ data: [], isError: false, isPending: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useStock', () => ({
  useStockWarehouses: () => ({ data: [{ id: 'w1', code: 'CEN', name: 'Central', kind: 'central' }, { id: 'w2', code: 'SITE1', name: 'Site one', kind: 'site' }], isError: false }),
  useStockKeepers: () => ({ data: [{ user_id: 'p2', warehouse_id: 'w2' }] }),
  useMyStockLocations: () => ({ keeps: (id: string) => h.keepsSource && id === 'w1', keepsAny: h.keepsSource, isError: false, isPending: false, refetch: vi.fn() }),
  useStockItems: () => ({ data: [] }), useStockUnits: () => ({ data: [] }),
  useMySupervisedSites: () => ({ data: ['w1'] }), useKeptLocations: () => ({ data: ['w2'] }),
}));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: [
  { id: 'p2', full_name: 'Site Foreman', is_active: true }, { id: 'me', full_name: 'Me', is_active: true },
  { id: 'sup', full_name: 'Sari Supervisor', is_active: true, built_in_role: 'site_supervisor' },
  { id: 'gone', full_name: 'Gone Gus', is_active: true, status: 'disabled' },
] }) }));
vi.mock('@/src/lib/repositories/stockTransfers', () => ({ stockTransfersRepository: { send: vi.fn() } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', built_in_role: 'site_supervisor' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
import StockTransferSend from './StockTransferSend';

const words = {
  en: { from: /From warehouse/, to: /To warehouse/, receiver: /Receiver/ },
  id: { from: /Dari gudang/, to: /Ke gudang/, receiver: /Penerima/ },
};
const typeReceiver = async (text: string, locale: 'en' | 'id' = 'en') => {
  render(<BahasaProvider locale={locale}><QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter><StockTransferSend /></MemoryRouter></ToastProvider></QueryClientProvider></BahasaProvider>);
  await pickOption(screen.getByRole('combobox', { name: words[locale].from }), /Central/);
  await pickOption(screen.getByRole('combobox', { name: words[locale].to }), /Site one/);
  await userEvent.click(screen.getByRole('combobox', { name: words[locale].receiver }));
  await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), text);
};
beforeEach(() => { h.keepsSource = true; });

describe('the receiver picker says why a person is not offered (#3845)', () => {
  it.each([
    ['en', 'Sari Supervisor is not a keeper of the destination and has no field account, so cannot be chosen.'],
    ['id', 'Sari Supervisor bukan penjaga gudang tujuan dan tidak memakai akun lapangan, jadi tidak bisa dipilih.'],
  ] as const)('names the excluded person (%s)', async (locale, text) => {
    await typeReceiver('sari', locale);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it.each([
    ['en', 'zzz', 'No person matches “zzz”. The receiver must keep the destination or hold a field account.'],
    ['id', 'zzz', 'Tidak ada orang yang cocok dengan “zzz”. Penerima harus penjaga gudang tujuan atau pemegang akun lapangan.'],
    ['en', 'gone', 'No person matches “gone”. The receiver must keep the destination or hold a field account.'],
  ] as const)('says the receiver rule when nobody matches (%s, %s)', async (locale, typed, text) => {
    await typeReceiver(typed, locale);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it.each([
    ['en', 'As a site supervisor you send to a keeper of the destination.'],
    ['id', 'Sebagai pengawas lapangan Anda mengirim ke penjaga gudang tujuan.'],
  ] as const)('a site supervisor reads the keeper-only rule (%s)', async (locale, text) => {
    h.keepsSource = false;
    await typeReceiver('sari', locale);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('still offers a keeper of the destination', async () => {
    await typeReceiver('foreman');
    expect(await screen.findByRole('option', { name: /Site Foreman/ })).toBeInTheDocument();
  });
});
