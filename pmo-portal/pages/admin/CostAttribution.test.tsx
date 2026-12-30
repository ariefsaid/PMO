import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import { act, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n, financeTestI18nReady } from '@/test/financeI18nTestInstance';
import type { CostAttributionRule } from '@/src/lib/repositories/costAttribution';

const h = vi.hoisted(() => ({
  canManage: true,
  list: vi.fn(),
  preview: vi.fn(),
  save: vi.fn(),
  end: vi.fn(),
  accounts: vi.fn(),
  projectOptions: undefined as { enabled?: boolean } | undefined,
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
vi.mock('@/src/hooks/useErpnextBinding', () => ({ useErpnextBinding: () => ({ data: { status: 'active' }, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useAccountCatalogue', () => ({ useAccountCatalogue: () => ({
  data: { source: 'mirror', accounts: [{ account: 'Salary - RIS', accountName: 'Salary', accountNumber: null, parentAccount: null, rootType: 'Expense', isGroup: false, disabled: false }] },
  isPending: false, isError: false, isFetching: false, refetch: vi.fn(),
}) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: (options?: { enabled?: boolean }) => (h.projectOptions = options, {
    isPending: false,
    isError: false,
    refetch: vi.fn(),
    data: [{ value: 'p1', label: 'Alpha Plant' }, { value: 'p2', label: 'Beta Yard' }],
  }),
}));
vi.mock('@/src/lib/repositories/costAttribution', () => ({
  listCostAttributionRules: h.list,
  previewCostAttribution: h.preview,
  saveCostAttributionRule: h.save,
  endCostAttributionRule: h.end,
  listRuleAccounts: h.accounts,
}));

import CostAttribution from './CostAttribution';

const payroll: CostAttributionRule = {
  id: 'r1v2', rule_key: 'rk1', version: 2, is_current: true, name: 'Engineer payroll',
  match_account: 'Salary - RIS', match_account_group: null, match_cost_center: 'Ops - RIS', match_party_type: null, match_party: null,
  effective_from: '2025-01-01', effective_to: null, specificity: 12,
  targets: [
    { project_id: 'p1', project_name: 'Alpha Plant', percent: 60 },
    { project_id: 'p2', project_name: 'Beta Yard', percent: 40 },
  ],
  created_by: 'u1', created_at: '2025-01-01T00:00:00Z',
};

function renderScreen() {
  return render(
    <FinanceI18nTestProvider><MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
        <ToastProvider><CostAttribution /></ToastProvider>
      </QueryClientProvider>
    </MemoryRouter></FinanceI18nTestProvider>,
  );
}

async function pickProject(label: string, name: string) {
  await userEvent.click(screen.getByRole('combobox', { name: new RegExp(label) }));
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(name) }));
}

async function fillNewRule() {
  await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.type(within(dialog).getByLabelText(/Rule name/), 'Overhead to Alpha');
  await userEvent.click(within(dialog).getByRole('combobox', { name: /^ERP account/ }));
  await userEvent.click(await screen.findByRole('option', { name: /Salary - RIS/ }));
  await userEvent.type(within(dialog).getByLabelText(/Applies from/), '2025-01-01');
  await pickProject('Project', 'Alpha Plant');
  return dialog;
}

beforeEach(async () => {
  await financeTestI18nReady;
  await financeTestI18n.changeLanguage('en');
  h.canManage = true;
  h.list.mockReset().mockResolvedValue([payroll]);
  h.preview.mockReset().mockResolvedValue([]);
  h.save.mockReset().mockResolvedValue(undefined);
  h.end.mockReset().mockResolvedValue(undefined);
  h.accounts.mockReset().mockResolvedValue([]);
});

describe('AC-CAT-014 Cost attribution screen', () => {
  it('renders the rules list and its Add rule action inside the list page template', async () => {
    renderScreen();
    await screen.findByText('Engineer payroll');
    const list = screen.getByRole('list', { name: 'Cost attribution' });
    const card = list.closest('[data-slot="card"]') as HTMLElement;
    expect(card).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Add rule' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Table view' }));
    expect(screen.getByRole('table', { name: 'Cost attribution' })).toBeInTheDocument();
  });

  it('reads the projects when the rule form opens, not with the page (#3757)', async () => {
    h.list.mockResolvedValue([payroll]);
    renderScreen();
    await screen.findByText('Engineer payroll');
    expect(h.projectOptions).toEqual({ enabled: false });
    await userEvent.click(screen.getByRole('button', { name: /Add rule/ }));
    expect(h.projectOptions).toEqual({ enabled: true });
  });
  it('lists each rule with its match, targets with percentages, dates and version', async () => {
    renderScreen();
    const row = (await screen.findByText('Engineer payroll')).closest('li') as HTMLElement;
    expect(within(row).getByText(/Salary - RIS/)).toBeInTheDocument();
    expect(within(row).getByText(/Ops - RIS/)).toBeInTheDocument();
    expect(within(row).getByText(/Alpha Plant 60%/)).toBeInTheDocument();
    expect(within(row).getByText(/Beta Yard 40%/)).toBeInTheDocument();
    expect(within(row).getByText(/2025/)).toBeInTheDocument();
    expect(within(row).getByText('v2')).toBeInTheDocument();
  });

  it('shows an empty state with an add action, and a retry on a failed load', async () => {
    h.list.mockResolvedValueOnce([]);
    renderScreen();
    expect(await screen.findByText(/No cost attribution rules yet/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add rule' }).length).toBeGreaterThan(0);
  });

  it('shows a retryable error when the rules cannot be read', async () => {
    h.list.mockRejectedValueOnce(new Error('boom'));
    renderScreen();
    expect(await screen.findByText(/Cost attribution rules could not be loaded/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Engineer payroll')).toBeInTheDocument();
  });

  it('is read-only for a role that cannot manage rules (a Project Manager reads, never edits)', async () => {
    h.canManage = false;
    renderScreen();
    expect(await screen.findByText('Engineer payroll')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add rule' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
    expect(screen.queryByRole('button', { name: /^End / })).toBeNull();
  });

  it('#2092 AC1: the rule form drops spellcheck on the cost centre and party codes, not on the party type; the account is chosen, not typed (#3574)', async () => {
    renderScreen();
    await screen.findByText('Engineer payroll');
    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('combobox', { name: /^ERP account/ })).toBeInTheDocument();
    for (const label of [/Cost centre/, /^Party$/]) {
      expect(within(dialog).getByLabelText(label)).toHaveAttribute('spellcheck', 'false');
    }
    expect(within(dialog).getByLabelText(/Party type/)).not.toHaveAttribute('spellcheck', 'false');
  });

  it('adds a rule: preview shows amount per project per month and flags an unmapped category, then save sends the rule JSON', async () => {
    h.preview.mockResolvedValue([
      { project_id: 'p1', month: '2025-02-01', category: 'Labor', amount: 1500000, line_count: 3 },
      { project_id: 'p1', month: '2025-03-01', category: null, amount: 700000, line_count: 1 },
    ]);
    renderScreen();
    await screen.findByText('Engineer payroll');
    const dialog = await fillNewRule();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Preview effect' }));
    const table = await within(dialog).findByRole('table', { name: /Preview/ });
    expect(within(table).getByRole('columnheader', { name: 'Amount' })).toBeVisible();
    expect(h.preview).toHaveBeenCalledWith(expect.objectContaining({
      rule_key: null, name: 'Overhead to Alpha', account: 'Salary - RIS', effective_from: '2025-01-01',
      targets: [{ project_id: 'p1', percent: 100 }],
    }));
    expect(within(table).getAllByText(/Alpha Plant/)).toHaveLength(2);
    expect(within(table).getByText(/Feb(ruary)? 2025/)).toBeInTheDocument();
    expect(within(table).getByText(/1\.500\.000|1,500,000/)).toBeInTheDocument();
    expect(within(dialog).getByText(/not mapped to a budget category/i)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    expect(h.save).toHaveBeenCalledTimes(1);
    expect(h.save.mock.calls[0][0]).toMatchObject({ rule_key: null, expected_version: null, account: 'Salary - RIS' });
  });

  it('refuses a split that does not total 100 before calling the server', async () => {
    renderScreen();
    await screen.findByText('Engineer payroll');
    const dialog = await fillNewRule();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add project' }));
    await pickProject('Project 2', 'Beta Yard');
    const percents = within(dialog).getAllByLabelText(/Percent/);
    await userEvent.clear(percents[0]); await userEvent.type(percents[0], '70');
    await userEvent.clear(percents[1]); await userEvent.type(percents[1], '20');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    expect((await within(dialog).findAllByText(/must total 100/)).length).toBeGreaterThan(0);
    expect(h.save).not.toHaveBeenCalled();
  });

  it('names the conflicting rule when a tie is refused (23505) and keeps the form open', async () => {
    h.save.mockRejectedValue(Object.assign(new Error('conflicts with rule Engineer payroll'), { code: '23505' }));
    renderScreen();
    await screen.findByText('Engineer payroll');
    const dialog = await fillNewRule();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/Engineer payroll/);
    expect(alert).toHaveTextContent(/overlaps/i);
  });

  it('explains a stale edit (40001) and reloads the list', async () => {
    h.save.mockRejectedValue(Object.assign(new Error('rule changed since it was loaded (current version 3)'), { code: '40001' }));
    renderScreen();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Engineer payroll' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/Rule name/)).toHaveValue('Engineer payroll');
    await userEvent.type(within(dialog).getByLabelText(/Rule name/), ' 2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    expect(h.save.mock.calls[0][0]).toMatchObject({ rule_key: 'rk1', expected_version: 2, name: 'Engineer payroll 2' });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/changed since you opened it/i);
    expect(h.list.mock.calls.length).toBeGreaterThan(1);
  });

  it('maps a permission refusal (42501) and an invalid rule (22023) to clear messages', async () => {
    h.save.mockRejectedValueOnce(Object.assign(new Error('not authorized'), { code: '42501' }));
    renderScreen();
    await screen.findByText('Engineer payroll');
    const dialog = await fillNewRule();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Finance and Admin/);
    h.save.mockRejectedValueOnce(Object.assign(new Error('account "Salary - RIS" not found'), { code: '22023' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Salary - RIS/);
  });

  it('shows a preview refusal (22023) in the form instead of a table', async () => {
    h.preview.mockRejectedValue(Object.assign(new Error('account "Salary - RIS" not found'), { code: '22023' }));
    renderScreen();
    await screen.findByText('Engineer payroll');
    const dialog = await fillNewRule();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Preview effect' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/can't be saved.*Salary - RIS/);
    expect(within(dialog).queryByRole('table')).toBeNull();
  });

  it('ends a rule after confirmation, with its version', async () => {
    renderScreen();
    await userEvent.click(await screen.findByRole('button', { name: 'End Engineer payroll' }));
    await userEvent.click(await screen.findByRole('button', { name: 'End rule' }));
    expect(h.end).toHaveBeenCalledWith('rk1', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), 2);
  });
});

describe('#1362 changing a split, and rules that tie after a chart change', () => {
  const restates = /also applies to past months.*only future cost.*End rule.*add a new rule/;

  it('says before a changed split is saved that past months change too, and how to change only the future', async () => {
    renderScreen();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Engineer payroll' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Rule name/), ' 2');
    expect(within(dialog).queryByText(restates)).toBeNull();
    const percents = within(dialog).getAllByLabelText(/Percent/);
    await userEvent.clear(percents[0]); await userEvent.type(percents[0], '70');
    expect(within(dialog).getByRole('status')).toHaveTextContent(restates);
    await userEvent.clear(percents[0]); await userEvent.type(percents[0], '60');
    expect(within(dialog).queryByText(restates)).toBeNull();
  });

  it('does not say it for a new rule, which has no past split', async () => {
    renderScreen();
    await screen.findByText('Engineer payroll');
    const dialog = await fillNewRule();
    expect(within(dialog).queryByText(restates)).toBeNull();
  });

  const group = (key: string, name: string, match: string): CostAttributionRule =>
    ({ ...payroll, id: key, rule_key: key, name, match_account: null, match_account_group: match, match_cost_center: null, specificity: 1 });
  const tree = [
    { id: '1', company: 'C', erp_name: 'Expenses', is_group: true, lft: 1, rgt: 6 },
    { id: '2', company: 'C', erp_name: 'Payroll', is_group: true, lft: 2, rgt: 5 },
    { id: '3', company: 'C', erp_name: 'Salary', is_group: false, lft: 3, rgt: 4 },
  ];

  it('marks both rules that now match one account with an equal score, with both names, in either view', async () => {
    h.list.mockResolvedValue([group('a', 'Overhead', 'Expenses'), group('b', 'Site wages', 'Payroll'), payroll]);
    h.accounts.mockResolvedValue(tree);
    renderScreen();
    const marks = await screen.findAllByText(/"Overhead" and "Site wages" match the same account \(Salary\) with an equal score/);
    expect(marks.map((mark) => mark.closest('li')?.getAttribute('aria-label'))).toEqual(['Overhead', 'Site wages']);
    expect(screen.getAllByText('Overlaps')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Table view' }));
    expect(screen.getAllByText(/"Overhead" and "Site wages" match the same account/)).toHaveLength(2);
  });

  it('says when the overlap could not be checked, and does not read the tree when no two rules can tie', async () => {
    h.list.mockResolvedValue([group('a', 'Overhead', 'Expenses'), group('b', 'Site wages', 'Payroll')]);
    h.accounts.mockRejectedValue(new Error('boom'));
    const view = renderScreen();
    expect(await screen.findAllByText(/could not be checked for overlap/)).toHaveLength(2);
    view.unmount();
    h.accounts.mockClear();
    h.list.mockResolvedValue([payroll]);
    renderScreen();
    await screen.findByText('Engineer payroll');
    expect(h.accounts).not.toHaveBeenCalled();
  });
});

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<FinanceI18nTestProvider><MemoryRouter><QueryClientProvider client={client}>
    <ToastProvider><SettingsSaveProvider administration><CostAttribution /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>
  </QueryClientProvider></MemoryRouter></FinanceI18nTestProvider>);
  return client;
}

it('stages a new rule and an end date, then retries only the failed end', async () => {
  h.end.mockRejectedValueOnce(new Error('refused'));
  renderSection();
  await screen.findByText('Engineer payroll');
  const dialog = await fillNewRule();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Apply rule' }));
  await userEvent.click(screen.getByRole('button', { name: 'End Engineer payroll' }));
  await userEvent.click(await screen.findByRole('button', { name: 'End rule' }));
  expect(h.save).not.toHaveBeenCalled();
  expect(h.end).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.end).toHaveBeenCalledWith('rk1', expect.any(String), 2));
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Overhead to Alpha', rule_key: null }));
  await userEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.end).toHaveBeenCalledTimes(2));
  expect(h.save).toHaveBeenCalledTimes(1);
});

it('blocks a staged edit when a newer version arrives and resets without writing', async () => {
  const client = renderSection();
  await userEvent.click(await screen.findByRole('button', { name: 'Edit Engineer payroll' }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.type(within(dialog).getByLabelText(/Rule name/), ' revised');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Apply rule' }));
  expect(screen.getByText('Engineer payroll revised')).toBeVisible();
  expect(screen.getByText('Changed')).toBeVisible();
  client.setQueryData(['cost-attribution-rules'], [{ ...payroll, version: 3 }]);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText('Engineer payroll revised')).toBeNull();
  expect(screen.queryByText('Changed')).not.toBeInTheDocument();
  expect(h.save).not.toHaveBeenCalled();
});

it('keeps an open rule draft across permission loss without allowing a preview or a write', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const section = () => <FinanceI18nTestProvider><MemoryRouter><QueryClientProvider client={client}>
    <ToastProvider><SettingsSaveProvider administration><CostAttribution /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>
  </QueryClientProvider></MemoryRouter></FinanceI18nTestProvider>;
  const { rerender } = render(section());
  await userEvent.click(await screen.findByRole('button', { name: 'Edit Engineer payroll' }));
  await userEvent.type(screen.getByLabelText(/Rule name/), ' revised');
  h.canManage = false;
  rerender(section());
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('button', { name: 'Apply rule' })).toBeDisabled();
  expect(within(dialog).queryByRole('button', { name: 'Preview effect' })).toBeNull();
  expect(within(dialog).queryByLabelText(/Rule name/)).toBeNull();
  h.canManage = true;
  rerender(section());
  expect(screen.getByLabelText(/Rule name/)).toHaveValue('Engineer payroll revised');
  expect(h.save).not.toHaveBeenCalled();
  expect(h.preview).not.toHaveBeenCalled();
});

it.each(['permission loss', 'version change', 'unmount', 'permission refusal', 'refresh in progress'] as const)(
  'stops queued cost rule writes on %s during an earlier save', async (reason) => {
    const other = { ...payroll, id: 'r2v2', rule_key: 'rk2', name: 'Site payroll' };
    h.list.mockResolvedValue([payroll, other]);
    let finish!: () => void;
    h.end.mockImplementationOnce(() => new Promise<void>((resolve, reject) => {
      finish = () => reason === 'permission refusal'
        ? reject(Object.assign(new Error('permission denied'), { code: '42501' }))
        : resolve();
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const section = () => <FinanceI18nTestProvider><MemoryRouter><QueryClientProvider client={client}>
      <ToastProvider><SettingsSaveProvider administration><CostAttribution /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>
    </QueryClientProvider></MemoryRouter></FinanceI18nTestProvider>;
    const view = render(section());
    for (const rule of [payroll, other]) {
      await userEvent.click(await screen.findByRole('button', { name: 'End ' + rule.name }));
      await userEvent.click(await screen.findByRole('button', { name: 'End rule' }));
    }
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(h.end).toHaveBeenCalledTimes(1);
    const queryKey = ['cost-attribution-rules'];
    if (reason === 'permission loss') {
      h.canManage = false;
      view.rerender(section());
    } else if (reason === 'version change') {
      h.list.mockResolvedValue([payroll, { ...other, version: 3 }]);
      client.setQueryData(queryKey, [payroll, { ...other, version: 3 }]);
    } else if (reason === 'unmount') {
      view.unmount();
    } else if (reason === 'refresh in progress') {
      h.list.mockImplementationOnce(() => new Promise(() => {}));
      void client.invalidateQueries({ queryKey });
    }
    await act(async () => { finish(); });
    expect(h.end).toHaveBeenCalledTimes(1);
    if (reason === 'unmount') return;
    if (reason === 'permission loss') {
      h.canManage = true;
      view.rerender(section());
    }
    const held = await screen.findByText('End Site payroll');
    expect(held).toBeVisible();
    await waitFor(() => expect(held.closest('li')).toHaveTextContent(
      reason === 'version change' ? 'This row changed' : 'This change was not sent',
    ));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByText('End Site payroll')).toBeNull();
    expect(h.end).toHaveBeenCalledTimes(1);
  },
);
