// The signed-in Project Manager manages the project under test: a Project Manager reads money for their own projects.
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-pm', org_id: 'o1', role: 'Project Manager' } }) }));
vi.mock('@/src/hooks/useFxIdrRate', () => ({ useFxIdrRate: () => ({ status: 'off' }) }));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({ useProjectBudgetPositions: () => ({ data: {} }) }));
import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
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
    realOverview: false,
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
    dealLoads: 0,
    historyLoads: 0,
    milestoneRenders: 0,
    moneyInScope: true,
    projectStatus: 'Ongoing Project',
    ordersRead: vi.fn(() => new Promise(() => {})),
    isTasksReady: () => tasksReady,
    finishTasks: () => finishTasks?.(),
    clickTaskAction: () => { taskActionClicks += 1; },
    taskActionClicks: () => taskActionClicks,
  };
});
vi.mock('@/src/lib/repositories/workOrderDashboard', () => ({ workOrderDashboardRepository: { project: routeChunkState.ordersRead } }));
vi.mock('@/src/hooks/useProjectMoneyScope', async (actual) => ({
  ...(await actual<typeof import('@/src/hooks/useProjectMoneyScope')>()),
  useProjectMoneyInScope: () => routeChunkState.moneyInScope,
}));
vi.mock('../../work-orders/WorkOrdersBoard', () => ({ WorkOrdersBoard: () => { throw routeChunkState.tasksContent; } }));

vi.mock('@/src/hooks/useProjectOverviewRead', () => ({ useProjectOverviewRead: () => ({ isLoading: false }) }));
vi.mock('../OverviewContent', async (importOriginal) => {
  routeChunkState.loads.overview += 1;
  const actual = await importOriginal<typeof import('../OverviewContent')>();
  const Actual = actual.default;
  // Most tests only need to know the chunk loaded; the milestone-slot test needs the real overview.
  return { default: (props: React.ComponentProps<typeof Actual>) => routeChunkState.realOverview ? <Actual {...props} /> : <div data-testid="overview-content">Overview content</div> };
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
      status: routeChunkState.projectStatus,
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
vi.mock('../ProjectBlocks', () => ({ CostBlock: ({ footer }: { footer?: React.ReactNode }) => <>{footer}</>, DeliveryBlock: () => null, MoneyBlock: ({ footer }: { footer: React.ReactNode }) => <div>Money position{footer}</div> }));
vi.mock('../BillingMilestonesBlock', () => ({ BillingMilestonesBlock: () => { routeChunkState.milestoneRenders++; return <div>Billing milestones ready</div>; } }));
vi.mock('../ProjectActivity', () => ({ MyOpenTasks: () => null, ProjectActivity: () => null, ProjectSideActivity: () => null, ProjectActivityDrawer: () => null }));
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
  default: ({ onEditProject, menuContent }: { onEditProject: () => void; menuContent: React.ReactNode }) => (
    <header data-testid="project-detail-header">
      <button type="button" onClick={onEditProject}>Edit project</button>
      {menuContent}
    </header>
  ),
  hasFinanceView: () => true,
}));
vi.mock('../ProjectDetailRail', () => ({
  default: () => <aside data-testid="project-detail-rail" />,
  ProjectClassificationSummary: () => null,
}));
vi.mock('../../sales/DealBand', () => { routeChunkState.dealLoads++; return { default: () => <div>Pipeline details ready</div> }; });
vi.mock('../StageHistory', () => { routeChunkState.historyLoads++; return { default: () => <div>Sales history ready</div> }; });
vi.mock('../ProjectErpLink', () => ({ ProjectErpLink: () => null }));
vi.mock('../OverviewReadAhead', () => ({ OverviewReadAhead: () => null }));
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
  it('starts the Orders read while its panel code is still loading', async () => {
    const { default: ProjectDetail } = await import('../ProjectDetail');
    expect(routeChunkState.dealLoads).toBe(0);
    expect(routeChunkState.historyLoads).toBe(0);
    render(<ImpersonationProvider realRole="Project Manager"><MemoryRouter initialEntries={['/projects/p1/orders']}><ToastProvider>
      <Routes><Route path="/projects/:projectId/:tab?" element={<ProjectDetail />} /></Routes>
    </ToastProvider></MemoryRouter></ImpersonationProvider>);
    await waitFor(() => expect(routeChunkState.ordersRead).toHaveBeenCalledOnce());
    expect(screen.queryByText('Work orders panel')).not.toBeInTheDocument();
  });
  it('does not speculate on the Orders read while money scope is unavailable', async () => {
    routeChunkState.ordersRead.mockClear();
    routeChunkState.moneyInScope = false;
    try {
      const { default: ProjectDetail } = await import('../ProjectDetail');
      render(<ImpersonationProvider realRole="Project Manager"><MemoryRouter initialEntries={['/projects/p1/orders']}><ToastProvider>
        <Routes><Route path="/projects/:projectId/:tab?" element={<ProjectDetail />} /></Routes>
      </ToastProvider></MemoryRouter></ImpersonationProvider>);
      expect(await screen.findByTestId('project-detail-header')).toBeInTheDocument();
      expect(routeChunkState.ordersRead).not.toHaveBeenCalled();
    } finally { routeChunkState.moneyInScope = true; }
  });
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
    fireEvent.click(screen.getByText('Sales history'));
    expect(await screen.findByText('Sales history ready')).toBeInTheDocument();
    expect(routeChunkState.historyLoads).toBe(1);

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
  it('waits to load the below-screen billing milestones until their slot approaches', async () => {
    routeChunkState.milestoneRenders = 0;
    routeChunkState.realOverview = true;
    const oldObserver = globalThis.IntersectionObserver;
    const callbacks: IntersectionObserverCallback[] = [];
    // A slot registers its observer after its first paint, and on a loaded runner that is later than the money block's title.
    // So once the slots are "near", an observer registered afterwards is told at once, never missed.
    let near = false;
    const nearEntry = [{ isIntersecting: true } as IntersectionObserverEntry];
    globalThis.IntersectionObserver = class {
      private readonly cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) { this.cb = cb; callbacks.push(cb); }
      observe() { if (near) act(() => this.cb(nearEntry, this as unknown as IntersectionObserver)); }
      disconnect() {}
      unobserve() {}
      takeRecords() { return []; }
      root = null; rootMargin = '0px'; thresholds = [];
    } as unknown as typeof IntersectionObserver;
    try {
      const { default: ProjectDetail } = await import('../ProjectDetail');
      render(<ImpersonationProvider realRole="Project Manager"><MemoryRouter initialEntries={['/projects/p1/overview']}><ToastProvider>
        <Routes><Route path="/projects/:projectId/:tab?" element={<ProjectDetail />} /></Routes>
      </ToastProvider></MemoryRouter></ImpersonationProvider>);
      expect(await screen.findByText('Money position')).toBeInTheDocument();
      expect(routeChunkState.milestoneRenders).toBe(0);
      near = true;
      act(() => callbacks.forEach((cb) => cb(nearEntry, {} as IntersectionObserver)));
      // The block's code loads only now. On a loaded CI runner that import passed the 1 s default (PR #3611 run, #3524).
      expect(await screen.findAllByText('Billing milestones ready', undefined, { timeout: 5_000 })).not.toHaveLength(0);
    } finally { globalThis.IntersectionObserver = oldObserver; routeChunkState.realOverview = false; }
  });
  it('loads the pipeline details when a pipeline project is opened', async () => {
    routeChunkState.ordersRead.mockClear();
    routeChunkState.projectStatus = 'Negotiation';
    try {
      const { default: ProjectDetail } = await import('../ProjectDetail');
      render(<ImpersonationProvider realRole="Project Manager"><MemoryRouter initialEntries={['/projects/p1/orders']}><ToastProvider>
        <Routes><Route path="/projects/:projectId/:tab?" element={<ProjectDetail />} /></Routes>
      </ToastProvider></MemoryRouter></ImpersonationProvider>);
      expect(await screen.findByText('Pipeline details ready')).toBeInTheDocument();
      expect(routeChunkState.dealLoads).toBe(1);
      expect(routeChunkState.ordersRead).not.toHaveBeenCalled();
    } finally { routeChunkState.projectStatus = 'Ongoing Project'; }
  });
});
