/** #3845: the receive form says who keeps a store the person typed but does not keep. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';

const h = vi.hoisted(() => ({
  role: 'Engineer' as string, peopleReads: 0, people: { data: [] as unknown[] | undefined, isPending: false, isError: false },
  master: { listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn(), listMyDefaultKept: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master: h.master, documents: {} }, project: {} } }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: h.role } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-01' }) }));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => { h.peopleReads += 1; return h.people; } }));
import StockMovementForm from './StockMovementForm';

const wh = (id: string, name: string) => ({ id, code: id.toUpperCase(), name, kind: 'site', project_id: null, archived_at: null });
beforeEach(() => {
  h.role = 'Engineer'; h.peopleReads = 0;
  h.people = { data: [{ id: 'r', full_name: 'Rina Wulandari', email: null }, { id: 'a', full_name: 'Agus Hartono', email: null }], isPending: false, isError: false };
  h.master.listUnits.mockResolvedValue([]); h.master.listItems.mockResolvedValue([]); h.master.listMyDefaultKept.mockResolvedValue([]);
  h.master.listWarehouses.mockResolvedValue([wh('w1', 'My store'), wh('w2', 'North yard'), wh('w3', 'Old shed')]);
  h.master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me' }, { warehouse_id: 'w2', user_id: 'r' }, { warehouse_id: 'w2', user_id: 'a' }]);
});

const typeStore = async (text: string, locale: 'en' | 'id' = 'en', kind = 'receive') => {
  setActiveLocale({ locale, numberLocale: locale === 'en' ? 'en-US' : 'id-ID', timezone: 'UTC' });
  render(<BahasaProvider locale={locale}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider>
    <MemoryRouter initialEntries={[`/stock/new/${kind}`]}><Routes><Route path="/stock/new/:kind" element={<StockMovementForm />} /></Routes></MemoryRouter>
  </ToastProvider></QueryClientProvider></BahasaProvider>);
  await userEvent.click(await screen.findByLabelText(locale === 'en' ? /^(From )?[Ww]arehouse/ : /^(Dari )?[Gg]udang/));
  expect(h.peopleReads).toBe(0); // the people are read only when the line shows
  await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), text);
};

describe('receiving into a store somebody else keeps (#3845)', () => {
  it.each([
    ['en', 'North yard is kept by Rina Wulandari and Agus Hartono. Only its keeper receives goods here.'],
    ['id', 'North yard dikelola Rina Wulandari dan Agus Hartono. Hanya penjaga lokasi yang menerima barang di sini.'],
  ] as const)('names its keepers (%s)', async (locale, text) => {
    await typeStore('north', locale);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it.each([
    ['en', 'North yard is kept by another person. Only its keeper receives goods here.'],
    ['id', 'North yard dikelola penjaga lain. Hanya penjaga lokasi yang menerima barang di sini.'],
  ] as const)('says another person keeps it when the names cannot load (%s)', async (locale, text) => {
    h.people = { data: undefined, isPending: false, isError: true };
    await typeStore('north', locale);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it.each([['an unknown text', 'zzz'], ['a store with no keeper', 'old shed']])('keeps the standard line for %s', async (_label, text) => {
    await typeStore(text);
    expect(await screen.findByText(/No location matches/)).toBeInTheDocument();
    expect(h.peopleReads).toBe(0);
  });

  it('an Admin is offered every store, so no reason shows', async () => {
    h.role = 'Admin';
    await typeStore('north');
    expect(await screen.findByRole('option', { name: /North yard/ })).toBeInTheDocument();
  });
});
