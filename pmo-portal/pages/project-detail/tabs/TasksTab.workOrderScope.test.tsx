import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { makeTestQueryClient } from '@/test/testQueryClient';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

const h = vi.hoisted(() => ({
  tasks: [] as TaskWithRefs[],
  readFailed: false,
  refetch: vi.fn(),
  createMutate: vi.fn(),
  role: 'Project Manager' as string,
  userId: 'u-pm',
  canLinkWo: true,
  profilesEnabled: undefined as boolean | undefined,
}));

vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => ({
    data: h.readFailed ? undefined : h.tasks,
    isPending: false,
    isError: h.readFailed,
    refetch: h.refetch,
    related: {
      groups: [],
      orders: [
        { id: 'w1', title: 'Pump install', wo_number: 'WO-0007', status: 'Issued' },
        { id: 'w2', title: 'Valve swap', wo_number: 'WO-0008', status: 'Issued' },
      ],
    },
  }),
  useTaskMutations: () => ({
    create: { mutateAsync: h.createMutate, isPending: false },
    createTree: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    updateStatus: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    addDependency: { mutateAsync: vi.fn(), isPending: false },
    removeDependency: { mutateAsync: vi.fn(), isPending: false },
  }),
  useAssignableProfiles: (options?: { enabled?: boolean }) => (h.profilesEnabled = options?.enabled, {
    data: [
      { id: 'u-pm', full_name: 'Budi PM', role: 'Project Manager' },
      { id: 'u-eng', full_name: 'Sari Eng', role: 'Engineer' },
    ],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/src/hooks/useMilestones', () => ({ useMilestones: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useTaskGroups', () => ({ useTaskGroups: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useTaskSourceIssues', () => ({ useTaskSourceIssues: () => ({ data: new Map() }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-12-01' }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-12-01' }));
vi.mock('@/src/hooks/useOwnershipCacheSync', () => ({ useTaskRouteState: () => 'local' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'o1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role }) }));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, subject: string) => {
    if (subject === 'task' && action === 'linkWorkOrder') return h.canLinkWo;
    return true;
  },
}));
vi.mock('@/src/components/projects/ProjectIntegrationsCard', () => ({
  ProjectIntegrationsCard: () => <div data-testid="project-integrations-stub" />,
}));

import TasksTab from './TasksTab';

const makeTask = (over: Partial<TaskWithRefs>): TaskWithRefs => ({
  id: 't1',
  org_id: 'o1',
  project_id: 'p1',
  milestone_id: null,
  parent_task_id: null,
  task_group_id: null,
  work_order_id: 'w1',
  proof_required: false,
  name: 'Torque bolts',
  description: null,
  status: 'To Do',
  priority: null,
  assignee_id: 'u-pm',
  assignee: { id: 'u-pm', full_name: 'Budi PM' } as TaskWithRefs['assignee'],
  start_date: null,
  end_date: '2026-12-10',
  created_by: 'u-pm',
  archived_at: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  dependencies: [],
  procurement_id: null,
  expense_claim_id: null,
  material_request_id: null,
  ...over,
} as TaskWithRefs);

const renderScoped = () =>
  render(
    <QueryClientProvider client={makeTestQueryClient()}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/work-orders/w1/tasks']}>
          <TasksTab projectId="p1" workOrderId="w1" />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );

describe('#3282 TasksTab workOrderId scope', () => {
  beforeEach(() => {
    h.readFailed = false;
    h.refetch.mockClear();
    h.role = 'Project Manager';
    h.userId = 'u-pm';
    h.canLinkWo = true;
    h.createMutate.mockReset().mockResolvedValue(undefined);
    h.tasks = [
      makeTask({ id: 't1', name: 'WO1 Mine', work_order_id: 'w1', assignee_id: 'u-pm' }),
      makeTask({ id: 't2', name: 'WO1 Other', work_order_id: 'w1', assignee_id: 'u-eng', assignee: { id: 'u-eng', full_name: 'Sari Eng' } as TaskWithRefs['assignee'] }),
      makeTask({ id: 't3', name: 'WO2 Hidden', work_order_id: 'w2', assignee_id: 'u-pm' }),
      makeTask({ id: 't4', name: 'No WO Hidden', work_order_id: null, assignee_id: 'u-pm' }),
    ];
  });

  it('keeps the task count unknown when the list cannot be read', async () => {
    h.readFailed = true;
    renderScoped();
    expect(screen.getByText(/tasks could not be loaded/i).closest('[role="alert"]')).toBeInTheDocument();
    expect(screen.queryByText('0 tasks')).not.toBeInTheDocument();
    expect(screen.queryByText(/Showing 0 of 0/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All tasks' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('searchbox', { name: 'Search tasks' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(h.refetch).toHaveBeenCalledTimes(1);
  });

  it('reports a real zero only when a successful lookup found no tasks', () => {
    h.tasks = [];
    renderScoped();
    expect(screen.getByText('0 tasks')).toBeInTheDocument();
    expect(screen.getByText('No tasks yet')).toBeInTheDocument();
  });

  it('loads assignee options after the task list, or immediately when a task form opens', async () => {
    const qc = makeTestQueryClient();
    const page = (ready: boolean) => <QueryClientProvider client={qc}><ToastProvider><MemoryRouter>
      <AfterFirstDataContext.Provider value={ready}><TasksTab projectId="p1" workOrderId="w1" /></AfterFirstDataContext.Provider>
    </MemoryRouter></ToastProvider></QueryClientProvider>;
    const view = render(page(false));
    expect(screen.getByText('WO1 Mine')).toBeInTheDocument();
    expect(h.profilesEnabled).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: /New task/i }));
    expect(h.profilesEnabled).toBe(true);
    view.unmount();
    const next = render(page(false));
    expect(h.profilesEnabled).toBe(false);
    next.rerender(page(true));
    expect(h.profilesEnabled).toBe(true);
  });

  it('shows only tasks belonging to the scoped work order and offers no work-order filter', async () => {
    const user = userEvent.setup();
    renderScoped();
    expect(screen.getByText('WO1 Mine')).toBeInTheDocument();
    expect(screen.getByText('WO1 Other')).toBeInTheDocument();
    expect(screen.queryByText('WO2 Hidden')).not.toBeInTheDocument();
    expect(screen.queryByText('No WO Hidden')).not.toBeInTheDocument();
    // One work order is the record's context, so its chip is not offered; the others still are.
    await user.click(screen.getByRole('button', { name: /add filter/i }));
    expect(screen.queryByText('Filter by work order')).not.toBeInTheDocument();
    expect(screen.getByText('Filter by status')).toBeInTheDocument();
    expect(screen.queryByTestId('project-integrations-stub')).not.toBeInTheDocument();
  });

  it('supports filtering to Mine inside the scoped work order', async () => {
    const user = userEvent.setup();
    renderScoped();
    await user.click(screen.getByRole('button', { name: 'Mine' }));
    expect(screen.getByText('WO1 Mine')).toBeInTheDocument();
    expect(screen.queryByText('WO1 Other')).not.toBeInTheDocument();
  });

  it('defaults work_order_id to the scoped work order when creating a new task', async () => {
    const user = userEvent.setup({ delay: null });
    renderScoped();
    await user.click(screen.getByRole('button', { name: /New task/i }));
    await user.type(await screen.findByLabelText(/Task name/i), 'Check pressure gauge');
    await user.click(screen.getByRole('button', { name: /Create task/i }));
    expect(h.createMutate).toHaveBeenCalledWith(expect.objectContaining({
      project_id: 'p1',
      name: 'Check pressure gauge',
      work_order_id: 'w1',
    }));
  }, 30_000);

  it('a site engineer who may not pick a work-order link still adds a task onto the SPK they are on', async () => {
    h.role = 'Engineer';
    h.userId = 'u-eng';
    h.canLinkWo = false;
    const user = userEvent.setup({ delay: null });
    renderScoped();
    await user.click(screen.getByRole('button', { name: /New task/i }));
    // The work order is the record's context here, so the form does not offer it as a choice: the
    // create still carries it (asserted below) without the member holding the link right.
    await user.type(await screen.findByLabelText(/Task name/i), 'Log the pressure reading');
    await user.click(screen.getByRole('button', { name: /Create task/i }));
    expect(h.createMutate).toHaveBeenCalledWith(expect.objectContaining({
      project_id: 'p1',
      name: 'Log the pressure reading',
      work_order_id: 'w1',
    }));
  }, 30_000);
});
