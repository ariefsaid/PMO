import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

/** AC-ARA-002: rates by area on one contract line (docs/specs/areas-and-area-rates.spec.md). */
const h = vi.hoisted(() => ({
  may: true, areas: [{ id: 'a1', code: 'N', name: 'North', description: 'Northern block', archived_at: null }, { id: 'a2', code: 'S', name: 'South', description: null, archived_at: null }] as unknown[],
  rates: [{ areaId: 'a1', rate: '8.5' }] as unknown[], set: vi.fn(),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.may }));
vi.mock('@/src/hooks/useWorkOrderLists', () => ({ useWorkOrderListEntries: () => ({ data: h.areas }) }));
vi.mock('@/src/lib/repositories/workOrderLists', () => ({ workOrderListRepository: { areaRates: async () => h.rates, setAreaRate: (...a: unknown[]) => h.set(...a) } }));

import BoqAreaRates from './BoqAreaRates';

const renderIt = (catalogueItemId: string | null = null, currency?: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><BoqAreaRates boqItemId="b1" catalogueItemId={catalogueItemId} currency={currency} /></ToastProvider></QueryClientProvider>);

beforeEach(() => { h.may = true; h.set = vi.fn().mockResolvedValue(undefined); h.rates = [{ areaId: 'a1', rate: '8.5' }]; });

describe('BoqAreaRates', () => {
  it.each([
    ['id-ID', '85.000', '85000'], ['id-ID', '85.000,5', '85000.5'], ['id-ID', '0,12345678', '0.12345678'],
    ['en-US', '85,000.50', '85000.5'], ['en-US', '85,000', '85000'], ['en-US', '0.12345678', '0.12345678'],
  ])('saves a rate typed in %s as "%s" as the exact string %s', async (numberLocale, typed, sent) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
    try {
      const user = userEvent.setup();
      renderIt();
      const south = await screen.findByRole('textbox', { name: 'Rate for South' });
      await user.type(south, typed);
      await user.click(within(south.closest('li') as HTMLElement).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(h.set).toHaveBeenCalledWith('b1', 'a2', sent));
    } finally { resetActiveLocale(); }
  });

  it.each([['id-ID', '85,000.50'], ['id-ID', '85.5'], ['en-US', '85.000,50'], ['en-US', '85,5']])('refuses a rate typed in %s as "%s"', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
    try {
      const user = userEvent.setup();
      renderIt();
      const south = await screen.findByRole('textbox', { name: 'Rate for South' });
      await user.type(south, typed);
      await user.click(within(south.closest('li') as HTMLElement).getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/Enter a rate above 0/)).toBeInTheDocument();
      expect(h.set).not.toHaveBeenCalled();
    } finally { resetActiveLocale(); }
  });

  it.each([['id-ID', '85000,5', '85000.5'], ['en-US', '85000.5', '85000.5'], ['id-ID', '1000000000,12345678', '1000000000.12345678']])(
    'opens a stored rate in %s as "%s" and saves it back as the same exact string', async (numberLocale, shown, stored) => {
      setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
      try {
        h.rates = [{ areaId: 'a1', rate: stored }];
        const user = userEvent.setup();
        renderIt();
        const north = await screen.findByRole('textbox', { name: 'Rate for North' });
        await waitFor(() => expect(north).toHaveValue(shown));
        await user.click(within(north.closest('li') as HTMLElement).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(h.set).toHaveBeenCalledWith('b1', 'a1', stored));
      } finally { resetActiveLocale(); }
    });

  it('preserves another area draft when a saved rate refreshes', async () => {
    const user = userEvent.setup();
    renderIt();
    const north = await screen.findByRole('textbox', { name: 'Rate for North' });
    await waitFor(() => expect(north).toHaveValue('8.5'));
    const south = screen.getByRole('textbox', { name: 'Rate for South' });
    await user.type(south, '12');
    await user.clear(north);
    await user.type(north, '10');
    h.set.mockImplementation(async () => { h.rates = [{ areaId: 'a1', rate: '10' }]; });
    await user.click(within(north.closest('li') as HTMLElement).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(north).not.toBeDisabled());
    expect(south).toHaveValue('12');
  });
  it('AC-ARA-002 shows each area with its rate and saves a new one through the seam', async () => {
    const user = userEvent.setup();
    renderIt();
    const north = await screen.findByRole('textbox', { name: 'Rate for North' });
    await waitFor(() => expect(north).toHaveValue('8.5'));
    expect(screen.getByText('Northern block')).toBeInTheDocument();
    const south = screen.getByRole('textbox', { name: 'Rate for South' });
    await user.type(south, '9.25');
    await user.click(within(south.closest('li') as HTMLElement).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.set).toHaveBeenCalledWith('b1', 'a2', '9.25'));
  });

  it('#3191 a saved area rate makes the work order scope lines read their rates again', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const scopeKey = ['work-order-lines', 'o1', 'wo', 'w1', 'rates', 'a1'];
    client.setQueryData(scopeKey, {});
    render(<QueryClientProvider client={client}><ToastProvider><BoqAreaRates boqItemId="b1" catalogueItemId={null} /></ToastProvider></QueryClientProvider>);
    const south = await screen.findByRole('textbox', { name: 'Rate for South' });
    await user.type(south, '9.25');
    await user.click(within(south.closest('li') as HTMLElement).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(client.getQueryState(scopeKey)?.isInvalidated).toBe(true));
  });

  it.each(['10', '100'])('AC-ARA-002 reopening and saving the integer rate %s preserves its value', async (rate) => {
    h.rates = [{ areaId: 'a1', rate }];
    const user = userEvent.setup();
    renderIt();
    const north = await screen.findByRole('textbox', { name: 'Rate for North' });
    await waitFor(() => expect(north).toHaveValue(rate));
    await user.click(within(north.closest('li') as HTMLElement).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.set).toHaveBeenCalledWith('b1', 'a1', rate));
  });

  it('shows the project currency beside each area rate and keeps the exact stored rate on save', async () => {
    h.rates = [{ areaId: 'a1', rate: '8.5' }];
    const user = userEvent.setup();
    renderIt(null, 'USD');
    const north = await screen.findByRole('textbox', { name: 'Rate for North' });
    await waitFor(() => expect(north).toHaveValue('8.5'));
    expect(north.parentElement).toHaveTextContent('USD');
    expect(north.parentElement).not.toHaveTextContent('IDR');
    const south = screen.getByRole('textbox', { name: 'Rate for South' });
    expect(south.parentElement).toHaveTextContent('USD');
    await user.type(south, '9.25');
    await user.click(within(south.closest('li') as HTMLElement).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.set).toHaveBeenCalledWith('b1', 'a2', '9.25'));
  });

  it('shows no guessed currency when the project currency is unavailable', async () => {
    renderIt();
    const north = await screen.findByRole('textbox', { name: 'Rate for North' });
    await waitFor(() => expect(north).toHaveValue('8.5'));
    expect(north.parentElement).not.toHaveTextContent(/USD|IDR/);
  });

  it('AC-ARA-002 accepts the full eight decimal places promised for an area rate', async () => {
    const user = userEvent.setup();
    renderIt();
    const south = await screen.findByRole('textbox', { name: 'Rate for South' });
    await user.type(south, '0.12345678');
    await user.click(within(south.closest('li') as HTMLElement).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.set).toHaveBeenCalledWith('b1', 'a2', '0.12345678'));
  });

  it.each(['10', '1000000000.12345678', '9007199254740993'])(
    'AC-ARA-002 shows and resaves the exact stored rate %s', async (rate) => {
      h.rates = [{ areaId: 'a1', rate }];
      const user = userEvent.setup();
      renderIt();
      const north = await screen.findByRole('textbox', { name: 'Rate for North' });
      await waitFor(() => expect(north).toHaveValue(rate));
      await user.click(within(north.closest('li') as HTMLElement).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(h.set).toHaveBeenCalledWith('b1', 'a1', rate));
    },
  );

  it('AC-ARA-002 an empty field removes the area\'s rate', async () => {
    const user = userEvent.setup();
    renderIt();
    const north = await screen.findByRole('textbox', { name: 'Rate for North' });
    await waitFor(() => expect(north).toHaveValue('8.5'));
    await user.clear(north);
    await user.click(within(north.closest('li') as HTMLElement).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.set).toHaveBeenCalledWith('b1', 'a1', null));
  });

  it('AC-ARA-002 a rate that is not above zero is stopped on the screen', async () => {
    const user = userEvent.setup();
    renderIt();
    const south = await screen.findByRole('textbox', { name: 'Rate for South' });
    await user.type(south, '0');
    await user.click(within(south.closest('li') as HTMLElement).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a rate above 0, or leave it empty to remove it.')).toBeInTheDocument();
    expect(h.set).not.toHaveBeenCalled();
  });

  it('AC-ARA-005 a catalogue-priced line, a role that may not edit, or an organisation with no areas shows nothing', () => {
    const a = renderIt('cat1');
    expect(screen.queryByTestId('boq-area-rates')).toBeNull();
    a.unmount();
    h.may = false;
    const b = renderIt();
    expect(screen.queryByTestId('boq-area-rates')).toBeNull();
    b.unmount();
    h.may = true; h.areas = [];
    renderIt();
    expect(screen.queryByTestId('boq-area-rates')).toBeNull();
  });
});
