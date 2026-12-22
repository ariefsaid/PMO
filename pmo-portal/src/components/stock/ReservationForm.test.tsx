import { describe, it, expect, vi, beforeAll, beforeEach, onTestFinished } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { pickOption } from '@/src/test/pickCombobox';

const h = vi.hoisted(() => ({ search: vi.fn(), reserve: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { project: { searchPickerOptions: h.search, getWithRefs: vi.fn() } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories/stockReservations', () => ({ stockReservationsRepository: { reserve: h.reserve } }));
vi.mock('@/src/hooks/useStockReservations', () => ({ useReservationRefresh: () => async () => undefined }));
vi.mock('@/src/hooks/useStockWorkOrderTransfer', () => ({
  // Two projects each with a similarly named SPK: same title, different id.
  useProjectWorkOrdersForStock: (p?: string) => ({ data: p === 'pa' ? [{ id: 'wa', wo_number: 'SPK-1', title: 'Slab', status: 'Issued' }]
    : p === 'pb' ? [{ id: 'wb', wo_number: 'SPK-1', title: 'Slab', status: 'Issued' }, { id: 'wc', wo_number: 'SPK-9', title: 'Closed job', status: 'Closed' }] : [] }),
}));

import { ReservationForm } from './ReservationForm';

const projects = [{ id: 'pa', name: 'Tower A', short_name: null, code: 'TA-1' }, { id: 'pb', name: 'Tower A', short_name: null, code: 'TB-2' }];
beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  h.search.mockResolvedValue({ rows: projects, hasMore: false });
  h.reserve.mockResolvedValue(undefined);
});
const renderForm = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider>
  <ReservationForm itemId="i1" itemLabel="CEM - Cement" warehouseId="w1" warehouseLabel="CEN - Central" onClose={vi.fn()} /></ToastProvider></QueryClientProvider>);

describe('ReservationForm project and SPK (#3556)', () => {
  it('searches Ongoing projects only, tells equal titles apart by code and reserves for the chosen SPK', async () => {
    renderForm();
    await userEvent.click(screen.getByRole('combobox', { name: /Project/ }));
    await waitFor(() => expect(h.search).toHaveBeenCalledWith({ query: '', offset: 0, statuses: ['Ongoing Project'] }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Tower ATA-1', 'Tower ATB-2']);
    await userEvent.click(screen.getByRole('option', { name: /TB-2/ }));
    await pickOption(screen.getByRole('combobox', { name: /Work order/ }), /SPK-1/);
    await userEvent.type(screen.getByRole('textbox', { name: /Quantity/ }), '2');
    await userEvent.click(screen.getByRole('button', { name: /Reserve/ }));
    await waitFor(() => expect(h.reserve).toHaveBeenCalledWith(expect.objectContaining({ workOrderId: 'wb', quantity: '2', itemId: 'i1', warehouseId: 'w1' }), expect.any(String)));
  });

  const fillReservation = async (typed: string) => {
    renderForm();
    await userEvent.click(screen.getByRole('combobox', { name: /Project/ }));
    await userEvent.click(await screen.findByRole('option', { name: /TB-2/ }));
    await pickOption(screen.getByRole('combobox', { name: /Work order/ }), /SPK-1/);
    await userEvent.type(screen.getByRole('textbox', { name: /Quantity/ }), typed);
    await userEvent.click(screen.getByRole('button', { name: /Reserve/ }));
  };
  it.each([['id-ID', '1.000', '1000'], ['id-ID', '1,5', '1.5'], ['en-US', '1,000.5', '1000.5']])('%s: a reserved quantity typed "%s" is sent as %s', async (numberLocale, typed, sent) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    await fillReservation(typed);
    await waitFor(() => expect(h.reserve).toHaveBeenCalledWith(expect.objectContaining({ quantity: sent }), expect.any(String)));
  });
  it.each([['id-ID', '1.5'], ['en-US', '1,5']])('%s: a reserved quantity typed in the other convention ("%s") is refused at the field', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    await fillReservation(typed);
    expect(await screen.findAllByRole('alert')).not.toHaveLength(0);
    expect(h.reserve).not.toHaveBeenCalled();
  });

  it('changing the project drops the earlier SPK so a similarly named one of the old project cannot be submitted, and keeps quantity and note', async () => {
    renderForm();
    await pickOption(screen.getByRole('combobox', { name: /Project/ }), /TA-1/);
    await pickOption(screen.getByRole('combobox', { name: /Work order/ }), /SPK-1/);
    await userEvent.type(screen.getByRole('textbox', { name: /Quantity/ }), '3');
    await userEvent.type(screen.getByRole('textbox', { name: /Note/ }), 'for the slab');
    await pickOption(screen.getByRole('combobox', { name: /Project/ }), /TB-2/);
    expect(screen.getByRole('combobox', { name: /Work order/ })).not.toHaveTextContent('SPK-1');
    expect(screen.getByRole('textbox', { name: /Quantity/ })).toHaveValue('3');
    expect(screen.getByRole('textbox', { name: /Note/ })).toHaveValue('for the slab');
    await userEvent.click(screen.getByRole('button', { name: /Reserve/ }));
    expect(h.reserve).not.toHaveBeenCalled();
    expect(await screen.findByText('Choose the work order the stock is for')).toBeInTheDocument();
  });

  it('offers only open SPKs of the chosen project, never a closed one', async () => {
    renderForm();
    await pickOption(screen.getByRole('combobox', { name: /Project/ }), /TB-2/);
    await userEvent.click(screen.getByRole('combobox', { name: /Work order/ }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['SPK-1 - Slab']);
  });
});
