import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { EquipmentAssetRow, EquipmentCostingRow } from '@/src/lib/db/equipment';
import { EquipmentCostingForm } from './EquipmentCostingForm';

const h = vi.hoisted(() => ({
  preview: { mutateAsync: vi.fn(), isPending: false },
  save: { mutateAsync: vi.fn(), isPending: false },
  catalogue: { current: {} as Record<string, unknown> },
  binding: { current: {} as Record<string, unknown> },
}));
vi.mock('@/src/hooks/useEquipment', () => ({ usePreviewCosting: () => h.preview, useSaveCosting: () => h.save }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({
  useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useAccountCatalogue', () => ({ useAccountCatalogue: () => h.catalogue.current }));
vi.mock('@/src/hooks/useErpnextBinding', () => ({ useErpnextBinding: () => h.binding.current }));

const account = (over: Record<string, unknown>) => ({
  accountName: 'x', accountNumber: null, parentAccount: null, rootType: 'Expense', isGroup: false, disabled: false, ...over,
});
const accounts = [
  account({ account: '5210 - Depreciation - AC', accountName: 'Depreciation', accountNumber: '5210', parentAccount: '5200 - Plant - AC' }),
  account({ account: 'Workshop repairs - AC', accountName: 'Workshop repairs', accountNumber: '5310' }),
  account({ account: '5900 - Closed - AC', accountNumber: '5900', disabled: true }),
  account({ account: '5200 - Plant - AC', accountName: 'Plant', accountNumber: '5200', isGroup: true }),
];
const asset = { id: 'a1', code: 'EX-200', name: 'Excavator 200', default_unit: 'hours', org_id: 'o1' } as unknown as EquipmentAssetRow;
const stored = (over: Record<string, unknown> = {}) => ({
  setting_key: 'k1', version: 4, basis: 'actual_cost', work_rate: null, standby_rate: null, rate_unit: 'hours', driver: 'units',
  match_account: '5210 - Depreciation - AC', match_account_group: null, match_cost_center: null, match_party_type: null, match_party: null,
  effective_from: '2026-01-01', effective_to: null, count_standby: false, is_current: true, voided: false, ...over,
}) as unknown as EquipmentCostingRow;

const mount = (current?: EquipmentCostingRow) => render(
  <ToastProvider>
    <EquipmentCostingForm asset={asset} current={current} projectName={(id) => id} money={(n) => `Rp ${n}`} onClose={vi.fn()} />
  </ToastProvider>,
);
const ledger = () => screen.getByRole('combobox', { name: 'Ledger account' });
const group = () => screen.getByRole('combobox', { name: 'Account group (instead of one account)' });
const saved = () => h.save.mutateAsync.mock.calls[0][0];

beforeEach(() => {
  h.save.mutateAsync.mockReset().mockResolvedValue({ setting_key: 'k', version: 1, changed: true });
  h.binding.current = { data: { status: 'active' }, isPending: false, isError: false, refetch: vi.fn() };
  h.catalogue.current = { data: { accounts, source: 'mirror' }, isPending: false, isSuccess: true, isError: false, isFetching: false, refetch: vi.fn() };
});

describe('#3574 EquipmentCostingForm account pickers', () => {
  it.each([['5310'], ['workshop']])('finds a ledger account by "%s" and saves the ledger name the list gives', async (typed) => {
    const user = userEvent.setup();
    mount();
    await user.click(ledger());
    await user.type(await screen.findByPlaceholderText('Search account name or number'), typed);
    const options = within(await screen.findByRole('listbox')).getAllByRole('option');
    expect(options).toHaveLength(1);
    await user.click(options[0]);
    await user.click(screen.getByRole('button', { name: 'Save costing' }));
    expect(saved()).toMatchObject({ basis: 'actual_cost', account: 'Workshop repairs - AC' });
    expect(saved()).not.toHaveProperty('account_group');
  });

  it('offers open ledger accounts in one picker and account groups in the other', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(ledger());
    let options = within(await screen.findByRole('listbox')).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([expect.stringContaining('5210 - Depreciation - AC'), expect.stringContaining('Workshop repairs - AC')]);
    await user.keyboard('{Escape}');
    await user.click(group());
    options = within(await screen.findByRole('listbox')).getAllByRole('option');
    expect(options).toHaveLength(1);
    await user.click(options[0]);
    await user.click(screen.getByRole('button', { name: 'Save costing' }));
    expect(saved()).toMatchObject({ account_group: '5200 - Plant - AC' });
    expect(saved()).not.toHaveProperty('account');
  });

  it('a stored account that left the list stays shown with a note and survives a save of another field', async () => {
    const user = userEvent.setup();
    mount(stored({ match_account: '4999 - Old plant - AC' }));
    expect(ledger()).toHaveTextContent('4999 - Old plant - AC');
    expect(ledger()).toHaveAccessibleDescription(/not in the current account list/i);
    expect(group()).not.toHaveAccessibleDescription(/not in the current account list/i);
    await user.selectOptions(screen.getByLabelText('Share by'), 'fuel');
    await user.click(screen.getByRole('button', { name: 'Save costing' }));
    expect(saved()).toMatchObject({ driver: 'fuel', account: '4999 - Old plant - AC' });
  });

  it('a stored account that is in the list carries no note', () => {
    mount(stored());
    expect(ledger()).toHaveTextContent('5210 - Depreciation - AC');
    expect(ledger()).not.toHaveAccessibleDescription(/not in the current account list/i);
  });

  it('a list that could not be read still shows and keeps the stored account, and can be read again', async () => {
    const refetch = vi.fn();
    h.catalogue.current = { data: undefined, isPending: false, isSuccess: false, isError: true, isFetching: false, refetch };
    const user = userEvent.setup();
    mount(stored());
    expect(ledger()).toHaveTextContent('5210 - Depreciation - AC');
    expect(ledger()).not.toHaveAccessibleDescription(/not in the current account list/i);
    await user.click(ledger());
    await user.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
    await user.keyboard('{Escape}');
    await user.selectOptions(screen.getByLabelText('Share by'), 'trips');
    await user.click(screen.getByRole('button', { name: 'Save costing' }));
    expect(saved()).toMatchObject({ driver: 'trips', account: '5210 - Depreciation - AC' });
  });

  it('without an active accounting connection the stored account is shown, the reason is given and the list is off', () => {
    h.binding.current = { data: null, isPending: false, isError: false, refetch: vi.fn() };
    h.catalogue.current = { data: undefined, isPending: true, isSuccess: false, isError: false, isFetching: false, refetch: vi.fn() };
    mount(stored());
    expect(ledger()).toHaveTextContent('5210 - Depreciation - AC');
    expect(ledger()).toBeDisabled();
    expect(ledger()).toHaveAccessibleDescription(/active ERPNext connection/);
  });

  it('a stored account can be cleared to choose a group instead', async () => {
    const user = userEvent.setup();
    mount(stored());
    await user.click(screen.getByRole('button', { name: 'Clear account' }));
    expect(screen.getByRole('button', { name: 'Save costing' })).toBeDisabled();
    await user.click(group());
    await user.click(await screen.findByRole('option', { name: /5200 - Plant - AC/ }));
    await user.click(screen.getByRole('button', { name: 'Save costing' }));
    expect(saved()).toMatchObject({ account_group: '5200 - Plant - AC' });
    expect(saved()).not.toHaveProperty('account');
  });
});
