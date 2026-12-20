import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n, financeTestI18nReady } from '@/test/financeI18nTestInstance';

const h = vi.hoisted(() => ({
  canManage: true,
  binding: null as { status: string } | null,
  bindingPending: false,
  bindingError: false,
  bindingRefetch: vi.fn(async () => undefined),
  ownership: [] as Array<{ externalTier: string; domain: string }>,
  ownershipPending: false,
  ownershipError: false,
  ownershipRefetch: vi.fn(async () => undefined),
  list: vi.fn(async (): Promise<Array<{ accountKey: string; erpAccount: string }>> => []),
  resolve: vi.fn(),
  clear: vi.fn(async () => undefined),
  save: vi.fn(async () => undefined),
  toast: vi.fn(),
}));
vi.mock('@/src/hooks/useErpnextBinding', () => ({ useErpnextBinding: () => ({
  data: h.binding, isPending: h.bindingPending, isError: h.bindingError, refetch: h.bindingRefetch,
}) }));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ({
  data: h.ownership, isPending: h.ownershipPending, isError: h.ownershipError, refetch: h.ownershipRefetch,
}) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  expensePostings: { listAccountMap: h.list },
  integrations: { saveExpenseAccount: h.save, clearExpenseAccount: h.clear, resolveExpenseAccount: h.resolve },
} }));
vi.mock('@/src/components/blocks/Toast', async (original) => {
  const actual = await original<typeof import('@/src/components/blocks/Toast')>();
  return { ...actual, useToast: () => ({ toast: h.toast }) };
});

import ExpenseAccountMap from './ExpenseAccountMap';

function renderMap() {
  return render(<FinanceI18nTestProvider><MemoryRouter><LocationProbe /><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider><ExpenseAccountMap /></ToastProvider>
  </QueryClientProvider></MemoryRouter></FinanceI18nTestProvider>);
}
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}{location.hash}</output>;
}

beforeEach(async () => {
  await financeTestI18nReady;
  await financeTestI18n.changeLanguage('en');
  h.binding = null;
  h.bindingPending = false;
  h.bindingError = false;
  h.ownership = [];
  h.ownershipPending = false;
  h.ownershipError = false;
  h.list.mockResolvedValue([]);
  h.resolve.mockReset().mockResolvedValue({ status: 'unknown' });
  h.save.mockClear().mockResolvedValue(undefined);
  h.clear.mockClear().mockResolvedValue(undefined);
  h.toast.mockClear();
  h.canManage = true;
});

describe('expense account readiness (AD-2, S-12)', () => {
  it('C1: a read-only viewer is told that only an Admin can change the expense account map', async () => {
    h.canManage = false;
    renderMap();
    expect(await screen.findByText('Expense account map')).toBeInTheDocument();
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
  });

  it('names connecting ERPNext only when the org is actually not connected', async () => {
    renderMap();
    expect(await screen.findByText('Connect ERPNext before mapping expense accounts.')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Open integrations' });
    expect(link).toHaveAttribute('href', '/administration/integrations');
    expect(screen.getAllByText('Not mapped').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Map Travel' })).toBeNull();
    await userEvent.click(link);
    expect(screen.getByTestId('location')).toHaveTextContent('/administration/integrations');
  });

  it('UX-080: an org that is connected but has expense posting switched off is told the missing step, never to connect again', async () => {
    h.binding = { status: 'active' };
    renderMap();
    expect(await screen.findByText(
      'Expense posting is off. Switch it on in Integrations, under ERPNext setup.',
    )).toBeInTheDocument();
    // The contradictory reconnect instruction is gone, the recovery doorway stays.
    expect(screen.queryByText('Connect ERPNext before mapping expense accounts.')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open integrations' })).toHaveAttribute('href', '/administration/integrations#erp-setup-domains');
    expect(screen.queryByRole('button', { name: 'Map Travel' })).toBeNull();
    expect(screen.getAllByText('Not mapped').length).toBeGreaterThan(0);
  });

  it('unknown is distinct: a failed readiness read says it could not check and offers its own retry', async () => {
    h.bindingError = true;
    renderMap();
    expect(await screen.findByText("Couldn't check whether expense posting is ready. Try checking again.")).toBeInTheDocument();
    const retry = screen.getByRole('button', { name: 'Check again' });
    await userEvent.click(retry);
    expect(h.bindingRefetch).toHaveBeenCalled();
    expect(h.ownershipRefetch).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Map Travel' })).toBeNull();
    expect(screen.queryByText('Connect ERPNext before mapping expense accounts.')).toBeNull();
  });

  it('incomplete is distinct while ready: the unmapped count is named with its consequence, and disappears when fully mapped', async () => {
    h.binding = { status: 'active' };
    h.ownership = [{ externalTier: 'erpnext', domain: 'expenses' }];
    h.list.mockResolvedValue([{ accountKey: 'employee_payable', erpAccount: 'Employee Payable - ABC' }]);
    const first = renderMap();
    expect(await screen.findByRole('button', { name: 'Map Travel' })).toBeEnabled();
    expect(screen.getByText('7 of 8 accounts are not mapped; a posting that needs one stops.')).toBeInTheDocument();
    expect(screen.getAllByText('Not mapped')).toHaveLength(7);

    first.unmount();
    // Full map — the incomplete line is gone, every row reads mapped and offers Change.
    const allKeys = ['employee_payable', 'employee_advance', 'project_direct_cost', 'Travel', 'Accommodation', 'Meals', 'Local transport', 'Other'];
    h.list.mockResolvedValue(allKeys.map((accountKey) => ({ accountKey, erpAccount: `${accountKey} - ABC` })));
    const { unmount } = renderMap();
    await screen.findByRole('button', { name: 'Change Travel' });
    expect(screen.queryByText(/accounts are not mapped/)).not.toBeInTheDocument();
    expect(screen.queryByText('Not mapped')).toBeNull();
    unmount();
  });

  it('uses a state-neutral integrations remedy for the external-set-company CONFIG_REJECTED AppError while preserving the account remedy', async () => {
    const { AppError } = await import('@/src/lib/appError');
    h.binding = { status: 'active' };
    h.ownership = [{ externalTier: 'erpnext', domain: 'expenses' }];
    h.save.mockRejectedValueOnce(new AppError('company binding refused', 'CONFIG_REJECTED'));
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Map Travel' }));
    await user.type(await screen.findByRole('textbox'), 'Travel');
    await user.click(screen.getByRole('button', { name: /Save account|Simpan akun/ }));
    // S-12: the org is connected, so a "connect ERPNext" refusal would contradict the Integrations
    // screen; the remedy names the connection setup instead.
    expect(await screen.findByText("Expense posting isn't ready right now, so the account was not saved. Check the ERPNext connection setup in Integrations.")).toBeInTheDocument();

    // A rejected save keeps the dialog open with the entry in place: retry from inside it.
    h.save.mockRejectedValueOnce(new AppError('account rejected', 'config-rejected'));
    await user.clear(screen.getByRole('textbox'));
    await user.type(screen.getByRole('textbox'), 'Travel');
    await user.click(screen.getByRole('button', { name: /Save account|Simpan akun/ }));
    expect(await screen.findByText('Check the account name and type in ERPNext, then try again. Your entry is kept.')).toBeInTheDocument();
  });

  /**
   * #2092 (WIG, Forms) — the ERP account name is an account CODE, not prose: no spellcheck
   * squiggle or autocorrect may rewrite it while it is typed.
   */
  it('#2092 AC1: the ERP account field drops spellcheck', async () => {
    h.binding = { status: 'active' };
    h.ownership = [{ externalTier: 'erpnext', domain: 'expenses' }];
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Map Travel' }));
    expect(await screen.findByRole('textbox', { name: /ERP account/i })).toHaveAttribute('spellcheck', 'false');
  });

  it('C1: a refusal with no account and no connection cause names neither, and never prints the server text', async () => {
    const { AppError } = await import('@/src/lib/appError');
    h.binding = { status: 'active' };
    h.ownership = [{ externalTier: 'erpnext', domain: 'expenses' }];
    // A Postgres refusal (its code is neither the binding's CONFIG_REJECTED nor the account rule's
    // config-rejected): the cause is unknown here, so the copy must not send the admin to the
    // ERPNext connection setup — that is the wrong-reason refusal this row repairs.
    h.save.mockRejectedValueOnce(new AppError('duplicate key value violates unique constraint', '23505'));
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Map Travel' }));
    await user.type(await screen.findByRole('textbox'), 'Travel');
    await user.click(screen.getByRole('button', { name: /Save account|Simpan akun/ }));

    expect(await screen.findByText('The account was not saved. Your entry is kept; try again.')).toBeInTheDocument();
    expect(screen.queryByText(/Check the ERPNext connection setup in Integrations/)).toBeNull();
    expect(screen.queryByText('duplicate key value violates unique constraint')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('Travel');
  });

  it('keeps one localized persistent error and the entry after an account refusal (AD-3)', async () => {
    h.binding = { status: 'active' };
    h.ownership = [{ externalTier: 'erpnext', domain: 'expenses' }];
    h.save.mockRejectedValueOnce(Object.assign(new Error('private diagnostic'), { code: 'config-rejected' }));
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Map Travel' }));
    await screen.findByRole('dialog');
    const field = await screen.findByRole('textbox');
    await user.type(field, 'Draft account');
    await user.click(screen.getByRole('button', { name: /Save account|Simpan akun/ }));
    expect(await screen.findByText('Couldn’t save the expense account')).toBeInTheDocument();
    expect(screen.getByText('Check the account name and type in ERPNext, then try again. Your entry is kept.')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue('Draft account');
    expect(screen.getAllByText('Couldn’t save the expense account')).toHaveLength(1);
    expect(h.toast).not.toHaveBeenCalledWith('Couldn’t save the expense account', expect.anything(), 'warning');
  });

  it('offers account mapping only when the connected expenses domain is active', async () => {
    h.binding = { status: 'active' };
    h.ownership = [{ externalTier: 'erpnext', domain: 'expenses' }];
    renderMap();
    expect(await screen.findByRole('button', { name: 'Map Travel' })).toBeEnabled();
    expect(screen.queryByText('Connect ERPNext before mapping expense accounts.')).toBeNull();
  });

  it('AC-EXP-130 the project direct-cost account is an eighth row an Admin maps under its own key', async () => {
    h.binding = { status: 'active' };
    h.ownership = [{ externalTier: 'erpnext', domain: 'expenses' }];
    const user = userEvent.setup();
    renderMap();
    await user.click(await screen.findByRole('button', { name: 'Map Project direct cost' }));
    await user.type(await screen.findByRole('textbox'), '  Project Direct Cost - ABC ');
    await user.click(screen.getByRole('button', { name: /Save account|Simpan akun/ }));
    await vi.waitFor(() => expect(h.save).toHaveBeenCalledWith({ operationId: expect.any(String), accountKey: 'project_direct_cost', erpAccount: 'Project Direct Cost - ABC', expectedAccount: null }));
    expect(screen.getAllByTestId('expense-account-row')).toHaveLength(8);
  });
});

function renderSection() {
  h.binding = { status: 'active' };
  h.ownership = [{ externalTier: 'erpnext', domain: 'expenses' }];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<FinanceI18nTestProvider><MemoryRouter><QueryClientProvider client={client}><ToastProvider>
    <SettingsSaveProvider administration><ExpenseAccountMap /><SettingsSaveAction /></SettingsSaveProvider>
  </ToastProvider></QueryClientProvider></MemoryRouter></FinanceI18nTestProvider>);
  return client;
}

it('stages mapping and removal and retries only the refused account', async () => {
  h.list.mockResolvedValue([{ accountKey: 'Meals', erpAccount: 'MEAL' }]);
  h.clear.mockRejectedValueOnce(new Error('refused'));
  renderSection();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Map Travel' }));
  await user.type(await screen.findByRole('textbox'), 'TRV');
  await user.click(screen.getByRole('button', { name: 'Apply account' }));
  await user.click(screen.getByRole('button', { name: 'Clear Meals' }));
  await user.click(screen.getByRole('button', { name: 'Clear' }));
  expect(h.save).not.toHaveBeenCalled();
  expect(h.clear).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.clear).toHaveBeenCalledWith('Meals', 'MEAL', expect.any(String)));
  expect(h.save).toHaveBeenCalledWith({ operationId: expect.any(String), accountKey: 'Travel', erpAccount: 'TRV', expectedAccount: null });
  await user.click(await screen.findByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.clear).toHaveBeenCalledTimes(2));
  expect(h.save).toHaveBeenCalledTimes(1);
});

it('blocks a staged clear after the account changes and allows reset', async () => {
  h.list.mockResolvedValue([{ accountKey: 'Meals', erpAccount: 'MEAL' }]);
  const client = renderSection();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Clear Meals' }));
  await user.click(screen.getByRole('button', { name: 'Clear' }));
  expect(h.clear).not.toHaveBeenCalled();
  client.setQueryData(['expense-account-map'], [{ accountKey: 'Meals', erpAccount: 'NEW' }]);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByText('NEW')).toBeVisible();
  expect(h.clear).not.toHaveBeenCalled();
});

it.each(['Change', 'Clear'])('protects the mapping seen when the %s dialog opened', async (action) => {
  h.list.mockResolvedValue([{ accountKey: 'Meals', erpAccount: 'OLD' }]);
  const client = renderSection();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: action + ' Meals' }));
  if (action === 'Change') await user.type(await screen.findByRole('textbox'), '-edit');
  client.setQueryData(['expense-account-map'], [{ accountKey: 'Meals', erpAccount: 'NEW' }]);
  await screen.findByText('NEW');
  await user.click(screen.getByRole('button', { name: action === 'Change' ? 'Apply account' : 'Clear' }));
  expect(await screen.findByRole('button', { name: 'Save changes' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByText('NEW')).toBeVisible();
  expect(h.save).not.toHaveBeenCalled();
  expect(h.clear).not.toHaveBeenCalled();
});

it('keeps a refused edit and refreshes the account after a concurrent server change', async () => {
  h.list.mockResolvedValue([{ accountKey: 'Meals', erpAccount: 'OLD' }]);
  h.save.mockRejectedValueOnce({ code: 'expense-account-changed' });
  renderSection();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Change Meals' }));
  await user.type(await screen.findByRole('textbox'), '-edit');
  await user.click(screen.getByRole('button', { name: 'Apply account' }));
  h.list.mockResolvedValue([{ accountKey: 'Meals', erpAccount: 'OTHER' }]);
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
  expect(h.save).toHaveBeenCalledWith({ operationId: expect.any(String), accountKey: 'Meals', erpAccount: 'OLD-edit', expectedAccount: 'OLD' });
  expect(screen.getByText('OLD-edit')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByText('OTHER')).toBeVisible();
});

it('checks the exact receipt after a lost clear response and does not repeat a committed write', async () => {
  h.list.mockResolvedValue([{ accountKey: 'Meals', erpAccount: 'OLD' }]);
  h.clear.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  h.resolve.mockResolvedValueOnce({ status: 'committed' });
  renderSection();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Clear Meals' }));
  await user.click(screen.getByRole('button', { name: 'Clear' }));
  h.list.mockResolvedValue([{ accountKey: 'Meals', erpAccount: 'LATER' }]);
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.resolve).toHaveBeenCalledTimes(1));
  const { operationId } = h.resolve.mock.calls[0][0];
  expect(h.clear).toHaveBeenCalledWith('Meals', 'OLD', operationId);
  expect(h.resolve).toHaveBeenCalledWith({ accountKey: 'Meals', erpAccount: null, expectedAccount: 'OLD', operationId });
  expect(await screen.findByText('LATER')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();
  expect(h.clear).toHaveBeenCalledTimes(1);
});

it('uses the same operation when a saved account is retried after an inconclusive lookup', async () => {
  h.save.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  h.resolve.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  renderSection();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Map Travel' }));
  await user.type(await screen.findByRole('textbox'), 'TRV');
  await user.click(screen.getByRole('button', { name: 'Apply account' }));
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText(/Could not confirm/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.save).toHaveBeenCalledTimes(2));
  expect(h.save.mock.calls[0]).toEqual(h.save.mock.calls[1]);
  expect(h.resolve.mock.calls[0][0].operationId).toMatch(/^[a-f0-9-]{36}$/);
});

it('checks a late receipt without repeating the write when the map already changed', async () => {
  h.save.mockRejectedValueOnce({ code: 'INTERNAL_ERROR' });
  h.resolve.mockResolvedValueOnce({ status: 'unknown' }).mockResolvedValueOnce({ status: 'committed' });
  renderSection();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Map Travel' }));
  await user.type(await screen.findByRole('textbox'), 'TRV');
  await user.click(screen.getByRole('button', { name: 'Apply account' }));
  h.list.mockResolvedValue([{ accountKey: 'Travel', erpAccount: 'TRV' }]);
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText(/The saved account has changed/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull());
  expect(h.save).toHaveBeenCalledTimes(1);
  expect(h.resolve.mock.calls[1]).toEqual(h.resolve.mock.calls[0]);
});

it('preserves a version refusal without retrying an older unguarded action', async () => {
  h.save.mockRejectedValueOnce({ code: 'BAD_REQUEST' });
  renderSection();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Map Travel' }));
  await user.type(await screen.findByRole('textbox'), 'TRV');
  await user.click(screen.getByRole('button', { name: 'Apply account' }));
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText(/Refresh the page/)).toBeVisible();
  expect(h.resolve).not.toHaveBeenCalled();
  expect(h.save).toHaveBeenCalledTimes(1);
});

it.each([
  ['FORBIDDEN', 'Your access to change expense accounts was refused.'],
  ['42501', 'Your access to change expense accounts was refused.'],
  ['feature_off', 'Expense posting is off.'],
])('reports a direct %s refusal without implying that a save is unconfirmed', async (code, message) => {
  h.save.mockRejectedValueOnce({ code });
  renderSection();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Map Travel' }));
  await user.type(await screen.findByRole('textbox'), 'TRV');
  await user.click(screen.getByRole('button', { name: 'Apply account' }));
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  const refusal = await screen.findByText((text, element) => element?.getAttribute('role') === 'alert' && text.includes(message));
  expect(refusal).not.toHaveTextContent(/original request|confirmation/i);
  expect(screen.getByText('TRV')).toBeVisible();
  expect(h.resolve).not.toHaveBeenCalled();
});

it.each([
  ['FORBIDDEN', 'Your access to change expense accounts was refused.'],
  ['42501', 'Your access to change expense accounts was refused.'],
  ['BAD_REQUEST', 'The request was refused'],
  ['22023', 'The request was refused'],
  ['feature_off', 'Expense posting is off'],
  ['CONFIG_REJECTED', "Expense posting isn't ready"],
])('keeps the original uncertain operation after a %s receipt refusal', async (code, message) => {
  h.save.mockRejectedValueOnce(new TypeError('offline'));
  h.resolve.mockRejectedValueOnce({ code });
  renderSection();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Map Travel' }));
  await user.type(await screen.findByRole('textbox'), 'TRV');
  await user.click(screen.getByRole('button', { name: 'Apply account' }));
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText((text, element) => element?.getAttribute('role') === 'alert' && text.includes(message))).toBeVisible();
  expect(screen.getByText('TRV')).toBeVisible();
  h.resolve.mockResolvedValueOnce({ status: 'committed' });
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull());
  expect(h.save).toHaveBeenCalledTimes(1);
  expect(h.resolve.mock.calls[1]).toEqual(h.resolve.mock.calls[0]);
});

it('explains a changed mapping with an unknown receipt and only checks the original request', async () => {
  h.save.mockRejectedValueOnce({ code: 'INTERNAL_ERROR' });
  h.resolve.mockResolvedValue({ status: 'unknown' });
  renderSection();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Map Travel' }));
  await user.type(await screen.findByRole('textbox'), 'TRV');
  await user.click(screen.getByRole('button', { name: 'Apply account' }));
  h.list.mockResolvedValue([{ accountKey: 'Travel', erpAccount: 'OTHER' }]);
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText(/The saved account has changed/)).toHaveAttribute('role', 'alert');
  expect(screen.getByText(/The saved account has changed/)).toHaveTextContent('Undo');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.resolve).toHaveBeenCalledTimes(2));
  expect(h.save).toHaveBeenCalledTimes(1);
  expect(h.resolve.mock.calls[1]).toEqual(h.resolve.mock.calls[0]);
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(screen.getByText('OTHER')).toBeVisible();
});

it('announces changed and unconfirmed recovery in Indonesian', async () => {
  const { default: administration } = await import('@/public/locales/id/administration.json');
  financeTestI18n.addResourceBundle('id', 'administration', administration, true, true);
  await financeTestI18n.changeLanguage('id');
  h.save.mockRejectedValueOnce(new TypeError('offline'));
  h.resolve.mockResolvedValue({ status: 'unknown' });
  renderSection();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /Travel|Perjalanan/ }));
  await user.type(await screen.findByRole('textbox'), 'TRV');
  await user.click(screen.getByRole('button', { name: /Terapkan akun/ }));
  h.list.mockResolvedValue([{ accountKey: 'Travel', erpAccount: 'OTHER' }]);
  await user.click(screen.getByRole('button', { name: /Simpan perubahan/ }));
  expect(await screen.findByText(/Akun tersimpan telah berubah/)).toHaveAttribute('role', 'alert');
  expect(screen.getByText(/Akun tersimpan telah berubah/)).toHaveTextContent('batalkan edit');
});
