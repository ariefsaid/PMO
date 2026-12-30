/** #2614 — Administration › Document types and warning days: states, writes, Admin-only, Bahasa. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AuthContext, type Role } from '@/src/auth/AuthContext';
import { BahasaProvider } from '@/test/bahasa';

const h = vi.hoisted(() => ({
  role: 'Admin' as string,
  effectiveRole: null as string | null,
  builtInRole: null as string | null,
  types: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  days: { data: [30, 14, 7] as number[] | undefined, isError: false, refetch: vi.fn() },
  create: vi.fn(), update: vi.fn(), archive: vi.fn(), setDays: vi.fn(),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1', built_in_role: h.builtInRole } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role as Role, effectiveRole: (h.effectiveRole ?? h.role) as Role }) }));
vi.mock('@/src/hooks/useDocumentExpiry', () => ({
  useAdminDocumentTypes: () => h.types,
  useDocumentWarningDays: () => h.days,
  useDocumentTypeMutations: () => ({ create: { mutateAsync: h.create }, update: { mutateAsync: h.update }, archive: { mutateAsync: h.archive, isPending: false } }),
  useSetDocumentWarningDays: () => ({ mutate: h.setDays, mutateAsync: h.setDays, isPending: false }),
}));
import DocumentTypes from './DocumentTypes';
import { Link, MemoryRouter } from 'react-router';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import { parseWarningDays } from '@/src/lib/db/documentExpiry';

const type = (over: Record<string, unknown> = {}) => ({ id: 't1', name: 'Safety passport', applies_to: 'person', is_medical: false, notify_roles: ['Admin'], notify_person: false, ...over });
const renderIt = (wrap = false) => {
  const tree = (
    <AuthContext.Provider value={{ currentUser: { id: 'u1', org_id: 'org-1', built_in_role: h.builtInRole }, role: h.role } as never}>
      <ToastProvider><DocumentTypes /></ToastProvider>
    </AuthContext.Provider>
  );
  return render(wrap ? <BahasaProvider>{tree}</BahasaProvider> : tree);
};

describe('Document types screen (#2614)', () => {
  beforeEach(() => {
    h.role = 'Admin';
    h.effectiveRole = null;
    h.builtInRole = null;
    h.types = { data: [type()], isPending: false, isError: false, refetch: vi.fn() };
    h.days = { data: [30, 14, 7], isError: false, refetch: vi.fn() };
    h.create.mockReset().mockResolvedValue({}); h.update.mockReset().mockResolvedValue(undefined);
    h.archive.mockReset().mockResolvedValue(undefined); h.setDays.mockReset();
  });

  it('renders the list inside the list page template under the one Administration title, and the warning days inside a settings section', () => {
    renderIt();
    expect(screen.queryByTestId('list-page-header')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add document type' })).toBeInTheDocument();
    expect(screen.getByText('Safety passport').closest('[data-slot="card"]')).not.toBeNull();
    const settings = document.querySelector('[data-settings-section]') as HTMLElement;
    expect(within(settings).getByRole('heading', { name: 'Expiry warning days' })).toBeInTheDocument();
    expect(within(settings).getByRole('textbox', { name: 'Warn this many days before expiry' })).toBeInTheDocument();
  });

  it('lists types with kind and roles notified', () => {
    renderIt();
    expect(screen.getByText('Safety passport')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Safety passport' })).toBeInTheDocument();
  });

  it('lists notified roles by display name, not the stored key', () => {
    h.types = { data: [type({ notify_roles: ['Project Manager'] })], isPending: false, isError: false, refetch: vi.fn() };
    renderIt(true);
    expect(screen.getByText(/Manajer proyek/)).toBeInTheDocument();
    expect(screen.queryByText(/Project Manager/)).toBeNull();
  });

  it('empty state offers the first type to an Admin', () => {
    h.types = { data: [], isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    expect(screen.getByText(/No document types yet/)).toBeInTheDocument();
  });

  it('loading and error-with-retry states', async () => {
    h.types = { data: [], isPending: true, isError: false, refetch: vi.fn() };
    const { unmount } = renderIt();
    expect(screen.queryByText('Safety passport')).toBeNull();
    unmount();
    h.types = { data: [], isPending: false, isError: true, refetch: vi.fn() };
    renderIt();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.types.refetch).toHaveBeenCalled();
  });

  it('adds an equipment type with the chosen roles', async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Add document type' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText(/^Name/), 'Crane certificate');
    await user.selectOptions(dialog.getByLabelText('Applies to'), 'equipment');
    // the kind's default roles are pre-ticked (what the database would fill); untick Admin to keep only the Project Manager
    expect(dialog.getByRole('checkbox', { name: 'Admin' })).toBeChecked();
    expect(dialog.getByRole('checkbox', { name: 'Project Manager' })).toBeChecked();
    await user.click(dialog.getByRole('checkbox', { name: 'Admin' }));
    await user.click(dialog.getByRole('button', { name: 'Save document type' }));
    expect(h.create).toHaveBeenCalledWith({ name: 'Crane certificate', applies_to: 'equipment', is_medical: false, notify_roles: ['Project Manager'], notify_person: false });
  });

  it('AC-EXM-003 a person type can warn the manager only: untick every role', async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Add document type' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText(/^Name/), 'Badge');
    await user.click(dialog.getByRole('checkbox', { name: 'Admin' }));
    await user.click(dialog.getByRole('button', { name: 'Save document type' }));
    expect(h.create).toHaveBeenCalledWith({ name: 'Badge', applies_to: 'person', is_medical: false, notify_roles: [], notify_person: false });
  });

  it('AC-EXM-002 "Also tell the person" is off by default, saved when ticked, offered for person types only, and shown in the list', async () => {
    const user = userEvent.setup();
    h.types = { data: [type(), type({ id: 't2', name: 'Told pass', notify_person: true }), type({ id: 't3', name: 'Gear', applies_to: 'equipment', notify_roles: [] })], isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    expect(screen.getByText('Direct manager, Admin')).toBeInTheDocument();
    expect(screen.getByText('Direct manager, Admin, The person')).toBeInTheDocument();
    expect(screen.getByText('No one is warned')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit Safety passport' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('checkbox', { name: 'Also tell the person' })).not.toBeChecked();
    await user.click(dialog.getByRole('checkbox', { name: 'Also tell the person' }));
    await user.click(dialog.getByRole('button', { name: 'Save document type' }));
    expect(h.update).toHaveBeenCalledWith({ id: 't1', input: { name: 'Safety passport', notify_roles: ['Admin'], notify_person: true } });
  });

  it('an equipment type has no "Also tell the person" choice', async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Add document type' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.selectOptions(dialog.getByLabelText('Applies to'), 'equipment');
    expect(dialog.queryByRole('checkbox', { name: 'Also tell the person' })).toBeNull();
  });

  it('renames a type (kind and medical flag are fixed)', async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Edit Safety passport' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByLabelText('Applies to')).toBeNull();
    await user.clear(dialog.getByLabelText(/^Name/));
    await user.type(dialog.getByLabelText(/^Name/), 'Site pass');
    await user.click(dialog.getByRole('button', { name: 'Save document type' }));
    expect(h.update).toHaveBeenCalledWith({ id: 't1', input: { name: 'Site pass', notify_roles: ['Admin'], notify_person: false } });
  });

  it.each([
    [false, 'duplicate key value violates unique constraint "document_types_name_live"', 'A document type with that name already exists'],
    [false, 'renamed', 'A document type with that name already exists'],
    [true, 'renamed', 'Jenis dokumen dengan nama itu sudah ada'],
  ])('#2984 a name already in use says so at the field, whatever the index is called (Bahasa: %s, %s)', async (bahasa, message, sentence) => {
    const user = userEvent.setup();
    h.create.mockRejectedValue(Object.assign(new Error(message), { code: '23505' }));
    renderIt(bahasa);
    await user.click(screen.getByRole('button', { name: bahasa ? 'Tambah jenis dokumen' : 'Add document type' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText(bahasa ? /^Nama/ : /^Name/), 'Safety passport');
    await user.click(dialog.getByRole('button', { name: bahasa ? 'Simpan jenis dokumen' : 'Save document type' }));
    expect(await dialog.findByText(sentence)).toBeInTheDocument();
  });

  it('archives after confirming', async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Archive Safety passport' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Archive' }));
    expect(h.archive).toHaveBeenCalledWith('t1');
  });

  it('saves warning days sorted by the server; rejects more than five or out-of-range values', async () => {
    const user = userEvent.setup();
    renderIt();
    const field = screen.getByLabelText('Warn this many days before expiry');
    await user.clear(field); await user.type(field, '60, 30, 1');
    await user.click(screen.getByRole('button', { name: 'Save warning days' }));
    expect(h.setDays.mock.calls[0][0]).toEqual([60, 30, 1]);
    h.setDays.mockClear();
    await user.clear(field); await user.type(field, '1,2,3,4,5,6');
    await user.click(screen.getByRole('button', { name: 'Save warning days' }));
    expect(h.setDays).not.toHaveBeenCalled();
    expect(screen.getByText(/1 to 5 whole numbers/)).toBeInTheDocument();
  });

  it('a non-Admin sees the list and days but no write control', () => {
    h.role = 'Project Manager';
    renderIt();
    expect(screen.getByText('Safety passport')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add document type' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save warning days' })).toBeNull();
  });

  it('reads as Bahasa Indonesia', () => {
    renderIt(true);
    expect(screen.getByRole('region', { name: 'Jenis dokumen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tambah jenis dokumen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Simpan hari peringatan' })).toBeInTheDocument();
    expect(screen.queryByText('Add document type')).toBeNull();
  });

  it('AC-HMDT-001, AC-HMDT-003 HR Manager add form offers only non-medical person types and edits only non-medical person rows', async () => {
    const user = userEvent.setup();
    h.role = 'Project Manager';
    h.builtInRole = 'hr_manager';
    h.types = {
      data: [
        type({ id: 't1', name: 'Safety passport', applies_to: 'person', is_medical: false }),
        type({ id: 't2', name: 'Fitness check', applies_to: 'person', is_medical: true }),
        type({ id: 't3', name: 'Crane cert', applies_to: 'equipment', is_medical: false }),
      ],
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    };
    renderIt();
    expect(screen.getByRole('button', { name: 'Edit Safety passport' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Fitness check' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit Crane cert' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Add document type' }));
    const dialog = within(screen.getByRole('dialog'));
    const applies = dialog.getByLabelText('Applies to') as HTMLSelectElement;
    expect(Array.from(applies.options).map((o) => o.value)).toEqual(['person']);
    expect(dialog.queryByRole('option', { name: 'Equipment' })).toBeNull();
    expect(dialog.queryByRole('checkbox', { name: /Medical document/i })).toBeNull();

    await user.type(dialog.getByLabelText(/^Name/), 'Work permit');
    await user.click(dialog.getByRole('button', { name: 'Save document type' }));
    expect(h.create).toHaveBeenCalledWith({
      name: 'Work permit',
      applies_to: 'person',
      is_medical: false,
      notify_roles: ['Admin'],
      notify_person: false,
    });
  });

  it('AC-HMDT-002, AC-HMDT-004 Admin keeps Equipment and Medical options; HR Manager in Bahasa sees only Orang', async () => {
    const user = userEvent.setup();
    h.role = 'Admin';
    h.builtInRole = 'hr_manager';
    const { unmount } = renderIt();
    await user.click(screen.getByRole('button', { name: 'Add document type' }));
    const adminDialog = within(screen.getByRole('dialog'));
    expect(Array.from((adminDialog.getByLabelText('Applies to') as HTMLSelectElement).options).map((o) => o.value)).toEqual(['person', 'equipment']);
    expect(adminDialog.getByRole('checkbox', { name: /Medical document/i })).toBeInTheDocument();
    unmount();

    h.role = 'Project Manager';
    h.builtInRole = 'hr_manager';
    renderIt(true);
    await user.click(screen.getByRole('button', { name: 'Tambah jenis dokumen' }));
    const idDialog = within(screen.getByRole('dialog'));
    const idApplies = idDialog.getByLabelText('Berlaku untuk') as HTMLSelectElement;
    expect(Array.from(idApplies.options).map((o) => o.text)).toEqual(['Personel']);
    expect(idDialog.queryByRole('checkbox', { name: /Dokumen medis/i })).toBeNull();
  });
});

describe('medical expiry recipient explanation', () => {
  it('AC-SR-005 medical type shows the release rule instead of a worker expiry switch', async () => {
    h.role = 'Admin'; h.effectiveRole = null; h.builtInRole = null;
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Add document type' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('checkbox', { name: /Medical document/i }));
    expect(dialog.queryByRole('checkbox', { name: 'Also tell the person' })).toBeNull();
    expect(dialog.getByText(/Expiry warnings go to the people team and direct manager/)).toBeInTheDocument();
  });
});

describe('parseWarningDays', () => {
  it.each([['30, 14, 7', [30, 14, 7]], ['7', [7]], ['', null], ['0', null], ['366', null], ['1.5', null], ['1 2 3 4 5 6', null]])('%j', (text, out) => {
    expect(parseWarningDays(text)).toEqual(out);
  });
});

it('uses translated notification role labels while saving stored role keys', async () => {
  h.role = 'Admin'; h.effectiveRole = null; h.builtInRole = null; h.update.mockClear();
  h.types = { data: [type()], isPending: false, isError: false, refetch: vi.fn() };
  renderIt(true);
  await userEvent.click(screen.getByRole('button', { name: /^(Edit|Ubah) Safety passport$/ }));
  await userEvent.click(screen.getByRole('checkbox', { name: 'Manajer proyek' }));
  await userEvent.click(screen.getByRole('button', { name: 'Simpan jenis dokumen' }));
  expect(h.update).toHaveBeenCalledWith(expect.objectContaining({ input: expect.objectContaining({ notify_roles: ['Admin', 'Project Manager'] }) }));
});


it('stages a document type until the section save', async () => {
  h.role = 'Admin'; h.effectiveRole = null; h.builtInRole = null; h.create.mockClear();
  h.types = { data: [type()], isPending: false, isError: false, refetch: vi.fn() };
  h.create.mockResolvedValue(type({ id: 't2', name: 'Permit' }));
  const user = userEvent.setup();
  render(<MemoryRouter><AuthContext.Provider value={{ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' } as never}><ToastProvider><SettingsSaveProvider administration><DocumentTypes /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></AuthContext.Provider></MemoryRouter>);
  await user.click(screen.getByRole('button', { name: 'Add document type' }));
  await user.type(within(screen.getByRole('dialog')).getByLabelText(/^Name/), 'Permit');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save document type' }));
  expect(h.create).not.toHaveBeenCalled();
  expect(screen.getByText('Permit')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(h.create).toHaveBeenCalledTimes(1);
});


it('holds warning days, validates and resets without writing', async () => {
  h.role = 'Admin'; h.effectiveRole = null; h.builtInRole = null; h.setDays.mockReset();
  h.types = { data: [type()], isPending: false, isError: false, refetch: vi.fn() };
  h.days = { data: [30, 14, 7], isError: false, refetch: vi.fn() };
  const user = userEvent.setup();
  render(<MemoryRouter><AuthContext.Provider value={{ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' } as never}><ToastProvider><SettingsSaveProvider administration><DocumentTypes /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></AuthContext.Provider></MemoryRouter>);
  const field = screen.getByLabelText('Warn this many days before expiry');
  await user.clear(field); await user.type(field, '500');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await user.clear(field); await user.type(field, '60, 30');
  await user.type(field, '{Enter}');
  expect(h.setDays).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(field).toHaveValue('30, 14, 7');
  expect(h.setDays).not.toHaveBeenCalled();
});

it('retains failed creates for retry while clearing successful creates', async () => {
  h.role = 'Admin'; h.effectiveRole = null; h.builtInRole = null;
  h.types = { data: [type()], isPending: false, isError: false, refetch: vi.fn() };
  h.create.mockReset().mockResolvedValueOnce(type({ id: 't2', name: 'First' })).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(type({ id: 't3', name: 'Second' }));
  const user = userEvent.setup();
  render(<MemoryRouter><AuthContext.Provider value={{ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' } as never}><ToastProvider><SettingsSaveProvider administration><DocumentTypes /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></AuthContext.Provider></MemoryRouter>);
  for (const name of ['First', 'Second']) {
    await user.click(screen.getByRole('button', { name: 'Add document type' }));
    await user.type(within(screen.getByRole('dialog')).getByLabelText(/^Name/), name);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save document type' }));
  }
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText(/Some changes were not saved/)).toBeInTheDocument();
  expect(screen.getByText('First')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(h.create).toHaveBeenCalledTimes(3);
  expect(h.create.mock.calls[2][0].name).toBe('Second');
});

it('keeps a staged edit visible and blocks saving when permission is lost', async () => {
  h.role = 'Admin'; h.effectiveRole = null; h.builtInRole = null;
  h.types = { data: [type()], isPending: false, isError: false, refetch: vi.fn() };
  h.update.mockReset();
  const user = userEvent.setup();
  const view = (role: string) => <MemoryRouter><AuthContext.Provider value={{ currentUser: { id: 'u1', org_id: 'org-1' }, role } as never}><ToastProvider><SettingsSaveProvider administration><DocumentTypes /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></AuthContext.Provider></MemoryRouter>;
  const rendered = render(view('Admin'));
  await user.click(screen.getByRole('button', { name: 'Edit Safety passport' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.clear(dialog.getByLabelText(/^Name/));
  await user.type(dialog.getByLabelText(/^Name/), 'Revised passport');
  await user.click(dialog.getByRole('button', { name: 'Save document type' }));
  h.role = 'Project Manager';
  rendered.rerender(view('Project Manager'));
  expect(screen.getByText('Revised passport')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Edit Revised passport' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(h.update).not.toHaveBeenCalled();
});

it('stages archive and reset without writing', async () => {
  h.role = 'Admin'; h.effectiveRole = null; h.builtInRole = null;
  h.types = { data: [type()], isPending: false, isError: false, refetch: vi.fn() };
  h.archive.mockReset();
  const user = userEvent.setup();
  render(<MemoryRouter><AuthContext.Provider value={{ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' } as never}><ToastProvider><SettingsSaveProvider administration><DocumentTypes /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></AuthContext.Provider></MemoryRouter>);
  await user.click(screen.getByRole('button', { name: 'Archive Safety passport' }));
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Archive' }));
  expect(screen.getByText('Will be archived')).toBeInTheDocument();
  expect(h.archive).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText('Will be archived')).toBeNull();
  expect(h.archive).not.toHaveBeenCalled();
});


it('guards navigation while changes are held', async () => {
  h.role = 'Admin'; h.effectiveRole = null; h.builtInRole = null;
  h.types = { data: [type()], isPending: false, isError: false, refetch: vi.fn() };
  h.days = { data: [30, 14, 7], isError: false, refetch: vi.fn() };
  const user = userEvent.setup();
  render(<MemoryRouter><AuthContext.Provider value={{ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' } as never}><ToastProvider><SettingsSaveProvider administration><DocumentTypes /><SettingsSaveAction /><Link to="/elsewhere">Leave settings</Link></SettingsSaveProvider></ToastProvider></AuthContext.Provider></MemoryRouter>);
  const field = screen.getByLabelText('Warn this many days before expiry');
  await user.clear(field); await user.type(field, '60');
  await user.click(screen.getByRole('link', { name: 'Leave settings' }));
  expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
  expect(field).toHaveValue('60');
});

it('marks a staged warning-days edit and clears the mark on Reset without writing', async () => {
  h.role = 'Admin'; h.effectiveRole = null; h.builtInRole = null; h.setDays.mockReset();
  h.types = { data: [type()], isPending: false, isError: false, refetch: vi.fn() };
  h.days = { data: [30, 14, 7], isError: false, refetch: vi.fn() };
  const user = userEvent.setup();
  render(<MemoryRouter><AuthContext.Provider value={{ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' } as never}><ToastProvider><SettingsSaveProvider administration><DocumentTypes /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></AuthContext.Provider></MemoryRouter>);
  const field = screen.getByLabelText('Warn this many days before expiry');
  await user.clear(field); await user.type(field, '60, 30');
  expect(screen.getByText('Changed')).toBeVisible();
  expect(h.setDays).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText('Changed')).not.toBeInTheDocument();
  expect(field).toHaveValue('30, 14, 7');
  expect(h.setDays).not.toHaveBeenCalled();
});
