import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { clearOwnershipCache, setProjectBindings, setTaskOwnership } from '@/src/lib/adapterSeam/ownershipCache';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import type { MyTask } from '@/src/hooks/useMyTasks';
import { Breadcrumb } from '@/src/components/shell/Breadcrumb';
import { breadcrumbForPath } from '@/src/components/shell/routeMatch';
import type { MyTasksPageInput } from '@/src/lib/db/tasks';
import { mockMyTasksPage } from '@/pages/__tests__/myTasksPage';

const h = vi.hoisted(() => ({
  myTasks: { data: [] as MyTask[], isPending: false, isError: false, refetch: vi.fn() },
  taskDetail: { data: null as TaskWithRefs | null, isPending: false, isError: false, refetch: vi.fn() },
  projectTasks: { data: [] as TaskWithRefs[], isPending: false, isError: false, refetch: vi.fn() },
  project: { data: { id: 'p1', name: 'Harbour Upgrade' }, isPending: false, isError: false },
  workOrder: { data: { id: 'wo1', wo_number: 'WO-0007', title: 'Jetty pipe' }, isPending: false, isError: false },
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'eng-1', org_id: 'org-1' }, role: 'Engineer' }),
}));
vi.mock('@/src/hooks/useMyTasks', () => ({
  useMyTasksPage: (input: MyTasksPageInput) => mockMyTasksPage(h.myTasks, input),
  useMyTaskMutations: () => ({ updateStatus: { mutate: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useTaskLinkedRecords', () => ({ useTaskLinkedRecords: () => ({ data: undefined }) }));
vi.mock('@/src/hooks/useTaskSourceIssues', () => ({ useTaskSourceIssues: () => ({ data: new Map() }) }));
vi.mock('@/src/hooks/useTasks', () => ({
  useTask: () => h.taskDetail,
  useTasks: () => h.projectTasks,
  useRelatedTasks: () => h.projectTasks,
  useAssignableProfiles: () => ({ data: [] }),
  useTaskMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    createTree: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    updateStatus: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    addDependency: { mutateAsync: vi.fn(), isPending: false },
    removeDependency: { mutateAsync: vi.fn(), isPending: false },
    pendingPushByTask: {},
  }),
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProject: () => h.project }));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({ useWorkOrder: () => h.workOrder }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useMilestones', () => ({ useMilestones: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useTaskGroups', () => ({ useTaskGroups: () => ({ data: [] }) }));
vi.mock('@/src/components/comments/CommentsSection', () => ({
  CommentsSection: () => <div data-testid="comments-stub" />,
}));
vi.mock('@/src/components/history/RecordHistory', () => ({
  RecordHistory: () => <div data-testid="history-stub" />,
}));
vi.mock('@/src/components/tasks/TaskProofPanel', () => ({
  TaskProofPanel: () => <div data-testid="proof-stub" />,
}));

import MyTasks from '../MyTasks';
import TaskDetail from '../TaskDetail';

const fullTask: TaskWithRefs = {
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
  material_request_id: null, expiry_document_id: null, work_order_check: false, baseline_start: null, baseline_end: null, baseline_set_at: null, baseline_set_by: null, percent_complete: null,
  closed_by_record_type: null,
  closed_by_record_status: null,
  closed_by_record_at: null,
  name: 'Inspect manifold',
  description: 'Verify bolts.',
  status: 'In Progress',
  priority: 'High',
  assignee_id: 'eng-1',
  assignee: { id: 'eng-1', full_name: 'Sari Dewi' },
  start_date: '2026-12-01',
  end_date: '2026-12-02',
  completed_at: null,
  archived_at: null,
  tombstoned_at: null,
  created_by: 'pm-1',
  created_at: '2026-12-01T00:00:00Z',
  sort_order: null, source_updated_at: null,
  proof_required: false,
  dependencies: [],
};

const Harness = () => {
  const location = useLocation();
  const parts = breadcrumbForPath(
    location.pathname,
    location.pathname === '/tasks/t1' ? fullTask.name : undefined,
    undefined,
    true,
    undefined,
    location.search,
    location.pathname === '/tasks/t1' ? { id: 'p1', name: 'Harbour Upgrade' } : undefined,
    undefined,
    location.pathname === '/tasks/t1'
      ? { projectId: 'p1', workOrderId: 'wo1', workOrder: { id: 'wo1', label: 'WO-0007' } }
      : undefined,
  );
  return (
    <>
      <div data-testid="url-probe">{location.pathname}{location.search}</div>
      <Breadcrumb parts={parts} />
      <Routes>
        <Route path="/my-tasks" element={<MyTasks />} />
        <Route path="/tasks/:id" element={<TaskDetail />} />
      </Routes>
    </>
  );
};

beforeEach(() => {
  clearOwnershipCache();
  setTaskOwnership([]);
  setProjectBindings([]);
  h.myTasks.data = [
    {
      id: 't1',
      name: 'Inspect manifold',
      status: 'In Progress',
      assignee_id: 'eng-1',
      project_id: 'p1',
      project_name: 'Harbour Upgrade',
      work_order_id: 'wo1',
      work_order_name: 'WO-0007 · Jetty pipe',
      start_date: '2026-12-01',
      end_date: '2026-12-02',
      priority: 'High',
      archived_at: null,
    },
    {
      id: 't2',
      name: 'Other order task',
      status: 'To Do',
      assignee_id: 'eng-1',
      project_id: 'p1',
      project_name: 'Harbour Upgrade',
      work_order_id: 'wo2',
      work_order_name: 'WO-0008 · Fender',
      start_date: null,
      end_date: '2026-12-20',
      priority: null,
      archived_at: null,
    },
  ];
  h.taskDetail.data = fullTask;
  h.projectTasks.data = [fullTask];
});

describe('Role-job #3281: Engineer opens task from My Tasks -> Open full page -> trail -> Back keeps filters', () => {
  it('preserves queue, search, and work-order filters across drawer, /tasks/:id, and Back', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ImpersonationProvider realRole="Engineer">
          <MemoryRouter initialEntries={['/my-tasks?q=manifold&wo=wo1']}>
            <ToastProvider>
              <Harness />
            </ToastProvider>
          </MemoryRouter>
        </ImpersonationProvider>
      </QueryClientProvider>,
    );

    // Filtered list hides WO-0008 task and shows Inspect manifold
    expect(screen.queryByText('Other order task')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Inspect manifold' }));

    // Opens ?open=t1 drawer with filters kept
    expect(screen.getByTestId('url-probe')).toHaveTextContent('/my-tasks?q=manifold&wo=wo1&open=t1');
    const drawer = await screen.findByRole('dialog', { name: 'Inspect manifold' });

    // Click Open full page -> /tasks/t1 with Projects > Harbour Upgrade > WO-0007 > Tasks > Inspect manifold trail
    await userEvent.click(within(drawer).getByRole('link', { name: 'Open full page' }));
    expect(screen.getByTestId('url-probe')).toHaveTextContent('/tasks/t1');
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(trail).getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/projects');
    expect(within(trail).getByRole('link', { name: 'Harbour Upgrade' })).toHaveAttribute('href', '/projects/p1');
    expect(within(trail).getByRole('link', { name: 'WO-0007' })).toHaveAttribute('href', '/work-orders/wo1');
    expect(within(trail).getByRole('link', { name: 'Tasks' })).toHaveAttribute('href', '/work-orders/wo1/tasks');

    // BackBar returns to /my-tasks with q and wo filters kept (and drawer closed)
    await userEvent.click(screen.getByRole('button', { name: /my tasks/i }));
    expect(screen.getByTestId('url-probe')).toHaveTextContent('/my-tasks?q=manifold&wo=wo1');
    expect(screen.queryByText('Other order task')).not.toBeInTheDocument();
    expect(screen.getByText('Inspect manifold')).toBeInTheDocument();
  });
});
