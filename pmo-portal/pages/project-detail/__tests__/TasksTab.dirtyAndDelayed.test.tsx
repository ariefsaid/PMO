import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MilestoneWithProgress } from '@/src/lib/db/milestones';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import { setActiveLocale, setActiveOrgTimezone, resetActiveLocale } from '@/src/lib/locale/activeLocale';
import {
  clearOwnershipCache,
  setProjectBindings,
  setTaskOwnership,
} from '@/src/lib/adapterSeam/ownershipCache';

const { listState, milestoneState, mutations } = vi.hoisted(() => ({
  listState: {
    data: [] as unknown[] | undefined,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  milestoneState: {
    data: [] as unknown[],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  mutations: {
    batch: <T,>(run: () => Promise<T>) => run(),
    create: { mutateAsync: vi.fn(), isPending: false },
    createTree: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    updateStatus: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    addDependency: { mutateAsync: vi.fn(), isPending: false },
    removeDependency: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
  },
}));

vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => listState,
  useAssignableProfiles: () => ({ data: [], isPending: false, isError: false }),
  useTaskMutations: () => mutations,
}));

vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => milestoneState,
  useMilestoneMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setTaskMilestone: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

let realRole: Role = 'Project Manager';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'pm-1', org_id: 'org-1' }, role: realRole }),
}));

import TasksTab from '../tabs/TasksTab';

const seedMilestones: MilestoneWithProgress[] = [
  {
    id: 'ms-1',
    project_id: 'p1',
    name: 'Phase 1',
    sort_order: 0,
    target_date: '2026-06-01',
    weight: 1,
    input_pct: null,
    task_count: 1,
    calculated_pct: 0,
    effective_pct: 0,
  },
  {
    id: 'ms-2',
    project_id: 'p1',
    name: 'Phase 2',
    sort_order: 1,
    target_date: '2026-12-01',
    weight: 1,
    input_pct: null,
    task_count: 0,
    calculated_pct: 0,
    effective_pct: 0,
  },
];

const seedTasks: TaskWithRefs[] = [
  {
    id: 'task-1',
    project_id: 'p1',
    name: 'Top task 1',
    status: 'To Do',
    assignee_id: null,
    start_date: null,
    end_date: null,
    org_id: 'org-1',
    milestone_id: 'ms-1',
    parent_task_id: null,
    created_at: '2026-01-01T00:00:00Z',
    completed_at: null,
    created_by: null,
    tombstoned_at: null,
    work_order_id: null,
    proof_required: false, section_id: null, task_group_id: null,
    procurement_id: null, expense_claim_id: null, material_request_id: null, expiry_document_id: null, work_order_check: false, baseline_start: null, baseline_end: null, baseline_set_at: null, baseline_set_by: null, percent_complete: null,
    closed_by_record_type: null, closed_by_record_status: null, closed_by_record_at: null,
    crew_tool_report_id: null,
    meeting_id: null,
    sort_order: null, source_updated_at: null,
    description: null,
    priority: null,
    archived_at: null,
    assignee: null,
    dependencies: [],
  },
  {
    id: 'task-2',
    project_id: 'p1',
    name: 'Top task 2',
    status: 'To Do',
    assignee_id: null,
    start_date: null,
    end_date: null,
    org_id: 'org-1',
    milestone_id: 'ms-1',
    parent_task_id: null,
    created_at: '2026-01-02T00:00:00Z',
    completed_at: null,
    created_by: null,
    tombstoned_at: null,
    work_order_id: null,
    proof_required: false, section_id: null, task_group_id: null,
    procurement_id: null, expense_claim_id: null, material_request_id: null, expiry_document_id: null, work_order_check: false, baseline_start: null, baseline_end: null, baseline_set_at: null, baseline_set_by: null, percent_complete: null,
    closed_by_record_type: null, closed_by_record_status: null, closed_by_record_at: null,
    crew_tool_report_id: null,
    meeting_id: null,
    sort_order: null, source_updated_at: null,
    description: null,
    priority: null,
    archived_at: null,
    assignee: null,
    dependencies: [],
  },
];

const renderTab = (hash = '') => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/projects/p1/tasks${hash}`]}>
        <Routes>
          <Route
            path="/projects/:projectId/tasks"
            element={
              <ToastProvider>
                <Link to="/projects/p1/tasks">Clear hash</Link><Link to="/projects/p1/tasks#task-task-2">Second hash</Link>
                <TasksTab projectId="p1" />
              </ToastProvider>
            }
          />
          <Route path="/tasks/:id" element={<div data-testid="redirected-task-route" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe('TasksTab legacy hash redirect (#3281) and phase/parent dirty warnings (PGB-025)', () => {
  // The drawer and the form load on first use. Load them here, so a wait below never times the download of a file.
  beforeAll(async () => { await Promise.all([import('../tabs/TaskRecordDrawer'), import('../tabs/TaskFormModal')]); }, 60_000);
  beforeEach(() => {
    // Unmount the previous case's tree first: TasksTab subscribes to the module-level ownership
    // cache via useSyncExternalStore, so clearing/reseeding under a still-mounted observer would
    // re-render it outside act().
    cleanup();
    // Seed the ownership cache as synced with no external ownership or project bindings, exactly
    // as useOwnershipCacheSync does once both queries resolve for a PMO-native org — without this
    // the task route stays 'unknown' and the tab correctly hides its write affordances.
    clearOwnershipCache();
    setTaskOwnership([]);
    setProjectBindings([]);
    vi.clearAllMocks();
    listState.data = seedTasks;
    listState.isPending = false;
    listState.isError = false;
    milestoneState.data = seedMilestones;
    milestoneState.isPending = false;
    milestoneState.isError = false;
    realRole = 'Project Manager';
  });

  it('#3281: redirects legacy #task-task-1 deep links even while task list data is still loading', async () => {
    listState.data = undefined;
    listState.isPending = true;
    renderTab('#task-task-1');
    expect(await screen.findByTestId('redirected-task-route')).toBeInTheDocument();
  });

  it('PGB-025: warns of unsaved changes when closing task dialog after only phase is changed', async () => {
    renderTab();
    const user = userEvent.setup();

    // Open task row drawer
    await user.click(screen.getByText('Top task 1'));
    const drawer = await screen.findByRole('dialog', { name: 'Top task 1' });
    await user.click(within(drawer).getByRole('button', { name: 'Edit' }));

    const editDialog = await screen.findByRole('dialog', { name: /Edit task/i });

    // Open Phase combobox and select Phase 2
    const phaseCombobox = within(editDialog).getByRole('combobox', { name: /Phase/i });
    await user.click(phaseCombobox);
    const option = await screen.findByRole('option', { name: /Phase 2/i });
    await user.click(option);

    // Close the dialog by clicking Cancel
    const cancelBtn = within(editDialog).getByRole('button', { name: /cancel/i });
    await user.click(cancelBtn);

    // Confirmation dialog for unsaved changes must appear
    expect(await screen.findByText(/Discard your changes/i)).toBeInTheDocument();
  });

  it('PGB-025: warns of unsaved changes when closing the task dialog after only a subtask row is typed (#2807: subtasks are made in the form)', async () => {
    renderTab();
    const user = userEvent.setup();

    // Open task row drawer
    await user.click(screen.getByText('Top task 1'));
    const drawer = await screen.findByRole('dialog', { name: 'Top task 1' });
    await user.click(within(drawer).getByRole('button', { name: 'Edit' }));

    const editDialog = await screen.findByRole('dialog', { name: /Edit task/i });

    // Add one subtask row and name it.
    const subtasks = within(editDialog).getByRole('group', { name: 'Subtasks' });
    await user.click(within(subtasks).getByRole('button', { name: 'Add subtask' }));
    await user.type(within(subtasks).getByRole('textbox', { name: 'Subtask name' }), 'Pour slab');

    // Close the dialog by clicking Cancel
    const cancelBtn = within(editDialog).getByRole('button', { name: /cancel/i });
    await user.click(cancelBtn);

    // Confirmation dialog for unsaved changes must appear
    expect(await screen.findByText(/Discard your changes/i)).toBeInTheDocument();
  });
});

describe('#3847 a dependency is set while the task is created', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listState.data = seedTasks;
    listState.isPending = false;
    listState.isError = false;
    realRole = 'Project Manager';
  });

  const createWithDependency = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getAllByRole('button', { name: /new task/i })[0]);
    const dialog = await screen.findByRole('dialog', { name: /new task/i });
    await user.type(within(dialog).getByLabelText(/task name/i), 'Follow-up');
    await user.click(within(dialog).getByRole('combobox', { name: 'Add a dependency' }));
    await user.click(await screen.findByRole('option', { name: /Top task 1/ }));
    await user.click(within(dialog).getByRole('button', { name: /create task/i }));
  };

  it('saves the edge from the id the new task was created with', async () => {
    renderTab();
    await createWithDependency(userEvent.setup());
    await waitFor(() => expect(mutations.addDependency.mutateAsync).toHaveBeenCalledOnce());
    const created = mutations.create.mutateAsync.mock.calls[0][0] as { id: string; name: string };
    expect(created.name).toBe('Follow-up');
    expect(created.id).toBeTruthy();
    expect(mutations.addDependency.mutateAsync).toHaveBeenCalledWith({ taskId: created.id, dependsOnId: 'task-1' });
  });

  it('says the task was saved but its dependency was not, and closes so a second press cannot create it twice', async () => {
    mutations.addDependency.mutateAsync.mockRejectedValueOnce(new Error('offline'));
    renderTab();
    await createWithDependency(userEvent.setup());
    expect(await screen.findByText('Task created, but not every dependency was saved')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /new task/i })).not.toBeInTheDocument();
    expect(mutations.create.mutateAsync).toHaveBeenCalledOnce();
  });

  it('an Engineer, whom the database refuses a dependency, is not offered one on a new task', async () => {
    realRole = 'Engineer';
    renderTab();
    await userEvent.setup().click(screen.getAllByRole('button', { name: /new task/i })[0]);
    const dialog = await screen.findByRole('dialog', { name: /new task/i });
    expect(within(dialog).queryByRole('combobox', { name: 'Add a dependency' })).not.toBeInTheDocument();
  });
});

/**
 * #2088 (WIG, Locale & i18n) — the workspace's date-only "today" (the late-day comparison in the
 * task list's due-date cell) must be the ORGANIZATION's day (useOrgToday), never the viewer
 * device's day. The fx org-day read is unavailable here, so the synchronous org-day fallback is
 * what decides — exactly the path a slow or failed fx read takes in production.
 */
describe('#2088 TasksTab — the due-date comparison uses the organization day', () => {
  beforeEach(() => {
    cleanup();
    clearOwnershipCache();
    setTaskOwnership([]);
    setProjectBindings([]);
    vi.clearAllMocks();
    listState.isPending = false;
    listState.isError = false;
    milestoneState.data = seedMilestones;
    milestoneState.isPending = false;
    milestoneState.isError = false;
    realRole = 'Project Manager';
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetActiveLocale();
  });

  it('#2088: a task due before the org day reads one day overdue even though the device day says today', () => {
    // 2026-06-01 12:00 UTC: the org day in Pacific/Kiritimati (UTC+14) is already Jun 2, while the
    // viewer device's day (the machine's local zone, UTC+7 here) is still Jun 1.
    vi.setSystemTime(new Date('2026-06-01T12:00:00Z'));
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'Pacific/Kiritimati' });
    setActiveOrgTimezone('Pacific/Kiritimati');
    listState.data = [{ ...seedTasks[0], end_date: '2026-06-01' }];

    renderTab();

    // Org day Jun 2 > due Jun 1 → one day overdue. The device day (Jun 1) would render no flag.
    expect(screen.getByText(/1 day overdue/i)).toBeInTheDocument();
  });
});
