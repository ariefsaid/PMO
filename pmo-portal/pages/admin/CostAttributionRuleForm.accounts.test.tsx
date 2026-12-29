import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CostAttributionRule } from '@/src/lib/repositories/costAttribution';
import CostAttributionRuleForm from './CostAttributionRuleForm';

const h = vi.hoisted(() => ({ save: vi.fn(), catalogue: { current: {} as Record<string, unknown> } }));
vi.mock('@/src/lib/repositories/costAttribution', () => ({ saveCostAttributionRule: h.save, previewCostAttribution: vi.fn() }));
vi.mock('@/src/hooks/useAccountCatalogue', () => ({ useAccountCatalogue: () => h.catalogue.current }));
vi.mock('@/src/hooks/useErpnextBinding', () => ({ useErpnextBinding: () => ({ data: { status: 'active' }, isPending: false, isError: false, refetch: vi.fn() }) }));

const account = (over: Record<string, unknown>) => ({
  accountName: 'x', accountNumber: null, parentAccount: null, rootType: 'Expense', isGroup: false, disabled: false, ...over,
});
const accounts = [
  account({ account: 'Salary - AC', accountName: 'Salary', accountNumber: '5110' }),
  account({ account: 'Rent - AC', accountName: 'Rent', accountNumber: '5120' }),
  account({ account: 'Closed - AC', accountNumber: '5900', disabled: true }),
  account({ account: 'Overhead - AC', accountName: 'Overhead', accountNumber: '5100', isGroup: true }),
];
const rule = (over: Partial<CostAttributionRule> = {}) => ({
  id: 'r1', rule_key: 'rk1', version: 2, is_current: true, name: 'Payroll', match_account: 'Salary - AC', match_account_group: null,
  match_cost_center: null, match_party_type: null, match_party: null, effective_from: '2025-01-01', effective_to: null, specificity: 1,
  targets: [{ project_id: 'p1', project_name: 'Alpha', percent: 100 }], created_by: 'u1', created_at: '2025-01-01T00:00:00Z', ...over,
}) as CostAttributionRule;
const mount = (r: CostAttributionRule) => render(
  <QueryClientProvider client={new QueryClient()}>
    <CostAttributionRuleForm rule={r} canManage projects={[{ value: 'p1', label: 'Alpha' }]} currency="IDR" onClose={vi.fn()} onChanged={vi.fn()} />
  </QueryClientProvider>,
);
const picker = (name: RegExp) => screen.getByRole('combobox', { name });
const save = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Save rule' }));
  await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
  return h.save.mock.calls[0][0];
};

beforeEach(() => {
  h.save.mockReset().mockResolvedValue(undefined);
  h.catalogue.current = { data: { accounts, source: 'mirror' }, isPending: false, isSuccess: true, isError: false, isFetching: false, refetch: vi.fn() };
});

describe('#3574 cost attribution rule account picker', () => {
  it('finds a ledger account by its number and saves the name the list gives', async () => {
    mount(rule());
    expect(picker(/^ERP account/)).toHaveTextContent('Salary - AC');
    expect(picker(/^ERP account/)).not.toHaveAccessibleDescription(/not in the current account list/i);
    await userEvent.click(picker(/^ERP account/));
    expect(within(await screen.findByRole('listbox')).getAllByRole('option')).toHaveLength(2);
    await userEvent.type(screen.getByPlaceholderText('Search account name or number'), '5120');
    await waitFor(() => expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1));
    await userEvent.click(screen.getByRole('option', { name: /Rent - AC/ }));
    expect(await save()).toMatchObject({ account: 'Rent - AC' });
  });

  it('offers the account groups when the rule matches by group', async () => {
    mount(rule({ match_account: null, match_account_group: 'Old group - AC' }));
    expect(picker(/^ERP account group/)).toHaveAccessibleDescription(/not in the current account list/i);
    await userEvent.click(picker(/^ERP account group/));
    const options = within(await screen.findByRole('listbox')).getAllByRole('option');
    expect(options).toHaveLength(1);
    await userEvent.click(options[0]);
    const saved = await save();
    expect(saved).toMatchObject({ account_group: 'Overhead - AC' });
    expect(saved).not.toHaveProperty('account');
  });

  it('a stored account that left the list stays shown with a note and survives a save of another field', async () => {
    mount(rule({ match_account: 'Old wages - AC' }));
    expect(picker(/^ERP account/)).toHaveTextContent('Old wages - AC');
    expect(picker(/^ERP account/)).toHaveAccessibleDescription(/not in the current account list/i);
    await userEvent.type(screen.getByLabelText(/Rule name/), ' 2');
    expect(await save()).toMatchObject({ name: 'Payroll 2', account: 'Old wages - AC' });
  });

  it('a stored account number has the note: a rule matches by the full name', () => {
    mount(rule({ match_account: '5110' }));
    expect(picker(/^ERP account/)).toHaveAccessibleDescription(/not in the current account list/i);
  });

  it('a list that cannot be read keeps the stored account and offers Retry', async () => {
    const refetch = vi.fn();
    h.catalogue.current = { data: undefined, isPending: false, isSuccess: false, isError: true, isFetching: false, refetch };
    mount(rule());
    expect(picker(/^ERP account/)).toHaveTextContent('Salary - AC');
    await userEvent.click(picker(/^ERP account/));
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
    await userEvent.keyboard('{Escape}');
    expect(await save()).toMatchObject({ account: 'Salary - AC' });
  });
});
