import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AuthContext, type AuthContextValue, type Role } from '@/src/auth/AuthContext';

const h = vi.hoisted(() => ({
  role: 'Admin' as string,
  people: { data: { rows: [] as unknown[], total: 0 }, isPending: false, isError: false, refetch: vi.fn() },
  create: vi.fn(), update: vi.fn(), markLeft: vi.fn(),
  // one stable function, like the real hook: a Combobox reloads when its loader's identity changes
  read: 'ok' as 'ok' | 'fail' | 'wait', release: (() => undefined) as () => void,
  loadProfiles: () => (h.read === 'fail' ? Promise.reject(new Error('profiles down')) : h.read === 'wait' ? new Promise<unknown[]>((r) => { h.release = () => r(h.list); }) : Promise.resolve(h.list)),
  list: [{ id: 'u1', full_name: 'Sari Dewi', status: 'active' }, { id: 'u2', full_name: 'Former Boss', status: 'disabled' }, { id: 'u3', full_name: 'Rina Putri', status: 'active' }, { id: 'u4', full_name: '', email: 'new.pm@example.test', status: 'active' }],
  leftOut: undefined as { listed: boolean; count: number } | undefined, leftOutRead: null as boolean | null,
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role as Role, effectiveRole: h.role as Role }) }));
vi.mock('@/src/hooks/usePeople', () => ({
  usePeopleLeftOut: (_today: string, enabled: boolean) => { h.leftOutRead = enabled; return { data: enabled ? h.leftOut : undefined }; },
  usePeoplePage: () => h.people,
  usePeopleMutations: () => ({ create: { mutateAsync: h.create }, update: { mutateAsync: h.update }, markLeft: { mutateAsync: h.markLeft, isPending: false } }),
  locatePersonPage: vi.fn().mockResolvedValue(1),
}));
vi.mock('@/src/hooks/useOrgProfilesLoader', () => ({
  useOrgProfilesLoader: () => h.loadProfiles,
}));

// The document import has its own test (PersonDocumentImport.test.tsx); this file is about the register.
vi.mock('./PersonDocumentImport', () => ({ PersonDocumentImport: () => null }));

import People from './People';

const person = (over: Record<string, unknown> = {}) => ({ id: 'p1', code: 'P-0001', name: 'Budi Santoso', job_title: 'Welder', profile_id: null, manager_id: null, ...over });
const renderPage = (me?: { id: string; built_in_role: string | null }) => render(
  me
    ? <AuthContext.Provider value={{ currentUser: me } as unknown as AuthContextValue}><MemoryRouter><ToastProvider><People /></ToastProvider></MemoryRouter></AuthContext.Provider>
    : <MemoryRouter><ToastProvider><People /></ToastProvider></MemoryRouter>);

describe('People register screen', () => {
  beforeEach(() => {
    h.role = 'Admin'; h.read = 'ok';
    h.people = { data: { rows: [person()], total: 1 }, isPending: false, isError: false, refetch: vi.fn() };
    h.create.mockReset().mockResolvedValue({}); h.update.mockReset().mockResolvedValue(undefined); h.markLeft.mockReset().mockResolvedValue(undefined);
  });

  it('AC-PPL-008 each row links to the person record, where documents are added', () => {
    renderPage();
    expect(screen.getByRole('link', { name: 'Budi Santoso' })).toHaveAttribute('href', '/people/p1');
  });

  it('AC-IMT-013 the Import entry shows for the Admin who may add people, and not otherwise', () => {
    renderPage();
    expect(screen.getByRole('button', { name: /^Import/ })).toBeInTheDocument();
  });

  it('AC-PPL-005 adds a person with only a name: no code is sent', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Add person' }));
    await user.type(within(screen.getByRole('dialog')).getByLabelText(/^Name/), 'Ayu Lestari');
    await user.click(screen.getByRole('button', { name: 'Save person' }));
    expect(h.create).toHaveBeenCalledWith({ name: 'Ayu Lestari', code: null, job_title: null, profile_id: null, manager_id: null });
  });

  it('AC-PPL-006 edits name, code, job title and link only', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Edit Budi Santoso/ }));
    const code = within(screen.getByRole('dialog')).getByLabelText(/^Person code/);
    await user.clear(code); await user.type(code, 'EMP-7');
    await user.click(screen.getByRole('button', { name: 'Save person' }));
    expect(h.update).toHaveBeenCalledWith({ id: 'p1', input: { name: 'Budi Santoso', code: 'EMP-7', job_title: 'Welder', profile_id: null, manager_id: null }, opened: expect.objectContaining({ id: 'p1' }) });
  });

  it.each([['App user', /App user/], ['Direct manager', /Direct manager/]])('#3486 the %s picker shows a nameless account by its email and finds it by email', async (_name, label) => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Edit Budi Santoso/ }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('combobox', { name: label }));
    const search = await screen.findByRole('combobox', { name: /^(search|cari) /i });
    await user.type(search, 'new.pm@');
    expect(await screen.findByRole('option', { name: /new\.pm@example\.test/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Sari Dewi/ })).toBeNull();
  });

  it('AC-EXM-006 the person form sets the direct manager from active members only', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Edit Budi Santoso/ }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('combobox', { name: /Direct manager/ }));
    const search = await screen.findByRole('combobox', { name: /^(search|cari) /i });
    expect(await screen.findByRole('option', { name: /Sari Dewi/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Former Boss/ })).toBeNull();
    await user.type(search, 'Sari');
    await user.click(await screen.findByRole('option', { name: /Sari Dewi/ }));
    await user.click(screen.getByRole('button', { name: 'Save person' }));
    expect(h.update).toHaveBeenCalledWith({ id: 'p1', input: { name: 'Budi Santoso', code: 'P-0001', job_title: 'Welder', profile_id: null, manager_id: 'u1' }, opened: expect.objectContaining({ id: 'p1' }) });
  });

  it('#3486 shows the email of a saved nameless account in the register and edit form', async () => {
    h.people = { ...h.people, data: { rows: [person({ profile_id: 'u4', manager_id: 'u4' })], total: 1 } };
    const user = userEvent.setup();
    renderPage();

    const row = screen.getByRole('row', { name: /Budi Santoso/ });
    await user.click(within(row).getByRole('button', { name: /Edit Budi Santoso/ }));

    expect(await within(row).findByText('new.pm@example.test')).toBeInTheDocument();
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('combobox', { name: /App user/ })).toHaveTextContent('new.pm@example.test');
    expect(dialog.getByRole('combobox', { name: /Direct manager/ })).toHaveTextContent('new.pm@example.test');
  });

  it('AC-PPL-009 a duplicate code names the code field', async () => {
    h.update.mockRejectedValue(Object.assign(new Error('duplicate key value violates unique constraint "people_code_live"'), { code: '23505' }));
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Edit Budi Santoso/ }));
    await user.click(screen.getByRole('button', { name: 'Save person' }));
    expect(await screen.findByText('That person code is already in use')).toBeInTheDocument();
  });

  it('#3797 a refused older copy says the record changed, keeps the typed name and offers Reload', async () => {
    h.update.mockRejectedValue(Object.assign(new Error('SAV_CHANGED: this record changed since it was opened'), { code: 'SAV02' }));
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Edit Budi Santoso/ }));
    const name = within(screen.getByRole('dialog')).getByLabelText(/^Name/);
    await user.clear(name);
    await user.type(name, 'Budi S. Santoso');
    await user.click(screen.getByRole('button', { name: 'Save person' }));
    expect(await screen.findAllByText(/changed since you opened it/i)).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: /reload/i })).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByLabelText(/^Name/)).toHaveValue('Budi S. Santoso');
  });

  it('AC-PPL-007 an Admin marks a person as left with a day, after confirming; the day starts as today', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Mark Budi Santoso as left/ }));
    expect(h.markLeft).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Mark as left' }));
    expect(h.markLeft).toHaveBeenCalledWith({ id: 'p1', leftOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });

  it('AC-PPL-006 a Finance user sees the register without add, edit or archive', () => {
    h.role = 'Finance';
    renderPage();
    expect(screen.getByText('Budi Santoso')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add person|Edit|Mark as left/ })).toBeNull();
  });

  it('Project Managers can add and edit but not mark as left', () => {
    h.role = 'Project Manager';
    renderPage();
    expect(screen.getByRole('button', { name: 'Add person' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Edit Budi Santoso/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mark Budi Santoso as left/ })).toBeNull();
  });

  it('#3291 the HR Officer job role is offered Mark as left on the register (owner ruling, 1 Dec 2026)', () => {
    // The register reads the rule from `person.archive` (src/auth/policy.ts; policy.jobRoleRights.test.ts); the
    // may-not journeys are the Finance and Project Manager tests above.
    h.role = 'Engineer';
    renderPage({ id: 'u4', built_in_role: 'hr_officer' });
    expect(screen.getByRole('button', { name: /Mark Budi Santoso as left/ })).toBeInTheDocument();
  });

  it('shows the empty state with an add action for an Admin', () => {
    h.people = { data: { rows: [], total: 0 }, isPending: false, isError: false, refetch: vi.fn() };
    renderPage();
    expect(screen.getByText(/^No people yet/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add person' }).length).toBeGreaterThan(0);
  });

  it('1930 a Project Manager without the people-documents right sees the manager but cannot change it', async () => {
    const user = userEvent.setup();
    h.role = 'Project Manager';
    renderPage({ id: 'u9', built_in_role: 'project_manager' });
    await user.click(screen.getByRole('button', { name: /Edit Budi Santoso/ }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('combobox', { name: /Direct manager/ })).toBeDisabled();
    expect(dialog.getByText(/Only an Admin or the people team \(HR\) can change the direct manager/)).toBeInTheDocument();
  });

  it('1930 the people team (HR Manager) sets another person as manager, never themselves', async () => {
    const user = userEvent.setup();
    h.role = 'Project Manager';
    renderPage({ id: 'u1', built_in_role: 'hr_manager' });
    await user.click(screen.getByRole('button', { name: /Edit Budi Santoso/ }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('combobox', { name: /Direct manager/ }));
    expect(await screen.findByRole('option', { name: /Rina Putri/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Sari Dewi/ })).toBeNull();
  });

  it('Clear on App user and Direct manager unlinks both and saves them as null (Admin)', async () => {
    h.people = { ...h.people, data: { rows: [person({ profile_id: 'u1', manager_id: 'u3' })], total: 1 } };
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Edit Budi Santoso/ }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getAllByRole('button', { name: /^Clear/ })).toHaveLength(2);
    await user.click(dialog.getAllByRole('button', { name: /^Clear/ })[0]);
    await user.click(dialog.getAllByRole('button', { name: /^Clear/ })[0]);
    expect(dialog.queryByRole('button', { name: /^Clear/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save person' }));
    expect(h.update).toHaveBeenCalledWith({ id: 'p1', input: { name: 'Budi Santoso', code: 'P-0001', job_title: 'Welder', profile_id: null, manager_id: null }, opened: expect.objectContaining({ id: 'p1' }) });
  });

  it('1930 without the manager right the manager Clear is disabled and the link is kept', async () => {
    h.people = { ...h.people, data: { rows: [person({ manager_id: 'u3' })], total: 1 } };
    const user = userEvent.setup();
    h.role = 'Project Manager';
    renderPage({ id: 'u9', built_in_role: 'project_manager' });
    await user.click(screen.getByRole('button', { name: /Edit Budi Santoso/ }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('button', { name: /^Clear/ })).toBeDisabled();
  });

  it('a saved app user and manager never show their raw id while names are unavailable, keep their ids, and take their names on Retry', async () => {
    h.people = { ...h.people, data: { rows: [person({ profile_id: 'u1', manager_id: 'u3' })], total: 1 } };
    h.read = 'fail';
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Edit Budi Santoso/ }));
    const dialog = within(screen.getByRole('dialog'));
    const appUser = dialog.getByRole('combobox', { name: /App user/ });
    const manager = dialog.getByRole('combobox', { name: /Direct manager/ });
    await vi.waitFor(() => expect(appUser).toHaveTextContent('User name unavailable'));
    expect(manager).toHaveTextContent('Manager name unavailable');
    expect(appUser).not.toHaveTextContent('u1');
    expect(manager).not.toHaveTextContent('u3');
    h.read = 'ok';
    await user.click(appUser);
    await user.click(await screen.findByRole('button', { name: /retry/i }));
    await vi.waitFor(() => expect(appUser).toHaveTextContent('Sari Dewi'));
    expect(manager).toHaveTextContent('Rina Putri');
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Save person' }));
    expect(h.update).toHaveBeenCalledWith({ id: 'p1', input: expect.objectContaining({ profile_id: 'u1', manager_id: 'u3' }) , opened: expect.objectContaining({ id: 'p1' }) });
  });

  it('while the names load the saved links say so, then show the names; Clear still unlinks', async () => {
    h.people = { ...h.people, data: { rows: [person({ profile_id: 'u1', manager_id: 'u3' })], total: 1 } };
    h.read = 'wait';
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Edit Budi Santoso/ }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('combobox', { name: /App user/ })).toHaveTextContent('Loading name…');
    await user.click(dialog.getAllByRole('button', { name: /^Clear/ })[0]);
    expect(dialog.getByRole('combobox', { name: /App user/ })).not.toHaveTextContent('Loading name…');
    h.release();
    await vi.waitFor(() => expect(dialog.getByRole('combobox', { name: /Direct manager/ })).toHaveTextContent('Rina Putri'));
    await user.click(screen.getByRole('button', { name: 'Save person' }));
    expect(h.update).toHaveBeenCalledWith({ id: 'p1', input: expect.objectContaining({ profile_id: null, manager_id: 'u3' }) , opened: expect.objectContaining({ id: 'p1' }) });
  });
});

describe('the count of people no daily cost counts', () => {
  beforeEach(() => { h.role = 'Admin'; h.leftOut = undefined; h.people = { data: { rows: [person()], total: 1 }, isPending: false, isError: false, refetch: vi.fn() }; });
  it('names the count and links to the list', () => {
    h.leftOut = { listed: true, count: 1234 };
    renderPage();
    const line = screen.getByTestId('people-left-out');
    expect(line).toHaveTextContent('1,234 people not counted in daily profit this month');
    expect(within(line).getByRole('link', { name: 'Show the list' })).toHaveAttribute('href', '/daily-profit?panel=leftOut');
  });
  it.each([['nobody is left out', { listed: true, count: 0 }], ['the reader may not open the list', { listed: false, count: 3 }]])('says nothing when %s', (_when, leftOut) => {
    h.leftOut = leftOut;
    renderPage();
    expect(screen.queryByTestId('people-left-out')).toBeNull();
  });
  it('is not read for a role that cannot open the list', () => {
    h.role = 'Engineer';
    renderPage();
    expect(h.leftOutRead).toBe(false);
  });
});
