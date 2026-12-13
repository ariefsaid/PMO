import { mockDocumentRegisterPage } from '@/pages/project-detail/tabs/__tests__/mockDocumentRegisterPage';
import type { DocumentRegisterPageOptions } from '@/src/lib/db/documents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { Breadcrumb } from '@/src/components/shell/Breadcrumb';
import { breadcrumbForPath } from '@/src/components/shell/routeMatch';
import { useReturnNavigate } from '@/src/hooks/useListReturn';
import { contextualListReturnNavigation } from '@/src/lib/listReturnContext';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const projectRows = [
  {
    id: 'p1', name: 'Innovate HQ', status: 'Ongoing Project', budget: 100_000, spent: 0,
    archived_at: null, created_at: '', last_update: '', org_id: 'o1', contract_value: 200_000,
    win_probability: 1, stage_id: null, code: null, customer_contract_ref: null, client: null,
    client_id: null, project_manager_id: 'u-pm', pm: null, currency: 'USD',
  },
] as unknown as ProjectWithRefs[];

// The signed-in Project Manager manages the project under test: a Project Manager reads money for their own projects.
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-pm' } }) }));
vi.mock('@/src/hooks/useProjectOverviewRead', () => ({ useProjectOverviewRead: () => ({ isLoading: false }) }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProject: (id: string) => ({
    isPending: false,
    isError: false,
    refetch: vi.fn(),
    data: projectRows.find((project) => project.id === id) ?? null,
  }),
  useProjectMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    updateHeader: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setContractValue: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/lib/db/opportunity', () => ({ useOpportunity: () => ({ data: undefined, isPending: false }) }));
vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectTransition: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isError: false, error: null, isPending: false }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProjectCommittedSpend: () => ({ data: 0, isPending: false, isError: false, commitmentSource: 'not-tracked' }),
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({ data: { remaining_to_invoice: 100_000 }, isPending: false, isError: false, refetch: vi.fn() }),
}));
const { invoiceState } = vi.hoisted(() => ({ invoiceState: { data: [] as Array<Record<string, unknown>> } }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => ({ ...invoiceState, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProgressBilling', () => ({ useProjectBilling: () => ({ data: { contractLines: [] }, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useAssignableProfiles: () => ({ data: [], isPending: false }),
  useTaskMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false }, update: { mutateAsync: vi.fn(), isPending: false },
    updateStatus: { mutateAsync: vi.fn(), isPending: false }, remove: { mutateAsync: vi.fn(), isPending: false },
    addDependency: { mutateAsync: vi.fn(), isPending: false }, removeDependency: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useMilestoneMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false }, update: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false }, setTaskMilestone: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/hooks/useDocuments', () => ({
  useDocumentRegisterPage: (_projectId: string, options: DocumentRegisterPageOptions) => mockDocumentRegisterPage(({ data: [], isPending: false, isError: false, refetch: vi.fn() }), options),
  useDocuments: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useDocumentMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false }, update: { mutateAsync: vi.fn(), isPending: false },
    transition: { mutateAsync: vi.fn(), isPending: false }, remove: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

// The real Budget area tells the page when its first content is painted; the side activity waits for that.
vi.mock('../tabs/BudgetTab', async () => {
  const { useBudgetFirstContent } = await import('../BudgetFirstContentContext');
  const { useEffect } = await import('react');
  function BudgetSurface() { const { markReady } = useBudgetFirstContent(); useEffect(markReady, [markReady]); return <div>Budget surface</div>; }
  return { default: BudgetSurface };
});
vi.mock('../tabs/ProcurementTab', () => ({ default: () => <div>Procurement surface</div> }));
vi.mock('../tabs/IssuesTab', () => ({ default: () => <div>Issues surface</div> }));
vi.mock('../tabs/TasksTab', () => ({ default: () => <div>Tasks surface</div> }));
vi.mock('../tabs/DocumentsTab', () => ({ default: () => <div>Documents surface</div> }));
vi.mock('../tabs/WorkOrdersTab', () => ({
  default: ({ focusWorkOrderId }: { focusWorkOrderId?: string | null }) => (
    <div data-testid="tab-work-orders">focus:{focusWorkOrderId ?? 'none'}</div>
  ),
}));
vi.mock('../tabs/BillingTab', () => ({ default: () => <div>Billing surface</div> }));
vi.mock('../ContractCascade', () => ({
  ContractCascade: ({ children }: { children: React.ReactNode }) => <div data-testid="contract-cascade">{children}</div>,
}));
vi.mock('../ProjectDetailHeader', () => ({ default: ({ primaryAction }: { primaryAction?: React.ReactNode }) => <div>Header{primaryAction}</div>, hasFinanceView: () => true }));
vi.mock('../ProjectDetailRail', () => ({ default: () => <aside data-testid="project-detail-rail" /> }));
vi.mock('../../sales/DealBand', () => ({ default: () => <div data-testid="pipeline-lens" /> }));
vi.mock('../ProjectDrawdown', () => ({ default: () => null }));
vi.mock('../ProjectSCurve', () => ({ default: () => null }));
vi.mock('../ProjectAttention', () => ({ ProjectAttention: () => null }));
vi.mock('../ProjectBlocks', () => ({ CostBlock: () => null, DeliveryBlock: () => null, MoneyBlock: () => null }));
vi.mock('../ProjectFinancesSection', () => ({ ProjectFinancesSection: () => null }));
vi.mock('../BillingMilestonesBlock', () => ({ BillingMilestonesBlock: () => null }));
vi.mock('../ProjectActivity', () => ({ ActivityFooter: () => null, MyOpenTasks: () => null, ProjectActivity: () => null, ProjectSideActivity: () => <div>Project activity side panel</div>, ProjectActivityDrawer: () => null }));
vi.mock('@/src/hooks/useProjectPosition', () => ({
  useProjectAttention: () => ({ items: [], isPending: false }),
  useOverdueReceivables: () => ({
    data: invoiceState.data.length > 0 ? { to: '/finance/receivables?project=p1&overdue=true' } : null,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/src/components/comments/CommentsSection', () => ({ CommentsSection: () => null }));
vi.mock('@/src/components/history/RecordHistory', () => ({ RecordHistory: () => null }));
vi.mock('@/pages/project-detail/ProjectErpLink', () => ({ ProjectErpLink: () => null }));

import ProjectDetail from '../ProjectDetail';

function ProjectTopBar() {
  const location = useLocation();
  const navigate = useReturnNavigate();
  const parts = breadcrumbForPath(location.pathname, 'Innovate HQ', navigate, true, contextualListReturnNavigation(location.pathname, location.state));
  return <header><Breadcrumb parts={parts} /></header>;
}

const renderAt = async (path: string, role = 'Project Manager', initialEntries = [path], waitForTabs = true) => {
  // AreaContent reads `window.location.search` for the work-order focus. Keep the browser URL and
  // MemoryRouter entry aligned so the test exercises the browser's real query-string behavior.
  window.history.replaceState({}, '', path);
  const view = render(
    <ImpersonationProvider realRole={role as never}>
      <MemoryRouter initialEntries={initialEntries}>
        <ToastProvider>
          <ProjectTopBar />
          <Routes>
            <Route path="/projects" element={<ListLocation />} />
            <Route path="/projects/:projectId/:tab?" element={<ProjectDetail />} />
            <Route path="/projects/:projectId" element={<ProjectDetail />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>,
  );
  if (waitForTabs) await waitFor(() => expect(screen.getByRole('tablist', { name: /project sections/i })).toBeInTheDocument());
  return view;
};

const ListLocation: React.FC = () => {
  const location = useLocation();
  return <output data-testid="return-list-location">{`${location.pathname}${location.search}`}</output>;
};

const selectedTabName = () => screen.getAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent;

beforeEach(() => window.history.replaceState({}, '', '/'));
afterEach(() => window.history.replaceState({}, '', '/'));

describe('ProjectDetail — section deep links (AC-W2-IA-004)', () => {
  it('places the stage band directly after the header and before the section tabs', async () => {
    const previous = projectRows[0].status;
    projectRows[0].status = 'Negotiation' as ProjectWithRefs['status'];
    try {
      await renderAt('/projects/p1');
      const tabs = screen.getByTestId('project-section-tabs');
      const band = await screen.findByTestId('pipeline-lens');
      expect(tabs.compareDocumentPosition(band) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    } finally {
      projectRows[0].status = previous;
    }
  });
  it('shows project activity beside the selected tab after the initial content', async () => {
    await renderAt('/projects/p1/budget');
    await waitFor(() => expect(screen.getByTestId('record-shell-side')).toHaveTextContent('Project activity side panel'));
    expect(screen.getByText('Budget surface')).toBeInTheDocument();
  });
  it('shows the project path in the top bar and mounts sections without an in-page trail', async () => {
    await renderAt('/projects/p1');
    const breadcrumb = screen.getByRole('navigation', { name: /breadcrumb/i });
    expect(within(breadcrumb).getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/projects');
    expect(within(breadcrumb).getByText('Innovate HQ')).toHaveAttribute('aria-current', 'page');
    const shell = screen.getByTestId('record-shell');
    expect(within(shell).queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
    expect(shell).toContainElement(screen.getByRole('tablist', { name: /project sections/i }));
    expect(screen.getByTestId('project-detail-tabpanel-overview')).toHaveAttribute('aria-labelledby', 'project-detail-tab-overview');
  });

  it('uses the top-bar parent in place of a wide-screen Back to Projects button', async () => {
    await renderAt('/projects/p1');
    expect(screen.queryByRole('button', { name: /Back to Projects/i })).not.toBeInTheDocument();
    const back = screen.getByRole('button', { name: /Back to Projects/i, hidden: true });
    expect(back).not.toBeVisible();
    fireEvent.click(within(screen.getByRole('navigation', { name: /breadcrumb/i })).getByRole('link', { name: 'Projects' }));
    await waitFor(() => expect(screen.getByTestId('return-list-location')).toHaveTextContent('/projects'));
  });

  it('keeps the phone back control on the project not-found state', async () => {
    await renderAt('/projects/missing', 'Project Manager', ['/projects?status=ongoing&q=Innovate', '/projects/missing'], false);
    const back = screen.getByRole('button', { name: /Back to Projects/i, hidden: true });
    expect(back.parentElement).toHaveClass('hidden', 'max-[1100px]:flex');
    fireEvent.click(back);
    await waitFor(() => expect(screen.getByTestId('return-list-location')).toHaveTextContent('/projects?status=ongoing&q=Innovate'));
  });

  it.each([
    ['/projects/p1', 'Overview'],
    ['/projects/p1/overview', 'Overview'],
    ['/projects/p1/budget', 'Budget'],
    ['/projects/p1/procurement', 'Procurement'],
    ['/projects/p1/tasks', 'Tasks'],
    ['/projects/p1/issues', 'Issues'],
    ['/projects/p1/contract', 'Contract'],
    ['/projects/p1/documents', 'Documents'],
  ])('AC-W2-IA-004: %s selects the %s section', async (path, label) => {
    await renderAt(path);
    expect(selectedTabName()).toBe(label);
    expect(screen.getByRole('tab', { name: label, selected: true })).toBeInTheDocument();
  });

  it.each(['/projects/p1/work-orders', '/projects/p1/billing'])(
    'AC-UNB-005: legacy route %s selects Contract',
    async (path) => {
      await renderAt(path);
      expect(screen.getByRole('tab', { name: 'Contract', selected: true })).toBeInTheDocument();
    },
  );

  it('AC-UNB-005: the legacy work-orders route still passes ?wo= through to the focused order', async () => {
    await renderAt('/projects/p1/work-orders?wo=wo-2');
    expect(screen.getByRole('tab', { name: 'Contract', selected: true })).toBeInTheDocument();
    expect(screen.getByTestId('tab-work-orders')).toHaveTextContent('focus:wo-2');
  });

  it('AC-UNB-005: without ?wo= the work-orders area focuses nothing', async () => {
    await renderAt('/projects/p1/work-orders');
    expect(screen.getByRole('tab', { name: 'Contract', selected: true })).toBeInTheDocument();
    expect(screen.getByTestId('tab-work-orders')).toHaveTextContent('focus:none');
  });

  it('AC-W2-IA-004: an unknown tab falls back to Overview without a crash', async () => {
    await renderAt('/projects/p1/unknown-tab');
    expect(screen.getByRole('tab', { name: 'Overview', selected: true })).toBeInTheDocument();
  });

  it('keeps project sections reachable from the scrollable phone strip', async () => {
    await renderAt('/projects/p1');

    const strip = within(screen.getByTestId('mobile-project-area-select')).getByRole('tablist', { name: 'Project sections' });
    expect(strip).toHaveClass('overflow-x-auto', 'flex-nowrap');
    expect(within(strip).getByRole('tab', { name: 'Materials' })).toBeInTheDocument();
    fireEvent.click(within(strip).getByRole('tab', { name: 'Budget' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Budget', selected: true })).toBeInTheDocument());
  });

  it('scrolls the selected project tab into view on mount and after a tab change', async () => {
    // Model horizontal scrolling because jsdom has no layout. Both selected tabs
    // start beyond the visible strip, at different positions.
    let stripScroll = 0;
    const clientWidthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
    const scrollWidthSpy = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(1200);
    const scrollLeftSpy = vi.spyOn(HTMLElement.prototype, 'scrollLeft', 'get').mockImplementation(() => stripScroll);
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const isTab = this.getAttribute('role') === 'tab';
      if (this.getAttribute('role') === 'tablist') this.style.scrollPaddingInlineStart = '28px';
      const start = this.textContent?.includes('Documents') ? 800 : 400;
      return { left: isTab ? start - stripScroll : 0, right: isTab ? start + 80 - stripScroll : 300, top: 0, bottom: 32, width: isTab ? 80 : 300, height: 32, x: 0, y: 0, toJSON() {} } as DOMRect;
    });
    const scrollBySpy = vi.fn((options: ScrollToOptions) => { stripScroll += options.left ?? 0; });
    const pageScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    Object.defineProperty(HTMLElement.prototype, 'scrollBy', { configurable: true, value: scrollBySpy });
    const expectSelectionVisible = () => {
      const selected = screen.getByRole('tab', { selected: true });
      const strip = selected.closest('[role="tablist"]')!.getBoundingClientRect();
      const tab = selected.getBoundingClientRect();
      expect(tab.left).toBeGreaterThanOrEqual(strip.left);
      // The strip's rightmost 28px are covered by its fade affordance.
      expect(tab.right).toBeLessThanOrEqual(strip.right - 28);
    };
    try {
      await renderAt('/projects/p1/tasks');
      await waitFor(expectSelectionVisible);

      fireEvent.click(screen.getByRole('tab', { name: 'Documents' }));
      await waitFor(() => expect(screen.getByRole('tab', { name: 'Documents' })).toHaveAttribute('aria-selected', 'true'));
      await waitFor(expectSelectionVisible);
      // Only the strip scrolls horizontally; the page never scrolls.
      expect(scrollBySpy).toHaveBeenCalled();
      expect(scrollBySpy.mock.calls.every(([arg]) => !('top' in arg))).toBe(true);
      expect(pageScroll).not.toHaveBeenCalled();
    } finally {
      rectSpy.mockRestore();
      pageScroll.mockRestore();
      clientWidthSpy.mockRestore();
      scrollWidthSpy.mockRestore();
      scrollLeftSpy.mockRestore();
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollBy;
    }
  });

  it.each(['/projects/p1/budget', '/projects/p1/contract', '/projects/p1/billing'])(
    'AC-PB-008: an Engineer deep-link to %s falls back to Overview',
    async (path) => {
      await renderAt(path, 'Engineer');
      expect(screen.getByRole('tab', { name: 'Overview', selected: true })).toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: 'Budget' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Contract' })).not.toBeInTheDocument();
    },
  );
});

describe('ProjectDetail — primary action scope', () => {
  it.each(['/projects/p1/budget', '/projects/p1/procurement', '/projects/p1/tasks', '/projects/p1/documents'])(
    'does not pin the invoice action to %s', async (path) => {
      await renderAt(path, 'Finance');
      expect(screen.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Chase payment' })).not.toBeInTheDocument();
    },
  );

  it('keeps Chase payment available on Overview without repeating the primary action on Contract', async () => {
    invoiceState.data = [{
      id: 'inv-1', status: 'Submitted', invoice_date: '2026-10-01', erp_due_date: '2026-10-20',
      erp_payment_terms_days: 30, erp_outstanding_amount: '500',
    }];
    const overview = await renderAt('/projects/p1', 'Finance');
    const overviewActions = screen.getAllByRole('button', { name: 'Chase payment' });
    expect(overviewActions).toHaveLength(2);
    expect(overviewActions.some((button) => button.closest('[data-mobile-action-bar]'))).toBe(true);
    expect(overviewActions.some((button) => button.closest('span.hidden.md\\:inline-flex'))).toBe(true);
    overview.unmount();

    await renderAt('/projects/p1/contract', 'Finance');
    expect(screen.queryByRole('button', { name: 'Chase payment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
  });
});
