import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

const permissions = vi.hoisted(() => ({ write: true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => permissions.write }));

const save = vi.fn().mockResolvedValue(undefined);
const reset = vi.fn().mockResolvedValue(undefined);
vi.mock('@/src/lib/db/orgTerminology', async (orig) => ({
  ...(await orig<typeof import('@/src/lib/db/orgTerminology')>()),
  listOrgTerminology: vi.fn().mockResolvedValue({ en: { workOrder: { singular: 'Job card', plural: 'Job cards' } } }),
  saveOrgTerm: (...a: unknown[]) => save(...a),
  resetOrgTerm: (...a: unknown[]) => reset(...a),
}));
vi.mock('@/src/lib/db/orgRoleNames', async (orig) => ({
  ...(await orig<typeof import('@/src/lib/db/orgRoleNames')>()),
  listOrgRoleNames: vi.fn().mockResolvedValue({}),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));

import { listOrgTerminology } from '@/src/lib/db/orgTerminology';
import AdministrationTerminology from './AdministrationTerminology';
import { TERM_KEYS } from '@/src/lib/i18n/orgTerms';

const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider><SettingsSaveProvider><SettingsSaveAction />
        <AdministrationTerminology />
      </SettingsSaveProvider></ToastProvider>
    </QueryClientProvider>,
  );

describe('AC-TERM-004 Administration › Terminology', () => {
  beforeEach(() => { vi.clearAllMocks(); permissions.write = true; });
  it('no sentence under the title explains the terms', async () => {
    wrap();
    await screen.findByTestId('term-card-workOrder');
    expect(screen.queryByText(/Rename terms across the portal/)).not.toBeInTheDocument();
  });

  it('shows one shared set of language headers and four fields per term', async () => {
    wrap();
    const card = await screen.findByTestId('term-card-workOrder');
    expect(screen.getAllByText('English singular')).toHaveLength(1);
    expect(screen.getAllByText('Indonesian plural')).toHaveLength(1);
    expect(within(card).getAllByRole('textbox')).toHaveLength(4);
    const columns = 'md:grid-cols-[minmax(0,0.18fr)_minmax(0,0.82fr)]';
    expect(card.querySelector('[data-slot="setting-row"]')).toHaveClass(columns);
    expect(screen.getByText('English singular').parentElement?.parentElement?.parentElement).toHaveClass(columns);
    expect(within(card).getByText('Shown in work order screens.')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Reset' })).toHaveClass('underline');
  });
  it('#2813 shows the stored wording after the second language fails to save', async () => {
    save.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Failed to fetch'));
    wrap();
    await screen.findByTestId('term-card-workOrder');
    const english = within(screen.getByTestId('term-row-workOrder-en')).getByRole('textbox', { name: 'Singular' });
    const bahasa = within(screen.getByTestId('term-row-workOrder-id')).getByRole('textbox', { name: 'Singular' });
    expect(english).toHaveValue('Job card');
    vi.mocked(listOrgTerminology).mockResolvedValueOnce({ en: { workOrder: { singular: 'Job sheet', plural: 'Job sheets' } } });
    fireEvent.change(english, { target: { value: 'Job sheet' } });
    fireEvent.change(bahasa, { target: { value: 'Pengawas' } });
    const saveButton = screen.getByText('Save', { selector: 'button' });
    fireEvent.click(saveButton);
    await waitFor(() => expect(bahasa).toHaveValue(''));
    expect(english).toHaveValue('Job sheet');
    await waitFor(() => expect(saveButton).toBeDisabled());
  });
  it('AC-TR-002 lists a card, with its default wording in both languages, for every registry term', async () => {
    wrap();
    await screen.findByTestId('term-card-workOrder');
    for (const key of TERM_KEYS) {
      expect(screen.getByTestId(`term-card-${key}`)).toBeTruthy();
      expect(screen.getByTestId(`term-row-${key}-id`)).toBeTruthy();
    }
    expect(screen.getByTestId('term-card-billingStep').textContent).toContain('billing step');
  });
  it('shows terminology without write controls to a read-only viewer', async () => {
    permissions.write = false;
    wrap();
    const row = await screen.findByTestId('term-row-workOrder-en');
    await waitFor(() => expect((row.querySelector('input') as HTMLInputElement).value).toBe('Job card'));
    expect(screen.getByTestId('term-card-workOrder').querySelectorAll('button')).toHaveLength(0);
    expect((row.querySelector('input') as HTMLInputElement).disabled).toBe(true);
  });
  it('shows the saved override and saves an edit for one language with the page\'s single Save', async () => {
    wrap();
    const row = await screen.findByTestId('term-row-workOrder-en');
    const singular = row.querySelector('input') as HTMLInputElement;
    await waitFor(() => expect(singular.value).toBe('Job card'));
    fireEvent.change(singular, { target: { value: 'SPK' } });
    fireEvent.click(screen.getByText('Save', { selector: 'button' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ key: 'workOrder', locale: 'en', singular: 'SPK' })));
    expect(save).toHaveBeenCalledTimes(1);
  });
  it('one page Save covers both languages', async () => {
    wrap();
    await screen.findByTestId('term-card-workOrder');
    expect(screen.getAllByText('Save', { selector: 'button' })).toHaveLength(1);
    const bahasa = within(screen.getByTestId('term-row-workOrder-id')).getAllByRole('textbox')[0];
    fireEvent.change(bahasa, { target: { value: 'Perintah Kerja' } });
    fireEvent.click(screen.getByText('Save', { selector: 'button' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ key: 'workOrder', locale: 'id', singular: 'Perintah Kerja' })));
  });
  it('resets the term back to the default wording', async () => {
    wrap();
    const card = await screen.findByTestId('term-card-workOrder');
    await waitFor(() => expect((screen.getByTestId('term-row-workOrder-en').querySelector('input') as HTMLInputElement).value).toBe('Job card'));
    await userEvent.click(within(card).getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(reset).toHaveBeenCalledWith('workOrder', 'en'));
  });
  it('offers the role names on the same screen, one switch away', async () => {
    wrap();
    await userEvent.click(await screen.findByRole('button', { name: 'Role names' }));
    expect(await screen.findByTestId('role-name-card-storekeeper')).toBeInTheDocument();
  });
  it('T2 #3478: renders the terms inside a SettingsSection, one SettingRow per term', async () => {
    const { container } = wrap();
    await screen.findByTestId('term-card-workOrder');
    expect(container.querySelector('[data-settings-section]')).not.toBeNull();
    expect(container.querySelectorAll('[data-slot="setting-row"]').length).toBeGreaterThanOrEqual(TERM_KEYS.length);
    expect(screen.getByRole('heading', { level: 2, name: 'Terms' })).toBeInTheDocument();
  });
});

it('retains failed terminology edits and guards the role view until discard', async () => {
  const { MemoryRouter } = await import('react-router');
  save.mockRejectedValueOnce(new Error('Save refused'));
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><ToastProvider><SettingsSaveProvider administration><SettingsSaveAction /><AdministrationTerminology /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  const row = await screen.findByTestId('term-row-workOrder-en');
  const singular = within(row).getByRole('textbox', { name: 'Singular' });
  fireEvent.change(singular, { target: { value: 'Draft wording' } });
  fireEvent.click(within(screen.getByTestId('form-footer')).getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Some changes were not saved. Try again.')).toBeVisible();
  expect(singular).toHaveValue('Draft wording');
  fireEvent.click(within(screen.getByRole('group', { name: 'What to rename' })).getByRole('button', { name: 'Role names' }));
  const dialog = screen.getByRole('alertdialog');
  expect(dialog).toBeVisible();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
  expect(await screen.findByTestId('role-name-card-storekeeper')).toBeVisible();
});

it('retries only the failed language after a partial terminology save', async () => {
  const { MemoryRouter } = await import('react-router');
  permissions.write = true;
  save.mockReset().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Save refused')).mockResolvedValue(undefined);
  vi.mocked(listOrgTerminology).mockReset().mockResolvedValueOnce({ en: { workOrder: { singular: 'Job card', plural: 'Job cards' } } }).mockResolvedValue({ en: { workOrder: { singular: 'Job sheet', plural: 'Job cards' } } });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><ToastProvider><SettingsSaveProvider administration><SettingsSaveAction /><AdministrationTerminology /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  const en = within(await screen.findByTestId('term-row-workOrder-en')).getByRole('textbox', { name: 'Singular' });
  const id = within(screen.getByTestId('term-row-workOrder-id')).getByRole('textbox', { name: 'Singular' });
  fireEvent.change(en, { target: { value: 'Job sheet' } });
  fireEvent.change(id, { target: { value: 'Pengawas' } });
  fireEvent.click(within(screen.getByTestId('form-footer')).getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Some changes were not saved. Try again.')).toBeVisible();
  expect(id).toHaveValue('Pengawas');
  fireEvent.click(within(screen.getByTestId('form-footer')).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(3));
  expect(save.mock.calls[2][0]).toMatchObject({ locale: 'id', singular: 'Pengawas' });
});

it('stages restoring a term to its default until Save changes', async () => {
  const { MemoryRouter } = await import('react-router');
  permissions.write = true;
  reset.mockReset().mockResolvedValue(undefined);
  vi.mocked(listOrgTerminology).mockReset().mockResolvedValue({ en: { workOrder: { singular: 'Job card', plural: 'Job cards' } } });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><SettingsSaveProvider administration><SettingsSaveAction /><AdministrationTerminology /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  const card = await screen.findByTestId('term-card-workOrder');
  fireEvent.click(within(card).getByRole('button', { name: 'Reset' }));
  expect(reset).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByTestId('form-footer')).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(reset).toHaveBeenCalledWith('workOrder', 'en'));
});

it('clears a saved single-form term after the server fills its plural', async () => {
  const { MemoryRouter } = await import('react-router');
  permissions.write = true;
  save.mockReset().mockResolvedValue(undefined);
  vi.mocked(listOrgTerminology).mockReset().mockResolvedValueOnce({}).mockResolvedValue({ en: { workOrder: { singular: 'Ticket', plural: 'Ticket' } } });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><SettingsSaveProvider administration><SettingsSaveAction /><AdministrationTerminology /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  const en = within(await screen.findByTestId('term-row-workOrder-en')).getByRole('textbox', { name: 'Singular' });
  fireEvent.change(en, { target: { value: 'Ticket' } });
  fireEvent.click(within(screen.getByTestId('form-footer')).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByTestId('form-footer')).not.toBeInTheDocument());
  await waitFor(() => expect(within(screen.getByTestId('term-row-workOrder-en')).getByRole('textbox', { name: 'Plural' })).toHaveValue('Ticket'));
});

it('admin saves materialRequest and imprest in both languages, then resets only those terms through the real controls while retaining an unrelated override', async () => {
  const { MemoryRouter } = await import('react-router');
  permissions.write = true;
  type Stored = { en: Record<string, { singular: string; plural: string }>; id: Record<string, { singular: string; plural: string }> };
  const store: Stored = { en: { workOrder: { singular: 'Job card', plural: 'Job cards' } }, id: {} };
  vi.mocked(listOrgTerminology).mockReset().mockImplementation(async () => JSON.parse(JSON.stringify(store)) as Stored);
  save.mockReset().mockImplementation(async (input: { key: string; locale: 'en' | 'id'; singular: string; plural: string }) => {
    store[input.locale][input.key] = { singular: input.singular, plural: input.plural };
  });
  reset.mockReset().mockImplementation(async (key: string, locale: 'en' | 'id') => {
    delete store[locale][key];
  });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><ToastProvider><SettingsSaveProvider administration><SettingsSaveAction /><AdministrationTerminology /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);

  const fill = (key: 'materialRequest' | 'imprest', en: [string, string], id: [string, string]) => {
    const enRow = screen.getByTestId(`term-row-${key}-en`);
    const idRow = screen.getByTestId(`term-row-${key}-id`);
    fireEvent.change(within(enRow).getByRole('textbox', { name: 'Singular' }), { target: { value: en[0] } });
    fireEvent.change(within(enRow).getByRole('textbox', { name: 'Plural' }), { target: { value: en[1] } });
    fireEvent.change(within(idRow).getByRole('textbox', { name: 'Singular' }), { target: { value: id[0] } });
    fireEvent.change(within(idRow).getByRole('textbox', { name: 'Plural' }), { target: { value: id[1] } });
  };
  await screen.findByTestId('term-card-materialRequest');
  fill('materialRequest', ['Material order', 'Material orders'], ['Pesanan material', 'Pesanan material']);
  fill('imprest', ['Field float', 'Field floats'], ['Dana lapangan', 'Dana lapangan']);
  fireEvent.click(within(screen.getByTestId('form-footer')).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(4));
  expect(save).toHaveBeenCalledWith({ key: 'materialRequest', locale: 'en', singular: 'Material order', plural: 'Material orders' });
  expect(save).toHaveBeenCalledWith({ key: 'materialRequest', locale: 'id', singular: 'Pesanan material', plural: 'Pesanan material' });
  expect(save).toHaveBeenCalledWith({ key: 'imprest', locale: 'en', singular: 'Field float', plural: 'Field floats' });
  expect(save).toHaveBeenCalledWith({ key: 'imprest', locale: 'id', singular: 'Dana lapangan', plural: 'Dana lapangan' });
  await waitFor(() => expect(screen.queryByTestId('form-footer')).not.toBeInTheDocument());
  expect(store.en.workOrder).toEqual({ singular: 'Job card', plural: 'Job cards' });

  fireEvent.click(within(screen.getByTestId('term-card-materialRequest')).getByRole('button', { name: 'Reset' }));
  fireEvent.click(within(screen.getByTestId('term-card-imprest')).getByRole('button', { name: 'Reset' }));
  fireEvent.click(within(screen.getByTestId('form-footer')).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(reset).toHaveBeenCalledTimes(4));
  expect(reset).toHaveBeenCalledWith('materialRequest', 'en');
  expect(reset).toHaveBeenCalledWith('materialRequest', 'id');
  expect(reset).toHaveBeenCalledWith('imprest', 'en');
  expect(reset).toHaveBeenCalledWith('imprest', 'id');
  expect(reset).not.toHaveBeenCalledWith('workOrder', 'en');
  await waitFor(() => expect(screen.queryByTestId('form-footer')).not.toBeInTheDocument());
  expect(store).toEqual({ en: { workOrder: { singular: 'Job card', plural: 'Job cards' } }, id: {} });
  expect(within(screen.getByTestId('term-row-materialRequest-id')).getByRole('textbox', { name: 'Singular' })).toHaveValue('');
  expect(within(screen.getByTestId('term-row-imprest-id')).getByRole('textbox', { name: 'Singular' })).toHaveValue('');
  expect(within(screen.getByTestId('term-row-workOrder-en')).getByRole('textbox', { name: 'Singular' })).toHaveValue('Job card');
  expect(within(screen.getByTestId('term-card-materialRequest')).getByRole('button', { name: 'Reset' })).toBeDisabled();
  expect(within(screen.getByTestId('term-card-imprest')).getByRole('button', { name: 'Reset' })).toBeDisabled();
  expect(within(screen.getByTestId('term-card-workOrder')).getByRole('button', { name: 'Reset' })).toBeEnabled();
});

it('marks a staged term field and clears the mark on the section Reset without writing', async () => {
  const { MemoryRouter } = await import('react-router');
  permissions.write = true;
  save.mockReset().mockResolvedValue(undefined);
  vi.mocked(listOrgTerminology).mockReset().mockResolvedValue({ en: { workOrder: { singular: 'Job card', plural: 'Job cards' } } });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><ToastProvider><SettingsSaveProvider administration><SettingsSaveAction /><AdministrationTerminology /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  const row = await screen.findByTestId('term-row-workOrder-en');
  const singular = within(row).getByRole('textbox', { name: 'Singular' });
  await waitFor(() => expect(singular).toHaveValue('Job card'));
  fireEvent.change(singular, { target: { value: 'Job sheet' } });
  expect(within(row).getByText('Changed')).toBeVisible();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByTestId('form-footer')).getByRole('button', { name: 'Reset' }));
  expect(within(row).queryByText('Changed')).not.toBeInTheDocument();
  expect(singular).toHaveValue('Job card');
  expect(save).not.toHaveBeenCalled();
});

describe('#2989 a refetch that lands under typed terms', () => {
  const mount = async (administration: boolean) => {
    const { MemoryRouter } = await import('react-router');
    permissions.write = true;
    vi.mocked(listOrgTerminology).mockResolvedValue({ en: { workOrder: { singular: 'Job card', plural: 'Job cards' } }, id: { workOrder: { singular: 'Kartu', plural: 'Kartu' } } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<MemoryRouter><QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider administration={administration}><SettingsSaveAction /><AdministrationTerminology /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
    const field = (locale: string, name: string) => within(screen.getByTestId(`term-row-workOrder-${locale}`)).getByRole('textbox', { name });
    await screen.findByTestId('term-card-workOrder');
    fireEvent.change(field('en', 'Singular'), { target: { value: 'Typed' } });
    vi.mocked(listOrgTerminology).mockResolvedValue({ en: { workOrder: { singular: 'Remote', plural: 'Remotes' } }, id: { workOrder: { singular: 'Baru', plural: 'Baru-baru' } } });
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(field('id', 'Singular')).toHaveValue('Baru'));
    return field;
  };
  it('Administration keeps the whole edited language and follows the other one', async () => {
    const field = await mount(true);
    expect(field('en', 'Singular')).toHaveValue('Typed');
    expect(field('en', 'Plural')).toHaveValue('Job cards');
    expect(field('id', 'Plural')).toHaveValue('Baru-baru');
  });
  it('the standalone card takes the stored wording', async () => {
    const field = await mount(false);
    expect(field('en', 'Singular')).toHaveValue('Remote');
    expect(field('en', 'Plural')).toHaveValue('Remotes');
  });
});
