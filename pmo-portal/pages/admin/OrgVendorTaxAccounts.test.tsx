import { MemoryRouter } from 'react-router';
import { SettingsSaveContext } from '@/src/components/admin/settingsSaveContext';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import React from 'react';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
const h = vi.hoisted(() => ({ canManage: true, bindingStatus: 'active', bindingError: false, retryBinding: vi.fn(), get: vi.fn(), set: vi.fn(), listAccounts: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { orgSettings: {
  getVendorTaxAccounts: h.get, setVendorTaxAccounts: h.set,
} } }));
vi.mock('@/src/lib/repositories/budgetProjection', () => ({ listBudgetPostingAccountCatalogue: h.listAccounts }));
vi.mock('@/src/hooks/useErpnextBinding', () => ({
  useErpnextBinding: () => ({ data: { status: h.bindingStatus }, isPending: false, isError: h.bindingError, refetch: h.retryBinding }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'fixture-admin', org_id: 'fixture-org' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
import OrgVendorTaxAccounts from './OrgVendorTaxAccounts';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n, financeTestI18nReady } from '@/test/financeI18nTestInstance';
import enAdministration from '@/public/locales/en/administration.json';
import idAdministration from '@/public/locales/id/administration.json';

const NONE = { inputVatAccount: null, pph23PayableAccount: null, pph42PayableAccount: null };
beforeAll(async () => {
  await financeTestI18nReady;
  financeTestI18n.addResourceBundle('en', 'administration', enAdministration, true, true);
  financeTestI18n.addResourceBundle('id', 'administration', idAdministration, true, true);
});
beforeEach(async () => {
  vi.clearAllMocks();
  h.canManage = true;
  h.bindingStatus = 'active';
  h.bindingError = false;
  h.get.mockResolvedValue(NONE);
  h.set.mockResolvedValue(undefined);
  h.listAccounts.mockResolvedValue({
    accounts: [
      { account: '1160 - Input VAT', accountName: 'Input VAT', accountNumber: '1160', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false },
      { account: '2150 - PPh 23 Payable', accountName: 'PPh 23 Payable', accountNumber: '2150', parentAccount: 'Tax Liabilities', rootType: 'Liability', isGroup: false, disabled: false },
      { account: '2160 - PPh 4(2) Payable', accountName: 'PPh 4(2) Payable', accountNumber: '2160', parentAccount: 'Tax Liabilities', rootType: 'Liability', isGroup: false, disabled: false },
      { account: '5100 - Expense', accountName: 'Expense', accountNumber: '5100', parentAccount: 'Expenses', rootType: 'Expense', isGroup: false, disabled: false },
    ],
    source: 'mirror',
  });
  await financeTestI18n.changeLanguage('en');
});
function renderSetting() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<FinanceI18nTestProvider><QueryClientProvider client={client}>
    <ToastProvider><OrgVendorTaxAccounts /></ToastProvider>
  </QueryClientProvider></FinanceI18nTestProvider>);
  return client;
}

it('AC-S11-003 an Admin reviews the three purpose-filtered accounts and saves exact values only on submit', async () => {
  renderSetting();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('combobox', { name: 'Input VAT account' }));
  await user.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  await user.click(screen.getByRole('combobox', { name: 'PPh 23 payable account' }));
  await user.click(await screen.findByRole('option', { name: /2150 - PPh 23 Payable/ }));
  await user.click(screen.getByRole('combobox', { name: 'PPh 4(2) payable account' }));
  await user.click(await screen.findByRole('option', { name: /2160 - PPh 4\(2\) Payable/ }));
  expect(h.set).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Save accounts' }));
  expect(h.set).toHaveBeenCalledTimes(1);
  expect(h.set).toHaveBeenCalledWith({ inputVatAccount: '1160 - Input VAT', pph23PayableAccount: '2150 - PPh 23 Payable', pph42PayableAccount: '2160 - PPh 4(2) Payable' }, NONE);
});

it('AC-S11-003 clearing a saved vendor account explicitly sends null and keeps the existing setter shape', async () => {
  h.get.mockResolvedValue({ ...NONE, inputVatAccount: '1160 - Input VAT' });
  renderSetting();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Clear account' }));
  await user.click(screen.getByRole('button', { name: 'Save accounts' }));

  expect(h.set).toHaveBeenCalledTimes(1);
  expect(h.set).toHaveBeenCalledWith({ inputVatAccount: null, pph23PayableAccount: null, pph42PayableAccount: null }, { ...NONE, inputVatAccount: '1160 - Input VAT' });
});

it('AC-S11-003 a refused write keeps the reviewed selection available to retry', async () => {
  h.set.mockRejectedValue(new Error('Choose a valid ERP tax account.'));
  renderSetting();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('combobox', { name: 'Input VAT account' }));
  await user.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  await user.click(screen.getByRole('button', { name: 'Save accounts' }));

  expect(await screen.findByText('Choose a valid ERP tax account.')).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Input VAT account' })).toHaveTextContent('1160 - Input VAT');
  expect(screen.getByRole('button', { name: 'Save accounts' })).toBeEnabled();
});

it('AC-VWH-029 preserves a dirty draft on refreshed data and offers an explicit reload', async () => {
  const client = renderSetting();
  const user = userEvent.setup();
  const input = await screen.findByRole('combobox', { name: 'Input VAT account' });
  await user.click(input);
  await user.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  client.setQueryData(['org-vendor-tax-accounts', 'fixture-org'], { inputVatAccount: 'Remote VAT', pph23PayableAccount: null, pph42PayableAccount: null });
  expect(await screen.findByText(/The saved accounts changed/)).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Input VAT account' })).toHaveTextContent('1160 - Input VAT');
  expect(h.set).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Reload saved values' }));
  expect(screen.getByRole('combobox', { name: 'Input VAT account' })).toHaveTextContent('Remote VAT');
});

it('AC-VWH-029 a non-Admin sees the accounts read-only', async () => {
  h.canManage = false;
  h.get.mockResolvedValue({ ...NONE, inputVatAccount: 'Input VAT - DEMO' });
  renderSetting();
  expect(await screen.findByText('Input VAT - DEMO')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save accounts' })).toBeNull();
});

it('AC-S11-003 keeps an unreadable binding status distinct from a missing connection', async () => {
  h.bindingError = true;
  renderSetting();

  expect(await screen.findByText(/Couldn't check ERPNext setup/)).toBeInTheDocument();
  expect(screen.queryByText(/active ERPNext organization connection is needed/)).not.toBeInTheDocument();
  expect(h.listAccounts).not.toHaveBeenCalled();
});

it('C1: an unreadable binding setup is the shared error card, and its Retry refetches THAT read', async () => {
  h.bindingError = true;
  const user = userEvent.setup();
  renderSetting();

  // The sentence stays (it says what could not be checked); what it gains is its own retry of the
  // setup read, so recovering never needs a page reload.
  expect(await screen.findByText(/Couldn't check ERPNext setup/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Check setup again' }));
  await waitFor(() => expect(h.retryBinding).toHaveBeenCalledTimes(1));
  expect(h.get).toHaveBeenCalled();
});

it('AC-VWH-029 a failed read offers a retry and no write', async () => {
  h.get.mockRejectedValueOnce(new Error('Temporary read failure')).mockResolvedValue(NONE);
  renderSetting();
  const user = userEvent.setup();
  expect(await screen.findByText('The tax accounts could not be loaded.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save accounts' })).toBeNull();
  await user.click(screen.getByRole('button', { name: /retry|try again/i }));
  expect(await screen.findByRole('combobox', { name: 'Input VAT account' })).toBeInTheDocument();
});

it('AC-VWH-029 the setting renders in Bahasa Indonesia', async () => {
  await financeTestI18n.changeLanguage('id');
  renderSetting();
  expect(await screen.findByText('Akun pajak invoice supplier')).toBeInTheDocument();
  expect(await screen.findByRole('combobox', { name: 'Akun PPN Masukan' })).toBeInTheDocument();
});

it('AC-V24P-002: a removed vendor-tax draft stays intact and can be replaced or explicitly cleared', async () => {
  const inputVat = { account: '1160 - Input VAT', accountName: 'Input VAT', accountNumber: '1160', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false };
  const replacement = { account: '1170 - Input VAT', accountName: 'Input VAT', accountNumber: '1170', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false };
  const pph23 = { account: '2150 - PPh 23 Payable', accountName: 'PPh 23 Payable', accountNumber: '2150', parentAccount: 'Tax Liabilities', rootType: 'Liability', isGroup: false, disabled: false };
  const pph42 = { account: '2160 - PPh 4(2) Payable', accountName: 'PPh 4(2) Payable', accountNumber: '2160', parentAccount: 'Tax Liabilities', rootType: 'Liability', isGroup: false, disabled: false };
  const expense = { account: '5100 - Expense', accountName: 'Expense', accountNumber: '5100', parentAccount: 'Expenses', rootType: 'Expense', isGroup: false, disabled: false };
  const initialCatalogue = { accounts: [inputVat, replacement, pph23, pph42, expense], source: 'mirror' };
  const refreshedCatalogue = { accounts: [replacement, pph23, pph42, expense], source: 'mirror' };
  const unavailableCopy = 'This unsaved choice is no longer available in the current chart. Choose another account or clear this field.';
  h.listAccounts.mockResolvedValue(initialCatalogue);

  const client = renderSetting();
  const user = userEvent.setup();
  const inputField = await screen.findByRole('combobox', { name: 'Input VAT account' });
  const pph23Field = await screen.findByRole('combobox', { name: 'PPh 23 payable account' });
  await user.click(inputField);
  await user.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  await user.click(pph23Field);
  await user.click(await screen.findByRole('option', { name: /2150 - PPh 23 Payable/ }));

  client.setQueryData(['uxs11', 'account-catalogue', 'fixture-org'], refreshedCatalogue);

  expect(await screen.findByText(unavailableCopy)).toBeInTheDocument();
  expect(inputField).toHaveTextContent('1160 - Input VAT');
  expect(pph23Field).toHaveTextContent('2150 - PPh 23 Payable');
  expect(inputField).toHaveAttribute('aria-invalid', 'true');
  expect(pph23Field).not.toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('button', { name: 'Save accounts' })).toBeDisabled();
  expect(h.set).not.toHaveBeenCalled();

  h.get.mockResolvedValue({ inputVatAccount: '1170 - Input VAT', pph23PayableAccount: '2150 - PPh 23 Payable', pph42PayableAccount: null });
  await user.click(inputField);
  await user.click(await screen.findByRole('option', { name: /1170 - Input VAT/ }));
  await user.click(screen.getByRole('button', { name: 'Save accounts' }));
  expect(h.set).toHaveBeenCalledTimes(1);
  expect(h.set).toHaveBeenLastCalledWith({ inputVatAccount: '1170 - Input VAT', pph23PayableAccount: '2150 - PPh 23 Payable', pph42PayableAccount: null }, NONE);

  cleanup();
  h.set.mockClear();
  h.get.mockResolvedValue({ inputVatAccount: '1100 - Legacy Input VAT', pph23PayableAccount: null, pph42PayableAccount: null });
  const clearClient = renderSetting();
  const clearUser = userEvent.setup();
  const clearInputField = await screen.findByRole('combobox', { name: 'Input VAT account' });
  const clearPph23Field = await screen.findByRole('combobox', { name: 'PPh 23 payable account' });
  await clearUser.click(clearInputField);
  await clearUser.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  await clearUser.click(clearPph23Field);
  await clearUser.click(await screen.findByRole('option', { name: /2150 - PPh 23 Payable/ }));

  clearClient.setQueryData(['uxs11', 'account-catalogue', 'fixture-org'], refreshedCatalogue);

  expect(await screen.findByText(unavailableCopy)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save accounts' })).toBeDisabled();
  await clearUser.click(within(clearInputField.parentElement as HTMLElement).getByRole('button', { name: 'Clear account' }));
  expect(screen.getByRole('button', { name: 'Save accounts' })).toBeEnabled();

  h.get.mockResolvedValue({ inputVatAccount: null, pph23PayableAccount: '2150 - PPh 23 Payable', pph42PayableAccount: null });
  await clearUser.click(screen.getByRole('button', { name: 'Save accounts' }));
  expect(h.set).toHaveBeenCalledTimes(1);
  expect(h.set).toHaveBeenCalledWith({ inputVatAccount: null, pph23PayableAccount: '2150 - PPh 23 Payable', pph42PayableAccount: null }, { ...NONE, inputVatAccount: '1100 - Legacy Input VAT' });
});

it.each([
  {
    language: 'en',
    savedCopy: 'Saved value is not in the current chart; it remains saved until replaced.',
    draftCopy: 'This unsaved choice is no longer available in the current chart. Choose another account or clear this field.',
    loadingCopy: 'Loading chart accounts…',
    errorCopy: "Couldn't load chart accounts",
  },
  {
    language: 'id',
    savedCopy: 'Nilai tersimpan tidak ada di bagan akun saat ini; nilai tetap tersimpan sampai diganti.',
    draftCopy: 'Pilihan yang belum disimpan ini tidak lagi tersedia di daftar akun saat ini. Pilih akun lain atau kosongkan bidang ini.',
    loadingCopy: 'Memuat bagan akun…',
    errorCopy: 'Tidak dapat memuat bagan akun',
  },
])('AC-V24P-003: saved, loading/error and Finance states remain explicit in $language', async ({ language, savedCopy, draftCopy, loadingCopy, errorCopy }) => {
  await financeTestI18n.changeLanguage(language);
  h.get.mockResolvedValue({ inputVatAccount: '1100 - Legacy Input VAT', pph23PayableAccount: null, pph42PayableAccount: null });

  renderSetting();
  const savedField = await screen.findByRole('combobox', { name: language === 'id' ? 'Akun PPN Masukan' : 'Input VAT account' });
  expect(savedField).toHaveTextContent('1100 - Legacy Input VAT');
  // The shared picker field keeps the chosen record's distinguishing line (#3581), so the saved-value
  // copy shows in the field and, in full, in the paragraph beneath it. Both must say it.
  expect(await screen.findByText(savedCopy, { selector: 'p' })).toBeInTheDocument();
  expect(within(savedField).getByText(savedCopy)).toBeInTheDocument();
  expect(screen.queryByText(draftCopy)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: language === 'id' ? 'Simpan akun' : 'Save accounts' })).toBeDisabled();
  cleanup();

  h.listAccounts.mockReturnValue(new Promise(() => {}));
  renderSetting();
  const pendingField = await screen.findByRole('combobox', { name: language === 'id' ? 'Akun PPN Masukan' : 'Input VAT account' });
  expect(await screen.findByText(loadingCopy)).toBeInTheDocument();
  expect(pendingField).toHaveTextContent('1100 - Legacy Input VAT');
  expect(screen.queryByText(draftCopy)).not.toBeInTheDocument();
  cleanup();

  h.get.mockResolvedValue(NONE);
  h.listAccounts.mockResolvedValueOnce({
    accounts: [
      { account: '1160 - Input VAT', accountName: 'Input VAT', accountNumber: '1160', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false },
      { account: '1170 - Input VAT', accountName: 'Input VAT', accountNumber: '1170', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false },
      { account: '2150 - PPh 23 Payable', accountName: 'PPh 23 Payable', accountNumber: '2150', parentAccount: 'Tax Liabilities', rootType: 'Liability', isGroup: false, disabled: false },
      { account: '2160 - PPh 4(2) Payable', accountName: 'PPh 4(2) Payable', accountNumber: '2160', parentAccount: 'Tax Liabilities', rootType: 'Liability', isGroup: false, disabled: false },
    ],
    source: 'mirror',
  });
  const errorClient = renderSetting();
  const errorUser = userEvent.setup();
  const errorField = await screen.findByRole('combobox', { name: language === 'id' ? 'Akun PPN Masukan' : 'Input VAT account' });
  await errorUser.click(errorField);
  await errorUser.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  await act(async () => {
    errorClient.setQueryData(['uxs11', 'account-catalogue', 'fixture-org'], {
      accounts: [
        { account: '1170 - Input VAT', accountName: 'Input VAT', accountNumber: '1170', parentAccount: 'Current Assets', rootType: 'Asset', isGroup: false, disabled: false },
        { account: '2150 - PPh 23 Payable', accountName: 'PPh 23 Payable', accountNumber: '2150', parentAccount: 'Tax Liabilities', rootType: 'Liability', isGroup: false, disabled: false },
        { account: '2160 - PPh 4(2) Payable', accountName: 'PPh 4(2) Payable', accountNumber: '2160', parentAccount: 'Tax Liabilities', rootType: 'Liability', isGroup: false, disabled: false },
      ],
      source: 'mirror',
    });
  });
  expect(await screen.findByText(draftCopy)).toBeInTheDocument();
  h.listAccounts.mockRejectedValueOnce(new Error('Temporary chart read failure'));
  const readsBefore = h.listAccounts.mock.calls.length;
  await errorClient.invalidateQueries({ queryKey: ['uxs11', 'account-catalogue', 'fixture-org'] });
  await waitFor(() => expect(h.listAccounts.mock.calls.length).toBeGreaterThan(readsBefore));
  expect(screen.queryByText(errorCopy)).not.toBeInTheDocument();
  expect(errorField).toHaveTextContent('1160 - Input VAT');
  expect(screen.queryByText(draftCopy)).not.toBeInTheDocument();
  cleanup();

  h.canManage = false;
  h.listAccounts.mockClear();
  h.get.mockResolvedValue({ inputVatAccount: '1100 - Legacy Input VAT', pph23PayableAccount: null, pph42PayableAccount: null });
  renderSetting();
  expect(await screen.findByText('1100 - Legacy Input VAT')).toBeInTheDocument();
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /save accounts|simpan akun/i })).not.toBeInTheDocument();
  expect(h.listAccounts).not.toHaveBeenCalled();
});

it('stages tax choices, blocks Enter and prevents stale section writes', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><ToastProvider>
    <SettingsSaveProvider administration><OrgVendorTaxAccounts /><SettingsSaveAction /></SettingsSaveProvider>
  </ToastProvider></QueryClientProvider></MemoryRouter>);
  const user = userEvent.setup();
  const input = await screen.findByRole('combobox', { name: 'Input VAT account' });
  await user.click(input);
  await user.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  fireEvent.submit(input.closest('form')!);
  expect(screen.queryByRole('button', { name: 'Save accounts' })).not.toBeInTheDocument();
  expect(h.set).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  client.setQueryData(['org-vendor-tax-accounts', 'fixture-org'], { inputVatAccount: 'Remote VAT', pph23PayableAccount: null, pph42PayableAccount: null });
  await screen.findByText(/The saved accounts changed/);
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(input).toHaveTextContent('Remote VAT');
  expect(h.set).not.toHaveBeenCalled();
  await user.click(input);
  await user.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  const expected = { ...NONE, inputVatAccount: '1160 - Input VAT' };
  h.get.mockResolvedValue(expected);
  h.set.mockRejectedValueOnce(new Error('offline'));
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText('Some changes were not saved. Try again.');
  expect(input).toHaveTextContent('1160 - Input VAT');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument());
  expect(h.set).toHaveBeenCalledTimes(2);
  expect(h.set).toHaveBeenLastCalledWith(expected, { ...NONE, inputVatAccount: 'Remote VAT' });
});

it('retains a restricted tax draft and guards navigation after permission loss', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const leave = vi.fn();
  function Navigation() {
    const context = React.useContext(SettingsSaveContext)!;
    return <button onClick={() => context.guard(leave)}>Navigate away</button>;
  }
  const view = render(<MemoryRouter><QueryClientProvider client={client}><ToastProvider>
    <SettingsSaveProvider administration><OrgVendorTaxAccounts /><SettingsSaveAction /><Navigation /></SettingsSaveProvider>
  </ToastProvider></QueryClientProvider></MemoryRouter>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('combobox', { name: 'Input VAT account' }));
  await user.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  h.canManage = false;
  view.rerender(<MemoryRouter><QueryClientProvider client={client}><ToastProvider>
    <SettingsSaveProvider administration><OrgVendorTaxAccounts /><SettingsSaveAction /><Navigation /></SettingsSaveProvider>
  </ToastProvider></QueryClientProvider></MemoryRouter>);
  expect(await screen.findByText(/Your draft is kept/)).toBeInTheDocument();
  expect(screen.queryByText('1160 - Input VAT')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Navigate away' }));
  expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
  expect(leave).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Stay on this page' }));
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
  expect(h.set).not.toHaveBeenCalled();
});

it('allows a restricted standalone tax draft to be reset', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const element = <QueryClientProvider client={client}><ToastProvider><OrgVendorTaxAccounts /></ToastProvider></QueryClientProvider>;
  const view = render(element);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('combobox', { name: 'Input VAT account' }));
  await user.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  h.canManage = false;
  view.rerender(<QueryClientProvider client={client}><ToastProvider><OrgVendorTaxAccounts /></ToastProvider></QueryClientProvider>);
  expect(await screen.findByText(/Your draft is kept/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText(/Your draft is kept/)).not.toBeInTheDocument();
  expect(h.set).not.toHaveBeenCalled();
});

it('blocks repeated save after ACCOUNT_SETTING_CHANGED even when refresh returns the same values', async () => {
  h.get.mockResolvedValue(NONE);
  h.set.mockRejectedValueOnce({ code: 'ACCOUNT_SETTING_CHANGED' });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<FinanceI18nTestProvider><QueryClientProvider client={client}><ToastProvider><MemoryRouter>
    <SettingsSaveProvider administration><OrgVendorTaxAccounts /><SettingsSaveAction /></SettingsSaveProvider>
  </MemoryRouter></ToastProvider></QueryClientProvider></FinanceI18nTestProvider>);
  const user = userEvent.setup();
  const input = await screen.findByRole('combobox', { name: 'Input VAT account' });
  await user.click(input);
  await user.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText(/The setting or your access changed/)).toBeVisible();
  expect(screen.queryByText(/The saved accounts changed/)).not.toBeInTheDocument();
  expect(input).toHaveTextContent('1160 - Input VAT');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(h.set).toHaveBeenCalledTimes(1);
  // Changing another field must not clear the conflict block without Reset/reload.
  await user.click(screen.getByRole('combobox', { name: 'PPh 23 payable account' }));
  await user.click(await screen.findByRole('option', { name: /2150 - PPh 23 Payable/ }));
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText(/The setting or your access changed/)).not.toBeInTheDocument();
});

it('shows Indonesian recovery after ACCOUNT_SETTING_CHANGED when refresh returns the same values', async () => {
  await financeTestI18n.changeLanguage('id');
  h.get.mockResolvedValue(NONE);
  h.set.mockRejectedValueOnce({ code: 'ACCOUNT_SETTING_CHANGED' });
  renderSetting();
  const user = userEvent.setup();
  const input = await screen.findByRole('combobox', { name: 'Akun PPN Masukan' });
  await user.click(input);
  await user.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  await user.click(screen.getByRole('button', { name: 'Simpan akun' }));
  expect(await screen.findByText(/Pengaturan atau akses Anda berubah/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Simpan akun' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Muat ulang nilai tersimpan' })).toBeEnabled();
});

it('keeps edits and Reset reachable when refresh fails after ACCOUNT_SETTING_CHANGED', async () => {
  h.get.mockResolvedValueOnce(NONE).mockRejectedValueOnce(new Error('Network error'));
  h.set.mockRejectedValueOnce({ code: 'ACCOUNT_SETTING_CHANGED' });
  renderSetting();
  const user = userEvent.setup();
  const input = await screen.findByRole('combobox', { name: 'Input VAT account' });
  await user.click(input);
  await user.click(await screen.findByRole('option', { name: /1160 - Input VAT/ }));
  await user.click(screen.getByRole('button', { name: 'Save accounts' }));
  expect(await screen.findByText(/The setting or your access changed/)).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Input VAT account' })).toHaveTextContent('1160 - Input VAT');
  expect(screen.getByRole('button', { name: 'Save accounts' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reload saved values' })).toBeEnabled();
});
