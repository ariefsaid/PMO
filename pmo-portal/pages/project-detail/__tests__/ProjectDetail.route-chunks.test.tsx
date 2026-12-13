// The signed-in Project Manager manages the project under test: a Project Manager reads money for their own projects.
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-pm' } }) }));
vi.mock('@/src/hooks/useFxIdrRate', () => ({ useFxIdrRate: () => ({ status: 'off' }) }));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({ useProjectBudgetPositions: () => ({ data: {} }) }));
import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { describe, expect, it, vi } from 'vitest';

const routeChunkState = vi.hoisted(() => {
  let finishTasks: (() => void) | undefined;
  let tasksReady = false;
  let taskActionClicks = 0;
  const tasksContent = new Promise<void>((resolve) => {
    finishTasks = () => {
      tasksReady = true;
      resolve();
    };
  });
  return {
    loads: {
      overview: 0,
      projectEditor: 0,
      budget: 0,
      procurement: 0,
      tasks: 0,
      workOrders: 0,
      billing: 0,
      contract: 0,
      documents: 0,
    },
    tasksContent,
    isTasksReady: () => tasksReady,
    finishTasks: () => finishTasks?.(),
    clickTaskAction: () => { taskActionClicks += 1; },
    taskActionClicks: () => taskActionClicks,
  };
});

vi.mock('@/src/hooks/useProjectOverviewRead', () => ({ useProjectOverviewRead: () => ({ isLoading: false }) }));
vi.mock('../OverviewContent', () => {
  routeChunkState.loads.overview += 1;
  return { default: () => <div data-testid="overview-content">Overview content</div> };
});
vi.mock('@/src/hooks/useProjectStageEntries', () => ({
  useProjectStageEntries: () => ({ data: [], isLoading: false, error: null }),
  useStageEntryMutations: () => ({ redate: { mutateAsync: vi.fn() }, addSkipped: { mutateAsync: vi.fn() } }),
}));
vi.mock('../tabs/BudgetTab', () => {
  routeChunkState.loads.budget += 1;
  return { default: () => <div data-testid="tab-budget">Budget panel</div> };
});
vi.mock('../tabs/ProcurementTab', () => {
  routeChunkState.loads.procurement += 1;
  return { default: () => <div data-testid="tab-procurement">Procurement panel</div> };
});
vi.mock('../tabs/TasksTab', () => {
  routeChunkState.loads.tasks += 1;
  return {
    default: () => {
      if (!routeChunkState.isTasksReady()) throw routeChunkState.tasksContent;
      return (
        <button type="button" onClick={routeChunkState.clickTaskAction}>
          Link to ClickUp
        </button>
      );
    },
  };
});
vi.mock('../tabs/WorkOrdersTab', () => {
  routeChunkState.loads.workOrders += 1;
  return { default: () => <div data-testid="tab-work-orders">Work orders panel</div> };
});
vi.mock('../tabs/BillingTab', () => {
  routeChunkState.loads.billing += 1;
  return { default: () => <div data-testid="tab-billing">Billing panel</div> };
});
vi.mock('../ContractCascade', () => {
  routeChunkState.loads.contract += 1;
  return { ContractCascade: ({ children, contractTools }: { children: React.ReactNode; contractTools: React.ReactNode }) => <div data-testid="contract-cascade">{contractTools}{children}</div> };
});
vi.mock('../tabs/DocumentsTab', () => {
  routeChunkState.loads.documents += 1;
  return { default: () => <div data-testid="tab-documents">Documents panel</div> };
});

vi.mock('@/src/hooks/useProjects', () => ({
  useProject: (id: string) => ({
    isPending: false,
    isError: false,
    refetch: vi.fn(),
    data: id === 'p1' ? {
      id: 'p1',
      name: 'Task project',
      status: 'Ongoing Project',
      budget: 100_000,
      spent: 0,
      archived_at: null,
      created_at: '',
      last_update: '',
      org_id: 'o1',
      contract_value: 200_000,
      win_probability: 1,
      stage_id: null,
      code: null,
      customer_contract_ref: null,
      client: null,
      client_id: null,
      project_manager_id: 'u-pm',
      pm: null,
      currency: 'EUR',
    } : null,
  }),
  useProjectMutations: () => ({ create: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectTransition: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isError: false, error: null, isPending: false }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProjectCommittedSpend: () => ({ data: 0, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useMilestoneMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setTaskMilestone: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectPosition', () => ({
  useProjectAttention: () => ({ items: [], isPending: false }),
  useOverdueReceivables: () => null,
}));
vi.mock('../ProjectAttention', () => ({ ProjectAttention: () => null }));
vi.mock('../ProjectBlocks', () => ({ CostBlock: () => null, DeliveryBlock: () => null, MoneyBlock: () => null }));
vi.mock('../ProjectActivity', () => ({ ActivityFooter: () => null, MyOpenTasks: () => null, ProjectActivity: () => null, ProjectSideActivity: () => null, ProjectActivityDrawer: () => null }));
vi.mock('../ProjectDrawdown', () => ({ default: () => null }));
vi.mock('../ProjectSCurve', () => ({ default: () => null }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/lib/db/opportunity', () => ({
  useOpportunity: () => ({ data: undefined, isPending: false }),
}));
vi.mock('../ProjectDetailHeader', () => ({
  default: ({ onEditProject }: { onEditProject: () => void }) => (
    <header data-testid="project-detail-header">
      <button type="button" onClick={onEditProject}>Edit project</button>
    </header>
  ),
  hasFinanceView: () => true,
}));
vi.mock('../ProjectDetailRail', () => ({
  default: () => <aside data-testid="project-detail-rail" />,
  ProjectClassificationSummary: () => null,
}));
vi.mock('../../sales/DealBand', () => ({ default: () => null }));
vi.mock('../ProjectErpLink', () => ({ ProjectErpLink: () => null }));
vi.mock('../ProjectIssuesLink', () => ({ ProjectIssuesLink: () => null }));
vi.mock('../ProjectProfitLossSection', () => ({ default: () => null }));
vi.mock('../ProjectSCurve', () => ({ default: () => null }));
vi.mock('@/src/components/comments/CommentsSection', () => ({ CommentsSection: () => null }));
vi.mock('@/src/components/history/RecordHistory', () => ({ RecordHistory: () => null }));
vi.mock('../../../components/ProjectFormModal', () => {
  routeChunkState.loads.projectEditor += 1;
  return { default: () => <div role="dialog" aria-label="Edit project form" /> };
});

describe('ProjectDetail route panel loading', () => {
  it('keeps the project header and task action usable while loading only the selected panel', async () => {
    const { default: ProjectDetail } = await import('../ProjectDetail');
    expect(routeChunkState.loads).toMatchObject({
      overview: 0,
      projectEditor: 0,
      budget: 0,
      procurement: 0,
      tasks: 0,
      workOrders: 0,
      billing: 0,
      contract: 0,
      documents: 0,
    });

    render(
      <ImpersonationProvider realRole="Project Manager">
        <MemoryRouter initialEntries={['/projects/p1/tasks']}>
          <ToastProvider>
            <Routes>
              <Route
                path="/projects/:projectId/:tab?"
                element={
                  <React.Suspense fallback={<div data-testid="whole-route-loading">Loading project</div>}>
                    <ProjectDetail />
                  </React.Suspense>
                }
              />
            </Routes>
          </ToastProvider>
        </MemoryRouter>
      </ImpersonationProvider>,
    );

    const header = await screen.findByTestId('project-detail-header');
    const tasksTab = screen.getByRole('tab', { name: 'Tasks' });
    const taskPanel = screen.getByRole('tabpanel');
    expect(tasksTab).toHaveAttribute('aria-selected', 'true');
    expect(taskPanel).toHaveAttribute('aria-labelledby', tasksTab.id);
    expect(routeChunkState.loads.tasks).toBe(1);
    expect(routeChunkState.loads).toMatchObject({
      budget: 0,
      procurement: 0,
      workOrders: 0,
      billing: 0,
      documents: 0,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit project' }));
    expect(await screen.findByRole('dialog', { name: 'Edit project form' })).toBeInTheDocument();
    expect(routeChunkState.loads.projectEditor).toBe(1);
    expect(header).toBeInTheDocument();
    expect(screen.queryByTestId('whole-route-loading')).not.toBeInTheDocument();

    routeChunkState.finishTasks();
    const linkAction = await screen.findByRole('button', { name: 'Link to ClickUp' });
    fireEvent.click(linkAction);
    expect(routeChunkState.taskActionClicks()).toBe(1);

    fireEvent.click(screen.getByRole('tab', { name: 'Contract' }));
    expect(await screen.findByTestId('contract-cascade')).toBeInTheDocument();
    expect(screen.getByTestId('tab-work-orders')).toBeInTheDocument();
    expect(screen.getByTestId('tab-billing')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Contract' })).toHaveAttribute('aria-selected', 'true');
    expect(routeChunkState.loads.billing).toBe(1);
    expect(routeChunkState.loads.contract).toBe(1);
    expect(routeChunkState.loads.workOrders).toBe(1);
    expect(routeChunkState.loads.tasks).toBe(1);
    expect(header).toBeInTheDocument();
    expect(routeChunkState.loads.overview).toBe(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(await screen.findByTestId('overview-content')).toBeInTheDocument();
    expect(routeChunkState.loads.overview).toBe(1);
  });
});
