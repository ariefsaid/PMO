import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { zonedDatetimeLocalToInstant } from '@/src/lib/format';
import { expectCreateShell, parentCrumb, renderTopBar } from '@/src/test/createShell';

const { mutations, permission, projectSearch, editorConfig, editorSuspend } = vi.hoisted(() => ({
  permission: { allowed: true },
  /** What the page hands the minutes editor — the flag that withholds the /action entry (C9). */
  editorConfig: { tasksExternal: null as boolean | null },
  /** Optional promise that makes the stubbed MinutesEditor suspend like the lazy chunk in prod. */
  editorSuspend: { promise: null as Promise<void> | null },
  /** The server search the project picker reads (one bounded page per text). */
  projectSearch: { read: vi.fn() },
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    addAttendee: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    removeAttendee: { mutateAsync: vi.fn(), isPending: false },
    addGrant: { mutateAsync: vi.fn(), isPending: false },
    revokeGrant: { mutateAsync: vi.fn(), isPending: false },
    createActionItem: { mutateAsync: vi.fn(), isPending: false },
  },
}));

vi.mock('@/src/hooks/useMeetings', () => ({ useMeetingMutations: () => mutations }));
vi.mock('@/src/hooks/useOrgProfilesLoader', async () => {
  const { repositories } = await import('@/src/lib/repositories');
  return { useOrgProfilesLoader: () => () => repositories.profile.listOrgProfiles() };
});
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => permission.allowed }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { profile: { listOrgProfiles: vi.fn().mockResolvedValue([{ id: 'u2', full_name: 'Sam Member' }]) }, project: { searchPickerOptions: projectSearch.read } } }));
vi.mock('@/src/components/meetings/MinutesEditor', async () => {
  const React = await import('react');
  const liveDocument: never[] = [];
  const EditorStub = React.forwardRef(({ onReady, onChange, editable, tasksExternal }: { onReady: (blocks: never[]) => void; onChange: (blocks: never[]) => void; editable: boolean; tasksExternal: boolean }, ref: React.Ref<{ getDocument: () => never[]; insertActionItem: () => void }>) => {
    if (editorSuspend.promise) throw editorSuspend.promise;
    const [slashMenuOpen, setSlashMenuOpen] = React.useState(false);
    editorConfig.tasksExternal = tasksExternal;
    React.useImperativeHandle(ref, () => ({ getDocument: () => liveDocument, insertActionItem: () => undefined }), []);
    React.useEffect(() => {
      liveDocument.splice(0, liveDocument.length, { type: 'paragraph', children: [], content: [] } as never);
      onReady([...liveDocument]);
    }, [onReady]);
    return <><button type="button" disabled={!editable} onClick={() => { liveDocument.splice(0, liveDocument.length, { type: 'paragraph', children: [], content: [{ text: 'Minutes text' }] } as never); onChange([...liveDocument]); }}>Edit minutes</button><button type="button" disabled={!editable} onClick={() => liveDocument.splice(0, liveDocument.length, { type: 'paragraph', children: [], content: [{ text: 'Pending minutes' }] } as never)}>Edit pending minutes</button><button type="button" disabled={!editable} onClick={() => setSlashMenuOpen(true)}>Show minutes slash menu</button>{slashMenuOpen && <div role="menu" aria-label="Minutes slash menu">{!tasksExternal && <button type="button" role="menuitem">Action item</button>}</div>}</>;
  });
  return { default: EditorStub };
});

import MeetingCreate from './MeetingCreate';

const Probe = () => {
  const location = useLocation();
  return <output data-testid="path">{location.pathname}</output>;
};
const renderPage = (path = '/meetings/new') => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><MemoryRouter initialEntries={[path]}><Probe /><Link to="/meetings">Meetings</Link><MeetingCreate /></MemoryRouter></ToastProvider></QueryClientProvider>);

beforeEach(() => {
  projectSearch.read.mockReset().mockImplementation(async ({ query }: { query: string }) => ({
    rows: [{ id: 'p1', name: 'Harbour Upgrade', short_name: 'North Terminal', code: 'HB-1' }, { id: 'p2', name: 'Harbour Upgrade', short_name: 'North Terminal', code: 'HB-2' }]
      .filter((r) => !query || `${r.name} ${r.short_name} ${r.code}`.toLowerCase().includes(query.toLowerCase())),
    hasMore: false,
  }));
  Object.values(mutations).forEach((mutation) => { mutation.mutateAsync.mockReset().mockResolvedValue(undefined); mutation.isPending = false; });
  mutations.create.mutateAsync.mockResolvedValue({ id: 'meeting-new' });
  permission.allowed = true;
  editorConfig.tasksExternal = null;
  editorSuspend.promise = null;
});

describe('AC-MTG1-001 one-page meeting creation', () => {
  it('#3553: project choice searches by partial title, tells equal titles apart by code and keeps No project optional', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Project' }));
    expect(screen.getByRole('combobox', { name: 'Project' })).toHaveTextContent('No project');
    await user.type(await screen.findByRole('combobox', { name: /^search /i }), 'north');
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['North TerminalHarbour Upgrade · HB-1', 'North TerminalHarbour Upgrade · HB-2']);
    expect(projectSearch.read).toHaveBeenLastCalledWith({ query: 'north', offset: 0 });
  });

  it('AC-MTG1-001: shows inline header, minutes and attendees, but no saved-only sections', () => {
    renderPage();
    expect(screen.getByLabelText(/Title/)).toBeInTheDocument();
    expect(screen.getByLabelText(/When/)).toBeInTheDocument();
    expect(screen.getByText('Minutes')).toBeInTheDocument();
    expect(screen.getByText('Attendees')).toBeInTheDocument();
    expect(screen.queryByText('Action items')).not.toBeInTheDocument();
    expect(screen.queryByText('Sharing')).not.toBeInTheDocument();
  });

  it('gives each remove attendee button the attendee name', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/External guest/), 'Asha Noor');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('button', { name: 'Remove attendee: Asha Noor' })).toBeInTheDocument();
  });

  it('AC-MTG1-002: saves the meeting, attendees and minutes, then replaces the route', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    await user.click(screen.getByRole('button', { name: 'Edit minutes' }));
    await user.type(screen.getByLabelText(/External guest/), 'Guest One');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/meetings/meeting-new'));
    expect(mutations.create.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ title: 'Design review' }));
    expect(mutations.addAttendee.mutateAsync).toHaveBeenCalledWith({ meetingId: 'meeting-new', identity: { display_name: 'Guest One' } });
    expect(mutations.update.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ id: 'meeting-new', patch: { notes: expect.any(Array) } }));
  });

  it('keeps failed guests in the order they were picked even when a later one settles first', async () => {
    mutations.addAttendee.mutateAsync.mockImplementation(({ identity }: { identity: { display_name?: string } }) => {
      if (identity.display_name === 'Guest A') return new Promise((_, reject) => setTimeout(() => reject(new Error('a')), 20));
      if (identity.display_name === 'Guest C') return Promise.reject(new Error('c'));
      return Promise.resolve({});
    });
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    for (const name of ['Guest A', 'Guest B', 'Guest C']) {
      await user.type(screen.getByLabelText(/External guest/), name);
      await user.click(screen.getByRole('button', { name: 'Add' }));
    }
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));
    expect(await screen.findByText(/some details were not saved/i)).toBeInTheDocument();
    const remaining = screen.getAllByRole('button', { name: /^Remove attendee: / }).map((b) => b.getAttribute('aria-label'));
    expect(remaining).toEqual(['Remove attendee: Guest A', 'Remove attendee: Guest C']);
  });

  it('AC-MTG1-003 a pristine editor baseline can be left without a discard dialog', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('link', { name: 'Meetings' }));
    // The unsaved-changes confirm is a destructive ConfirmDialog → role="alertdialog".
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/meetings');
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-MTG1-004: disables Save with a missing-title reason when blank and still validates inline on submit', async () => {
    renderPage();
    const bar = screen.getByTestId('form-bar');
    const saveBtn = within(bar).getByRole('button', { name: 'Save meeting' });
    expect(saveBtn).toBeDisabled();
    expect(within(bar).getByTestId('form-bar-reason')).toHaveTextContent('Enter a meeting title first');
    expect(saveBtn).toHaveAccessibleDescription('Enter a meeting title first');

    fireEvent.submit(saveBtn.closest('form')!);
    expect(await screen.findByText('Meeting title is required.')).toBeInTheDocument();
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
  });

  it('keeps Save enabled on a bad When format and shows the field error when pressed', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Site walk');
    fireEvent.change(screen.getByLabelText(/When/), { target: { value: '' } });
    fireEvent.blur(screen.getByLabelText(/When/));
    const bar = screen.getByTestId('form-bar');
    const saveBtn = within(bar).getByRole('button', { name: 'Save meeting' });
    expect(saveBtn).toBeEnabled();
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();

    await user.click(saveBtn);
    expect(await screen.findByText('Choose a valid date and a local time that exists.')).toBeInTheDocument();
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
  });

  it('shows a spinner on Save and disables Cancel while saving', async () => {
    let resolveCreate!: (value: { id: string }) => void;
    mutations.create.mutateAsync.mockImplementationOnce(() => new Promise((resolve) => { resolveCreate = resolve; }));
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Site walk');
    const bar = screen.getByTestId('form-bar');
    await user.click(within(bar).getByRole('button', { name: 'Save meeting' }));

    await waitFor(() => expect(within(bar).getByTestId('button-spinner')).toBeInTheDocument());
    expect(within(bar).getByRole('button', { name: 'Save meeting' })).toBeDisabled();
    expect(within(bar).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();

    resolveCreate({ id: 'meeting-new' });
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/meetings/meeting-new'));
  });

  it('AC-MTG1-002 saves the editor document even before its change notification arrives', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    await user.click(screen.getByRole('button', { name: 'Edit pending minutes' }));
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/meetings/meeting-new'));
    expect(mutations.update.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      patch: { notes: expect.arrayContaining([expect.objectContaining({ content: [{ text: 'Pending minutes' }] })]) },
    }));
  });

  it('saves a typed guest when the meeting form is submitted', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    await user.type(screen.getByLabelText(/External guest/), 'Guest One');
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));

    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/meetings/meeting-new'));
    expect(mutations.addAttendee.mutateAsync).toHaveBeenCalledWith({
      meetingId: 'meeting-new',
      identity: { display_name: 'Guest One' },
    });
  });

  it('C10 MeetingCreate.tsx:155: prevents adding the same guest twice', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    const guest = screen.getByLabelText(/External guest/);
    await user.type(guest, 'Guest One');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.type(guest, ' guest one ');

    expect(screen.getByText('This guest is already on the list.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
    expect(screen.getAllByText(/Guest One/i)).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Save meeting' }));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/meetings/meeting-new'));
    expect(mutations.addAttendee.mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutations.addAttendee.mutateAsync).toHaveBeenCalledWith({
      meetingId: 'meeting-new',
      identity: { display_name: 'Guest One' },
    });
  });

  it('retains a typed-but-not-added guest after failure and retries it once on the same meeting', async () => {
    mutations.addAttendee.mutateAsync.mockRejectedValueOnce(new Error('attendee write failed'));
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    await user.type(screen.getByLabelText(/External guest/), 'Guest One');
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));

    expect(await screen.findByText(/some details were not saved/i)).toHaveAttribute('role', 'alert');
    expect(screen.getByTestId('path')).toHaveTextContent('/meetings/new');
    expect(screen.getByText('Guest One')).toBeVisible();
    expect(mutations.create.mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutations.addAttendee.mutateAsync).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Save meeting' }));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/meetings/meeting-new'));
    expect(mutations.create.mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutations.addAttendee.mutateAsync).toHaveBeenCalledTimes(2);
    expect(mutations.addAttendee.mutateAsync.mock.calls[0][0]).toEqual({
      meetingId: 'meeting-new', identity: { display_name: 'Guest One' },
    });
    expect(mutations.addAttendee.mutateAsync.mock.calls[1][0]).toEqual({
      meetingId: 'meeting-new', identity: { display_name: 'Guest One' },
    });
  });

  it('AC-MTG1-002 keeps meeting editors disabled while attendee writes are pending', async () => {
    let resolveAttendee!: (value: unknown) => void;
    mutations.addAttendee.mutateAsync.mockImplementationOnce(() => new Promise((resolve) => { resolveAttendee = resolve; }));
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    await user.type(screen.getByLabelText(/External guest/), 'Guest One');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));
    await waitFor(() => expect(mutations.addAttendee.mutateAsync).toHaveBeenCalled());
    expect(screen.getByLabelText(/Title/)).toBeDisabled();
    expect(screen.getByLabelText(/External guest/)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit minutes' })).toBeDisabled();
    resolveAttendee({});
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/meetings/meeting-new'));
  });

  it('AC-MTG1-002: retains failed minutes and attendees, then retries only those parts', async () => {
    mutations.addAttendee.mutateAsync.mockRejectedValueOnce(new Error('attendee write failed'));
    mutations.update.mutateAsync.mockRejectedValueOnce(new Error('minutes write failed'));
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    await user.click(screen.getByRole('button', { name: 'Edit minutes' }));
    await user.type(screen.getByLabelText(/External guest/), 'Guest One');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));
    expect(await screen.findByText(/some details were not saved/i)).toHaveAttribute('role', 'alert');
    expect(screen.getByTestId('path')).toHaveTextContent('/meetings/new');
    expect(screen.getByLabelText(/Title/)).toBeDisabled();
    expect(screen.getByText('Guest One')).toBeVisible();
    expect(mutations.create.mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutations.addAttendee.mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutations.update.mutateAsync).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/meetings/meeting-new'));
    expect(mutations.create.mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutations.addAttendee.mutateAsync).toHaveBeenCalledTimes(2);
    expect(mutations.update.mutateAsync).toHaveBeenCalledTimes(2);
    expect(mutations.addAttendee.mutateAsync.mock.calls[1][0]).toEqual({ meetingId: 'meeting-new', identity: { display_name: 'Guest One' } });
    expect(mutations.update.mutateAsync.mock.calls[1][0]).toEqual(expect.objectContaining({ id: 'meeting-new', patch: { notes: expect.any(Array) } }));
    // The typed minutes survive the failed write and are what the retry sends.
    expect(JSON.stringify(mutations.update.mutateAsync.mock.calls[1][0].patch.notes)).toContain('Minutes text');
  });

  it('AC-MTG1-002 retries attendees without re-saving minutes already acknowledged', async () => {
    mutations.addAttendee.mutateAsync.mockRejectedValueOnce(new Error('attendee write failed'));
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    await user.click(screen.getByRole('button', { name: 'Edit minutes' }));
    await user.type(screen.getByLabelText(/External guest/), 'Guest One');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));
    expect(await screen.findByText(/some details were not saved/i)).toHaveAttribute('role', 'alert');
    expect(mutations.update.mutateAsync).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/meetings/meeting-new'));
    expect(mutations.update.mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutations.addAttendee.mutateAsync).toHaveBeenCalledTimes(2);
  });

  it('AC-MTG1-003: leaving with an unsaved draft asks before discarding and creates nothing', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Unsaved meeting');
    await user.click(screen.getByRole('link', { name: 'Meetings' }));
    // Shared UnsavedChangesDialog (F3a, 444d4ce88): destructive tone, keeping the edits is the default.
    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/meetings');
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-MTG1-006: keeps the create permission gate on direct route access', () => {
    permission.allowed = false;
    renderPage();
    expect(screen.getByText('You do not have permission to create meetings.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save meeting' })).not.toBeInTheDocument();
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
  });
});

// Floor (all-screens/floor-tests/new-meeting.md items 1, 3, 4, 5, 9, 10, 13, 15): each control a
// person can press or type into on the one-page capture, asserted through the create payload.
describe('New meeting — floor: capture controls (floor-tests/new-meeting.md)', () => {
  const save = async () => userEvent.click(screen.getByRole('button', { name: 'Save meeting' }));

  it('floor 1: the back bar returns to the meetings list without creating anything', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /Back to Meetings/ }));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/meetings'));
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
  });

  it('floor 3: the When field’s local date and time reach the payload as that instant', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/Title/), 'Site walk');
    fireEvent.change(screen.getByLabelText(/When/), { target: { value: '20 Nov 2026' } });
    fireEvent.blur(screen.getByLabelText(/When/));
    fireEvent.change(screen.getByLabelText(/^Time$/), { target: { value: '09:30' } });
    await save();

    await waitFor(() => expect(mutations.create.mutateAsync).toHaveBeenCalled());
    const [input] = mutations.create.mutateAsync.mock.calls[0];
    expect(input.occurred_at).toBe(zonedDatetimeLocalToInstant('2026-11-20T09:30')!.toISOString());
  });

  it('floor 4: a typed location is saved with the meeting', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/Title/), 'Site walk');
    await userEvent.type(screen.getByLabelText(/Location/), 'Site office');
    await save();

    await waitFor(() => expect(mutations.create.mutateAsync).toHaveBeenCalled());
    expect(mutations.create.mutateAsync.mock.calls[0][0]).toMatchObject({ location: 'Site office' });
  });

  it('floor 5 #3553: the chosen project id reaches the payload; clearing it saves no project', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Site walk');
    await user.click(screen.getByRole('combobox', { name: 'Project' }));
    await user.type(await screen.findByRole('combobox', { name: /^search /i }), 'HB-2');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    await user.keyboard('{ArrowDown}{Enter}');
    expect(screen.getByRole('combobox', { name: 'Project' })).toHaveTextContent('North Terminal');
    await user.click(screen.getByRole('button', { name: 'Clear project' }));
    await user.click(screen.getByRole('combobox', { name: 'Project' }));
    await user.type(await screen.findByRole('combobox', { name: /^search /i }), 'HB-2');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    await user.keyboard('{ArrowDown}{Enter}');
    await save();

    await waitFor(() => expect(mutations.create.mutateAsync).toHaveBeenCalled());
    expect(mutations.create.mutateAsync.mock.calls[0][0]).toMatchObject({ project_id: 'p2' });
  });

  it('#3553: with no project chosen the payload carries null', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/Title/), 'Site walk');
    await save();
    await waitFor(() => expect(mutations.create.mutateAsync).toHaveBeenCalled());
    expect(mutations.create.mutateAsync.mock.calls[0][0]).toMatchObject({ project_id: null });
  });

  it('#2112 writes attendees in pick order, one at a time, and still reports the one that failed', async () => {
    const started: string[] = [];
    let inFlight = 0; let maxInFlight = 0;
    mutations.addAttendee.mutateAsync.mockImplementation(async (a: { identity: { profile_id?: string; display_name?: string } }) => {
      const key = a.identity.profile_id ?? a.identity.display_name ?? '';
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      try {
      // earlier picks are slower: a concurrent writer would land later picks first
      await new Promise((r) => setTimeout(r, key === 'Guest One' ? 30 : 5));
      started.push(key);
      if (key === 'Guest Two') throw new Error('guest write failed');
      } finally { inFlight--; }
    });
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    await user.click(screen.getByRole('combobox', { name: 'Add attendee' }));
    await user.click(await screen.findByRole('option', { name: /Sam Member/ }));
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    for (const name of ['Guest One', 'Guest Two', 'Guest Three']) {
      await user.type(screen.getByLabelText(/External guest/), name);
      await user.click(screen.getByRole('button', { name: 'Add' }));
    }
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));

    expect(await screen.findByText(/some details were not saved/i)).toBeInTheDocument();
    expect(started).toEqual(['u2', 'Guest One', 'Guest Two', 'Guest Three']);
    expect(maxInFlight).toBe(1);
    expect(screen.getByText('Guest Two')).toBeVisible();
    expect(screen.queryByText('Sam Member')).not.toBeInTheDocument();
    mutations.addAttendee.mutateAsync.mockReset();
  });

  it('floor 9: an organisation member picked from the member picker is saved as an attendee', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    await user.click(screen.getByRole('combobox', { name: 'Add attendee' }));
    await user.click(await screen.findByRole('option', { name: /Sam Member/ }));
    expect(screen.getByText('Sam Member')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));

    await waitFor(() => expect(mutations.addAttendee.mutateAsync).toHaveBeenCalledWith({
      meetingId: 'meeting-new',
      identity: { profile_id: 'u2' },
    }));
  });

  it('floor 10: removing a member attendee keeps them out of the saved meeting', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    await user.click(screen.getByRole('combobox', { name: 'Add attendee' }));
    await user.click(await screen.findByRole('option', { name: /Sam Member/ }));
    await user.click(screen.getByRole('button', { name: 'Remove attendee: Sam Member' }));
    expect(screen.queryByRole('button', { name: 'Remove attendee: Sam Member' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));

    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/meetings/meeting-new'));
    expect(mutations.addAttendee.mutateAsync).not.toHaveBeenCalled();
  });

  it('floor 13: removing a guest keeps them out of the saved meeting', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/Title/), 'Design review');
    await user.type(screen.getByLabelText(/External guest/), 'Asha Noor');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(screen.getByRole('button', { name: 'Remove attendee: Asha Noor' }));
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));

    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/meetings/meeting-new'));
    expect(mutations.addAttendee.mutateAsync).not.toHaveBeenCalled();
  });

  it('floor 15: Keep editing in the leave dialog keeps the draft and writes nothing', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/Title/), 'Unsaved meeting');
    await userEvent.click(screen.getByRole('button', { name: /Back to Meetings/ }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/meetings/new');
    expect(screen.getByLabelText(/Title/)).toHaveValue('Unsaved meeting');
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
  });

  it('floor 15: a typed guest name alone arms the leave guard', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/External guest/), 'Guest One');
    await user.click(screen.getByRole('link', { name: 'Meetings' }));

    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/meetings/new');
  });

  it('floor 15: typed minutes alone arm the leave guard', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Edit minutes' }));
    await user.click(screen.getByRole('link', { name: 'Meetings' }));

    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/meetings/new');
  });
});

/**
 * Rule 1 (judging move 1): a create form is a plain page title, not a record header — there is no
 * record yet, so no avatar card and no second back beside the breadcrumb.
 */
describe('rule 1 — the create shell', () => {
  it('rule 1: the page carries a plain title, and typing a title does not grow a second header', async () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'New meeting' })).toBeVisible();

    await userEvent.type(screen.getByLabelText(/Title/), 'Design review');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Design review' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Title/ })).toHaveValue('Design review');
  });

  it('rule 1: the one primary action sits in the shared form bar, with a ghost Cancel beside it', async () => {
    renderPage();
    const bar = screen.getByTestId('form-bar');
    const saveBtn = within(bar).getByRole('button', { name: 'Save meeting' });
    const cancelBtn = within(bar).getByRole('button', { name: 'Cancel' });
    expect(saveBtn).toBeDisabled();
    expect(saveBtn).toHaveAccessibleDescription('Enter a meeting title first');
    expect(cancelBtn).toBeEnabled();
    expect(cancelBtn.className).toContain('hover:bg-muted');
    expect(screen.getAllByRole('button', { name: 'Save meeting' })).toHaveLength(1);

    await userEvent.type(screen.getByLabelText(/Title/), 'Design review');
    expect(saveBtn).toBeEnabled();
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();
  });

  it('rule 1: Cancel leaves through the same guard, back to the meetings list', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/Title/), 'Unsaved meeting');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByRole('button', { name: 'Discard' }));

    expect(screen.getByTestId('path')).toHaveTextContent('/meetings');
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
  });
});

/**
 * Rule 2 (judging move 2, C9): the palette offered "Action item — Create a task from this line" and it
 * created nothing. A meeting has no record to attach a task to until it is saved, so the entry is
 * withheld here; the record's editor owns the real task flow (minutesSlashMenu.test.ts proves the flag
 * removes the entry, and the record page's suite proves the entry still exists there).
 */
describe('rule 2 — no dead action-item entry', () => {
  it('rule 2: the create page slash menu withholds the action-item entry instead of mounting a no-op control', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Show minutes slash menu' }));
    const slashMenu = screen.getByRole('menu', { name: 'Minutes slash menu' });
    expect(within(slashMenu).queryByRole('menuitem', { name: 'Action item' })).not.toBeInTheDocument();
    expect(editorConfig.tasksExternal).toBe(true);
  });
});

describe('AC-MTG-060 — Save button stability while lazy MinutesEditor loads', () => {
  it('locks the Minutes Suspense fallback to the same height as the resolved editor so Save cannot shift mid-click', async () => {
    let releaseEditor!: () => void;
    editorSuspend.promise = new Promise<void>((resolve) => { releaseEditor = resolve; });

    renderPage();
    const fallback = screen.getByTestId('liststate-loading');
    expect(fallback).toHaveClass('h-28', 'overflow-hidden');

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Title/), 'Shift-free meeting');
    await user.click(screen.getByRole('button', { name: 'Save meeting' }));
    await waitFor(() => expect(mutations.create.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ title: 'Shift-free meeting' })));

    editorSuspend.promise = null;
    await act(async () => { releaseEditor(); });
  });
});

describe('New meeting in the create shell (#2447)', () => {
  it('has one title above the panel, one phone back link and the bar at the window foot', () => {
    renderPage();
    expectCreateShell('New meeting', 'Back to Meetings');
  });

  it('Cancel on a dirty form asks before it leaves', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/Title/), 'Unsaved meeting');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/meetings/new');
  });

  it('the top-bar parent link asks before it drops a dirty form', async () => {
    const toParent = vi.fn();
    renderTopBar('/meetings/new', toParent);
    renderPage();
    await userEvent.type(screen.getByLabelText(/Title/), 'Unsaved meeting');
    await userEvent.click(parentCrumb());
    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    expect(toParent).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(toParent).toHaveBeenCalledWith('/meetings');
  });
});
