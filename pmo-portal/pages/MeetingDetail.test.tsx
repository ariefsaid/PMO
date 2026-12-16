import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { Breadcrumb } from '@/src/components/shell/Breadcrumb';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

const { meetingState, attendeesState, grantsState, actionItemsState, profilesState, mutations, routeTaskWriteMock, tabState, readEnabled } =
  vi.hoisted(() => ({
    tabState: { tab: undefined as string | undefined },
    readEnabled: { attendees: undefined as boolean | undefined, grants: undefined as boolean | undefined, actions: undefined as boolean | undefined },
    meetingState: {
      data: null as unknown,
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    },
    attendeesState: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
    grantsState: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
    actionItemsState: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
    profilesState: {
      data: [
        { id: 'author-1', full_name: 'Ari Author', role: 'Engineer' },
        { id: 'peer-1', full_name: 'Putri Peer', role: 'Engineer' },
      ] as unknown[],
      isPending: false,
      isError: false,
    },
    mutations: {
      create: { mutateAsync: vi.fn(), isPending: false },
      update: { mutateAsync: vi.fn(), isPending: false },
      archive: { mutateAsync: vi.fn(), isPending: false },
      restore: { mutateAsync: vi.fn(), isPending: false },
      remove: { mutateAsync: vi.fn(), isPending: false },
      addAttendee: { mutateAsync: vi.fn(), isPending: false },
      removeAttendee: { mutateAsync: vi.fn(), isPending: false },
      addGrant: { mutateAsync: vi.fn(), isPending: false },
      revokeGrant: { mutateAsync: vi.fn(), isPending: false },
      createActionItem: { mutateAsync: vi.fn(), isPending: false },
    },
    routeTaskWriteMock: vi.fn(() => 'pmo'),
  }));

vi.mock('@/src/hooks/useMeetings', () => ({
  useMeeting: () => meetingState,
  useMeetingAttendees: (_id: string, enabled?: boolean) => { readEnabled.attendees = enabled; return attendeesState; },
  useMeetingGrants: (_id: string, enabled?: boolean) => { readEnabled.grants = enabled; return grantsState; },
  useMeetingActionItems: (_id: string, enabled?: boolean) => { readEnabled.actions = enabled; return actionItemsState; },
  useMeetingMutations: () => mutations,
}));

const projectPickerRead = vi.hoisted(() => vi.fn());
const pickerState = vi.hoisted(() => ({
  data: undefined as Array<{ id: string; name: string; short_name?: string | null }> | undefined,
  isPending: false, isError: false, isFetching: false, isFetched: false, refetch: vi.fn(),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectPickerOptions: (enabled: boolean) => {
    projectPickerRead(enabled);
    return pickerState;
  },
}));

vi.mock('@/src/hooks/useTasks', () => ({
  useAssignableProfiles: () => profilesState,
}));

let currentUserId = 'author-1';
vi.mock('@/src/hooks/useOrgProfilesLoader', async () => {
  const { repositories } = await import('@/src/lib/repositories');
  return { useOrgProfilesLoader: () => () => repositories.profile.listOrgProfiles() };
});
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: currentUserId, org_id: 'org-1' } }),
}));

// list-working-set-return (#683): BackBar/archive/delete now navigate via the real router
// (useListReturn), so `useNavigate` stays UNMOCKED — only `useParams` is pinned, since these
// tests render MeetingDetail directly rather than through a matched `/meetings/:meetingId` route.
vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>();
  return {
    ...actual,
    // The record's section lives in the address (map #3277 rule 10), so the pinned params carry it.
    useParams: () => ({ meetingId: 'm1', tab: tabState.tab }),
  };
});

let realRole: Role = 'Engineer';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({
  routeTaskWrite: routeTaskWriteMock,
}));

vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    // #2106: the minutes' action items now resolve through one batched read from the page's provider.
    task: { listByIds: vi.fn().mockResolvedValue([]), get: vi.fn().mockResolvedValue(null) },
    profile: {
      listOrgProfiles: vi.fn().mockResolvedValue([
        { id: 'author-1', full_name: 'Ari Author' },
        { id: 'peer-1', full_name: 'Putri Peer' },
        { id: 'pm-1', full_name: 'Paula PM' },
      ]),
    },
  },
}));


// #805: the real BlockNote editor is a lazy chunk exercised by its own tests + e2e. Here a stub honours
// the same contract (onReady baseline, onChange, /action request, imperative insertActionItem) so
// the page's save / modal / gate wiring is what is under test.
const { insertActionItem } = vi.hoisted(() => ({ insertActionItem: vi.fn() }));
vi.mock('@/src/components/meetings/MinutesEditor', async () => {
  const React = await import('react');
  type Block = { content?: Array<{ text?: string }>; children: unknown[]; type: string };
  const Stub = React.forwardRef<
    { insertActionItem: (id: string) => void; getDocument: () => Block[] },
    {
      initialBlocks: Block[];
      editable: boolean;
      tasksExternal: boolean;
      onReady: (b: Block[]) => void;
      onChange: (b: Block[]) => void;
      onRequestAction: (line: string) => void;
    }
  >(function Stub({ initialBlocks, editable, tasksExternal, onReady, onChange, onRequestAction }, ref) {
    // The live document: Save reads it through the handle, not the (deferred) onChange copy.
    const doc = React.useRef<Block[]>(initialBlocks);
    const [slashMenuOpen, setSlashMenuOpen] = React.useState(false);
    const [inserted, setInserted] = React.useState<string[]>([]);
    React.useImperativeHandle(ref, () => ({ insertActionItem: (id: string) => { insertActionItem(id); setInserted((items) => [...items, id]); }, getDocument: () => doc.current }), []);
    React.useEffect(() => onReady(initialBlocks), []); // eslint-disable-line react-hooks/exhaustive-deps
    return (
      <div data-testid="stub-editor" data-editable={String(editable)} data-tasks-external={String(tasksExternal)}>
        {inserted.map((id) => <p key={id}>Action block {id}</p>)}
        {initialBlocks.map((b, i) => (
          <p key={i}>{(b.content ?? []).map((r) => r.text).join('')}</p>
        ))}
        {editable && (
          <button
            type="button"
            data-testid="stub-type"
            onClick={() => {
              doc.current = [...initialBlocks, { type: 'paragraph', content: [{ text: 'by Friday' }], children: [] }];
              onChange(doc.current);
            }}
          >
            type
          </button>
        )}
        {editable && (
          // A keystroke whose change notification has not committed yet.
          <button
            type="button"
            data-testid="stub-type-pending"
            onClick={() => {
              doc.current = [...doc.current, { type: 'paragraph', content: [{ text: 'last words' }], children: [] }];
            }}
          >
            type pending
          </button>
        )}
        {editable && !tasksExternal && (
          <button
            type="button"
            data-testid="stub-action"
            onClick={() => onRequestAction('Order the flange samples')}
          >
            /action
          </button>
        )}
        {editable && (
          <button type="button" onClick={() => setSlashMenuOpen(true)}>Show minutes slash menu</button>
        )}
        {editable && slashMenuOpen && (
          <div role="menu" aria-label="Minutes slash menu">
            {!tasksExternal && (
              <button type="button" role="menuitem" onClick={() => onRequestAction('Order the flange samples')}>
                Action item
              </button>
            )}
          </div>
        )}
      </div>
    );
  });
  return { default: Stub };
});

import MeetingDetail from './MeetingDetail';

const baseMeeting = {
  id: 'm1',
  org_id: 'org-1',
  title: 'Kickoff with Acme',
  occurred_at: '2026-08-20T09:00:00Z',
  location: 'Site office',
  project_id: 'p1',
  project: {
    id: 'p1',
    name: 'Harbour Upgrade',
    project_manager_id: 'pm-1',
    pm: { id: 'pm-1', full_name: 'Paula PM' },
  },
  notes: [
    { type: 'p', text: 'Discussed the pipeline schedule' },
    { type: 'p', text: 'Order the flange samples' },
  ],
  notes_schema_version: 1,
  created_by_id: 'author-1',
  is_template: false,
  archived_at: null,
  created_at: '2026-08-20T09:00:00Z',
  updated_at: '2026-08-20T09:00:00Z',
};

/** #2106: MeetingMinutes mounts its action-item batch, which needs the app's query client. */
const withQuery = (ui: React.ReactElement) =>
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;

const pageTree = (role: Role = 'Engineer', tab?: string) => {
  realRole = role;
  tabState.tab = tab;
  return withQuery(
    <ToastProvider>
      <MemoryRouter initialEntries={[`/meetings/m1${tab ? `/${tab}` : ''}`]}>
        <Routes>
          <Route path="/meetings/:meetingId/:tab" element={<MeetingDetail />} />
          <Route path="/meetings/:meetingId" element={<MeetingDetail />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
};

const renderPage = (role: Role = 'Engineer', tab?: string) => render(pageTree(role, tab));

// list-working-set-return (#683): reads the URL a Meetings-index Route landed on, for the
// AC-LRC-008 return-context tests below (a plain <MeetingDetail /> above has no Routes to land
// anywhere, so those tests route it properly instead).
const MeetingsIndexProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="meetings-index-probe">Meetings index{location.search}</div>;
};

const renderRouted = (initialEntry: string | { pathname: string; state?: unknown }, role: Role = 'Engineer') => {
  realRole = role;
  return render(withQuery(
    <ToastProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/meetings/:meetingId/:tab" element={<MeetingDetail />} />
          <Route path="/meetings/:meetingId" element={<MeetingDetail />} />
          <Route path="/meetings" element={<MeetingsIndexProbe />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  ));
};

const MeetingDetailWithBreadcrumb: React.FC = () => {
  const navigate = useNavigate();
  return (
    <>
      <Breadcrumb
        parts={[
          { label: 'Meetings', href: '/meetings', onClick: () => navigate('/meetings') },
          { label: 'Kickoff with Acme' },
        ]}
      />
      <MeetingDetail />
    </>
  );
};

const renderRoutedWithBreadcrumb = (role: Role = 'Engineer') => {
  realRole = role;
  return render(withQuery(
    <ToastProvider>
      <MemoryRouter initialEntries={['/meetings/m1']}>
        <Routes>
          <Route path="/meetings/:meetingId" element={<MeetingDetailWithBreadcrumb />} />
          <Route path="/meetings" element={<MeetingsIndexProbe />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  ));
};

beforeEach(() => {
  readEnabled.attendees = undefined; readEnabled.grants = undefined; readEnabled.actions = undefined;
  projectPickerRead.mockClear();
  Object.assign(pickerState, { data: [{ id: 'p1', name: 'Harbour Upgrade', short_name: 'North Terminal' }], isPending: false, isError: false, isFetching: false, isFetched: false });
  pickerState.refetch.mockReset();
  meetingState.data = { ...baseMeeting };
  meetingState.isPending = false;
  meetingState.isError = false;
  attendeesState.data = [];
  attendeesState.isPending = false;
  attendeesState.isError = false;
  attendeesState.refetch.mockReset();
  grantsState.data = [];
  grantsState.isPending = false;
  grantsState.isError = false;
  grantsState.refetch.mockReset();
  actionItemsState.data = [];
  actionItemsState.isPending = false;
  actionItemsState.isError = false;
  actionItemsState.refetch.mockReset();
  profilesState.data = [
    { id: 'author-1', full_name: 'Ari Author', role: 'Engineer' },
    { id: 'peer-1', full_name: 'Putri Peer', role: 'Engineer' },
  ];
  profilesState.isPending = false;
  profilesState.isError = false;
  Object.values(mutations).forEach((m) => {
    m.mutateAsync.mockReset();
    m.mutateAsync.mockResolvedValue(undefined);
    m.isPending = false;
  });
  routeTaskWriteMock.mockReset();
  routeTaskWriteMock.mockReturnValue('pmo');
  currentUserId = 'author-1';
  realRole = 'Engineer';
});

it('shows the meeting before starting its secondary reads, then starts them together', () => {
  const tree = (ready: boolean) => <AfterFirstDataContext.Provider value={ready}>{pageTree('Project Manager')}</AfterFirstDataContext.Provider>;
  const view = render(tree(false));
  expect(screen.getByRole('heading', { level: 1, name: 'Kickoff with Acme' })).toBeInTheDocument();
  expect(readEnabled).toEqual({ attendees: false, grants: false, actions: false });
  view.rerender(tree(true));
  expect(readEnabled).toEqual({ attendees: true, grants: true, actions: true });
});

it('does not show an action item count before the read completes', () => {
  actionItemsState.isPending = true;
  render(<AfterFirstDataContext.Provider value={false}>{pageTree('Project Manager')}</AfterFirstDataContext.Provider>);
  expect(screen.getByRole('tab', { name: 'Action items' })).toBeInTheDocument();
});

it('does not start meeting secondary reads for a record that is still loading', () => {
  meetingState.isPending = true;
  render(<AfterFirstDataContext.Provider value={true}>{pageTree('Project Manager')}</AfterFirstDataContext.Provider>);
  expect(screen.getByTestId('meeting-loading')).toBeInTheDocument();
  expect(readEnabled).toEqual({ attendees: false, grants: false, actions: false });
});

it('keeps project choices idle until the author opens Edit details', async () => {
  renderPage('Engineer');
  expect(projectPickerRead).toHaveBeenLastCalledWith(false);
  await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
  expect(projectPickerRead).toHaveBeenLastCalledWith(true);
});

const live = (role: 'status' | 'alert', re: RegExp) => screen.queryAllByRole(role).find((el) => re.test(el.textContent ?? ''));
describe('meeting header project field (#3546)', () => {
  const openEdit = async () => { renderPage('Engineer'); await userEvent.click(await screen.findByRole('button', { name: 'Edit details' })); return screen.getByLabelText('Project') as HTMLSelectElement; };
  const shown = (select: HTMLSelectElement) => select.selectedOptions[0]?.textContent;

  it('keeps the saved project selected from the meeting while choices load', async () => {
    Object.assign(pickerState, { data: undefined, isPending: true, isFetching: true });
    const select = await openEdit();
    expect(shown(select)).toBe('Harbour Upgrade');
    expect(live('status', /Loading projects/)).toBeDefined();
  });

  it('keeps the saved project and offers one retry of the project read when it fails', async () => {
    Object.assign(pickerState, { data: undefined, isPending: false, isError: true });
    const select = await openEdit();
    expect(shown(select)).toBe('Harbour Upgrade');
    expect(live('alert', /Projects could not be loaded/)).toBeDefined();
    const retry = screen.getByRole('button', { name: 'Retry projects' });
    await userEvent.click(retry);
    expect(pickerState.refetch).toHaveBeenCalledTimes(1);
  });

  it('keeps the same focused retry while the failed project read goes back to pending', async () => {
    Object.assign(pickerState, { data: undefined, isError: true, isFetched: true });
    const view = renderPage('Engineer');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    const retry = screen.getByRole('button', { name: 'Retry projects' });
    await userEvent.click(retry);
    Object.assign(pickerState, { isError: false, isPending: true, isFetching: true });
    view.rerender(pageTree('Engineer'));
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(retry);
    expect(pickerState.refetch).toHaveBeenCalledTimes(1);
  });

  it('ignores a second Retry activation while the project read runs', async () => {
    Object.assign(pickerState, { data: undefined, isError: true, isFetching: true });
    await openEdit();
    await userEvent.click(screen.getByRole('button', { name: 'Retry projects' }));
    expect(pickerState.refetch).not.toHaveBeenCalled();
  });

  it('shows a saved project the list omits, without a raw id or No project', async () => {
    pickerState.data = [{ id: 'p2', name: 'Other Site' }];
    const select = await openEdit();
    expect(shown(select)).toBe('Harbour Upgrade');
    expect(live('status', /projects/i)).toBeUndefined();
  });

  it('a link with no matching meeting project reads Project unavailable, never the raw id', async () => {
    meetingState.data = { ...baseMeeting, project_id: 'p9-uuid', project: null };
    const select = await openEdit();
    expect(shown(select)).toBe('Project unavailable');
    expect(select.value).toBe('p9-uuid');
    expect(screen.queryByText('p9-uuid')).not.toBeInTheDocument();
  });

  it('choosing another project drops the saved label; explicit No project stays', async () => {
    pickerState.data = [{ id: 'p1', name: 'Harbour Upgrade', short_name: 'North Terminal' }, { id: 'p2', name: 'Other Site' }];
    const select = await openEdit();
    await userEvent.selectOptions(select, 'p2');
    expect(shown(select)).toBe('Other Site');
    await userEvent.selectOptions(select, '');
    expect(shown(select)).toBe('No project');
  });

  it('a meeting without a project and a loaded empty list reads No project with no status', async () => {
    meetingState.data = { ...baseMeeting, project_id: null, project: null };
    pickerState.data = [];
    const select = await openEdit();
    expect(shown(select)).toBe('No project');
    expect(live('status', /projects/i)).toBeUndefined();
    expect(live('alert', /Projects could not/)).toBeUndefined();
  });
});

describe('MeetingDetail — unsaved minutes navigation guard', () => {
  it('AC-MTG-301: pristine minutes breadcrumb reaches Meetings without a dialog', async () => {
    renderRoutedWithBreadcrumb();
    expect(await screen.findByTestId('stub-editor', {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.getByTestId('minutes-save')).toBeDisabled();

    await userEvent.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Meetings' }));

    expect(await screen.findByTestId('meetings-index-probe')).toHaveTextContent('Meetings index');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('AC-MTG-302: beforeunload is armed only while Save minutes is enabled', async () => {
    renderPage('Engineer');
    await screen.findByTestId('stub-editor', {}, { timeout: 10_000 });

    const pristineEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(pristineEvent);
    expect(pristineEvent.defaultPrevented).toBe(false);

    await userEvent.click(screen.getByTestId('stub-type'));
    expect(screen.getByTestId('minutes-save')).toBeEnabled();
    const dirtyEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirtyEvent);
    expect(dirtyEvent.defaultPrevented).toBe(true);
    expect(dirtyEvent.returnValue).toBe(false);

    await userEvent.click(screen.getByTestId('minutes-save'));
    await waitFor(() => expect(screen.getByTestId('minutes-save')).toBeDisabled());
    const savedEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(savedEvent);
    expect(savedEvent.defaultPrevented).toBe(false);
  });

  it('guards header edits during navigation and document unload with shared draft wording', async () => {
    renderRoutedWithBreadcrumb();
    await screen.findByTestId('stub-editor', {}, { timeout: 10_000 });
    await userEvent.click(screen.getByTestId('meeting-header-edit'));
    await userEvent.type(screen.getByLabelText(/Title/), ' updated');

    const dirtyEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirtyEvent);
    expect(dirtyEvent.defaultPrevented).toBe(true);

    await userEvent.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Meetings' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    expect(dialog).toHaveTextContent('What you typed here will be lost.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByTestId('meetings-index-probe')).not.toBeInTheDocument();
  });

  it('blocks ordinary same-origin anchor activation while dirty; Stay preserves edits', async () => {
    renderRoutedWithBreadcrumb();
    await screen.findByTestId('stub-editor', {}, { timeout: 10_000 });
    await userEvent.click(screen.getByTestId('stub-type'));

    await userEvent.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Meetings' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));

    expect(screen.queryByRole('alertdialog', { name: 'Discard your changes?' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('meetings-index-probe')).not.toBeInTheDocument();
    expect(screen.getByTestId('minutes-save')).toBeEnabled();
  });

  it('the mobile Back to Meetings bar goes through the same guard: dialog while dirty; Leave returns to the captured list context', async () => {
    renderRouted({
      pathname: '/meetings/m1',
      state: {
        pmoListReturn: {
          list: 'meetings',
          path: '/meetings?project=33333333-3333-4333-8333-333333333333',
        },
      },
    });
    await screen.findByTestId('stub-editor', {}, { timeout: 10_000 });
    await userEvent.click(screen.getByTestId('stub-type'));

    fireEvent.click(screen.getByTestId('mobile-back-bar').querySelector('button')!);
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    expect(screen.queryByTestId('meetings-index-probe')).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(await screen.findByTestId('meetings-index-probe')).toHaveTextContent(
      'Meetings index?project=33333333-3333-4333-8333-333333333333',
    );
    expect(mutations.update.mutateAsync).not.toHaveBeenCalled();
  });

  it('Leave from a breadcrumb runs the crumb\'s own navigation (router state intact)', async () => {
    const CrumbWithState: React.FC = () => {
      const navigate = useNavigate();
      return (
        <>
          <Breadcrumb
            parts={[
              {
                label: 'Meetings',
                href: '/meetings?project=p1',
                onClick: () => navigate('/meetings?project=p1', { state: { restoreScroll: 120 } }),
              },
              { label: 'Kickoff with Acme' },
            ]}
          />
          <MeetingDetail />
        </>
      );
    };
    const StateProbe: React.FC = () => {
      const location = useLocation();
      return <div data-testid="state-probe">{`${location.search}|${JSON.stringify(location.state)}`}</div>;
    };
    realRole = 'Engineer';
    render(withQuery(
      <ToastProvider>
        <MemoryRouter initialEntries={['/meetings/m1']}>
          <Routes>
            <Route path="/meetings/:meetingId" element={<CrumbWithState />} />
            <Route path="/meetings" element={<StateProbe />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    ));
    await screen.findByTestId('stub-editor', {}, { timeout: 10_000 });
    await userEvent.click(screen.getByTestId('stub-type'));

    await userEvent.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Meetings' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));

    expect(await screen.findByTestId('state-probe')).toHaveTextContent('?project=p1|{"restoreScroll":120}');
  });

  it('navigates to the captured local destination after Leave without saving minutes', async () => {
    renderRoutedWithBreadcrumb();
    await screen.findByTestId('stub-editor', {}, { timeout: 10_000 });
    await userEvent.click(screen.getByTestId('stub-type'));

    await userEvent.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Meetings' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));

    expect(await screen.findByTestId('meetings-index-probe')).toHaveTextContent('Meetings index');
    expect(mutations.update.mutateAsync).not.toHaveBeenCalled();
  });
});

describe('MeetingDetail — author editing (OD-MTG-1: an Engineer author minutes their own meeting)', () => {
  it('the AUTHOR sees the editable minutes editor — v1 lines upgraded to blocks — and a Save affordance', async () => {
    renderPage('Engineer');
    expect(await screen.findByTestId('stub-editor')).toHaveAttribute('data-editable', 'true');
    expect(screen.getByTestId('minutes-editor')).toBeInTheDocument();
    // AC-MTG-201: the v1 lines reach the editor as paragraphs with the same text — no data loss.
    expect(screen.getByText('Discussed the pipeline schedule')).toBeInTheDocument();
    expect(screen.getByText('Order the flange samples')).toBeInTheDocument();
    expect(screen.getByTestId('minutes-save')).toBeInTheDocument();
  });

  it('Save is disabled until the document changes, then persists the BlockNote document through the repository', async () => {
    renderPage('Engineer');
    await screen.findByTestId('stub-editor');
    expect(screen.getByTestId('minutes-save')).toBeDisabled();
    await userEvent.click(screen.getByTestId('stub-type'));
    await userEvent.click(screen.getByTestId('minutes-save'));
    await waitFor(() => expect(mutations.update.mutateAsync).toHaveBeenCalled());
    const call = mutations.update.mutateAsync.mock.calls[0][0];
    expect(call.id).toBe('m1');
    // v2: the saved array is the editor's blocks (upgraded v1 + the new one) — never notes_text.
    expect(call.patch.notes).toHaveLength(3);
    expect(call.patch.notes[0]).toMatchObject({ type: 'paragraph', content: [{ text: 'Discussed the pipeline schedule' }] });
    expect(call.patch.notes[2]).toMatchObject({ type: 'paragraph', content: [{ text: 'by Friday' }] });
    expect(call.patch).not.toHaveProperty('notes_text');
  });

  it('AC-MRT-001 Save persists the live editor document, including an edit whose change notification is still pending', async () => {
    renderPage('Engineer');
    await screen.findByTestId('stub-editor');
    await userEvent.click(screen.getByTestId('stub-type'));
    await userEvent.click(screen.getByTestId('stub-type-pending'));
    await userEvent.click(screen.getByTestId('minutes-save'));
    await waitFor(() => expect(mutations.update.mutateAsync).toHaveBeenCalled());
    const notes = mutations.update.mutateAsync.mock.calls[0][0].patch.notes;
    expect(notes).toHaveLength(4);
    expect(notes[3]).toMatchObject({ content: [{ text: 'last words' }] });
  });

  // DD-MTG-8: /action is an INFORMED authoring act — the modal, never a silent copy. The task
  // name lands in org-wide `tasks_select`, outside the attendance-keyed read model, so the
  // author must consciously publish exactly the text they choose.
  it('/action opens the task-create modal PREFILLED from the line — no task exists yet (DD-MTG-8)', async () => {
    renderPage('Engineer');
    await userEvent.click(await screen.findByTestId('stub-action'));
    const dialog = await screen.findByRole('dialog', { name: /New action item/ });
    expect(within(dialog).getByLabelText(/Task name/)).toHaveValue('Order the flange samples');
    expect(within(dialog).getByTestId('action-modal-project')).toHaveTextContent('Harbour Upgrade');
    // The privacy point: NOTHING was created by merely opening the modal.
    expect(mutations.createActionItem.mutateAsync).not.toHaveBeenCalled();
    expect(insertActionItem).not.toHaveBeenCalled();
  });

  it('the author opens a blank action-item form from the visible section control without creating a task', async () => {
    // The action items are their own section of the record (map #3277 rule 6); its header carries the Add.
    renderPage('Engineer', 'actionitems');
    await userEvent.click(await screen.findByRole('button', { name: 'Add action item' }));
    const dialog = await screen.findByRole('dialog', { name: /New action item/ });
    expect(within(dialog).getByLabelText(/Task name/)).toHaveValue('');
    expect(mutations.createActionItem.mutateAsync).not.toHaveBeenCalled();
  });

  it('submitting the modal creates the task with the text the author EDITED and inserts a block referencing ONLY its id (DD-MTG-2)', async () => {
    mutations.createActionItem.mutateAsync.mockResolvedValue({ id: 'task-new' });
    renderPage('Engineer');
    await userEvent.click(await screen.findByTestId('stub-action'));
    const dialog = await screen.findByRole('dialog', { name: /New action item/ });
    const name = within(dialog).getByLabelText(/Task name/);
    await userEvent.clear(name);
    await userEvent.type(name, 'Chase the flange samples (redacted client)');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Owner' }));
    await userEvent.click(await screen.findByRole('option', { name: /Putri Peer/ }));
    await userEvent.type(within(dialog).getByLabelText('Due date'), '2099-12-31');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create task' }));
    await waitFor(() =>
      expect(mutations.createActionItem.mutateAsync).toHaveBeenCalledWith({
        meetingId: 'm1',
        projectId: 'p1',
        name: 'Chase the flange samples (redacted client)',
        assigneeId: 'peer-1',
        endDate: '2099-12-31',
      }),
    );
    await waitFor(() => expect(insertActionItem).toHaveBeenCalledWith('task-new'));
  });

  it('keeps an inserted action block across meeting tab switches', async () => {
    mutations.createActionItem.mutateAsync.mockResolvedValue({ id: 'task-new' });
    const view = renderPage('Engineer');
    await userEvent.click(await screen.findByTestId('stub-action'));
    const dialog = await screen.findByRole('dialog', { name: /New action item/ });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create task' }));
    expect(await screen.findByText('Action block task-new')).toBeVisible();
    view.rerender(pageTree('Engineer', 'actionitems'));
    expect(screen.getByText('Action block task-new')).not.toBeVisible();
    view.rerender(pageTree('Engineer'));
    expect(screen.getByText('Action block task-new')).toBeVisible();
  });

  it('an emptied name falls back to the FR-MTG-017 placeholder on save', async () => {
    mutations.createActionItem.mutateAsync.mockResolvedValue({ id: 'task-new' });
    renderPage('Engineer');
    await userEvent.click(await screen.findByTestId('stub-action'));
    const dialog = await screen.findByRole('dialog', { name: /New action item/ });
    await userEvent.clear(within(dialog).getByLabelText(/Task name/));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create task' }));
    await waitFor(() =>
      expect(mutations.createActionItem.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Untitled action' }),
      ),
    );
  });

  it('a v2 note (notes_schema_version 2) reaches the editor untouched, not re-upgraded', async () => {
    const v2 = [
      { id: 'a', type: 'heading', props: { level: 1 }, content: [{ type: 'text', text: 'Agenda', styles: {} }], children: [] },
    ];
    meetingState.data = { ...baseMeeting, notes: v2, notes_schema_version: 2 };
    renderPage('Engineer');
    expect(await screen.findByText('Agenda')).toBeInTheDocument();
  });
});

describe('MeetingDetail — non-author read-only (grants are VIEW-ONLY, OD-MTG-2)', () => {
  it('a non-author viewer gets read-only minutes: a non-editable editor, no Save, no Edit header action', async () => {
    currentUserId = 'peer-1';
    renderPage('Project Manager');
    expect((await screen.findByTestId('stub-editor'))).toHaveAttribute('data-editable', 'false');
    expect(screen.getByTestId('minutes-readonly')).toBeInTheDocument();
    expect(screen.queryByTestId('minutes-editor')).not.toBeInTheDocument();
    expect(screen.queryByTestId('stub-action')).not.toBeInTheDocument();
    expect(screen.queryByTestId('minutes-save')).not.toBeInTheDocument();
    expect(screen.queryByTestId('meeting-edit')).not.toBeInTheDocument();
    expect(screen.getByText('Discussed the pipeline schedule')).toBeInTheDocument();
  });

  it('Admin (break-glass) gets the editor on a meeting they did not author', async () => {
    currentUserId = 'someone-else';
    renderPage('Admin');
    expect(await screen.findByTestId('minutes-editor')).toBeInTheDocument();
  });
});

describe('MeetingDetail — the share panel (FR-MTG-032..034)', () => {
  it('⚑ FR-MTG-034: pre-suggests the project PM as a ONE-CLICK add when they lack access', async () => {
    renderPage('Engineer');
    const suggest = screen.getByTestId('share-suggest-pm');
    expect(suggest).toHaveTextContent('Paula PM');
    await userEvent.click(suggest);
    await waitFor(() =>
      expect(mutations.addGrant.mutateAsync).toHaveBeenCalledWith({
        meetingId: 'm1',
        userId: 'pm-1',
      }),
    );
  });

  it('keeps attendee loading independent and withholds access suggestions until both reads succeed', () => {
    attendeesState.isPending = true;
    renderPage('Engineer');

    expect(screen.getByTestId('meeting-attendees-loading')).toBeInTheDocument();
    expect(screen.getByTestId('grants-list')).toBeInTheDocument();
    expect(screen.queryByText(/No attendees recorded/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('share-suggest-pm')).not.toBeInTheDocument();
  });

  it('keeps attendee loading from hiding a successful empty share list', () => {
    grantsState.isPending = true;
    renderPage('Engineer');

    expect(screen.getByTestId('attendees-list')).toBeInTheDocument();
    expect(screen.getByTestId('meeting-grants-loading')).toBeInTheDocument();
    expect(screen.queryByText('Not shared with anyone yet.')).not.toBeInTheDocument();
    expect(screen.queryByTestId('share-suggest-pm')).not.toBeInTheDocument();
  });

  it('keeps cached attendees visible during failure, then uses recovered access for suggestions', async () => {
    attendeesState.data = [{
      id: 'a-cached', meeting_id: 'm1', profile_id: 'peer-1', contact_id: null, display_name: null,
      profile: { id: 'peer-1', full_name: 'Putri Peer' }, contact: null,
    }];
    attendeesState.isError = true;
    const view = renderPage('Engineer');

    expect(screen.getByTestId('meeting-attendees-error')).toBeInTheDocument();
    expect(within(screen.getByTestId('attendees-list')).getByText('Putri Peer')).toBeInTheDocument();
    expect(screen.queryByText(/No attendees recorded/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('share-suggest-pm')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry attendees' }));
    expect(attendeesState.refetch).toHaveBeenCalled();

    attendeesState.data = [];
    attendeesState.isError = false;
    view.rerender(pageTree('Engineer'));
    expect(await screen.findByTestId('share-suggest-pm')).toBeInTheDocument();
  });

  it('disables attendee writes while the attendee access list is unavailable', async () => {
    attendeesState.data = [];
    attendeesState.isError = true;
    renderPage('Engineer');

    expect(screen.getByTestId('meeting-attendees-error')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: /^External guest$/ }), 'Guest One');
    expect(screen.getByRole('combobox', { name: 'Add attendee' })).toBeDisabled();
    expect(screen.getByTestId('attendee-add-guest')).toBeDisabled();
  });

  it('shows a retryable grant failure without offering access-dependent suggestions', async () => {
    grantsState.data = [{
      id: 'g-cached', meeting_id: 'm1', user_id: 'peer-1', granted_by: 'author-1',
      granted_at: '2026-08-21T00:00:00Z', user: { id: 'peer-1', full_name: 'Putri Peer' },
      granter: { id: 'author-1', full_name: 'Ari Author' },
    }];
    grantsState.isError = true;
    const view = renderPage('Engineer');

    expect(screen.getByTestId('meeting-grants-error')).toBeInTheDocument();
    expect(within(screen.getByTestId('grants-list')).getByText('Putri Peer')).toBeInTheDocument();
    expect(screen.queryByText('Not shared with anyone yet.')).not.toBeInTheDocument();
    expect(screen.queryByTestId('share-suggest-pm')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry sharing' }));
    expect(grantsState.refetch).toHaveBeenCalled();

    grantsState.data = [{
      id: 'g-recovered', meeting_id: 'm1', user_id: 'pm-1', granted_by: 'author-1',
      granted_at: '2026-08-22T00:00:00Z', user: { id: 'pm-1', full_name: 'Paula PM' },
      granter: { id: 'author-1', full_name: 'Ari Author' },
    }];
    grantsState.isError = false;
    view.rerender(pageTree('Engineer'));
    expect(await within(screen.getByTestId('grants-list')).findByText('Paula PM')).toBeInTheDocument();
    expect(screen.queryByTestId('share-suggest-pm')).not.toBeInTheDocument();
  });

  it('the PM suggestion disappears once the PM already holds a grant (never a duplicate)', () => {
    grantsState.data = [
      {
        id: 'g1',
        meeting_id: 'm1',
        user_id: 'pm-1',
        granted_by: 'author-1',
        granted_at: '2026-08-21T00:00:00Z',
        user: { id: 'pm-1', full_name: 'Paula PM' },
        granter: { id: 'author-1', full_name: 'Ari Author' },
      },
    ];
    renderPage('Engineer');
    expect(screen.queryByTestId('share-suggest-pm')).not.toBeInTheDocument();
  });

  it('the PM suggestion disappears when the PM is already an attendee', () => {
    attendeesState.data = [
      {
        id: 'a1',
        meeting_id: 'm1',
        profile_id: 'pm-1',
        contact_id: null,
        display_name: null,
        profile: { id: 'pm-1', full_name: 'Paula PM' },
        contact: null,
      },
    ];
    renderPage('Engineer');
    expect(screen.queryByTestId('share-suggest-pm')).not.toBeInTheDocument();
  });

  it('a grant row shows the named user and its granter, and the granter can revoke it', async () => {
    currentUserId = 'peer-1'; // the granter, NOT the author
    grantsState.data = [
      {
        id: 'g2',
        meeting_id: 'm1',
        user_id: 'pm-1',
        granted_by: 'peer-1',
        granted_at: '2026-08-21T00:00:00Z',
        user: { id: 'pm-1', full_name: 'Paula PM' },
        granter: { id: 'peer-1', full_name: 'Putri Peer' },
      },
    ];
    renderPage('Finance');
    const list = screen.getByTestId('grants-list');
    expect(within(list).getByText('Paula PM')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('grant-revoke-g2'));
    await waitFor(() => expect(mutations.revokeGrant.mutateAsync).toHaveBeenCalledWith('g2'));
  });
});

describe('MeetingDetail — action items + the external-tasks gate (spec §8.5)', () => {
  it('the saved meeting slash menu offers Action item and choosing it opens the task form', async () => {
    renderPage('Engineer');
    await screen.findByTestId('stub-editor');
    await userEvent.click(screen.getByRole('button', { name: 'Show minutes slash menu' }));
    const slashMenu = screen.getByRole('menu', { name: 'Minutes slash menu' });
    expect(within(slashMenu).getByRole('menuitem', { name: 'Action item' })).toBeInTheDocument();

    await userEvent.click(within(slashMenu).getByRole('menuitem', { name: 'Action item' }));
    expect(await screen.findByRole('dialog', { name: /New action item/ })).toBeInTheDocument();
  });

  it('C1: the failed action-items read has its own retry', async () => {
    actionItemsState.data = undefined;
    actionItemsState.isError = true;
    renderPage('Engineer', 'actionitems');

    const errorTitle = await screen.findByText("Couldn't load this meeting's action items.");
    const error = errorTitle.closest('[role="alert"]') as HTMLElement | null;
    expect(error).not.toBeNull();
    await userEvent.click(within(error!).getByRole('button', { name: 'Retry' }));
    expect(actionItemsState.refetch).toHaveBeenCalledTimes(1);
  });

  it('lists the tasks minuted out of this meeting', () => {
    actionItemsState.data = [
      {
        id: 't1',
        name: 'Order the flange samples',
        project_id: 'p1',
        meeting_id: 'm1',
        status: 'To Do',
        assignee: { id: 'peer-1', full_name: 'Project manager' },
        end_date: null,
        dependencies: [],
      },
    ];
    renderPage('Engineer', 'actionitems');
    expect(screen.getByRole('link', { name: 'Order the flange samples' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Owner' })).toBeInTheDocument();
    expect(screen.getByText('Project manager')).toBeInTheDocument();
  });

  it('a search that matches no action item explains the search instead of the empty advice', async () => {
    actionItemsState.data = [
      { id: 't1', name: 'Order the flange samples', project_id: 'p1', meeting_id: 'm1', status: 'To Do', assignee: null, end_date: null, dependencies: [] },
    ];
    renderPage('Engineer', 'actionitems');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search this list' }), { target: { value: 'zzz' } });
    expect(screen.getByText('No matches for the current search or filters.')).toBeInTheDocument();
    expect(screen.queryByText(/Type \/action in the minutes/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
    expect(screen.getByRole('link', { name: 'Order the flange samples' })).toBeInTheDocument();
  });

  it('does not link a project-less action item to this meeting, but links project tasks', () => {
    actionItemsState.data = [
      { id: 't1', name: 'Project-less task', project_id: null, meeting_id: 'm1', status: 'To Do', assignee: null, end_date: null, dependencies: [] },
      { id: 't2', name: 'Project task', project_id: 'p1', meeting_id: 'm1', status: 'To Do', assignee: null, end_date: null, dependencies: [] },
    ];
    renderPage('Engineer', 'actionitems');
    expect(screen.getByText('Project-less task').closest('a')).toBeNull();
    expect(screen.getByRole('link', { name: 'Project task' })).toHaveAttribute('href', '/tasks/t2');
  });

  it('warns when people fail to load while keeping action-item save available', async () => {
    profilesState.data = [];
    profilesState.isError = true;
    renderPage('Engineer');
    await userEvent.click(screen.getByTestId('stub-action'));
    expect(await screen.findByText('People could not be loaded; you can still save and assign later.')).toBeInTheDocument();
    const createButton = screen.getByRole('button', { name: 'Create task' });
    expect(createButton).toBeEnabled();
    await userEvent.click(createButton);
    await waitFor(() => expect(mutations.createActionItem.mutateAsync).toHaveBeenCalled());
  });

  it('when the tasks domain is externally owned, /action is not offered and the page explains why', async () => {
    routeTaskWriteMock.mockReturnValue('external');
    renderPage('Engineer');
    expect(await screen.findByTestId('stub-editor')).toHaveAttribute('data-tasks-external', 'true');
    expect(screen.getByTestId('minutes-external-gate')).toBeInTheDocument();
    expect(screen.queryByTestId('stub-action')).not.toBeInTheDocument();
  });
});

describe('MeetingDetail — states', () => {
  it('not-found renders the calm empty state (an unshared meeting is null, not an error)', () => {
    meetingState.data = null;
    renderPage('Engineer');
    expect(screen.getByTestId('meeting-not-found')).toBeInTheDocument();
    expect(screen.getByText('Meeting not found')).toBeInTheDocument();
  });

  it('loading renders the skeleton', () => {
    meetingState.isPending = true;
    meetingState.data = null;
    renderPage('Engineer');
    expect(screen.getByTestId('meeting-loading')).toBeInTheDocument();
  });

  it('a query error renders the error state with retry', async () => {
    meetingState.isError = true;
    meetingState.data = null;
    renderPage('Engineer');
    expect(screen.getByText("Couldn't load meeting")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(meetingState.refetch).toHaveBeenCalled();
  });

  it.each([
    ['loading', { isPending: true, isError: false, data: null }],
    ['error', { isPending: false, isError: true, data: null }],
  ])('#707: the %s state shows the Back bar only at phone width (hidden on desktop)', (_n, s) => {
    Object.assign(meetingState, s);
    renderPage('Engineer');
    const bar = screen.getByRole('button', { name: /^back to /i }).parentElement!;
    expect(bar.className).toContain('hidden');
    expect(bar.className).toContain('max-[1100px]:flex');
  });

  it('the not-found state is the shared framed empty state with one control that names where it goes', () => {
    Object.assign(meetingState, { isPending: false, isError: false, data: null });
    renderPage('Engineer');
    const back = screen.getByRole('button', { name: /^back to /i });
    expect(screen.getByTestId('meeting-not-found').firstElementChild!.className).toContain('min-h-64');
    expect(back.parentElement!.className).not.toContain('hidden');
  });

  it('Admin header menu carries Archive + Delete', async () => {
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /more actions/i }));
    expect(await screen.findByTestId('meeting-archive')).toBeInTheDocument();
    expect(screen.getByTestId('meeting-delete')).toBeInTheDocument();
  });

  it('C10 MeetingDetail.tsx:149-152: a failed delete stays open with a visible retry path', async () => {
    mutations.remove.mutateAsync.mockRejectedValueOnce(new Error('delete failed'));
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /more actions/i }));
    await userEvent.click(await screen.findByTestId('meeting-delete'));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /delete meeting/i }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/failed/i);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /delete meeting/i })).toBeEnabled();
  });

  it('restores an archived meeting for its author and hides restore from another viewer', async () => {
    meetingState.data = { ...baseMeeting, archived_at: '2026-08-21T09:00:00Z' };
    const view = renderPage('Engineer');
    await userEvent.click(screen.getByTestId('meeting-restore'));
    await waitFor(() => expect(mutations.restore.mutateAsync).toHaveBeenCalledWith('m1'));

    view.unmount();
    currentUserId = 'peer-1';
    renderPage('Project Manager');
    expect(screen.queryByTestId('meeting-restore')).not.toBeInTheDocument();
  });

  it('AC-002 #1325: the header project link shows the short name and titles the contractual one', () => {
    meetingState.data = { ...baseMeeting, project: { ...baseMeeting.project, short_name: 'Harbour' } };
    currentUserId = 'peer-1'; // a non-author sees the read-only header, where the project is a link
    renderPage('Project Manager');
    expect(screen.getByRole('link', { name: 'Harbour' })).toHaveAttribute('title', 'Harbour Upgrade');
  });

  it('AC-002 #1325: meeting header project selector shows the short name only on the selected project id', async () => {
    renderPage('Engineer');
    await userEvent.click(screen.getByTestId('meeting-header-edit'));
    const select = screen.getByLabelText(/Project/);
    expect(select).toHaveValue('p1');
    expect(within(select).getByRole('option', { name: 'North Terminal' })).toHaveValue('p1');
  });

  it('keeps phone editing and recovery in the record, clear of the archive menu', async () => {
    const previous = window.matchMedia;
    window.matchMedia = ((media: string) => ({
      media, matches: false, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })) as typeof window.matchMedia;
    try {
      renderPage('Engineer');
      const header = within(screen.getByTestId('record-header'));
      await userEvent.click(header.getByRole('button', { name: 'Edit details' }));
      const title = header.getByLabelText(/Title/);
      expect(title).toHaveFocus();
      await userEvent.type(title, ' revised');
      expect(header.getByTestId('meeting-header-save')).toBeEnabled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await userEvent.click(header.getByTestId('meeting-header-cancel'));
      expect(header.getByRole('button', { name: 'Edit details' })).toHaveFocus();
      expect(mutations.update.mutateAsync).not.toHaveBeenCalled();
    } finally {
      window.matchMedia = previous;
    }
  });

  it('AC-MTG1-005: inline header edits show Save/Cancel only when dirty and Cancel restores values', async () => {
    renderPage('Engineer');
    // Facts first: the record is named once in its header (the trail names it too), and no form is
    // open until the one Edit action.
    expect(screen.getByRole('heading', { level: 1, name: 'Kickoff with Acme' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Title/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('meeting-header-save')).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('meeting-header-edit'));
    expect(screen.getByTestId('meeting-header-save')).toBeDisabled();
    const title = screen.getByLabelText(/Title/) as HTMLInputElement;
    await userEvent.clear(title);
    await userEvent.type(title, 'Changed title');
    expect(screen.getByTestId('meeting-header-save')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('meeting-header-save'));
    await waitFor(() => expect(mutations.update.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1', patch: expect.objectContaining({ title: 'Changed title' }) })));
  });

  it('AC-MTG1-005: a meeting refetch does not overwrite a dirty header draft', async () => {
    const view = renderPage('Engineer');
    await userEvent.click(screen.getByTestId('meeting-header-edit'));
    const title = screen.getByLabelText(/Title/) as HTMLInputElement;
    await userEvent.clear(title);
    await userEvent.type(title, 'Typed title in progress');
    meetingState.data = { ...baseMeeting, title: 'Refetched server title' };
    view.rerender(pageTree('Engineer'));
    expect(screen.getByLabelText(/Title/)).toHaveValue('Typed title in progress');
  });

  it('AC-MTG1-005: Cancel restores the original inline header values', async () => {
    renderPage('Engineer');
    await userEvent.click(screen.getByTestId('meeting-header-edit'));
    const title = screen.getByLabelText(/Title/) as HTMLInputElement;
    await userEvent.clear(title);
    await userEvent.type(title, 'Changed title');
    await userEvent.click(screen.getByTestId('meeting-header-cancel'));
    expect(screen.queryByTestId('meeting-header-save')).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('meeting-header-edit'));
    expect(screen.getByLabelText(/Title/)).toHaveValue('Kickoff with Acme');
  });

  it('C1: failed header and minutes saves stay inline beside their actions and keep the drafts', async () => {
    mutations.update.mutateAsync
      .mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: '23505' }))
      .mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: '23505' }));
    renderPage('Engineer');
    await screen.findByTestId('stub-editor');
    await userEvent.click(screen.getByTestId('meeting-header-edit'));

    const title = screen.getByLabelText(/Title/) as HTMLInputElement;
    await userEvent.clear(title);
    await userEvent.type(title, 'Draft meeting title');
    await userEvent.click(screen.getByTestId('meeting-header-save'));
    await waitFor(() => expect(document.getElementById('meeting-header-save-error'))
      .toHaveTextContent(/Another record already uses one of these values/));
    expect(title).toHaveValue('Draft meeting title');
    expect(screen.getByTestId('meeting-header-save')).toBeEnabled();

    await userEvent.click(screen.getByTestId('stub-type'));
    await userEvent.click(screen.getByTestId('minutes-save'));
    await waitFor(() => expect(document.getElementById('meeting-minutes-save-error'))
      .toHaveTextContent(/Another record already uses one of these values/));
    expect(screen.getByTestId('minutes-save')).toBeEnabled();
    expect(mutations.update.mutateAsync).toHaveBeenNthCalledWith(2, expect.objectContaining({
      id: 'm1',
      patch: expect.objectContaining({
        notes: expect.arrayContaining([
          expect.objectContaining({ content: expect.arrayContaining([expect.objectContaining({ text: 'by Friday' })]) }),
        ]),
      }),
    }));
  });

  it('AC-MTG-029: a non-Admin author gets inline header editing + Archive but not Delete', async () => {
    renderPage('Engineer');
    await userEvent.click(screen.getByTestId('meeting-header-edit'));
    expect(screen.getByLabelText(/Title/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /more actions/i }));
    expect(await screen.findByTestId('meeting-archive')).toBeInTheDocument();
    expect(screen.queryByTestId('meeting-delete')).not.toBeInTheDocument();
  });
});

describe('AC-PLC-005/006 (#684): Edit "When" prefill and submit follow the PROFILE timezone, not the device zone', () => {
  const originalTz = process.env.TZ;

  beforeEach(() => {
    // Simulate a device/browser zone that DIFFERS from the resolved profile timezone (#684's
    // reported scenario: profile Asia/Jakarta, browser America/Los_Angeles).
    process.env.TZ = 'America/Los_Angeles';
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'Asia/Jakarta' });
    meetingState.data = { ...baseMeeting, occurred_at: '2026-06-14T14:15:00Z' }; // 21:15 Jakarta, 07:15 LA
  });

  afterEach(() => {
    process.env.TZ = originalTz;
    resetActiveLocale();
  });

  it('prefills "When" with the same wall time the header displays, in the profile timezone', async () => {
    renderPage('Engineer');
    await userEvent.click(screen.getByTestId('meeting-header-edit'));
    const when = screen.getByLabelText(/When/i) as HTMLInputElement;
    expect(when.value).toBe('2026-06-14T21:15');
  });

  it('editing another header value keeps the occurrence instant in the profile timezone', async () => {
    renderPage('Engineer');
    await userEvent.click(screen.getByTestId('meeting-header-edit'));
    await userEvent.clear(screen.getByLabelText(/Location/));
    await userEvent.type(screen.getByLabelText(/Location/), 'Updated room');
    await userEvent.click(screen.getByRole('button', { name: /Save meeting/ }));
    await waitFor(() => expect(mutations.update.mutateAsync).toHaveBeenCalled());
    const call = mutations.update.mutateAsync.mock.calls[0][0];
    expect(call.patch.occurred_at).toBe('2026-06-14T14:15:00.000Z');
  });

  it('editing to 10:00 saves 10:00 in the profile timezone', async () => {
    renderPage('Engineer');
    await userEvent.click(screen.getByTestId('meeting-header-edit'));
    const when = screen.getByLabelText(/When/i) as HTMLInputElement;
    // fireEvent-style direct value set + change, mirroring datetime-local input semantics.
    when.focus();
    await userEvent.clear(when);
    await userEvent.type(when, '2026-06-14T10:00');
    await userEvent.click(screen.getByRole('button', { name: /Save meeting/ }));
    await waitFor(() => expect(mutations.update.mutateAsync).toHaveBeenCalled());
    const call = mutations.update.mutateAsync.mock.calls[0][0];
    // 10:00 Asia/Jakarta (UTC+7) is 03:00Z.
    expect(call.patch.occurred_at).toBe('2026-06-14T03:00:00.000Z');
  });

  it('clearing "When" blocks the save with a visible error, and never falls back to the old time', async () => {
    renderPage('Engineer');
    await userEvent.click(screen.getByTestId('meeting-header-edit'));
    const when = screen.getByLabelText(/When/i) as HTMLInputElement;
    when.focus();
    await userEvent.clear(when);
    await userEvent.click(screen.getByRole('button', { name: /Save meeting/ }));
    expect(await screen.findByText(/local time that exists/i)).toBeInTheDocument();
    expect(mutations.update.mutateAsync).not.toHaveBeenCalled();
  });
});

// list-working-set-return (#683, AC-LRC-008): the mobile BackBar honours a validated captured
// Meetings context and falls back to the bare index for a direct/copied link; archive/delete
// success also return to the same filtered context (not a bare reset).
describe('MeetingDetail — list-return context (AC-LRC-008)', () => {
  it('AC-LRC-010: a direct/copied link (no captured context) Back returns to the bare Meetings index', async () => {
    renderRouted('/meetings/m1', 'Admin');
    fireEvent.click(screen.getByTestId('mobile-back-bar').querySelector('button')!);
    expect(screen.getByTestId('meetings-index-probe')).toHaveTextContent('Meetings index');
    expect(screen.getByTestId('meetings-index-probe').textContent).toBe('Meetings index');
  });

  it('AC-LRC-008: a record opened from a narrowed Meetings list returns to that SAME filtered URL', async () => {
    renderRouted(
      {
        pathname: '/meetings/m1',
        state: {
          pmoListReturn: {
            list: 'meetings',
            path: '/meetings?project=33333333-3333-4333-8333-333333333333',
          },
        },
      },
      'Admin',
    );
    fireEvent.click(screen.getByTestId('mobile-back-bar').querySelector('button')!);
    expect(screen.getByTestId('meetings-index-probe')).toHaveTextContent(
      'Meetings index?project=33333333-3333-4333-8333-333333333333',
    );
  });

  it('AC-LRC-008: archive-success returns to the SAME filtered list context, not a bare reset', async () => {
    renderRouted(
      {
        pathname: '/meetings/m1',
        state: { pmoListReturn: { list: 'meetings', path: '/meetings?q=kickoff' } },
      },
      'Admin',
    );
    await userEvent.click(screen.getByRole('button', { name: /more actions/i }));
    await userEvent.click(await screen.findByTestId('meeting-archive'));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /archive meeting/i }));
    await screen.findByTestId('meetings-index-probe');
    expect(screen.getByTestId('meetings-index-probe')).toHaveTextContent('Meetings index?q=kickoff');
  });

  it('AC-LRC-008: delete-success returns to the SAME filtered list context, not a bare reset', async () => {
    renderRouted(
      {
        pathname: '/meetings/m1',
        state: { pmoListReturn: { list: 'meetings', path: '/meetings?q=kickoff' } },
      },
      'Admin',
    );
    await userEvent.click(screen.getByRole('button', { name: /more actions/i }));
    await userEvent.click(await screen.findByTestId('meeting-delete'));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /delete meeting/i }));
    await screen.findByTestId('meetings-index-probe');
    expect(screen.getByTestId('meetings-index-probe')).toHaveTextContent('Meetings index?q=kickoff');
  });
});

// Role-job (owner 2026-11-24): the job — "the meeting is over; what did I take on, and can I open it?" —
// signed in as the Engineer who owns the action item, on the meeting's own page.
describe('JOB-MEETING-RECORD an Engineer follows their action item', () => {
  it('opens the meeting, sees their action item under the minutes and follows it to the task', () => {
    actionItemsState.data = [
      { id: 't2', name: 'Order the flange samples', project_id: 'p1', meeting_id: 'm1', status: 'To Do', assignee: { id: 'peer-1', full_name: 'Putri Peer' }, end_date: '2026-03-20', dependencies: [] },
    ];
    renderPage('Engineer', 'actionitems');
    expect(screen.getByRole('link', { name: 'Order the flange samples' })).toHaveAttribute('href', '/tasks/t2');
    expect(screen.getByText('Putri Peer')).toBeInTheDocument();
  });
});
