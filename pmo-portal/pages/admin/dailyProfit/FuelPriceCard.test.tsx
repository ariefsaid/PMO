import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import en from '@/public/locales/en/dailyProfit.json';
import id from '@/public/locales/id/dailyProfit.json';
import refusalsEn from '@/public/locales/en/refusals.json';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import type { DailyProfitSetup } from '@/src/lib/dailyProfit/contract';
import FuelPriceCard from './FuelPriceCard';

const s = vi.hoisted(() => ({
  may: true, data: undefined as unknown, isError: false, refetch: vi.fn(), toast: vi.fn(),
  saveSettings: vi.fn(), saveFuelPrice: vi.fn(), archiveFuelPrice: vi.fn(),
  items: [{ id: 'i1', name: 'Diesel B35', code: 'FUEL-1' }, { id: 'i2', name: 'Petrol', code: 'FUEL-2' }],
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => s.may }));
vi.mock('@/src/components/blocks/Toast', async () => ({ ...(await vi.importActual<object>('@/src/components/blocks/Toast')), useToast: () => ({ toast: s.toast }) }));
vi.mock('@/src/hooks/useGoverningCurrency', async () => ({ ...(await vi.importActual<object>('@/src/hooks/useGoverningCurrency')), useGoverningCurrency: () => ({ status: 'ready', currency: 'IDR', source: 'org' }) }));
vi.mock('@/src/hooks/useStock', () => ({ useStockItemsByIds: (ids: string[]) => ({ data: s.items.filter((i) => ids.includes(i.id)), isPending: false, isError: false }), useStockItems: () => ({ data: s.items, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useDailyProfitSetup', () => ({
  useDailyProfitSetup: () => ({ data: s.data, isError: s.isError, refetch: s.refetch }),
  useDailyProfitSetupMutations: () => ({
    saveSettings: { mutateAsync: s.saveSettings, isPending: false }, saveFuelPrice: { mutateAsync: s.saveFuelPrice, isPending: false }, archiveFuelPrice: { mutateAsync: s.archiveFuelPrice, isPending: false },
  }),
}));

const PRICES: DailyProfitSetup['fuelPrices'] = [
  { id: 'p2', startsOn: '2026-10-01', pricePerLitre: 20000, currency: 'IDR', daysUsed: 0 },
  { id: 'p1', startsOn: '2026-07-01', pricePerLitre: 19200.1255, currency: 'IDR', daysUsed: 92 },
];
const serve = (settings: Partial<DailyProfitSetup['settings']> = {}, fuelPrices = PRICES) => {
  s.data = { settings: { fuelMethod: 'price', fuelItemIds: ['i1'], erpOnlyAccounts: [], canEdit: true, erpConnected: false, ...settings }, groups: [], fuelPrices, canEditGroups: false };
};
const price = (key: string) => within(screen.getByTestId(`fuel-price-${key}`));
const form = async () => { await userEvent.click(screen.getByRole('button', { name: 'New price' })); return within(await screen.findByRole('dialog')); };

beforeAll(() => { i18next.addResourceBundle('en', 'dailyProfit', en, true, true); i18next.addResourceBundle('id', 'dailyProfit', id, true, true); i18next.addResourceBundle('en', 'refusals', refusalsEn, true, true); });
beforeEach(() => {
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
  s.may = true; s.isError = false;
  for (const fn of [s.saveSettings, s.saveFuelPrice, s.archiveFuelPrice]) fn.mockReset().mockResolvedValue(undefined);
  s.toast.mockReset(); serve();
});
afterEach(async () => { await i18next.changeLanguage('en'); });

describe('fuel price (REQ-24)', () => {
  it('lists each price with the days it covers, newest first', () => {
    render(<FuelPriceCard />);
    expect(screen.getByRole('radio', { name: 'The price per litre you enter' })).toBeChecked();
    expect(price('p2').getByText('1 Oct 2026')).toBeTruthy();
    expect(price('p2').getByText('Now')).toBeTruthy();
    expect(price('p2').getByText('Used for 0 days')).toBeTruthy();
    expect(price('p1').getByText('until 30 Sep 2026')).toBeTruthy();
    expect(price('p1').getByText(/19,200\.1255/)).toBeTruthy();
    expect(price('p1').getByText('Used for 92 days')).toBeTruthy();
  });
  it('a price that starts later is not called the price of now', () => {
    serve({}, [{ id: 'p3', startsOn: '2099-01-01', pricePerLitre: 1, currency: 'IDR', daysUsed: 0 }, ...PRICES]);
    render(<FuelPriceCard />);
    expect(price('p3').getByText('Not started yet')).toBeTruthy();
    expect(price('p2').getByText('until 31 Dec 2098')).toBeTruthy();
    expect(screen.queryByText('Now')).toBeNull();
  });
  it('saves the method at once, and shows no price list under the stock method', async () => {
    const { rerender } = render(<FuelPriceCard />);
    await userEvent.click(screen.getByRole('radio', { name: 'Stock price, from fuel bought into stock' }));
    await waitFor(() => expect(s.saveSettings.mock.calls).toEqual([[{ fuelMethod: 'stock' }]]));
    serve({ fuelMethod: 'stock' });
    rerender(<FuelPriceCard />);
    expect(screen.queryByRole('button', { name: 'New price' })).toBeNull();
    expect(screen.getByText('Fuel items in stock')).toBeTruthy();
  });
  it('keeps the saved method on screen and says why when the change is refused', async () => {
    s.saveSettings.mockRejectedValue(Object.assign(new Error('DP_ROLE: you have no right to change this'), { code: '42501' }));
    render(<FuelPriceCard />);
    await userEvent.click(screen.getByRole('radio', { name: 'Stock price, from fuel bought into stock' }));
    expect((await screen.findByRole('alert')).textContent).toBe(refusalsEn.DP_ROLE);
    expect(screen.getByRole('radio', { name: 'The price per litre you enter' })).toBeChecked();
  });
  it('saves a new price at once with up to four decimals, in the currency of the organisation', async () => {
    render(<FuelPriceCard />);
    const dialog = await form();
    expect(dialog.getByRole('button', { name: 'Save price' })).toBeDisabled();
    expect(dialog.getByLabelText(/Currency/)).toHaveValue('IDR');
    fireEvent.change(dialog.getByLabelText(/Applies from/), { target: { value: '2026-11-01' } });
    await userEvent.type(dialog.getByLabelText(/Price per litre/), '20500.1255');
    await userEvent.click(dialog.getByRole('button', { name: 'Save price' }));
    await waitFor(() => expect(s.saveFuelPrice.mock.calls).toEqual([[{ startsOn: '2026-11-01', pricePerLitre: 20500.1255, currency: 'IDR' }]]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
  it.each(['0', '1.23456'])('refuses the price %s at the field', async (text) => {
    render(<FuelPriceCard />);
    const dialog = await form();
    fireEvent.change(dialog.getByLabelText(/Applies from/), { target: { value: '2026-11-01' } });
    await userEvent.type(dialog.getByLabelText(/Price per litre/), text);
    await userEvent.click(dialog.getByRole('button', { name: 'Save price' }));
    expect(dialog.getByText('Enter a price above 0 with at most 4 decimals.')).toBeTruthy();
    expect(s.saveFuelPrice).not.toHaveBeenCalled();
  });
  it('never overwrites an earlier price: a start date that has a price is refused and tells you to archive first', async () => {
    render(<FuelPriceCard />);
    expect(screen.queryByRole('button', { name: /edit/i })).toBeNull();
    const dialog = await form();
    fireEvent.change(dialog.getByLabelText(/Applies from/), { target: { value: '2026-10-01' } });
    await userEvent.type(dialog.getByLabelText(/Price per litre/), '21000');
    await userEvent.click(dialog.getByRole('button', { name: 'Save price' }));
    expect(dialog.getByText(/A price already applies from 1 Oct 2026.*archive that price first/i)).toBeTruthy();
    expect(s.saveFuelPrice).not.toHaveBeenCalled();
  });
  it('shows the archive-first refusal when the server reports an active price on that date', async () => {
    s.saveFuelPrice.mockRejectedValue(Object.assign(new Error('DP_FUEL_PRICE_EXISTS: a fuel price already starts on 2026-11-01'), { code: '23505', details: '{"date":"2026-11-01"}' }));
    render(<FuelPriceCard />);
    const dialog = await form();
    fireEvent.change(dialog.getByLabelText(/Applies from/), { target: { value: '2026-11-01' } });
    await userEvent.type(dialog.getByLabelText(/Price per litre/), '21000');
    await userEvent.click(dialog.getByRole('button', { name: 'Save price' }));
    expect(await dialog.findByText(/Archive the earlier price first, then add the new one\./)).toBeTruthy();
  });
  it('keeps the form and its values when the server refuses', async () => {
    s.saveFuelPrice.mockRejectedValue(Object.assign(new Error('DP_BAD_DATE: enter a date between 2000 and 2100'), { code: '22023' }));
    render(<FuelPriceCard />);
    const dialog = await form();
    fireEvent.change(dialog.getByLabelText(/Applies from/), { target: { value: '2026-11-01' } });
    await userEvent.type(dialog.getByLabelText(/Price per litre/), '21000');
    await userEvent.click(dialog.getByRole('button', { name: 'Save price' }));
    expect(await dialog.findByText(refusalsEn.DP_BAD_DATE)).toBeTruthy();
    expect(dialog.getByLabelText(/Price per litre/)).toHaveValue('21,000');
  });
  it('asks before it archives a price', async () => {
    render(<FuelPriceCard />);
    await userEvent.click(screen.getByRole('button', { name: 'Archive the price from 1 Jul 2026' }));
    expect(s.archiveFuelPrice).not.toHaveBeenCalled();
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(s.archiveFuelPrice.mock.calls).toEqual([['p1']]));
  });
  it('focus goes to the new price button when the archived price is gone', async () => {
    s.archiveFuelPrice.mockImplementation(async () => serve({}, PRICES.slice(1)));
    render(<FuelPriceCard />);
    await userEvent.click(price('p2').getByRole('button', { name: /Archive the price/ }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'New price' })).toHaveFocus());
  });
  it('says that fuel has no cost while the price method has no price', () => {
    serve({}, []);
    render(<FuelPriceCard />);
    expect(screen.getByText('No price yet. Fuel has no cost until you add one.')).toBeTruthy();
  });
});

describe('fuel items in stock (REQ-22, REQ-24)', () => {
  it.each(['stock', 'price'] as const)('saves the list at once under the %s method', async (fuelMethod) => {
    serve({ fuelMethod });
    render(<FuelPriceCard />);
    expect(screen.getByText('Diesel B35')).toBeTruthy();
    expect(screen.getByText(/never as materials, under both methods/)).toBeTruthy();
    await userEvent.click(screen.getByRole('combobox', { name: 'Add a fuel item' }));
    await userEvent.click(await screen.findByRole('option', { name: /Petrol/ }));
    await waitFor(() => expect(s.saveSettings).toHaveBeenLastCalledWith({ fuelItemIds: ['i1', 'i2'], fuelItemIdsBefore: ['i1'] }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Diesel B35' }));
    await waitFor(() => expect(s.saveSettings).toHaveBeenLastCalledWith({ fuelItemIds: [], fuelItemIdsBefore: ['i1'] }));
  });
  it('focus goes to the add field when the button of a removed item is gone', async () => {
    s.saveSettings.mockImplementation(async () => serve({ fuelItemIds: [] }));
    render(<FuelPriceCard />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove Diesel B35' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Add a fuel item' })).toHaveFocus());
  });
  it('offers no item that is on the list already', async () => {
    serve({ fuelItemIds: ['i2'] });
    render(<FuelPriceCard />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Add a fuel item' }));
    expect(await screen.findByRole('option', { name: /Diesel B35/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Petrol/ })).toBeNull();
  });
});

it('reads in Indonesian', async () => {
  await i18next.changeLanguage('id');
  render(<FuelPriceCard />);
  expect(screen.getByRole('heading', { name: 'Harga BBM' })).toBeTruthy();
  expect(screen.getByText('Barang BBM di stok')).toBeTruthy();
});
it('is absent for a person who may not edit, by the app or by the server', () => {
  s.may = false;
  const { rerender, container } = render(<FuelPriceCard />);
  expect(container.firstChild).toBeNull();
  s.may = true; serve({ canEdit: false });
  rerender(<FuelPriceCard />);
  expect(container.firstChild).toBeNull();
});
it('offers another try when the settings cannot be read', () => {
  s.data = undefined; s.isError = true;
  render(<FuelPriceCard />);
  expect(screen.getByText('The fuel settings could not be loaded.')).toBeTruthy();
  expect(screen.queryByRole('radio')).toBeNull();
});
