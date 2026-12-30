import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
/** AC-TX-008 (#2712): Administration › Terminology › Role names. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

const permissions = vi.hoisted(() => ({ write: true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => permissions.write }));
const save = vi.fn().mockResolvedValue(undefined);
const reset = vi.fn().mockResolvedValue(undefined);
vi.mock('@/src/lib/db/orgRoleNames', async (orig) => ({
  ...(await orig<typeof import('@/src/lib/db/orgRoleNames')>()),
  listOrgRoleNames: vi.fn().mockResolvedValue({ en: { storekeeper: 'Yard Lead' } }),
  saveOrgRoleName: (...a: unknown[]) => save(...a),
  resetOrgRoleName: (...a: unknown[]) => reset(...a),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));

import { listOrgRoleNames } from '@/src/lib/db/orgRoleNames';
import AdministrationRoleNames from './AdministrationRoleNames';
import { BUILT_IN_ROLES } from '@/src/auth/builtInRoles';

const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider><SettingsSaveProvider><SettingsSaveAction /><AdministrationRoleNames /></SettingsSaveProvider></ToastProvider>
    </QueryClientProvider>,
  );

describe('AC-TX-008 role names screen', () => {
  beforeEach(() => { vi.clearAllMocks(); permissions.write = true; });
  it('#2813 shows the stored wording after the second language fails to save', async () => {
    save.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Failed to fetch'));
    wrap();
    await screen.findByTestId('role-name-card-storekeeper');
    const english = within(screen.getByTestId('role-name-row-storekeeper-en')).getByRole('textbox', { name: 'Name' });
    const bahasa = within(screen.getByTestId('role-name-row-storekeeper-id')).getByRole('textbox', { name: 'Name' });
    expect(english).toHaveValue('Yard Lead');
    vi.mocked(listOrgRoleNames).mockResolvedValueOnce({ en: { storekeeper: 'Yard Supervisor' } });
    await userEvent.clear(english);
    await userEvent.type(english, 'Yard Supervisor');
    await userEvent.type(bahasa, 'Pengawas');
    const saveButton = screen.getByRole('button', { name: 'Save' });
    await userEvent.click(saveButton);
    await waitFor(() => expect(bahasa).toHaveValue(''));
    expect(english).toHaveValue('Yard Supervisor');
    await waitFor(() => expect(saveButton).toBeDisabled());
  });
  it('lists every built-in role with both languages', async () => {
    wrap();
    await screen.findByTestId('role-name-card-storekeeper');
    expect(screen.getAllByTestId(/^role-name-card-/)).toHaveLength(BUILT_IN_ROLES.length);
    expect(screen.getAllByTestId(/^role-name-row-/)).toHaveLength(BUILT_IN_ROLES.length * 2);
  });
  it('shows an override, saves an edit with key, language and name', async () => {
    wrap();
    const row = await screen.findByTestId('role-name-row-storekeeper-en');
    const input = row.querySelector('input') as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('Yard Lead'));
    expect(input).toBeEnabled();
    await userEvent.clear(input);
    await userEvent.type(input, 'Yard Chief');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ roleKey: 'storekeeper', locale: 'en', name: 'Yard Chief' }));
    expect(save).toHaveBeenCalledTimes(1);
  });
  it('resets a role; a role without an override cannot be reset', async () => {
    wrap();
    const row = await screen.findByTestId('role-name-row-storekeeper-en');
    await waitFor(() => expect((row.querySelector('input') as HTMLInputElement).value).toBe('Yard Lead'));
    await userEvent.click(within(screen.getByTestId('role-name-card-storekeeper')).getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(reset).toHaveBeenCalledWith('storekeeper', 'en'));
    expect(within(screen.getByTestId('role-name-card-buyer')).getByRole('button', { name: 'Reset' })).toBeDisabled();
  });
  it('blocks a name over 60 characters (input is length-bounded)', async () => {
    wrap();
    const row = await screen.findByTestId('role-name-row-buyer-id');
    expect((row.querySelector('input') as HTMLInputElement).maxLength).toBe(60);
  });
  it('gives a read-only viewer no controls', async () => {
    permissions.write = false;
    wrap();
    const row = await screen.findByTestId('role-name-row-buyer-en');
    expect(screen.getByTestId('role-name-card-buyer').querySelectorAll('button')).toHaveLength(0);
    expect((row.querySelector('input') as HTMLInputElement).disabled).toBe(true);
  });
});

it('stages reset and keeps a failed role-name edit for retry', async () => {
  const { MemoryRouter } = await import('react-router');
  permissions.write = true;
  save.mockReset().mockRejectedValueOnce(new Error('Save refused')).mockResolvedValue(undefined);
  reset.mockReset().mockResolvedValue(undefined);
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><ToastProvider><SettingsSaveProvider administration><SettingsSaveAction /><AdministrationRoleNames /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  const card = await screen.findByTestId('role-name-card-storekeeper');
  const input = within(card).getAllByRole('textbox')[0];
  await userEvent.click(within(card).getByRole('button', { name: 'Reset' }));
  expect(reset).not.toHaveBeenCalled();
  await userEvent.type(input, 'New name');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Some changes were not saved. Try again.')).toBeVisible();
  expect(input).toHaveValue('New name');
});

it('marks a staged role name and clears the mark on the section Reset without writing', async () => {
  const { MemoryRouter } = await import('react-router');
  permissions.write = true;
  save.mockReset().mockResolvedValue(undefined);
  reset.mockReset().mockResolvedValue(undefined);
  vi.mocked(listOrgRoleNames).mockResolvedValue({ en: { storekeeper: 'Yard Lead' } });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><ToastProvider><SettingsSaveProvider administration><SettingsSaveAction /><AdministrationRoleNames /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  const row = await screen.findByTestId('role-name-row-storekeeper-en');
  const input = within(row).getByRole('textbox', { name: 'Name' });
  await waitFor(() => expect(input).toHaveValue('Yard Lead'));
  await userEvent.clear(input);
  await userEvent.type(input, 'Yard Chief');
  expect(within(row).getByText('Changed')).toBeVisible();
  expect(save).not.toHaveBeenCalled();
  await userEvent.click(within(screen.getByTestId('form-footer')).getByRole('button', { name: 'Reset' }));
  expect(within(row).queryByText('Changed')).not.toBeInTheDocument();
  expect(input).toHaveValue('Yard Lead');
  expect(save).not.toHaveBeenCalled();
});

it.each([[true, 'Typed'], [false, 'Remote']])('#2989 a refetch under a typed role name, Administration %s: the field reads %s', async (administration, expected) => {
  const { MemoryRouter } = await import('react-router');
  permissions.write = true;
  vi.mocked(listOrgRoleNames).mockResolvedValue({ en: { storekeeper: 'Yard Lead' }, id: { storekeeper: 'Kepala' } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider administration={administration}><SettingsSaveAction /><AdministrationRoleNames /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  await screen.findByTestId('role-name-row-storekeeper-en');
  const field = (locale: string) => within(screen.getByTestId(`role-name-row-storekeeper-${locale}`)).getByRole('textbox', { name: 'Name' });
  await userEvent.clear(field('en'));
  await userEvent.type(field('en'), 'Typed');
  vi.mocked(listOrgRoleNames).mockResolvedValue({ en: { storekeeper: 'Remote' }, id: { storekeeper: 'Baru' } });
  await act(() => client.invalidateQueries());
  await waitFor(() => expect(field('id')).toHaveValue('Baru'));
  expect(field('en')).toHaveValue(expected);
});
