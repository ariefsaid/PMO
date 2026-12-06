import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/ui';
import { makeTestQueryClient } from '@/test/testQueryClient';
import type { TaskWithRefs } from '@/src/lib/db/tasks';

const h = vi.hoisted(() => ({
  tasks: [] as TaskWithRefs[],
  createMutate: vi.fn(),
  role: 'Project Manager' as string,
  userId: 'u-pm',
  canLinkWo: true,
}));

vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => ({
    data: h.tasks,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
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
  useAssignableProfiles: () => ({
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

  it('shows only tasks belonging to the scoped work order and offers no work-order filter', async () => {
    const user = userEvent.setup();
    renderScoped();
    expect(screen.getByText('WO1 Mine')).toBeInTheDocument();
    expect(screen.getByText('WO1 Other')).toBeInTheDocument();
    expect(screen.queryByText('WO2 Hidden')).not.toBeInTheDocument();
    expect(screen.queryByText('No WO Hidden')).not.toBeInTheDocument();
    // One work order is the record's context, so its chip is not offered; the others still are.
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    expect(await screen.findByRole('option', { name: 'Status' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /work order/i })).not.toBeInTheDocument();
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
    await user.type(screen.getByLabelText(/Task name/i), 'Check pressure gauge');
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
    await user.type(screen.getByLabelText(/Task name/i), 'Log the pressure reading');
    await user.click(screen.getByRole('button', { name: /Create task/i }));
    expect(h.createMutate).toHaveBeenCalledWith(expect.objectContaining({
      project_id: 'p1',
      name: 'Log the pressure reading',
      work_order_id: 'w1',
    }));
  }, 30_000);
});
