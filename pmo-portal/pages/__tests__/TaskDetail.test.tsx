import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { Role } from '@/src/auth/AuthContext';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import { clearOwnershipCache, setProjectBindings, setTaskOwnership } from '@/src/lib/adapterSeam/ownershipCache';

const h = vi.hoisted(() => ({
  taskQuery: { data: null as TaskWithRefs | null | undefined, isPending: false, isError: false, refetch: vi.fn() },
  projectQuery: { data: null as { id: string; name: string; short_name?: string | null } | null | undefined, isPending: false, isError: false },
  workOrderQuery: { data: null as { id: string; wo_number: string | null; title: string } | null | undefined, isPending: false, isError: false },
  projectTasksQuery: { data: [] as TaskWithRefs[], isPending: false, isError: false, refetch: vi.fn() },
  meetingQuery: { data: null as { id: string; title: string } | null | undefined, isPending: false, isError: false },
  sourceIssues: new Map<string, string>(),
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    createTree: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    updateStatus: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    addDependency: { mutateAsync: vi.fn(), isPending: false },
    removeDependency: { mutateAsync: vi.fn(), isPending: false },
    pendingPushByTask: {},
  },
  realRole: 'Project Manager' as Role,
  currentUserId: 'pm-1',
}));

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: h.currentUserId, org_id: 'org-1' }, role: h.realRole }),
}));
vi.mock('@/src/hooks/useTasks', () => ({
  useTask: () => h.taskQuery,
  useTasks: () => h.projectTasksQuery,
  useAssignableProfiles: () => ({ data: [{ id: 'eng-1', full_name: 'Sari Dewi', role: 'Engineer' }], isPending: false, isError: false, refetch: vi.fn() }),
  useTaskMutations: () => h.mutations,
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProject: () => h.projectQuery,
}));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({
  useWorkOrder: () => h.workOrderQuery,
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useProjectWorkOrders: () => ({ data: [] }),
}));
vi.mock('@/src/hooks/useMeetings', () => ({
  useMeeting: () => h.meetingQuery,
}));
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => ({ data: [] }),
}));
vi.mock('@/src/hooks/useTaskGroups', () => ({
  useTaskGroups: () => ({ data: [] }),
}));
vi.mock('@/src/hooks/useTaskSourceIssues', () => ({
  useTaskSourceIssues: () => ({ data: h.sourceIssues }),
}));
vi.mock('@/src/hooks/useTaskLinkedRecords', () => ({
  useTaskLinkedRecords: () => ({ data: new Map() }),
}));
vi.mock('@/src/components/comments/CommentsSection', () => ({
  CommentsSection: ({ entityId }: { entityId: string }) => <div data-testid="comments-stub">Comments for {entityId}</div>,
}));
vi.mock('@/src/components/history/RecordHistory', () => ({
  RecordHistory: ({ entityId }: { entityId: string }) => <div data-testid="history-stub">History for {entityId}</div>,
}));
vi.mock('@/src/components/tasks/TaskProofPanel', () => ({
  TaskProofPanel: ({ proofRequired }: { proofRequired: boolean }) => (
    <div data-testid="proof-stub">{proofRequired ? 'Required proof' : 'Optional proof'}</div>
  ),
}));

import TaskDetail from '../TaskDetail';

const mkTask = (over: Partial<TaskWithRefs> = {}): TaskWithRefs => ({
  id: 't1',
  org_id: 'org-1',
  project_id: 'p1',
  work_order_id: 'wo1',
  milestone_id: null,
  task_group_id: null,
  parent_task_id: null,
  meeting_id: null,
  section_id: null,
  crew_tool_report_id: null,
  procurement_id: null,
  expense_claim_id: null,
  material_request_id: null,
  closed_by_record_type: null,
  closed_by_record_status: null,
  closed_by_record_at: null,
  name: 'Inspect manifold',
  description: 'Check bolts and torque.',
  status: 'In Progress',
  priority: 'High',
  assignee_id: 'eng-1',
  assignee: { id: 'eng-1', full_name: 'Sari Dewi' },
  start_date: '2026-12-01',
  end_date: '2026-12-10',
  completed_at: null,
  archived_at: null,
  tombstoned_at: null,
  created_by: 'pm-1',
  created_at: '2026-12-01T00:00:00Z',
  source_updated_at: null,
  proof_required: false,
  dependencies: [],
  ...over,
});

const LocationProbe = () => {
  const loc = useLocation();
  return <div data-testid="location-probe">{loc.pathname}{loc.search}</div>;
};

const renderPage = (initialEntry: string | { pathname: string; state?: unknown } = '/tasks/t1') => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <ToastProvider>
          <LocationProbe />
          <Routes>
            <Route path="/tasks/:id" element={<TaskDetail />} />
            <Route path="/projects/:projectId/tasks" element={<div>Project tasks list</div>} />
            <Route path="/work-orders/:id/tasks" element={<div>SPK tasks list</div>} />
            <Route path="/my-tasks" element={<div>My tasks list</div>} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  clearOwnershipCache();
  setTaskOwnership([]);
  setProjectBindings([]);
  h.realRole = 'Project Manager';
  h.currentUserId = 'pm-1';
  h.taskQuery = { data: mkTask(), isPending: false, isError: false, refetch: vi.fn() };
  h.projectQuery = { data: { id: 'p1', name: 'Harbour Upgrade' }, isPending: false, isError: false };
  h.workOrderQuery = { data: { id: 'wo1', wo_number: 'WO-007', title: 'Jetty pipe' }, isPending: false, isError: false };
  h.projectTasksQuery = { data: [mkTask()], isPending: false, isError: false, refetch: vi.fn() };
  h.meetingQuery = { data: null, isPending: false, isError: false };
  h.sourceIssues = new Map();
  Object.values(h.mutations).forEach((m) => {
    if ('mutateAsync' in m) {
      m.mutateAsync.mockReset();
      m.mutateAsync.mockResolvedValue(undefined);
      m.isPending = false;
    }
  });
});

describe('/tasks/:id TaskDetail page (#3281)', () => {
  it('renders loading, error with retry, and calm not-found when absent or RLS-denied', async () => {
    h.taskQuery = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    const { unmount } = renderPage();
    expect(screen.getByTestId('task-detail-loading')).toBeInTheDocument();
    unmount();

    const refetch = vi.fn();
    h.taskQuery = { data: undefined, isPending: false, isError: true, refetch };
    const errView = renderPage();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
    errView.unmount();

    h.taskQuery = { data: null, isPending: false, isError: false, refetch: vi.fn() };
    renderPage('/tasks/missing-id');
    expect(screen.getByRole('heading', { name: /task not found/i })).toBeInTheDocument();
  });

  it('renders the header, shared body fields, proof, comments, history, and clickable subtasks and depends-on links', async () => {
    const dep = mkTask({ id: 'dep-1', name: 'Pour concrete', assignee: { id: 'eng-1', full_name: 'Sari Dewi' }, end_date: '2026-12-03', dependencies: [] });
    const sub = mkTask({ id: 'sub-1', name: 'Tighten flange', parent_task_id: 't1', status: 'To Do', dependencies: [] });
    const main = mkTask({ dependencies: [{ depends_on_id: 'dep-1' }] });
    h.taskQuery.data = main;
    h.projectTasksQuery.data = [main, dep, sub];

    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Inspect manifold' })).toBeInTheDocument();
    expect(screen.getByText('Check bolts and torque.')).toBeInTheDocument();
    expect(screen.getAllByText('Sari Dewi').length).toBeGreaterThan(0);
    expect(screen.getByTestId('proof-stub')).toBeInTheDocument();
    expect(screen.getByTestId('comments-stub')).toHaveTextContent('Comments for t1');
    expect(screen.getByTestId('history-stub')).toHaveTextContent('History for t1');

    const depLink = screen.getByRole('link', { name: 'Pour concrete' });
    expect(depLink).toHaveAttribute('href', '/tasks/dep-1');
    const subLink = screen.getByRole('link', { name: 'Tighten flange' });
    expect(subLink).toHaveAttribute('href', '/tasks/sub-1');

    // Edit action uses primary filled button with icon + visible label (#3270)
    const editBtn = screen.getByRole('button', { name: 'Edit' });
    expect(editBtn.className).toContain('bg-primary');
    expect(editBtn.querySelector('svg')).not.toBeNull();
  });

  it('shows the trail from data — Projects › project › SPK › Tasks › task — each parent a link', () => {
    renderPage();
    const trail = screen.getByRole('navigation', { name: 'Record trail' });
    expect(within(trail).getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/projects');
    expect(within(trail).getByRole('link', { name: 'Harbour Upgrade' })).toHaveAttribute('href', '/projects/p1');
    expect(within(trail).getByRole('link', { name: 'WO-007' })).toHaveAttribute('href', '/work-orders/wo1');
    expect(within(trail).getByRole('link', { name: 'Tasks' })).toHaveAttribute('href', '/work-orders/wo1/tasks');
    expect(within(trail).getByText('Inspect manifold')).toHaveAttribute('aria-current', 'page');
  });

  it('links Tasks to the project Tasks tab when the task has no SPK', () => {
    h.taskQuery.data = mkTask({ work_order_id: null });
    h.workOrderQuery = { data: null, isPending: false, isError: false };
    renderPage();
    const trail = screen.getByRole('navigation', { name: 'Record trail' });
    expect(within(trail).queryByRole('link', { name: /WO-/ })).toBeNull();
    expect(within(trail).getByRole('link', { name: 'Tasks' })).toHaveAttribute('href', '/projects/p1/tasks');
  });

  it('reads a meeting task’s trail from its meeting, and a standalone task’s from My tasks', () => {
    h.taskQuery.data = mkTask({ project_id: null, work_order_id: null, meeting_id: 'mtg-1' });
    h.meetingQuery = { data: { id: 'mtg-1', title: 'Weekly site meeting' }, isPending: false, isError: false };
    const first = renderPage();
    const meetingTrail = screen.getByRole('navigation', { name: 'Record trail' });
    expect(within(meetingTrail).getByRole('link', { name: 'Meetings' })).toHaveAttribute('href', '/meetings');
    expect(within(meetingTrail).getByRole('link', { name: 'Weekly site meeting' })).toHaveAttribute('href', '/meetings/mtg-1');
    first.unmount();

    h.taskQuery.data = mkTask({ project_id: null, work_order_id: null, meeting_id: null });
    renderPage();
    const soloTrail = screen.getByRole('navigation', { name: 'Record trail' });
    expect(within(soloTrail).getByRole('link', { name: 'My Tasks' })).toHaveAttribute('href', '/my-tasks');
  });

  it('Back returns to the list it came from with its filters kept', async () => {
    renderPage({ pathname: '/tasks/t1', state: { returnPath: '/my-tasks?q=manifold&wo=wo1' } });
    await userEvent.click(screen.getByRole('button', { name: /my tasks/i }));
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/my-tasks?q=manifold&wo=wo1');
  });

  it('lets a manager edit, archive, and delete the task', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: /edit task/i });
    const nameInput = within(dialog).getByLabelText(/task name/i);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Inspect manifold v2');
    await userEvent.click(within(dialog).getByRole('button', { name: /save task/i }));
    await waitFor(() => expect(h.mutations.update.mutateAsync).toHaveBeenCalledWith({
      id: 't1',
      patch: expect.objectContaining({ name: 'Inspect manifold v2' }),
    }));

    await userEvent.click(screen.getByRole('button', { name: /more actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    await waitFor(() => expect(h.mutations.archive.mutateAsync).toHaveBeenCalledWith({ id: 't1', archived: true }));

    await userEvent.click(screen.getByRole('button', { name: /more actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const confirm = await screen.findByRole('alertdialog');
    await userEvent.click(within(confirm).getByRole('button', { name: /delete task/i }));
    await waitFor(() => expect(h.mutations.remove.mutateAsync).toHaveBeenCalledWith('t1'));
  });

  it('hides manager-only actions for an Engineer who did not create the task', () => {
    h.realRole = 'Engineer';
    h.currentUserId = 'eng-1';
    renderPage();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /more actions/i })).not.toBeInTheDocument();
  });
});
