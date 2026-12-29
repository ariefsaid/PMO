/**
 * #2972: a first open of a project downloads only the code its first tab shows. The other sections arrive
 * when somebody reaches for them.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';
import { AREAS } from '@/src/lib/projectDetailAreas';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const state = vi.hoisted(() => ({ preloadTab: vi.fn(), desktop: true, activityLoads: 0, checkLibraryLoads: 0, chartRenders: 0 }));

vi.mock('../lazyProjectChunks', () => {
  const Empty = () => null;
  return {
    BudgetTab: Empty, BillingTab: Empty, ContractCascade: Empty, DocumentsTab: Empty, MaterialsTab: Empty, OrdersTab: Empty, IssuesTab: Empty,
    ProcurementTab: Empty, OverviewContent: Empty, TasksTab: Empty, WorkOrdersTab: Empty, ProjectActivityDrawer: Empty,
    ProjectSCurve: () => { state.chartRenders += 1; return <p>Progress curve</p>; },
    preloadProjectTab: state.preloadTab,
  };
});

vi.mock('../ProjectActivity', () => { state.activityLoads += 1; return { ProjectActivity: () => null, ProjectSideActivity: () => null, MyOpenTasks: () => null }; });
vi.mock('zod', async (actual) => { state.checkLibraryLoads += 1; return actual(); });
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => state.desktop }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useProjectPosition', () => ({ useOverdueReceivables: () => ({ isPending: true }), useProjectAttention: () => ({ items: [], isPending: false, pendingSources: [], error: null, myVisibleTaskKeys: new Set() }) }));
vi.mock('@/src/hooks/useProjectFinances', () => ({ useProjectFinances: () => ({ isPending: false, isLoading: false, isError: false }) }));
vi.mock('../ProjectAttention', () => ({ ProjectAttention: () => null }));
vi.mock('../ProjectBlocks', () => ({ CostBlock: () => null, MoneyBlock: () => null, DeliveryBlock: ({ children }: { children?: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../BillingMilestonesBlock', () => ({ BillingMilestonesBlock: () => null }));
vi.mock('../ProjectPerformance', () => ({ ProjectPerformance: () => null }));
vi.mock('../ProjectFinancesSection', () => ({ ProjectFinancesSection: () => null }));

const project = { id: 'p1', name: 'Alpha', status: 'Ongoing Project', currency: 'USD', contract_value: 1 } as ProjectWithRefs;
const idle = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 120); }));

async function openOverview() {
  const { default: ProjectSections } = await import('../ProjectSections');
  render(
    <MemoryRouter>
      <ProjectSections project={project} area="overview" setArea={vi.fn()} isPipeline={false} header={<h1>Alpha</h1>} />
    </MemoryRouter>,
  );
  await idle();
}

beforeEach(() => { state.preloadTab.mockClear(); state.desktop = true; state.chartRenders = 0; });

// First in the file: the other tests load the activity feed as the page does, once it has painted.
it('#2972 the Overview code does not bring the activity feed or the checking library', async () => {
  await import('../OverviewContent');
  await import('@/src/lib/db/projectOverview');
  expect(state.activityLoads).toBe(0);
  expect(state.checkLibraryLoads).toBe(0);
});

it('#2972 the open Overview does not download the other sections', async () => {
  await openOverview();
  expect(state.preloadTab).not.toHaveBeenCalled();
});

it('#2972 a section downloads when the pointer reaches its tab, and only that section', async () => {
  await openOverview();
  fireEvent.pointerOver(screen.getByRole('tab', { name: 'Budget' }));
  await waitFor(() => expect(state.preloadTab.mock.calls).toEqual([['budget']]));
});

it('#2972 on a phone the sections download when somebody reaches for the section list', async () => {
  state.desktop = false;
  await openOverview();
  expect(state.preloadTab).not.toHaveBeenCalled();
  fireEvent.pointerDown(screen.getByRole('button', { name: /Overview/ }));
  await waitFor(() => expect(state.preloadTab.mock.calls.map(([area]) => area)).toEqual(expect.arrayContaining(AREAS.filter((area) => !['overview', 'activity'].includes(area)))));
});

it('#2972 the progress curve waits for the first content', async () => {
  const { default: OverviewContent } = await import('../OverviewContent');
  const overview = (ready: boolean) => (
    <MemoryRouter>
      <AfterFirstDataContext.Provider value={ready}>
        <OverviewContent project={project} isPipeline={false} lens="money" onOpen={vi.fn()} />
      </AfterFirstDataContext.Provider>
    </MemoryRouter>
  );
  const { rerender } = render(overview(false));
  await idle();
  expect(state.chartRenders).toBe(0);
  rerender(overview(true));
  expect(await screen.findByText('Progress curve')).toBeInTheDocument();
});
