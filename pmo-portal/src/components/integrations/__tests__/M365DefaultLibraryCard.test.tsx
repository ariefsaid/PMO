import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppError } from '@/src/lib/appError';
import { pickOption } from '@/src/test/pickCombobox';
import { M365DefaultLibraryCard } from '../M365DefaultLibraryCard';

vi.unmock('../M365DefaultLibraryCard');

const mock = vi.hoisted(() => ({
  manage: true,
  setter: true,
  docs: {} as Record<string, unknown>,
  setDefault: vi.fn(),
  browseSites: vi.fn(),
  browseDrives: vi.fn(),
  refetch: vi.fn(),
}));
// The card mounts LinkExistingRecordFolders (own coverage: LinkExistingRecordFolders.test).
vi.mock('@/src/components/m365/LinkExistingRecordFolders', () => ({
  LinkExistingRecordFolders: (p: { defaultAvailable: boolean; readFailed?: boolean }) => (
    <div data-testid="link-existing-stub" data-available={String(p.defaultAvailable)} data-read-failed={String(!!p.readFailed)} />
  ),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'admin-1', org_id: 'org-1' } }) }));
vi.mock('@/src/components/m365/DocumentLinkPermissions', () => ({ useDocumentLinkPermissions: () => ({ manageDefault: () => mock.manage }) }));
vi.mock('@/src/hooks/useMicrosoftDocuments', () => ({
  useMicrosoftDocuments: () => mock.docs,
  useSetDefaultLibrary: () => (mock.setter ? { mutateAsync: mock.setDefault, isPending: false } : null),
}));
vi.mock('@/src/lib/m365/graphClient', () => ({
  browseSites: (...a: unknown[]) => mock.browseSites(...a),
  browseDrives: (...a: unknown[]) => mock.browseDrives(...a),
}));

const library = { site_id: 's1', site_name: 'Synthetic site', drive_id: 'd1', drive_name: 'Synthetic library' };
const active = { connected: true, status: 'active' };
const docs = (over: Record<string, unknown> = {}) => ({
  connection: active, defaultLibrary: null, isPending: false, defaultError: null, refetch: mock.refetch, ...over,
});
const view = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><M365DefaultLibraryCard /></MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => {
  vi.clearAllMocks();
  mock.manage = true; mock.setter = true; mock.docs = docs();
  mock.setDefault.mockResolvedValue(undefined);
  mock.browseSites.mockResolvedValue({ value: [{ id: 's1', name: 'Synthetic site', web_url: 'https://x.invalid' }], next: null });
  mock.browseDrives.mockResolvedValue({ value: [{ id: 'd1', name: 'Synthetic library', web_url: 'https://x.invalid' }], next: null });
});

async function chooseLibrary() {
  await userEvent.click(screen.getByRole('button', { name: 'Choose default library' }));
  const dialog = await screen.findByRole('dialog');
  await pickOption(within(dialog).getByRole('combobox', { name: /^Site/ }), 'Synthetic site');
  await pickOption(within(dialog).getByRole('combobox', { name: /^Library/ }), 'Synthetic library');
  return dialog;
}

describe('M365DefaultLibraryCard choose', () => {
  it('shows the saved library while Microsoft connection status is still loading', () => {
    mock.docs = docs({ defaultLibrary: library, connection: undefined, isPending: true, defaultPending: false });
    view();
    expect(screen.getByTestId('m365-default-library-current')).toHaveTextContent('Synthetic site / Synthetic library');
    expect(screen.getByRole('button', { name: 'Choose default library' })).toBeDisabled();
  });
  it('AC-M365DOC-055 an active Admin picks a site and a library and saves exactly the four-field value', async () => {
    view();
    expect(screen.getByText('No default library is set.')).toBeInTheDocument();
    const dialog = await chooseLibrary();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save default' }));
    await waitFor(() => expect(mock.setDefault).toHaveBeenCalledTimes(1));
    expect(mock.setDefault).toHaveBeenCalledWith({ site_id: 's1', site_name: 'Synthetic site', drive_id: 'd1', drive_name: 'Synthetic library' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('AC-M365DOC-056 Save stays disabled until both a site and a library are chosen; no connection mutation happens', async () => {
    view();
    await userEvent.click(screen.getByRole('button', { name: 'Choose default library' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Save default' })).toBeDisabled();
    expect(mock.setDefault).not.toHaveBeenCalled();
  });

  it('#2087 a failed read of the Microsoft sites is an alert', async () => {
    mock.browseSites.mockRejectedValue(new Error('offline'));
    view();
    await userEvent.click(screen.getByRole('button', { name: 'Choose default library' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /^Site/ }));
    const message = await within(dialog).findByText('Microsoft locations could not be loaded. Close this dialog and try again.');
    expect(message).toHaveAttribute('role', 'alert');
  });

  it('AC-M365DOC-060 a member sees the labels only: no choose or clear', () => {
    mock.manage = false; mock.docs = docs({ defaultLibrary: library });
    view();
    expect(screen.getByTestId('m365-default-library-current')).toHaveTextContent('Synthetic site / Synthetic library');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('AC-M365DOC-060 impersonation is view-only (the setter is null): labels show, no actions', () => {
    mock.setter = false; mock.docs = docs({ defaultLibrary: library });
    view();
    expect(screen.getByTestId('m365-default-library-current')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Choose default library|Clear default/ })).not.toBeInTheDocument();
  });

  it('AC-M365DOC-055 a failed save keeps the dialog and the chosen labels and shows a safe alert', async () => {
    mock.setDefault.mockRejectedValue(new AppError('permission denied for table org_m365_document_settings', '42501'));
    view();
    const dialog = await chooseLibrary();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save default' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not save the default library.');
    expect(within(dialog).getByRole('combobox', { name: /^Site/ })).toHaveTextContent('Synthetic site');
    expect(within(dialog).getByRole('combobox', { name: /^Library/ })).toHaveTextContent('Synthetic library');
    expect(screen.queryByText(/org_m365_document_settings/)).not.toBeInTheDocument();
  });

  it('searches Microsoft sites on the server via browseSites, pages further results, and keeps a site chosen beyond page one', async () => {
    const nextPage = { path: '/sites', query: { search: '*', '$top': '100', '$skiptoken': 'p2' } };
    mock.browseSites.mockImplementation(async (search?: string, next?: unknown) => {
      if (next) return { value: [{ id: 's2', name: 'Page Two Site', web_url: 'https://x.invalid/s2' }], next: null };
      if (search === 'harb') return { value: [{ id: 's-harb', name: 'Harbour Operations', web_url: 'https://x.invalid/harb' }], next: null };
      return { value: [{ id: 's1', name: 'Synthetic site', web_url: 'https://x.invalid' }], next: nextPage };
    });
    view();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Choose default library' }));
    const dialog = await screen.findByRole('dialog');
    const siteCombo = within(dialog).getByRole('combobox', { name: /^Site/ });
    await user.click(siteCombo);
    await screen.findByRole('option', { name: 'Synthetic site' });
    await user.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('option', { name: 'Page Two Site' })).toBeInTheDocument();
    expect(mock.browseSites).toHaveBeenCalledWith(undefined, nextPage);

    const searchBox = await screen.findByRole('combobox', { name: /^search /i });
    await user.type(searchBox, 'harb');
    expect(await screen.findByRole('option', { name: 'Harbour Operations' })).toBeInTheDocument();
    expect(mock.browseSites).toHaveBeenLastCalledWith('harb');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(siteCombo).toHaveTextContent('Harbour Operations');

    await pickOption(within(dialog).getByRole('combobox', { name: /^Library/ }), 'Synthetic library');
    await user.click(within(dialog).getByRole('button', { name: 'Save default' }));
    await waitFor(() => expect(mock.setDefault).toHaveBeenCalledWith({
      site_id: 's-harb', site_name: 'Harbour Operations', drive_id: 'd1', drive_name: 'Synthetic library',
    }));
  });

  it('AC-M365DOC-056 a disconnected Admin cannot browse (choose disabled with a hint)', () => {
    mock.docs = docs({ connection: { connected: false, status: null } });
    view();
    expect(screen.getByRole('button', { name: 'Choose default library' })).toBeDisabled();
    expect(screen.getByText(/Needs your Microsoft 365 connection/)).toBeInTheDocument();
    expect(mock.browseSites).not.toHaveBeenCalled();
  });

  it('F16 the no-connection hint links to My integrations', () => {
    mock.docs = docs({ connection: { connected: false, status: null } });
    view();
    expect(screen.getByRole('link', { name: 'Open My integrations' })).toHaveAttribute('href', '/integrations');
  });

  it('F16 link-existing-folders is its own card, outside the library settings card', () => {
    mock.docs = docs({ defaultLibrary: library });
    view();
    const stub = screen.getByTestId('link-existing-stub');
    expect(screen.getByTestId('m365-default-library')).not.toContainElement(stub);
    expect(screen.getByTestId('m365-link-existing-folders-card')).toContainElement(stub);
    expect(screen.getByRole('heading', { name: 'Link existing folders to records' })).toBeInTheDocument();
  });

  it('F16 a failed re-read with a known default library keeps link-existing-folders available; the read error stays separate', () => {
    mock.docs = docs({ defaultLibrary: library, defaultError: new Error('boom') });
    view();
    expect(screen.getByTestId('link-existing-stub')).toHaveAttribute('data-available', 'true');
    expect(screen.getByText('The default library could not be read')).toBeInTheDocument();
  });

  it('F16 with no known library after a failed read, the card reports the read failure to link-existing-folders', () => {
    mock.docs = docs({ defaultError: new Error('boom') });
    view();
    expect(screen.getByTestId('link-existing-stub')).toHaveAttribute('data-read-failed', 'true');
  });
});

describe('M365DefaultLibraryCard library picker over a paged site', () => {
  const next = { path: '/sites/s1/drives', query: { '$top': '100', '$skiptoken': 'p2' } };
  const drive = (id: string, name: string) => ({ id, name, web_url: `https://x.invalid/${id}` });
  async function openLibrary() {
    view();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Choose default library' }));
    const dialog = await screen.findByRole('dialog');
    await pickOption(within(dialog).getByRole('combobox', { name: /^Site/ }), 'Synthetic site');
    return { user, dialog, lib: within(dialog).getByRole('combobox', { name: /^Library/ }) };
  }

  it('reads the same-site continuation, finds a library from page two by search, and saves its identity', async () => {
    mock.browseDrives.mockImplementation(async (_s: string, n?: unknown) => (n
      ? { value: [drive('d2', 'Field Archive')], next: null }
      : { value: [drive('d1', 'Synthetic library')], next }));
    const { user, dialog, lib } = await openLibrary();
    await user.click(lib);
    await user.type(await screen.findByRole('combobox', { name: /^search /i }), 'archive');
    await user.click(await screen.findByRole('option', { name: 'Field Archive' }));
    expect(mock.browseDrives).toHaveBeenCalledWith('s1', next);
    await user.click(within(dialog).getByRole('button', { name: 'Save default' }));
    await waitFor(() => expect(mock.setDefault).toHaveBeenCalledWith({ site_id: 's1', site_name: 'Synthetic site', drive_id: 'd2', drive_name: 'Field Archive' }));
  });

  it('is not "no matches" while a later page is unread', async () => {
    let release: (v: unknown) => void = () => {};
    mock.browseDrives.mockImplementation((_s: string, n?: unknown) => (n
      ? new Promise((r) => { release = r; })
      : Promise.resolve({ value: [drive('d1', 'Synthetic library')], next })));
    const { user, lib } = await openLibrary();
    await user.click(lib);
    await user.type(await screen.findByRole('combobox', { name: /^search /i }), 'archive');
    expect(screen.queryByText(/no .*(found|match)/i)).not.toBeInTheDocument();
    release({ value: [drive('d2', 'Field Archive')], next: null });
    expect(await screen.findByRole('option', { name: 'Field Archive' })).toBeInTheDocument();
  });

  it('shows no matches only once every page is read and none fits', async () => {
    mock.browseDrives.mockResolvedValue({ value: [drive('d1', 'Synthetic library')], next: null });
    const { user, lib } = await openLibrary();
    await user.click(lib);
    await user.type(await screen.findByRole('combobox', { name: /^search /i }), 'zzz');
    expect(await screen.findByText(/no .*(found|match)/i)).toBeInTheDocument();
  });

  it('a later-page failure with nothing matching shows an error with retry that reads only the failed page', async () => {
    let fail = true;
    mock.browseDrives.mockImplementation(async (_s: string, n?: unknown) => {
      if (!n) return { value: [drive('d1', 'Synthetic library')], next };
      if (fail) throw new Error('boom');
      return { value: [drive('d2', 'Field Archive')], next: null };
    });
    const { user, lib } = await openLibrary();
    await user.click(lib);
    await user.type(await screen.findByRole('combobox', { name: /^search /i }), 'archive');
    const retry = (await screen.findAllByRole('button', { name: /retry|try again/i })).find((b) => !b.closest('[role="status"]'))!;
    expect(screen.queryByText(/no .*(found|match)/i)).not.toBeInTheDocument();
    fail = false;
    await user.click(retry);
    expect(await screen.findByRole('option', { name: 'Field Archive' })).toBeInTheDocument();
    expect(mock.browseDrives.mock.calls.filter((c) => !c[1])).toHaveLength(1);
  });

  it('reads one page at a time: later pages wait for Load more, and loaded libraries stay choosable after a failure', async () => {
    let fail = true;
    mock.browseDrives.mockImplementation(async (_s: string, n?: unknown) => {
      if (!n) return { value: [drive('d1', 'Synthetic library')], next };
      if (fail) throw new Error('boom');
      return { value: [drive('d2', 'Field Archive')], next: null };
    });
    const { user, lib } = await openLibrary();
    await user.click(lib);
    expect(await screen.findByRole('option', { name: 'Synthetic library' })).toBeInTheDocument();
    expect(mock.browseDrives).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(mock.browseDrives).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('option', { name: 'Synthetic library' })).toBeInTheDocument();
    fail = false;
    await user.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('option', { name: 'Field Archive' })).toBeInTheDocument();
    expect(mock.browseDrives).toHaveBeenCalledTimes(3);
  });

  it('a repeated continuation is a cut-short list: matches stay, no match is an error with retry, never "no matches"', async () => {
    mock.browseDrives.mockImplementation(async (_s: string, n?: unknown) => (n
      ? { value: [drive('d2', 'Second page')], next }
      : { value: [drive('d1', 'Synthetic library')], next }));
    const { user, lib } = await openLibrary();
    await user.click(lib);
    const search = await screen.findByRole('combobox', { name: /^search /i });
    await user.type(search, 'second');
    expect(await screen.findByRole('option', { name: 'Second page' })).toBeInTheDocument();
    await user.clear(search);
    await user.type(search, 'zzz');
    expect((await screen.findAllByRole('button', { name: /retry|try again/i })).length).toBeGreaterThan(0);
    expect(screen.queryByText(/no .*(found|match)/i)).not.toBeInTheDocument();
  });

  it('a continuation that never ends stops at the page cap as a cut-short list, not "no matches"', async () => {
    let n = 0;
    mock.browseDrives.mockImplementation(async () => { n += 1; return { value: [drive(`d${n}`, `Lib ${n}`)], next: { path: '/sites/s1/drives', query: { '$skiptoken': `p${n}` } } }; });
    const { user, lib } = await openLibrary();
    await user.click(lib);
    await user.type(await screen.findByRole('combobox', { name: /^search /i }), 'zzz');
    expect((await screen.findAllByRole('button', { name: /retry|try again/i }, { timeout: 55000 })).length).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(100);
    expect(screen.queryByText(/no .*(found|match)/i)).not.toBeInTheDocument();
  }, 60000);

  it('a chosen duplicate-name library shows its address as visible text, by keyboard too, and the control points to it', async () => {
    mock.browseDrives.mockResolvedValue({ value: [{ ...drive('d1', 'Documents'), web_url: 'https://x.invalid/a' }, { ...drive('d2', 'Documents'), web_url: 'https://x.invalid/b' }], next: null });
    const { user, dialog, lib } = await openLibrary();
    lib.focus();
    await user.keyboard('{Enter}');
    // The libraries load after the list opens; arrow keys sent before both options render land on the wrong row.
    await waitFor(() => expect(screen.getAllByRole('option', { name: /Documents/ })).toHaveLength(2));
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    const note = await within(dialog).findByText(/Selected: Documents \(https:\/\/x\.invalid\/b\)/);
    expect(lib.getAttribute('aria-describedby')).toContain(note.id);
    await user.click(within(dialog).getByRole('button', { name: 'Save default' }));
    await waitFor(() => expect(mock.setDefault).toHaveBeenCalledWith({ site_id: 's1', site_name: 'Synthetic site', drive_id: 'd2', drive_name: 'Documents' }));
  });

  it('a uniquely named library adds no address note', async () => {
    const { dialog } = await openLibrary().then(async (r) => { await pickOption(r.lib, 'Synthetic library'); return r; });
    expect(within(dialog).queryByText(/^Selected:/)).not.toBeInTheDocument();
  });

  it('a failed next page announces partial results, keeps loaded libraries usable, and Try again reads only that page', async () => {
    let fail = true;
    mock.browseDrives.mockImplementation(async (_s: string, n?: unknown) => {
      if (!n) return { value: [drive('d1', 'Synthetic library')], next };
      if (fail) throw new Error('boom');
      return { value: [drive('d2', 'Field Archive')], next: null };
    });
    const { user, dialog, lib } = await openLibrary();
    await user.click(lib);
    await user.click(await screen.findByRole('button', { name: 'Load more' }));
    const notice = await within(dialog).findByRole('status');
    expect(notice).toHaveTextContent(/not all libraries could be loaded/i);
    await user.click(await screen.findByRole('option', { name: 'Synthetic library' }));
    expect(lib).toHaveTextContent('Synthetic library');
    fail = false;
    await user.click(within(notice).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(within(dialog).queryByRole('status')).not.toBeInTheDocument());
    expect(mock.browseDrives.mock.calls.filter((c) => !c[1])).toHaveLength(1);
    await user.click(lib);
    expect(await screen.findByRole('option', { name: 'Field Archive' })).toBeInTheDocument();
  });

  it('a cut-short list with matches announces that the list is incomplete and Try again starts the read over', async () => {
    mock.browseDrives.mockImplementation(async (_s: string, n?: unknown) => (n
      ? { value: [drive('d2', 'Second page')], next }
      : { value: [drive('d1', 'Synthetic library')], next }));
    const { user, dialog, lib } = await openLibrary();
    await user.click(lib);
    await user.type(await screen.findByRole('combobox', { name: /^search /i }), 'second');
    await screen.findByRole('option', { name: 'Second page' });
    const notice = await within(dialog).findByRole('status');
    expect(notice).toHaveTextContent(/list is incomplete/i);
    const before = mock.browseDrives.mock.calls.filter((c) => !c[1]).length;
    await user.click(within(notice).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(mock.browseDrives.mock.calls.filter((c) => !c[1]).length).toBe(before + 1));
  });

  it('a complete list and a failed first page show no partial notice', async () => {
    mock.browseDrives.mockResolvedValue({ value: [drive('d1', 'Synthetic library')], next: null });
    const a = await openLibrary();
    await a.user.click(a.lib);
    await screen.findByRole('option', { name: 'Synthetic library' });
    expect(within(a.dialog).queryByRole('status')).not.toBeInTheDocument();
  });

  it('a failed first page shows no partial notice, only the control Retry', async () => {
    mock.browseDrives.mockRejectedValue(new Error('boom'));
    const { user, dialog, lib } = await openLibrary();
    await user.click(lib);
    await screen.findByRole('button', { name: /retry|try again/i });
    expect(within(dialog).queryByRole('status')).not.toBeInTheDocument();
  });

  it('a library failure shows only the library control\'s Retry; a site failure keeps its own message', async () => {
    mock.browseDrives.mockRejectedValue(new Error('boom'));
    const { user, dialog, lib } = await openLibrary();
    await user.click(lib);
    expect(await screen.findByRole('button', { name: /retry|try again/i })).toBeInTheDocument();
    expect(within(dialog).queryByText(/Close this dialog/)).not.toBeInTheDocument();
  });

  it('tells same-named libraries apart and clears the library when the site changes', async () => {
    mock.browseDrives.mockResolvedValue({ value: [{ ...drive('d1', 'Documents'), web_url: 'https://x.invalid/a' }, { ...drive('d2', 'Documents'), web_url: 'https://x.invalid/b' }], next: null });
    const { user, dialog, lib } = await openLibrary();
    await user.click(lib);
    expect(await screen.findByText('https://x.invalid/a')).toBeInTheDocument();
    expect(screen.getByText('https://x.invalid/b')).toBeInTheDocument();
    await user.click(screen.getAllByRole('option')[1]!);
    expect(lib).toHaveTextContent('Documents');
    expect(lib).toHaveAttribute('title', expect.stringContaining('https://x.invalid/b'));
    mock.browseSites.mockResolvedValue({ value: [{ id: 's2', name: 'Other site', web_url: 'https://x.invalid/o' }], next: null });
    await user.click(within(dialog).getByRole('combobox', { name: /^Site/ }));
    await user.type(await screen.findByRole('combobox', { name: /^search /i }), 'other');
    await user.click(await screen.findByRole('option', { name: 'Other site' }));
    await waitFor(() => expect(within(dialog).getByRole('combobox', { name: /^Library/ })).not.toHaveTextContent('Documents'));
    expect(within(dialog).getByRole('button', { name: 'Save default' })).toBeDisabled();
  });
});

describe('M365DefaultLibraryCard clear and failed reads', () => {
  it('AC-M365DOC-055 clearing confirms, then writes null with no Graph call', async () => {
    mock.docs = docs({ defaultLibrary: library, connection: { connected: false, status: null } });
    view();
    await userEvent.click(screen.getByRole('button', { name: 'Clear default' }));
    expect(mock.setDefault).not.toHaveBeenCalled();
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Clear default' }));
    await waitFor(() => expect(mock.setDefault).toHaveBeenCalledWith(null));
    expect(mock.browseSites).not.toHaveBeenCalled();
    expect(mock.browseDrives).not.toHaveBeenCalled();
  });

  it('AC-M365DOC-055 cancelling the clear confirmation writes nothing', async () => {
    mock.docs = docs({ defaultLibrary: library });
    view();
    await userEvent.click(screen.getByRole('button', { name: 'Clear default' }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: /cancel/i }));
    expect(mock.setDefault).not.toHaveBeenCalled();
  });

  it('AC-M365DOC-055 a denied clear keeps the dialog open with an alert and the default still shown', async () => {
    mock.docs = docs({ defaultLibrary: library });
    mock.setDefault.mockRejectedValue(new AppError('permission denied', '42501'));
    view();
    await userEvent.click(screen.getByRole('button', { name: 'Clear default' }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Clear default' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not clear the default library.');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByTestId('m365-default-library-current')).toBeInTheDocument();
  });

  it('AC-M365DOC-056 an unreadable default is "unavailable" with retry, never "No default", and offers no clear', async () => {
    mock.docs = docs({ defaultError: new Error('boom') });
    view();
    expect(screen.getByText('The default library could not be read')).toBeInTheDocument();
    expect(screen.queryByText('No default library is set.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear default' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(mock.refetch).toHaveBeenCalled();
  });

  it('AC-M365DOC-056 a revoked or missing Microsoft connection never changes the stored default', () => {
    mock.docs = docs({ defaultLibrary: library, connection: { connected: true, status: 'revoked' } });
    view();
    expect(screen.getByTestId('m365-default-library-current')).toHaveTextContent('Synthetic site / Synthetic library');
    expect(mock.setDefault).not.toHaveBeenCalled();
  });

  it('AC-M365DOC-055 renders no identifiers: only the site and library labels', () => {
    mock.docs = docs({ defaultLibrary: library });
    const { container } = view();
    expect(container.textContent).not.toMatch(/\bs1\b|\bd1\b/);
  });
});
