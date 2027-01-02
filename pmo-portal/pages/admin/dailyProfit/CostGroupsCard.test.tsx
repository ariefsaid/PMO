import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { MemoryRouter } from 'react-router';
import en from '@/public/locales/en/dailyProfit.json';
import id from '@/public/locales/id/dailyProfit.json';
import refusalsEn from '@/public/locales/en/refusals.json';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
import type { CostGroupSetting } from '@/src/lib/dailyProfit/contract';
import CostGroupsCard from './CostGroupsCard';

const KEYS = ['people_monthly', 'machines_monthly', 'people_day_hour', 'machines_day_hour', 'subcontractors', 'fuel', 'materials', 'expenses'] as const;
const s = vi.hoisted(() => ({
  may: true, data: undefined as unknown, isError: false, refetch: vi.fn(), saveGroup: vi.fn(), saveSettings: vi.fn(),
  invalidate: vi.fn(), mutationOpts: undefined as unknown,
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => s.may }));
vi.mock('@/src/hooks/useDailyProfitSetup', () => ({
  useDailyProfitSetup: () => ({ data: s.data, isError: s.isError, refetch: s.refetch }),
  useDailyProfitSetupMutations: (opts?: unknown) => {
    s.mutationOpts = opts;
    return { saveGroup: { mutateAsync: s.saveGroup, isPending: false }, saveSettings: { mutateAsync: s.saveSettings, isPending: false } };
  },
  useInvalidateDailyProfit: () => s.invalidate,
}));
vi.mock('@/src/components/accounting/LedgerAccountPicker', () => ({
  LedgerAccountPicker: ({ label, onChange }: { label: string; onChange: (value: string) => void }) => <button type="button" onClick={() => onChange('5200 - Rent - DC')}>{label}</button>,
}));

const groups = (patch: Partial<Record<string, Partial<CostGroupSetting>>> = {}) => KEYS.map((key, i) => ({ key, name: null, mark: i < 2 ? 'fixed' : 'variable', ...patch[key] }));
const serve = (over: { groups?: unknown; erpConnected?: boolean; accounts?: string[]; canEditGroups?: boolean } = {}) => {
  s.data = {
    settings: { fuelMethod: 'stock', fuelItemIds: [], erpOnlyAccounts: over.accounts ?? [], canEdit: true, erpConnected: over.erpConnected ?? false },
    groups: over.groups ?? groups(), fuelPrices: [], canEditGroups: over.canEditGroups ?? true,
  };
};
const card = () => <MemoryRouter><SettingsSaveProvider administration><CostGroupsCard /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>;
const row = (key: string) => within(screen.getByTestId(`cost-group-${key}`));
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

beforeAll(() => { i18next.addResourceBundle('en', 'dailyProfit', en, true, true); i18next.addResourceBundle('id', 'dailyProfit', id, true, true); i18next.addResourceBundle('en', 'refusals', refusalsEn, true, true); });
beforeEach(() => { s.may = true; s.isError = false; s.mutationOpts = undefined; s.refetch.mockReset(); s.saveGroup.mockReset().mockResolvedValue(undefined); s.saveSettings.mockReset().mockResolvedValue(undefined); s.invalidate.mockReset().mockResolvedValue(undefined); serve(); });
afterEach(async () => { await i18next.changeLanguage('en'); });

describe('cost groups of daily profit (REQ-38)', () => {
  it('shows one row a group with its name, its mark and where the cost comes from', () => {
    render(card());
    expect(screen.getByText('The mark decides only the column of a cost. It changes no amount, no day and no profit.')).toBeTruthy();
    for (const key of KEYS) {
      expect(row(key).getByRole('textbox')).toHaveValue(en.groups[key]);
      expect(row(key).getByText(en.costGroups.source[key])).toBeTruthy();
    }
    expect(row('people_monthly').getByRole('combobox')).toHaveValue('fixed');
    expect(row('fuel').getByRole('combobox')).toHaveValue('variable');
  });
  it('marks a changed row and saves only what changed in it with the page', async () => {
    render(card());
    await userEvent.selectOptions(row('subcontractors').getByRole('combobox'), 'fixed');
    expect(row('subcontractors').getByText('Changed')).toBeTruthy();
    expect(row('fuel').queryByText('Changed')).toBeNull();
    expect(s.saveGroup).not.toHaveBeenCalled();
    await save();
    await waitFor(() => expect(s.saveGroup.mock.calls).toEqual([[{ key: 'subcontractors', mark: 'fixed' }]]));
  });
  it('saves a new name, and gives back the name of the app when the field is emptied', async () => {
    serve({ groups: groups({ fuel: { name: 'Diesel' } }) });
    render(card());
    const fuel = row('fuel').getByRole('textbox');
    expect(fuel).toHaveValue('Diesel');
    await userEvent.clear(fuel);
    expect(fuel).toHaveAttribute('placeholder', 'Fuel');
    const expenses = row('expenses').getByRole('textbox');
    await userEvent.clear(expenses); await userEvent.type(expenses, '  Camp costs ');
    await save();
    await waitFor(() => expect(s.saveGroup.mock.calls).toEqual([[{ key: 'fuel', name: null }], [{ key: 'expenses', name: 'Camp costs' }]]));
  });
  it('a value that is set back leaves nothing to save, and Reset drops the rest', async () => {
    render(card());
    const mark = row('fuel').getByRole('combobox');
    await userEvent.selectOptions(mark, 'fixed');
    await userEvent.selectOptions(mark, 'variable');
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    await userEvent.selectOptions(mark, 'fixed');
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(mark).toHaveValue('variable');
    expect(s.saveGroup).not.toHaveBeenCalled();
  });
  it('keeps the rows that did not save and says why', async () => {
    s.saveGroup.mockImplementation(async ({ key }: { key: string }) => { if (key === 'expenses') throw Object.assign(new Error('DP_ROLE: you have no right to change this'), { code: '42501' }); });
    serve({ erpConnected: true, accounts: ['5100 - Travel - DC'] });
    render(card());
    await userEvent.selectOptions(row('fuel').getByRole('combobox'), 'fixed');
    await userEvent.selectOptions(row('expenses').getByRole('combobox'), 'fixed');
    await userEvent.click(screen.getByRole('button', { name: 'Add a ledger account' }));
    await save();
    await waitFor(() => expect(within(document.getElementById('daily-profit-cost-groups')!).getByRole('alert').textContent).toBe(refusalsEn.DP_ROLE));
    expect(row('expenses').getByText('Changed')).toBeTruthy();
    expect(row('fuel').queryByText('Changed')).toBeNull();
    expect(screen.getByText('5200 - Rent - DC')).toBeTruthy();
    expect(s.saveSettings).not.toHaveBeenCalled();
    expect(s.invalidate).toHaveBeenCalledTimes(1);
  });
  it('defers invalidation, sends changed groups together and refreshes once', async () => {
    const release: Array<() => void> = [];
    s.saveGroup.mockImplementation(() => new Promise<void>((resolve) => { release.push(resolve); }));
    render(card());
    expect(s.mutationOpts).toEqual({ deferInvalidate: true });
    await userEvent.selectOptions(row('fuel').getByRole('combobox'), 'fixed');
    await userEvent.selectOptions(row('expenses').getByRole('combobox'), 'fixed');
    await save();
    await waitFor(() => expect(s.saveGroup).toHaveBeenCalledTimes(2));
    expect(s.invalidate).not.toHaveBeenCalled();
    release.forEach((resolve) => resolve());
    await waitFor(() => expect(s.invalidate).toHaveBeenCalledTimes(1));
  });
  it('holds a name to 60 characters', () => {
    render(card());
    expect(row('fuel').getByRole('textbox')).toHaveAttribute('maxlength', '60');
  });
  it('reads in Indonesian', async () => {
    await i18next.changeLanguage('id');
    render(card());
    expect(screen.getByRole('heading', { name: 'Kelompok biaya laba harian' })).toBeTruthy();
    expect(row('people_monthly').getByRole('option', { name: 'Tetap' })).toBeTruthy();
    expect(row('people_monthly').getByText('Tarif orang (biaya tenaga kerja)')).toBeTruthy();
  });
  it('is absent for a person who may not edit, by the app or by the server', () => {
    s.may = false;
    const { rerender } = render(card());
    expect(document.getElementById('daily-profit-cost-groups')).toBeNull();
    s.may = true; serve({ canEditGroups: false });
    rerender(card());
    expect(document.getElementById('daily-profit-cost-groups')).toBeNull();
  });
  it('offers another try when the settings cannot be read', async () => {
    s.data = undefined; s.isError = true;
    render(card());
    expect(screen.getByText('The cost groups could not be loaded.')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('ledger accounts that are not in daily profit (REQ-44)', () => {
  const label = en.costGroups.erpOnly.label;
  it('is absent while no accounting system is connected', () => {
    render(card());
    expect(screen.queryByText(label)).toBeNull();
  });
  it('warns against counting twice, and saves the list with the page', async () => {
    serve({ erpConnected: true, accounts: ['5100 - Travel - DC'] });
    render(card());
    expect(screen.getByText(/Do not list an account whose cost PMO already counts by day/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Add a ledger account' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add a ledger account' }));
    expect(screen.getAllByText('5200 - Rent - DC')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Remove 5100 - Travel - DC' }));
    expect(s.saveSettings).not.toHaveBeenCalled();
    await save();
    await waitFor(() => expect(s.saveSettings.mock.calls).toEqual([[{ erpOnlyAccounts: ['5200 - Rent - DC'], erpOnlyAccountsBefore: ['5100 - Travel - DC'] }]]));
    expect(s.saveGroup).not.toHaveBeenCalled();
  });
  it('focus goes to the add field when the button of a removed account is gone', async () => {
    serve({ erpConnected: true, accounts: ['5100 - Travel - DC'] });
    render(card());
    await userEvent.click(screen.getByRole('button', { name: 'Remove 5100 - Travel - DC' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a ledger account' })).toHaveFocus());
  });
  it('sends the list that the person started from, also when another person changed it meanwhile', async () => {
    serve({ erpConnected: true, accounts: ['5100 - Travel - DC'] });
    const { rerender } = render(card());
    await userEvent.click(screen.getByRole('button', { name: 'Add a ledger account' }));
    serve({ erpConnected: true, accounts: ['5100 - Travel - DC', '5300 - Camp - DC'] });
    rerender(card());
    await save();
    await waitFor(() => expect(s.saveSettings).toHaveBeenCalledWith({ erpOnlyAccounts: ['5100 - Travel - DC', '5200 - Rent - DC'], erpOnlyAccountsBefore: ['5100 - Travel - DC'] }));
  });
});
