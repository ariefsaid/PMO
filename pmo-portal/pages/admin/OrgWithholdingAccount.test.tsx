import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
const h = vi.hoisted(() => ({ canManage: true, bindingStatus: 'active', bindingError: false, retryBinding: vi.fn(), get: vi.fn(), set: vi.fn(), listAccounts: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { orgSettings: {
  getWithholdingAccounts: h.get, setWithholdingAccounts: h.set,
} } }));
vi.mock('@/src/lib/repositories/budgetProjection', () => ({
  listBudgetPostingAccountCatalogue: h.listAccounts,
}));
vi.mock('@/src/hooks/useErpnextBinding', () => ({
  useErpnextBinding: () => ({ data: { status: h.bindingStatus }, isPending: false, isError: h.bindingError, refetch: h.retryBinding }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'fixture-admin', org_id: 'fixture-org' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
import OrgWithholdingAccount from './OrgWithholdingAccount';
const NONE = { defaultAccount: null, pph23Account: null, pph42Account: null };
const only = (defaultAccount: string | null) => ({ ...NONE, defaultAccount });
beforeEach(() => {
  vi.clearAllMocks();
  h.canManage = true;
  h.bindingStatus = 'active';
  h.bindingError = false;
  h.get.mockResolvedValue(NONE);
  h.set.mockResolvedValue(undefined);
  h.listAccounts.mockResolvedValue({
    accounts: [
      { account: 'Tax Prepaid - DEMO', accountName: 'Tax Prepaid', accountNumber: '1150', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false },
      { account: 'Tax Payable - DEMO', accountName: 'Tax Payable', accountNumber: '2150', parentAccount: 'Current Liabilities', rootType: 'Liability', isGroup: false, disabled: false },
    ],
    source: 'mirror',
  });
});
function renderSetting() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}>
    <ToastProvider><OrgWithholdingAccount /></ToastProvider>
  </QueryClientProvider>);
  return queryClient;
}
it('AC-WHT-004: an Admin can configure the tax-prepaid account used by receipt deductions', async () => {
  renderSetting();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('combobox', { name: 'Default account' }));
  await user.click(await screen.findByRole('option', { name: /Tax Prepaid - DEMO/ }));
  await user.click(screen.getByRole('button', { name: 'Save account' }));
  expect(h.set).toHaveBeenCalledWith(only('Tax Prepaid - DEMO'), NONE);
});
it('AC-WHT-004: Finance can read the account but has no setting writer', async () => {
  h.canManage = false; h.get.mockResolvedValue(only('Tax Prepaid - DEMO'));
  renderSetting();
  expect(await screen.findByText('Tax Prepaid - DEMO')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save account' })).not.toBeInTheDocument();
  expect(h.listAccounts).not.toHaveBeenCalled();
});
it('AC-WHT-004: a refused setting write keeps the account editable and shows a recoverable error', async () => {
  h.set.mockRejectedValue(new Error('Choose a valid ERP tax account.'));
  renderSetting();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('combobox', { name: 'Default account' }));
  await user.click(await screen.findByRole('option', { name: /Tax Prepaid - DEMO/ }));
  await user.click(screen.getByRole('button', { name: 'Save account' }));
  expect(await screen.findByText('Choose a valid ERP tax account.')).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Default account' })).toHaveTextContent('Tax Prepaid - DEMO');
  expect(screen.getByRole('button', { name: 'Save account' })).toBeEnabled();
});
it('AC-WHT-004: clearing an existing account explicitly disables receipt withholding', async () => {
  h.get.mockResolvedValue(only('Tax Prepaid - DEMO'));
  renderSetting();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Clear default account' }));
  await user.click(screen.getByRole('button', { name: 'Save account' }));
  expect(h.set).toHaveBeenCalledWith(NONE, only('Tax Prepaid - DEMO'));
});
it('AC-WHT-004: a failed account read can be retried without offering a setting write', async () => {
  h.get.mockRejectedValueOnce(new Error('Temporary read failure')).mockResolvedValue(only('Tax Prepaid - DEMO'));
  renderSetting();
  const user = userEvent.setup();
  expect(await screen.findByText('The tax-prepaid account could not be loaded.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save account' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /retry|try again/i }));
  expect(await screen.findByRole('combobox', { name: 'Default account' })).toHaveTextContent('Tax Prepaid - DEMO');
});

it('AC-S11-002: an Admin explicitly chooses an Asset account before saving receipt withholding', async () => {
  h.listAccounts.mockResolvedValue({
    accounts: [
      { account: '1120 - Tax Credit', accountName: 'Tax Credit', accountNumber: '1120', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false },
      { account: '2190 - Tax Payable', accountName: 'Tax Payable', accountNumber: '2190', parentAccount: 'Current Liabilities', rootType: 'Liability', isGroup: false, disabled: false },
    ],
    source: 'mirror',
  });
  renderSetting();
  const user = userEvent.setup();

  await user.click(await screen.findByRole('combobox', { name: 'Default account' }));
  await user.click(await screen.findByRole('option', { name: /1120 - Tax Credit/ }));

  expect(h.set).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Save account' }));
  expect(h.set).toHaveBeenCalledWith(only('1120 - Tax Credit'), NONE);
});

it('AC-S11-002: a saved value missing from the catalogue stays visible until an Admin replaces it and saves', async () => {
  h.get.mockResolvedValue(only('Legacy Account - DEMO'));
  renderSetting();
  const user = userEvent.setup();
  const field = await screen.findByRole('combobox', { name: 'Default account' });

  expect(field).toHaveTextContent('Legacy Account - DEMO');
  expect(screen.getByRole('button', { name: 'Save account' })).toBeDisabled();
  await user.click(field);
  const replacement = await screen.findByRole('option', { name: /Tax Prepaid - DEMO/ });
  expect(screen.queryByRole('option', { name: /Legacy Account - DEMO/ })).not.toBeInTheDocument();
  await user.click(replacement);
  expect(h.set).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: 'Save account' }));
  expect(h.set).toHaveBeenCalledWith(only('Tax Prepaid - DEMO'), only('Legacy Account - DEMO'));
});

it('AC-S11-002: an Admin draft survives a remote setting refresh and can explicitly reload the saved choice', async () => {
  const queryClient = renderSetting();
  const user = userEvent.setup();
  const field = await screen.findByRole('combobox', { name: 'Default account' });
  await user.click(field);
  await user.click(await screen.findByRole('option', { name: /Tax Prepaid - DEMO/ }));

  queryClient.setQueryData(['org-withholding-account', 'fixture-org'], only('Remote Account - DEMO'));

  expect(await screen.findByText(/The saved account changed/)).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Default account' })).toHaveTextContent('Tax Prepaid - DEMO');
  expect(h.set).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: 'Reload saved value' }));
  expect(screen.getByRole('combobox', { name: 'Default account' })).toHaveTextContent('Remote Account - DEMO');
  expect(h.set).not.toHaveBeenCalled();
});

it('AC-S11-002: without an active ERPNext binding the chart is not queried and the saved choice remains clearable', async () => {
  h.bindingStatus = 'inactive';
  h.get.mockResolvedValue(only('Tax Prepaid - DEMO'));
  renderSetting();
  const user = userEvent.setup();
  const field = await screen.findByRole('combobox', { name: 'Default account' });

  expect(field).toBeDisabled();
  expect(screen.getByText(/active ERPNext connection is needed/)).toBeInTheDocument();
  expect(h.listAccounts).not.toHaveBeenCalled();
  expect(field).toHaveTextContent('Tax Prepaid - DEMO');

  await user.click(screen.getByRole('button', { name: 'Clear default account' }));
  await user.click(screen.getByRole('button', { name: 'Save account' }));
  expect(h.set).toHaveBeenCalledWith(NONE, only('Tax Prepaid - DEMO'));
});

it('AC-S11-002: an unknown binding status stays unknown and can be checked again', async () => {
  h.bindingError = true;
  renderSetting();
  const user = userEvent.setup();

  expect(await screen.findByText(/Couldn't check ERPNext setup/)).toBeInTheDocument();
  expect(screen.queryByText(/active ERPNext connection is needed/)).not.toBeInTheDocument();
  expect(h.listAccounts).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Check setup again' }));
  expect(h.retryBinding).toHaveBeenCalledTimes(1);
});

it('AC-S11-002: a chart read failure keeps the saved value visible; the page status line owns the retry', async () => {
  h.get.mockResolvedValue(only('Tax Prepaid - DEMO'));
  h.listAccounts.mockRejectedValue(new Error('Temporary chart read failure'));
  renderSetting();

  expect(await screen.findByRole('combobox', { name: 'Default account' })).toHaveTextContent('Tax Prepaid - DEMO');
  await waitFor(() => expect(h.listAccounts).toHaveBeenCalled());
  expect(screen.getByRole('button', { name: 'Save account' })).toBeDisabled();
  expect(screen.queryByText("Couldn't load chart accounts")).not.toBeInTheDocument();
});

it('AC-V24P-001: a removed unsaved receipt account stays visible with a clear correction path', async () => {
  const original = { account: '1120 - Tax Credit', accountName: 'Tax Credit', accountNumber: '1120', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false };
  const replacement = { account: '1130 - Tax Prepaid', accountName: 'Tax Prepaid', accountNumber: '1130', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false };
  h.listAccounts.mockResolvedValue({ accounts: [original, replacement], source: 'mirror' });
  const queryClient = renderSetting();
  const user = userEvent.setup();
  const field = await screen.findByRole('combobox', { name: 'Default account' });

  await user.click(field);
  await user.click(await screen.findByRole('option', { name: /1120 - Tax Credit/ }));
  expect(field).toHaveTextContent('1120 - Tax Credit');
  expect(h.set).not.toHaveBeenCalled();

  await act(async () => {
    queryClient.setQueryData(['uxs11', 'account-catalogue', 'fixture-org'], {
      accounts: [replacement],
      source: 'mirror',
    });
  });

  const explanation = 'This unsaved choice is no longer available in the current chart. Choose another account or clear this field.';
  expect(field).toHaveTextContent('1120 - Tax Credit');
  expect(await screen.findByText(explanation)).toBeInTheDocument();
  expect(field).toHaveAttribute('aria-invalid', 'true');
  expect(field).toHaveAttribute('aria-describedby');
  expect(screen.getByRole('button', { name: 'Save account' })).toBeDisabled();
  expect(h.set).not.toHaveBeenCalled();

  await user.click(field);
  await user.click(await screen.findByRole('option', { name: /1130 - Tax Prepaid/ }));
  await user.click(screen.getByRole('button', { name: 'Save account' }));
  expect(h.set).toHaveBeenCalledTimes(1);
  expect(h.set).toHaveBeenCalledWith(only('1130 - Tax Prepaid'), NONE);
});

const PPH_ACCOUNTS = { accounts: [
  { account: '1150 - Default Prepaid', accountName: 'Default Prepaid', accountNumber: '1150', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false },
  { account: '1151 - PPh 23 Prepaid', accountName: 'PPh 23 Prepaid', accountNumber: '1151', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false },
  { account: '1152 - PPh 4(2) Prepaid', accountName: 'PPh 4(2) Prepaid', accountNumber: '1152', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false },
], source: 'mirror' };

it('AC-WHA-001: an Admin chooses a PPh 23 and a PPh 4(2) prepaid account from Asset accounts and saves them', async () => {
  h.listAccounts.mockResolvedValue(PPH_ACCOUNTS);
  renderSetting();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('combobox', { name: 'PPh 23 prepaid account' }));
  await user.click(await screen.findByRole('option', { name: /1151 - PPh 23 Prepaid/ }));
  await user.click(screen.getByRole('combobox', { name: 'PPh 4(2) prepaid account' }));
  await user.click(await screen.findByRole('option', { name: /1152 - PPh 4\(2\) Prepaid/ }));
  expect(h.set).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Save account' }));
  expect(h.set).toHaveBeenCalledWith({ defaultAccount: null, pph23Account: '1151 - PPh 23 Prepaid', pph42Account: '1152 - PPh 4(2) Prepaid' }, NONE);
});

it('AC-WHA-001: a non-Admin sees the three accounts read-only', async () => {
  h.canManage = false;
  h.get.mockResolvedValue({ defaultAccount: 'Default Prepaid - DEMO', pph23Account: 'PPh 23 Prepaid - DEMO', pph42Account: null });
  renderSetting();
  expect(await screen.findByText('Default Prepaid - DEMO')).toBeInTheDocument();
  expect(screen.getByText('PPh 23 Prepaid - DEMO')).toBeInTheDocument();
  expect(screen.getByText('Not configured')).toBeInTheDocument();
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save account' })).not.toBeInTheDocument();
});

it('AC-WHA-001: the three Clear buttons carry distinct names, one per account field', async () => {
  h.get.mockResolvedValue({ defaultAccount: 'D - DEMO', pph23Account: 'P23 - DEMO', pph42Account: 'P42 - DEMO' });
  renderSetting();
  const names = (await screen.findAllByRole('button', { name: /^Clear / })).map((b) => b.getAttribute('aria-label'));
  expect(names).toEqual(['Clear default account', 'Clear PPh 23 account', 'Clear PPh 4(2) account']);
});

it('stages withholding until section save and keeps refreshed untouched accounts', async () => {
  h.get.mockResolvedValue(only('LEGACY'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ToastProvider><MemoryRouter>
    <SettingsSaveProvider administration><OrgWithholdingAccount /><SettingsSaveAction /></SettingsSaveProvider>
  </MemoryRouter></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  const clear = await screen.findByRole('button', { name: 'Clear default account' });
  const form = clear.closest('form')!;
  await user.click(clear);
  fireEvent.submit(form);
  expect(h.set).not.toHaveBeenCalled();
  client.setQueryData(['org-withholding-account', 'fixture-org'], { ...only('LEGACY'), pph23Account: 'Updated' });
  expect(await screen.findByText('Updated')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save account' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.set).toHaveBeenCalledWith({ ...NONE, pph23Account: 'Updated' }, { ...only('LEGACY'), pph23Account: 'Updated' }));
});

it('blocks repeated save after ACCOUNT_SETTING_CHANGED even when refresh returns the same values', async () => {
  h.get.mockResolvedValue(only('LEGACY'));
  h.set.mockRejectedValueOnce({ code: 'ACCOUNT_SETTING_CHANGED' });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ToastProvider><MemoryRouter>
    <SettingsSaveProvider administration><OrgWithholdingAccount /><SettingsSaveAction /></SettingsSaveProvider>
  </MemoryRouter></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  const field = await screen.findByRole('combobox', { name: 'Default account' });
  await user.click(field);
  await user.click(await screen.findByRole('option', { name: /Tax Prepaid - DEMO/ }));
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText(/The setting or your access changed/)).toBeVisible();
  expect(screen.queryByText(/The saved account changed/)).not.toBeInTheDocument();
  expect(field).toHaveTextContent('Tax Prepaid - DEMO');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(h.set).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(field).toHaveTextContent('LEGACY');
  expect(screen.queryByText(/The setting or your access changed/)).not.toBeInTheDocument();
});

it('keeps edits and Reset reachable when refresh fails after ACCOUNT_SETTING_CHANGED', async () => {
  h.get.mockResolvedValueOnce(only('LEGACY')).mockRejectedValueOnce(new Error('Network error'));
  h.set.mockRejectedValueOnce({ code: 'ACCOUNT_SETTING_CHANGED' });
  renderSetting();
  const user = userEvent.setup();
  const field = await screen.findByRole('combobox', { name: 'Default account' });
  await user.click(field);
  await user.click(await screen.findByRole('option', { name: /Tax Prepaid - DEMO/ }));
  await user.click(screen.getByRole('button', { name: 'Save account' }));
  expect(await screen.findByText(/The setting or your access changed/)).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Default account' })).toHaveTextContent('Tax Prepaid - DEMO');
  expect(screen.getByRole('button', { name: 'Save account' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reload saved value' })).toBeEnabled();
});
