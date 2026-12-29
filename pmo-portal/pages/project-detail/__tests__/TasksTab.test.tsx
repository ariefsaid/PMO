import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { toast as sonnerToast } from 'sonner';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { pickOption } from '@/src/test/pickCombobox';

// ── Repository-seam-backed hooks are mocked; the tab is the unit under test. ──
const { listState, profilesState, milestonesState, mutations } = vi.hoisted(() => ({
  listState: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  profilesState: { data: [] as unknown[], isPending: false, isError: false },
  milestonesState: { data: [] as unknown[] },
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    updateStatus: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    addDependency: { mutateAsync: vi.fn(), isPending: false },
    removeDependency: { mutateAsync: vi.fn(), isPending: false },
  },
}));

const integrationsState = vi.hoisted(() => ({
  clickupLists: [] as unknown[],
  isListsPending: false,
  isListsError: false,
  listsError: null as unknown,
  refetchLists: vi.fn(),
  linkProject: { mutateAsync: vi.fn().mockResolvedValue({ ok: true }), isPending: false },
  unlinkProject: { mutateAsync: vi.fn().mockResolvedValue({ ok: true }), isPending: false },
  projectBindings: [] as unknown[],
  isBindingsPending: false,
  isBindingsError: false,
  bindingsError: null as unknown,
  refetchBindings: vi.fn(),
  getBinding: vi.fn(),
}));

// The hook's `batch` runs the fan-out and refreshes once; here it only passes the run through.
function passBatch<T>(run: () => Promise<T>) { return run(); }
const mutationsWithBatch = new Proxy({} as Record<string, unknown>, { get: (_t, k) => (k === 'batch' ? passBatch : (mutations as Record<string | symbol, unknown>)[k]) });
vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => listState,
  useAssignableProfiles: () => profilesState,
  useTaskMutations: () => mutationsWithBatch,
}));
// Milestones stub — empty so the flat list view is used (no grouping) in these tests.
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => ({ data: milestonesState.data, isPending: false, isError: false, refetch: vi.fn() }),
  useMilestoneMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setTaskMilestone: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-06-22', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useIntegrations', () => ({
  useIntegrations: () => integrationsState,
}));

// usePermission reads the REAL JWT role from the impersonation context.
let realRole: Role = 'Project Manager';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

// The current user id drives the Engineer own-task gating.
let currentUserId = 'pm-1';
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: currentUserId, org_id: 'org-1' }, role: realRole }),
}));

import TasksTab from '../tabs/TasksTab';
import { clearOwnershipCache, setTaskOwnership, setProjectBindings, setProjectBinding } from '@/src/lib/adapterSeam/ownershipCache';
import { act } from '@testing-library/react';
import { formatDay } from '@/src/lib/format';

// The task drawer and form are lazily loaded parts; load them before the tests so the first open is not cold (#3524).
await Promise.all([import('../tabs/TaskRecordDrawer'), import('../tabs/TaskFormModal')]);

// The toast library's store replays still-active toasts into the next provider — clear them.
afterEach(async () => {
  act(() => { sonnerToast.dismiss(); });
  cleanup(); // unmount first so a still-open menu popup cannot leak into the next test
  await waitFor(() => expect(document.querySelector('[role=menu]')).toBeNull());
});


const profiles = [
  { id: 'eng-1', full_name: 'Dana Engineer', role: 'Engineer' },
  { id: 'pm-1', full_name: 'Pat Manager', role: 'Project Manager' },
];

const seed = [
  {
    id: 't1',
    project_id: 'p1',
    name: 'Survey the site',
    status: 'To Do',
    assignee_id: 'eng-1',
    created_by: 'pm-1', // ⚑ asymmetric on purpose: assignee ≠ creator, or the two rights are indistinguishable
    start_date: null,
    end_date: '2026-06-20',
    org_id: 'org-1',
    created_at: '2026-01-01T00:00:00Z',
    assignee: { id: 'eng-1', full_name: 'Dana Engineer' },
    dependencies: [],
  },
  {
    id: 't2',
    project_id: 'p1',
    name: 'Mobilise crew',
    status: 'In Progress',
    assignee_id: 'pm-1',
    created_by: 'eng-1', // the Engineer-created row (assigned to the PM) — DD-TASK-8's fixture shape
    start_date: null,
    end_date: null,
    org_id: 'org-1',
    created_at: '2026-02-01T00:00:00Z',
    assignee: { id: 'pm-1', full_name: 'Pat Manager' },
    dependencies: [{ depends_on_id: 't1' }],
  },
  {
    id: 't3', project_id: 'p1', name: 'Archived obsolete work', status: 'In Progress',
    assignee_id: null, start_date: null, end_date: null, archived_at: '2026-06-01T00:00:00Z',
    org_id: 'org-1', created_at: '2026-03-01T00:00:00Z', assignee: null, dependencies: [],
  },
];

const LocationProbe = () => {
  const location = useLocation();
  const navigationType = useNavigationType();
  return <output data-testid="location-probe">{`${location.search}|${navigationType}|${location.hash}`}</output>;
};

const renderTab = (role: Role = 'Project Manager', userId = 'pm-1', initialEntry = '/projects/p1/tasks', showLocation = false, onCountChange?: (count: number | null) => void) => {
  realRole = role;
  currentUserId = userId;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        {showLocation && <LocationProbe />}
        <ToastProvider>
          <TasksTab projectId="p1" onCountChange={onCountChange} />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  vi.restoreAllMocks();
  clearOwnershipCache();
  setTaskOwnership([]);
  setProjectBindings([]);
  listState.data = seed;
  listState.isPending = false;
  listState.isError = false;
  listState.refetch.mockClear();
  profilesState.data = profiles;
  profilesState.isPending = false;
  milestonesState.data = [];
  profilesState.isError = false;
  Object.values(mutations).forEach((m) => {
    m.mutateAsync.mockReset();
    m.mutateAsync.mockResolvedValue(undefined);
    m.isPending = false;
  });
  realRole = 'Project Manager';
  currentUserId = 'pm-1';
  integrationsState.clickupLists = [];
  integrationsState.isListsPending = false;
  integrationsState.isListsError = false;
  integrationsState.listsError = null;
  integrationsState.linkProject.mutateAsync.mockClear();
  integrationsState.unlinkProject.mutateAsync.mockClear();
  integrationsState.projectBindings = [];
  integrationsState.isBindingsPending = false;
  integrationsState.isBindingsError = false;
  integrationsState.bindingsError = null;
  integrationsState.getBinding.mockImplementation(() => undefined);
});

describe('TasksTab — task-first ClickUp setup (AC-S21-001)', () => {
  it('reports the loaded project task count without another query', () => {
    const onCountChange = vi.fn();
    renderTab('Project Manager', 'pm-1', '/projects/p1/tasks', false, onCountChange);
    expect(onCountChange).toHaveBeenCalledWith(3);
  });

  it('SUB-F: a disconnected, unlinked ClickUp renders no card or prompt — just the task register', () => {
    renderTab();

    expect(screen.getByText('Survey the site')).toBeInTheDocument();
    expect(screen.queryByTestId('project-integrations-compact')).not.toBeInTheDocument();
    expect(screen.queryByText('Not connected')).not.toBeInTheDocument();
  });

  it('SUB-F: even an Admin sees no setup prompt on the Tasks tab (setup lives in Administration)', () => {
    renderTab('Admin');

    expect(screen.queryByRole('link', { name: /set up ClickUp/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Survey the site')).toBeInTheDocument();
  });

  it('keeps tasks first when a ClickUp project link already exists', () => {
    integrationsState.getBinding.mockImplementation((tier: string) => tier === 'clickup' ? { status: 'active' } : undefined);
    integrationsState.clickupLists = [{ id: 'list-1', name: 'Sprint Backlog', space_name: 'Delivery', folder_name: null }];
    integrationsState.projectBindings = [{
      id: 'binding-1', org_id: 'org-1', project_id: 'p1', external_tier: 'clickup',
      external_container_id: 'list-1', config: { direction: 'push-seed' }, linked_by: 'u1',
      linked_at: '2026-01-02T00:00:00Z', disconnected_at: null,
    }];

    renderTab();

    const task = screen.getByText('Survey the site');
    const linkedList = screen.getByText(/Linked to ClickUp list Sprint Backlog/);
    expect(task.compareDocumentPosition(linkedList) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps task work usable ahead of the ClickUp recovery state when list loading fails', () => {
    integrationsState.getBinding.mockImplementation((tier: string) => tier === 'clickup' ? { status: 'active' } : undefined);
    integrationsState.isListsError = true;
    integrationsState.listsError = new Error('private transport diagnostic');

    renderTab();

    const task = screen.getByText('Survey the site');
    const recovery = screen.getByRole('button', { name: /^Retry$/i });
    expect(task.compareDocumentPosition(recovery) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText('private transport diagnostic')).not.toBeInTheDocument();
  });
});

describe('TasksTab — archive affordance (AC-CUA-098/099/100)', () => {
  it('AC-CUA-098: hides archived rows by default and More task options reveals them', async () => {
    renderTab();
    expect(screen.queryByText('Archived obsolete work')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More task options' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Show archived' }));
    expect(screen.getByText('Archived obsolete work')).toBeInTheDocument();
  });

  it('AC-CUA-099: Admin gets Archive then Unarchive in the row menu', async () => {
    renderTab('Admin');
    await userEvent.click(screen.getAllByRole('button', { name: /Row actions/i })[0]);
    expect(await screen.findByText('Archive')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'More task options' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Show archived' }));
    const archivedRow = screen.getByText('Archived obsolete work').closest('tr')!;
    await userEvent.click(within(archivedRow).getByRole('button', { name: /Row actions/i }));
    expect(await screen.findByText('Unarchive')).toBeInTheDocument();
  });

  it('AC-CUA-099: a permitted Project Manager gets Archive then Unarchive in the row menu', async () => {
    renderTab('Project Manager');
    await userEvent.click(screen.getAllByRole('button', { name: /Row actions/i })[0]);
    expect(await screen.findByRole('menuitem', { name: 'Archive' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'More task options' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Show archived' }));
    const archivedRow = screen.getByText('Archived obsolete work').closest('tr')!;
    await userEvent.click(within(archivedRow).getByRole('button', { name: /Row actions/i }));
    expect(await screen.findByRole('menuitem', { name: 'Unarchive' })).toBeInTheDocument();
  });

  it('AC-1402: PM receives the existing task archive and delete actions', async () => {
    renderTab('Project Manager');
    await userEvent.click(screen.getAllByRole('button', { name: /Row actions/i })[0]);
    expect(await screen.findByRole('menuitem', { name: 'Archive' })).toBeInTheDocument();
    expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
  });

  it.each(['Finance', 'Engineer'] as const)('%s updates creator actions when ownership becomes known and bindings change', async (role) => {
    clearOwnershipCache();
    listState.data = [{ ...seed[0], created_by: 'eng-1' }];
    renderTab(role, 'eng-1');
    await userEvent.click(screen.getByRole('button', { name: /row actions/i }));
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /status for survey the site/i })).not.toBeInTheDocument();
    act(() => { setTaskOwnership([]); setProjectBindings([]); });
    expect(screen.getByRole('button', { name: /status for survey the site/i })).toBeInTheDocument();
    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    act(() => setProjectBinding('p1', true));
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).not.toBeInTheDocument();
    act(() => clearOwnershipCache());
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).not.toBeInTheDocument();
    act(() => { setTaskOwnership([]); setProjectBindings([{ projectId: 'p1', externalTier: 'clickup' }]); });
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /status for survey the site/i })).toBeInTheDocument();
  });

  it('offers a creator structural edits only for native ownership while retaining assigned status', async () => {
    setProjectBinding('p1', true);
    listState.data = [{ ...seed[0], created_by: 'eng-1' }];
    renderTab('Engineer', 'eng-1');
    expect(screen.getByRole('button', { name: /status for survey the site/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /row actions/i }));
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('withdraws an open structural bulk action when the binding changes', async () => {
    listState.data = [{ ...seed[0], created_by: 'eng-1' }];
    renderTab('Engineer', 'eng-1');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select task Survey the site' }));
    await userEvent.click(screen.getByRole('button', { name: 'Change due date' }));
    expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument();
    act(() => setProjectBinding('p1', true));
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    expect(mutations.update.mutateAsync).not.toHaveBeenCalled();
  });

  it('keeps delivery editing and assignee status for a known external route', async () => {
    setProjectBinding('p1', true);
    renderTab('Project Manager', 'pm-1');
    expect(screen.getByRole('button', { name: /status for survey the site/i })).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: /row actions/i })[0]);
    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
  });

  it('AC-CUA-100: archive action is absent while tasks are externally owned', async () => {
    setProjectBinding('p1', true);
    renderTab('Admin');
    await userEvent.click(screen.getAllByRole('button', { name: /Row actions/i })[0]);
    expect(screen.queryByText('Archive')).not.toBeInTheDocument();
  });
});

describe('TasksTab — list (AC-TASK-001)', () => {
  it('AC-TASK-001: renders seeded task rows with name + status + assignee', async () => {
    renderTab();
    expect(screen.getByText('Survey the site')).toBeInTheDocument();
    expect(screen.getByText('Mobilise crew')).toBeInTheDocument();
    expect(screen.getAllByText('Dana Engineer').length).toBeGreaterThan(0);
    // Status stays quiet until activated, then opens the existing native select.
    const t1Status = screen.getByRole('button', { name: /status for survey the site/i });
    expect(t1Status).toHaveTextContent('To do');
    // #2086: the name carries the status the control shows.
    expect(t1Status).toHaveAccessibleName('Status for Survey the site: To do');
    expect(screen.queryByRole('combobox', { name: /status for survey the site/i })).not.toBeInTheDocument();
    await userEvent.click(t1Status);
    expect(screen.getByRole('combobox', { name: /status for survey the site/i })).toHaveValue('To Do');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: /status for mobilise crew/i }));
    expect(screen.getByRole('combobox', { name: /status for mobilise crew/i })).toHaveValue('In Progress');
  });

  it('CW-7: the Due column renders the date human-formatted, never raw ISO', () => {
    renderTab();
    // t1 carries end_date '2026-06-20' → routed through formatDate (no raw ISO leak).
    const overdueDate = screen.getByText((_, element) =>
      element?.tagName === 'SPAN'
      && element.classList.contains('text-destructive-text')
      && element.textContent?.trim() === `${formatDay('2026-06-20')} · 2 days overdue`,
    );
    expect(overdueDate).toHaveClass('text-destructive-text');
    expect(screen.queryByText('2026-06-20')).not.toBeInTheDocument();
  });

  it('AC-TASK-001: loading state renders the skeleton (no rows)', () => {
    listState.isPending = true;
    listState.data = [];
    renderTab();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByText('Survey the site')).not.toBeInTheDocument();
  });

  it('AC-TASK-001: error state renders a retry affordance', async () => {
    listState.isError = true;
    listState.data = [];
    renderTab();
    expect(screen.getByText(/Tasks could not be loaded/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(listState.refetch).toHaveBeenCalled();
  });

  it('AC-TASK-001 (SUB-E): empty state shows one gated New task action (the header one) and no restating subtitle', () => {
    listState.data = [];
    renderTab('Project Manager');
    expect(screen.getByText(/no tasks yet/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /new task/i })).toHaveLength(1);
    expect(screen.queryByText('Plan, assign, and track the work for this project.')).toBeNull();
  });

  // ⚑ INVERTED BY the owner ruling of 2026-10-23 (migration 0355): Finance was the last role that
  // could not create a task; it is now scoped like an Engineer, so its empty state offers create.
  it('AC-TASK-001 + AC-TASK-FIN-001: Finance\'s empty state offers the one gated New task action', () => {
    listState.data = [];
    renderTab('Finance');
    expect(screen.getByText(/no tasks yet/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /new task/i })).toHaveLength(1);
  });
});

describe('TasksTab — gating (rbac-visibility §F)', () => {
  it('AC-TASK-003 gate: PM sees the New task button', () => {
    renderTab('Project Manager');
    expect(screen.getByRole('button', { name: /new task/i })).toBeInTheDocument();
  });

  // ⚑ INVERTED BY the owner ruling of 2026-10-23 (migration 0355): Finance is scoped exactly like an
  // Engineer — New task, Edit on rows it CREATED only, Delete/Archive nowhere, status on its own
  // assigned row only. Fixture ids are role-independent, so 'eng-1' here is a Finance user.
  it('AC-TASK-FIN-001 gate: Finance gets New task + Edit on THEIR row only, Delete nowhere, status on own assigned task', async () => {
    renderTab('Finance', 'eng-1');
    expect(screen.getByRole('button', { name: /new task/i })).toBeInTheDocument();
    const own = screen.getByText('Mobilise crew').closest('tr')!;
    await userEvent.click(within(own).getByRole('button', { name: /row actions/i }));
    expect(await screen.findByRole('menuitem', { name: /edit/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /delete/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /archive/i })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    const assigned = screen.getByText('Survey the site').closest('tr')!;
    await userEvent.click(within(assigned).getByRole('button', { name: /row actions/i }));
    expect(screen.queryByRole('menuitem', { name: /edit/i })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    // Status: own assigned task (t1) is a control; t2 (assigned to pm-1) is a static pill.
    expect(screen.getByLabelText(/status for survey the site/i)).toBeEnabled();
    expect(screen.queryByLabelText(/status for mobilise crew/i)).not.toBeInTheDocument();
  });

  it('AC-TASK-005 gate: Engineer assigned to t1 can change ITS status (own task)', () => {
    // Engineer eng-1 owns t1; the status control on t1 must be enabled.
    renderTab('Engineer', 'eng-1');
    const statusCtl = screen.getByRole('button', { name: /status for survey the site/i });
    expect(statusCtl).toBeEnabled();
  });

  it('AC-TASK-005 gate: Engineer NOT assigned cannot change another task status (t2 read-only)', () => {
    renderTab('Engineer', 'eng-1');
    // t2 is assigned to pm-1, not the engineer → its status is a static pill (no control).
    expect(screen.queryByLabelText(/status for mobilise crew/i)).not.toBeInTheDocument();
  });

  // ⚑ INVERTED BY DD-TASK-8 (#551, migration 0204), then REWRITTEN after the 3-lens review: the
  // first inversion asserted `queryByRole('button', {name:/delete/i})` — which passes for a PM too,
  // because Delete lives inside a CLOSED row menu and is never a rendered button. An oracle that
  // passes for the role it exists to exclude is not an oracle. This one opens the menu.
  it('AC-TASK-003/004 gate (DD-TASK-8): Engineer gets New task + Edit on THEIR row only, Delete nowhere', async () => {
    renderTab('Engineer', 'eng-1');
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    // The widened half: create is offered.
    expect(screen.getByRole('button', { name: /new task/i })).toBeInTheDocument();
    // Their own creation (t2, created_by eng-1, assigned pm-1): menu opens, Edit yes, Delete no.
    const own = screen.getByText('Mobilise crew').closest('tr')!;
    await userEvent.click(within(own).getByRole('button', { name: /row actions/i }));
    expect(await screen.findByRole('menuitem', { name: /edit/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /delete/i })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    // A row they merely EXECUTE (t1, assignee eng-1, created by the PM): Comments remain available,
    // while Edit is absent (RLS carries no assignee edit path).
    const assigned = screen.getByText('Survey the site').closest('tr')!;
    await userEvent.click(within(assigned).getByRole('button', { name: /row actions/i }));
    expect(await screen.findByRole('menuitem', { name: /comments/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /edit/i })).not.toBeInTheDocument();
  });
});

describe('TasksTab — create (AC-TASK-003)', () => {
  it('AC-TASK-003: opens the modal, fills the title, submits → calls create', async () => {
    renderTab('Project Manager');
    await userEvent.click(screen.getByRole('button', { name: /new task/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/task name/i), 'Inspect equipment');
    await userEvent.click(within(dialog).getByRole('button', { name: /create task/i }));
    await waitFor(() => expect(mutations.create.mutateAsync).toHaveBeenCalled());
    const arg = mutations.create.mutateAsync.mock.calls[0][0];
    expect(arg).toMatchObject({ project_id: 'p1', name: 'Inspect equipment', status: 'To Do' });
  });

  it('AC-TASK-003: a blank required name keeps submit disabled (F8 readiness — no create fires)', async () => {
    renderTab('Project Manager');
    await userEvent.click(screen.getByRole('button', { name: /new task/i }));
    const dialog = await screen.findByRole('dialog');
    // F8 (AC-IXD-FORM-F8): the blank required task name disables submit, so the user
    // cannot silently submit a blank task and no create mutation fires.
    const submit = within(dialog).getByRole('button', { name: /create task/i });
    expect(submit).toBeDisabled();
    await userEvent.click(submit);
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
  });
});

describe('TasksTab — status update (AC-TASK-005)', () => {
  it('AC-TASK-005: an assignee Engineer changing status calls updateStatus (status-only path)', async () => {
    renderTab('Engineer', 'eng-1');
    await userEvent.click(screen.getByRole('button', { name: /status for survey the site/i }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /status for survey the site/i }), 'Done');
    await waitFor(() => expect(mutations.updateStatus.mutateAsync).toHaveBeenCalledWith({ id: 't1', status: 'Done' }));
    // The status-only path must never call the structure update.
    expect(mutations.update.mutateAsync).not.toHaveBeenCalled();
  });
});

describe('TasksTab — ClickUp round trip (AC-EAC-018)', () => {
  it('AC-EAC-018: an edited task status is confirmed to the editor, and a ClickUp-side change shows up as the converged status after reload', async () => {
    realRole = 'Admin';
    const first = renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: /status for survey the site/i }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /status for survey the site/i }), 'In Progress');
    await waitFor(() => expect(mutations.updateStatus.mutateAsync).toHaveBeenCalledWith({ id: 't1', status: 'In Progress' }));
    expect(await screen.findByText('Status updated')).toBeInTheDocument();
    first.unmount();

    // The webhook has moved the task to Done on the PMO read model; a reload reads that.
    listState.data = seed.map((task) => (task.id === 't1' ? { ...task, status: 'Done' } : task));
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: '1 done' }));
    await userEvent.click(screen.getByRole('button', { name: /status for survey the site/i }));
    expect(screen.getByRole('combobox', { name: /status for survey the site/i })).toHaveValue('Done');
  });
});

describe('TasksTab — inbound ClickUp change (AC-CUA-091)', () => {
  it('AC-CUA-091: a ClickUp-side status change applied to the read model shows on the board after a refresh', async () => {
    const demolition = { ...seed[1], id: 't9', name: 'Demolition', status: 'Done', dependencies: [] };
    listState.data = [demolition];
    const first = renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: /^board$/i }));
    expect(within(screen.getByTestId('task-col-Done')).getByText('Demolition')).toBeInTheDocument();
    first.unmount();

    // The signed webhook has been applied server-side: the read model now says In Progress.
    listState.data = [{ ...demolition, status: 'In Progress' }];
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: /^board$/i }));
    expect(within(screen.getByTestId('task-col-In Progress')).getByText('Demolition')).toBeInTheDocument();
  });
});

describe('TasksTab — Mine / All list scope', () => {
  it('defaults Engineers to Mine and lets them reveal All tasks', async () => {
    renderTab('Engineer', 'eng-1');
    const scope = screen.getByRole('group', { name: 'Task scope' });
    expect(within(scope).getByRole('button', { name: 'Mine' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Survey the site')).toBeInTheDocument();
    expect(screen.queryByText('Mobilise crew')).not.toBeInTheDocument();

    await userEvent.click(within(scope).getByRole('button', { name: 'All' }));
    expect(screen.getByText('Mobilise crew')).toBeInTheDocument();
  });

  it('defaults other roles to All tasks', () => {
    renderTab('Project Manager');
    const scope = screen.getByRole('group', { name: 'Task scope' });
    expect(within(scope).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Survey the site')).toBeInTheDocument();
    expect(screen.getByText('Mobilise crew')).toBeInTheDocument();
  });

  it('keeps Mine / All applied when the user switches between views', async () => {
    renderTab('Engineer', 'eng-1');
    expect(screen.queryByText('Mobilise crew')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^board$/i }));
    expect(screen.getByRole('group', { name: 'Task scope' })).toBeInTheDocument();
    expect(screen.queryByText('Mobilise crew')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText('Mobilise crew')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^list$/i }));
    expect(screen.getByRole('group', { name: 'Task scope' })).toBeInTheDocument();
    expect(screen.getByText('Mobilise crew')).toBeInTheDocument();
  });

  it('opens the status select from keyboard activation', async () => {
    renderTab('Engineer', 'eng-1');
    const status = screen.getByRole('button', { name: /status for survey the site/i });
    status.focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('combobox', { name: /status for survey the site/i })).toBeInTheDocument();
  });

  it('AC-1402 replaces the URL query when scope and view change, and restores both from a deep link', async () => {
    const user = userEvent.setup();
    const firstRender = renderTab('Project Manager', 'pm-1', '/projects/p1/tasks?keep=here', true);
    await user.click(screen.getByRole('button', { name: 'Mine' }));
    expect(screen.getByTestId('location-probe')).toHaveTextContent('?keep=here&scope=mine&view=list|REPLACE');
    await user.click(screen.getByRole('button', { name: /^Board$/i }));
    expect(screen.getByTestId('location-probe')).toHaveTextContent('?keep=here&scope=mine&view=board|REPLACE');
    firstRender.unmount();

    renderTab('Project Manager', 'pm-1', '/projects/p1/tasks?scope=mine&view=board');
    expect(screen.getByRole('button', { name: /^Board$/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Mobilise crew')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^List$/i }));
    expect(screen.getByText('Mobilise crew')).toBeInTheDocument();
    expect(screen.queryByText('Survey the site')).not.toBeInTheDocument();
  });

  it('AC-1402 applies status and search filters consistently to List and Board', async () => {
    renderTab('Project Manager', 'pm-1', '/projects/p1/tasks?status=To%20Do');
    expect(screen.getByText('Survey the site')).toBeInTheDocument();
    expect(screen.queryByText('Mobilise crew')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Board$/i }));
    expect(screen.getByText('Survey the site')).toBeInTheDocument();
    expect(screen.queryByText('Mobilise crew')).not.toBeInTheDocument();
    // F6 moved the field onto the shared list-toolbar search (<input type="search">), whose
    // explicit role is searchbox; the behaviour this test pins (typing narrows the list) is unchanged.
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search tasks' }), 'no match');
    expect(await screen.findByText('No tasks match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByText('Survey the site')).toBeInTheDocument();
  });

  it('AC-1402 keeps Comments reachable from a Board card menu', async () => {
    renderTab('Project Manager');
    await userEvent.click(screen.getByRole('button', { name: /^Board$/i }));
    await userEvent.click(screen.getAllByRole('button', { name: /Row actions/i })[0]);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Comments' }));
    expect(await screen.findByRole('dialog', { name: 'Survey the site' })).toBeInTheDocument();
  });

  it('AC-1402 applies a bulk status change to the selected task', async () => {
    renderTab('Project Manager');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select task Survey the site' }));
    await userEvent.click(screen.getByRole('button', { name: 'Change status' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'New status for selected tasks' }), 'Blocked');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => expect(mutations.updateStatus.mutateAsync).toHaveBeenCalledWith({ id: 't1', status: 'Blocked' }));
  });

  it('AC-1402 applies bulk reassignment and due-date changes', async () => {
    renderTab('Project Manager');
    const selectTask = () => screen.getByRole('checkbox', { name: 'Select task Survey the site' });
    await userEvent.click(selectTask());
    await userEvent.click(screen.getByRole('button', { name: 'Reassign' }));
    await pickOption(screen.getByRole('combobox', { name: 'Assignee for selected tasks' }), /Pat Manager/);
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(mutations.update.mutateAsync).toHaveBeenCalledWith({ id: 't1', patch: { assignee_id: 'pm-1' } }));

    await userEvent.click(selectTask());
    await userEvent.click(screen.getByRole('button', { name: 'Change due date' }));
    fireEvent.change(screen.getByLabelText('Due date for selected tasks'), { target: { value: '2026-07-10' } });
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(mutations.update.mutateAsync).toHaveBeenCalledWith({ id: 't1', patch: { end_date: '2026-07-10' } }));
  });

  it('AC-1402 applies bulk archive to selected active tasks', async () => {
    renderTab('Project Manager');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select task Survey the site' }));
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => expect(mutations.archive.mutateAsync).toHaveBeenCalledWith({ id: 't1', archived: true }));
  });

  it('AC-TASK-FIN-001 exposes only bulk status for a Finance user selecting their assigned task', async () => {
    renderTab('Finance', 'eng-1');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select task Survey the site' }));
    expect(screen.getByRole('button', { name: 'Change status' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reassign' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change due date' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
  });

  it('AC-1402 keeps the open task in the URL and closes the drawer without dropping other query state', async () => {
    renderTab('Project Manager', 'pm-1', '/projects/p1/tasks?keep=here', true);
    await userEvent.click(screen.getByRole('button', { name: 'Open task Survey the site' }));
    expect(screen.getByTestId('location-probe')).toHaveTextContent('?keep=here&open=t1|PUSH');
    expect(screen.getByRole('dialog', { name: 'Survey the site' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByTestId('location-probe')).toHaveTextContent('?keep=here|REPLACE');
    expect(screen.queryByRole('dialog', { name: 'Survey the site' })).not.toBeInTheDocument();
  });
});

describe('TasksTab — delete (AC-TASK-006)', () => {
  it('AC-TASK-006: PM deletes a task through a destructive confirm', async () => {
    renderTab('Project Manager');
    const row = screen.getByText('Survey the site').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /delete/i }));
    const confirm = await screen.findByRole('alertdialog');
    expect(mutations.remove.mutateAsync).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole('button', { name: /delete task/i }));
    await waitFor(() => expect(mutations.remove.mutateAsync).toHaveBeenCalledWith('t1'));
  });

  it('AC-TASK-006: Admin deletes a task through a destructive confirm', async () => {
    renderTab('Admin');
    const row = screen.getByText('Survey the site').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /delete/i }));
    const confirm = await screen.findByRole('alertdialog');
    await userEvent.click(within(confirm).getByRole('button', { name: /delete task/i }));
    await waitFor(() => expect(mutations.remove.mutateAsync).toHaveBeenCalledWith('t1'));
  });
});

describe('TasksTab — edit structure (AC-TASK-004)', () => {
  const openEditFor = async (taskName: string) => {
    const row = screen.getByText(taskName).closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /edit/i }));
    return screen.findByRole('dialog');
  };

  it('AC-TASK-004: a PM opens Edit pre-filled with the task name, renames it, and Save calls update', async () => {
    renderTab('Project Manager');
    const dialog = await openEditFor('Survey the site');
    const nameField = within(dialog).getByLabelText(/task name/i);
    expect(nameField).toHaveValue('Survey the site');
    await userEvent.clear(nameField);
    await userEvent.type(nameField, 'Survey the perimeter');
    await userEvent.click(within(dialog).getByRole('button', { name: /save task/i }));
    await waitFor(() => expect(mutations.update.mutateAsync).toHaveBeenCalled());
    const arg = mutations.update.mutateAsync.mock.calls[0][0];
    expect(arg).toMatchObject({ id: 't1', patch: { name: 'Survey the perimeter' } });
    // The status-only path must NOT be used for a structure edit.
    expect(mutations.updateStatus.mutateAsync).not.toHaveBeenCalled();
  });
});

describe('TasksTab — dependency add/remove (AC-TASK-004)', () => {
  const openEditFor = async (taskName: string) => {
    const row = screen.getByText(taskName).closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /edit/i }));
    return screen.findByRole('dialog');
  };

  it('AC-TASK-004: adding a dependency edge then saving calls addDependency with the picked task', async () => {
    // Edit t1 (no existing deps). The only sibling candidate is t2 ("Mobilise crew").
    renderTab('Project Manager');
    const dialog = await openEditFor('Survey the site');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /add a dependency/i }));
    await userEvent.click(await screen.findByRole('option', { name: /mobilise crew/i }));
    // The picked dependency now appears as a removable chip in the Depends-on list
    // (the remove button carries the "Remove dependency …" accessible name).
    expect(
      within(dialog).getByRole('button', { name: /remove dependency mobilise crew/i }),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /save task/i }));
    await waitFor(() =>
      expect(mutations.addDependency.mutateAsync).toHaveBeenCalledWith({ taskId: 't1', dependsOnId: 't2' }),
    );
    expect(mutations.removeDependency.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-TASK-004: removing an existing dependency then saving calls removeDependency for the dropped edge', async () => {
    // t2 depends on t1 ("Survey the site"). Remove that edge and save.
    renderTab('Project Manager');
    const dialog = await openEditFor('Mobilise crew');
    await userEvent.click(within(dialog).getByRole('button', { name: /remove dependency survey the site/i }));
    expect(
      within(dialog).queryByRole('button', { name: /remove dependency survey the site/i }),
    ).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /save task/i }));
    await waitFor(() =>
      expect(mutations.removeDependency.mutateAsync).toHaveBeenCalledWith({ taskId: 't2', dependsOnId: 't1' }),
    );
    expect(mutations.addDependency.mutateAsync).not.toHaveBeenCalled();
  });
});

it('uses a status filter group rather than a nested tablist and keeps task view selection', async () => {
  renderTab('Project Manager', 'pm-1', '/projects/p1/tasks?keep=here&view=list');
  expect(screen.queryByRole('tablist', { name: 'Tasks by status' })).not.toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Tasks by status' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /^Board$/i }));
  expect(screen.getByRole('button', { name: /^Board$/i })).toHaveAttribute('aria-pressed', 'true');
});

it('preserves other query parameters and the hash when changing task views', async () => {
  renderTab('Project Manager', 'pm-1', '/projects/p1/tasks?keep=here&view=list#notes', true);
  await userEvent.click(screen.getByRole('button', { name: /^Board$/i }));
  expect(screen.getByTestId('location-probe')).toHaveTextContent('?keep=here&view=board&scope=all|REPLACE|#notes');
});

describe('#2079 the search and Show archived live in the address', () => {
  it('a link reopens both, and turning them off empties the address', async () => {
    renderTab('Project Manager', 'pm-1', '/projects/p1/tasks?q=work&archived=true', true);
    expect(screen.getByRole('searchbox', { name: 'Search tasks' })).toHaveValue('work');
    expect(screen.getByText('Archived obsolete work')).toBeInTheDocument();
    expect(screen.queryByText('Survey the site')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More task options' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Hide archived' }));
    expect(screen.queryByText('Archived obsolete work')).not.toBeInTheDocument();
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search tasks' }));
    expect(await screen.findByText('Survey the site')).toBeInTheDocument();
    expect(screen.getByTestId('location-probe')).toHaveTextContent(/^\|REPLACE/);
  });

  it('an unknown archived value keeps archived tasks hidden', () => {
    renderTab('Project Manager', 'pm-1', '/projects/p1/tasks?archived=maybe');
    expect(screen.getByText('Survey the site')).toBeInTheDocument();
    expect(screen.queryByText('Archived obsolete work')).not.toBeInTheDocument();
  });
});
