import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

const activityReads = vi.hoisted(() => ({ history: vi.fn(), project: vi.fn(), overview: vi.fn(), budget: vi.fn() }));
vi.mock('@/src/hooks/useRecordHistory', () => ({ useRecordHistory: activityReads.history }));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({ useProjectBudgetPositions: activityReads.budget }));

/**
 * The stage-entries read the sales-history disclosure serves. AC-PERF-002 (plan 1b) asserts the
 * read fires on the disclosure OPENING — so this suite needs a supabase stub that can serve the
 * rows AND report when the read fired. Everything else on the page is disabled/mocked, so the
 * stub only ever sees the stage read.
 */
const stageStub = vi.hoisted(() => {
  const STAGE_ROWS = [
    {
      id: 'e2', project_id: 'p1', stage: 'Quotation Submitted', entered_on: '2026-10-12',
      position: 2, source: 'transition', recorded_at: '2026-10-12T03:00:00Z', redated_at: null,
      recorder: { full_name: 'Pat Manager' },
    },
    {
      id: 'e1', project_id: 'p1', stage: 'Leads', entered_on: '2026-08-01',
      position: 1, source: 'origination', recorded_at: '2026-08-01T03:00:00Z', redated_at: null,
      recorder: null,
    },
  ];
  let stageReads = 0;
  function builder(table: string) {
    const b: Record<string, unknown> = {
      select: () => b, eq: () => b, neq: () => b, is: () => b, in: () => b,
      order: () => b, range: () => b, limit: () => b, single: () => b, maybeSingle: () => b,
      abortSignal: () => b, throwOnError: () => b,
      then: (
        onFulfilled?: ((value: { data: unknown; error: unknown }) => unknown) | null,
        onRejected?: ((reason: unknown) => unknown) | null,
      ) => {
        if (table === 'project_stage_entries') stageReads++;
        return Promise.resolve({ data: table === 'project_stage_entries' ? STAGE_ROWS : [], error: null }).then(onFulfilled, onRejected);
      },
      catch: (onRejected?: ((reason: unknown) => unknown) | null) =>
        Promise.resolve({ data: [], error: null }).catch(onRejected),
      finally: (onFinally?: (() => void) | null) => Promise.resolve({ data: [], error: null }).finally(onFinally),
    };
    return b;
  }
  const client = {
    from: (table: string) => builder(table),
    rpc: () => builder('__rpc__'),
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
    channel: () => ({ on: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }) }),
    removeChannel: () => {},
  };
  return { client, reads: () => stageReads, reset: () => { stageReads = 0; } };
});

vi.mock('@/src/lib/supabase/client', () => ({ supabase: stageStub.client }));

const project = {
  id: 'p1', name: 'Innovate HQ', status: 'Ongoing Project', currency: 'USD', contract_value: 200_000,
  client_id: null, project_manager_id: null, client: null, pm: { full_name: 'Alice Manager' }, code: 'P-1',
} as never;

vi.mock('@/src/hooks/useProjectOverviewRead', () => ({ useProjectOverviewRead: activityReads.overview }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProject: (id: string, enabled = true) => {
    activityReads.project(id, enabled);
    return { data: enabled && id === 'p1' ? project : null, isPending: !enabled, isError: false, refetch: vi.fn() };
  },
  useProjectMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false }, updateHeader: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false }, remove: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/lib/db/opportunity', () => ({ useOpportunity: () => ({ data: undefined, isPending: false }) }));
vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectTransition: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isError: false, error: null, isPending: false }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProjectCommittedSpend: () => ({ data: undefined, isPending: false, isError: false, commitmentSource: 'unavailable' }),
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useBudget', () => ({
  useBudgetVersions: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useAssignableProfiles: () => ({ data: [], isPending: false }),
}));
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useComments', () => ({
  useComments: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/components/comments/CommentComposer', () => ({ CommentComposer: () => null }));

// The header's details panel carries the sales-history disclosure (#design-1115); the stub renders it open.
vi.mock('../ProjectDetailHeader', () => ({ default: ({ menuContent, holder }: { menuContent?: React.ReactNode; holder?: React.ReactNode }) => <div>Header{holder}{menuContent}</div>, hasFinanceView: () => true }));
vi.mock('../ProjectDetailRail', () => ({ default: () => <aside data-testid="project-detail-rail" /> }));
vi.mock('../ProjectAttention', () => ({ ProjectAttention: () => null }));
vi.mock('../ProjectBlocks', () => ({ CostBlock: () => null, DeliveryBlock: () => null, MoneyBlock: () => null }));
vi.mock('../BillingMilestonesBlock', () => ({ BillingMilestonesBlock: () => null }));
vi.mock('../ProjectDrawdown', () => ({ default: () => null }));
vi.mock('../ProjectSCurve', () => ({ default: () => null }));
vi.mock('@/src/hooks/useProjectPosition', () => ({
  useProjectAttention: () => ({ items: [], isPending: false }),
  useOverdueReceivables: () => null,
}));
vi.mock('../tabs/BudgetTab', () => ({ default: () => <div>Budget surface</div> }));
vi.mock('../tabs/ProcurementTab', () => ({ default: () => <div>Procurement surface</div> }));
vi.mock('../tabs/TasksTab', () => ({ default: () => <div>Tasks surface</div> }));
vi.mock('../tabs/DocumentsTab', () => ({ default: () => <div>Documents surface</div> }));
vi.mock('../tabs/WorkOrdersTab', () => ({ default: () => <div>Work orders</div> }));
vi.mock('../tabs/BillingTab', () => ({ default: () => <div>Billing surface</div> }));
vi.mock('@/src/components/comments/CommentsSection', () => ({ CommentsSection: () => null }));
vi.mock('@/src/components/history/RecordHistory', () => ({
  RecordHistory: (p: { entityType: string; entityId: string; includeChildren?: boolean; kindFilters?: boolean }) => (
    <div data-testid="record-history">{`Change history ${p.entityType}:${p.entityId}:${String(p.includeChildren)}:${String(p.kindFilters)}`}</div>
  ),
}));
vi.mock('@/pages/project-detail/ProjectErpLink', () => ({ ProjectErpLink: () => null }));

import ProjectDetail from '../ProjectDetail';
// The stage history is a lazy part: load it before the tests so opening it is not a cold load (#3524).
await import('../StageHistory');

const renderAt = async (path: string) => {
  window.history.replaceState({}, '', path);
  const view = render(
    <ImpersonationProvider realRole="Project Manager">
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/:tab?" element={<ProjectDetail />} />
            <Route path="/projects/:projectId" element={<ProjectDetail />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>,
  );
  // The /history route lands with the Activity drawer already open, which hides the page behind it
  // from the a11y tree, so wait on the DOM rather than on roles.
  await waitFor(() => expect(document.querySelector('[role="tablist"][aria-label]')).not.toBeNull());
  // #1344: the tablist and the tabpanel land in the same commit, but a demand-loaded tab
  // chunk can still sit behind the panel's Suspense fallback — the retired
  // project-detail-panel-loading id this helper family used to name asserted nothing
  // (#1198). Tab surfaces are stubbed modules here, so the fallback clears in microtasks;
  // the wait just refuses to return before it has.
  const panel = document.querySelector<HTMLElement>('[role="tabpanel"]')!;
  await waitFor(() => expect(within(panel).queryByTestId('project-detail-panel-loading')).not.toBeInTheDocument());
  return view;
};

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  activityReads.history.mockReturnValue({ isPending: false });
  activityReads.overview.mockReturnValue({ isLoading: false });
  activityReads.budget.mockReturnValue({});
});
afterEach(() => window.history.replaceState({}, '', '/'));

const signedIn = {
  session: null,
  currentUser: { id: 'user-1', org_id: 'org-1', role: 'Project Manager', full_name: 'Pat Manager', manager_id: null, email: 'pm@acme.test' },
  role: 'Project Manager',
  loading: false,
  profileError: null,
  profileErrorKind: null,
  signInWithPassword: async () => ({ error: null }),
  signInWithMagicLink: async () => ({ error: null }),
  signInWithMicrosoft: async () => ({ error: null }),
  requestPasswordReset: async () => ({ error: null }),
  updatePassword: async () => ({ error: null }),
  resendEmailConfirmation: async () => ({ error: null }),
  signOut: async () => undefined,
  refreshCurrentUser: async () => ({ error: null }),
} as unknown as AuthContextValue;

describe('Sales-history disclosure defers its read to opening (AC-PERF-002, plan 1b)', () => {
  it('no stage-entries read on mount; opening the disclosure loads and shows the history', async () => {
    stageStub.reset();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <AuthContext.Provider value={signedIn}>
        <ImpersonationProvider realRole="Project Manager">
          <QueryClientProvider client={client}>
            <ToastProvider>
              <MemoryRouter initialEntries={['/projects/p1']}>
                <Routes>
                  <Route path="/projects/:projectId/:tab?" element={<ProjectDetail />} />
                </Routes>
              </MemoryRouter>
            </ToastProvider>
          </QueryClientProvider>
        </ImpersonationProvider>
      </AuthContext.Provider>,
    );
    await waitFor(() => expect(screen.getByRole('tablist', { name: /project sections/i })).toBeInTheDocument());

    // Closed disclosure: the page is mounted and settled, yet NO stage-entries read has fired.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(stageStub.reads()).toBe(0);
    expect(screen.queryByRole('list', { name: /stage history/i })).not.toBeInTheDocument();

    // The user opens the disclosure: the read fires and the history renders.
    await userEvent.click(screen.getByText('Sales history'));
    const history = await screen.findByRole('list', { name: /stage history/i });
    expect(within(history).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(within(history).getAllByRole('listitem')[0]).toHaveTextContent(/Quoted/i);
    expect(stageStub.reads()).toBe(1);
  });
});

describe('ProjectDetail Activity drawer (AC-CHG-018)', () => {
  it('starts Activity history first, reads the project and overview once it has answered, and draws them after first data', async () => {
    activityReads.history.mockReturnValue({ isPending: true });
    const page = (ready: boolean) => (
      <AfterFirstDataContext.Provider value={ready}>
        <ImpersonationProvider realRole="Project Manager"><MemoryRouter initialEntries={['/projects/p1/activity']}>
          <ToastProvider><Routes><Route path="/projects/:projectId/:tab?" element={<ProjectDetail />} /></Routes></ToastProvider>
        </MemoryRouter></ImpersonationProvider>
      </AfterFirstDataContext.Provider>
    );
    const view = render(page(false));
    expect(activityReads.history).toHaveBeenCalledWith(expect.objectContaining({ entityId: 'p1', includeChildren: true, enabled: true }));
    expect(activityReads.project).toHaveBeenLastCalledWith('p1', false);
    expect(activityReads.overview).toHaveBeenLastCalledWith('p1', false);
    expect(activityReads.budget).toHaveBeenLastCalledWith([]);
    expect(document.querySelector('[data-first-content="pending"]')).not.toBeNull();
    expect(within(await screen.findByRole('dialog', { name: 'Activity' })).getByTestId('record-history')).toBeInTheDocument();
    activityReads.history.mockReturnValue({ isPending: false });
    view.rerender(page(false));
    // The page behind is read while the drawer draws and slides in (#3757), and is drawn after it.
    expect(activityReads.project).toHaveBeenLastCalledWith('p1', true);
    expect(activityReads.overview).toHaveBeenLastCalledWith('p1', true);
    expect(document.querySelector('[role="tablist"][aria-label]')).toBeNull();
    // This test stubs the drawer body. Its request alone cannot mark the covered page ready.
    expect(document.querySelector('[data-first-content="ready"]')).toBeNull();
    expect(document.querySelector('[data-first-content="pending"]')).not.toBeNull();
    view.rerender(page(true));
    await screen.findByRole('dialog', { name: 'Activity' });
    expect(activityReads.project).toHaveBeenLastCalledWith('p1', true);
    expect(activityReads.overview).toHaveBeenLastCalledWith('p1', true);
    expect(activityReads.budget).toHaveBeenLastCalledWith(['p1']);
  });
  it('opens Overview with the Activity drawer for the activity address', async () => {
    await renderAt('/projects/p1/activity');
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    expect(tabs.find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent).toMatch(/Overview/);
    expect(screen.getByRole('dialog', { name: 'Activity' })).toBeInTheDocument();
  });
  it('AC-CHG-018: the legacy /history route opens Overview with the Activity drawer open', async () => {
    await renderAt('/projects/p1/history');

    // The open drawer hides the tab strip from the a11y tree, so read the tabs from the DOM.
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    expect(tabs.find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent).toMatch(/Overview/);
    expect(tabs.some((tab) => /^History/.test(tab.textContent ?? ''))).toBe(false);
    expect(screen.getByRole('dialog', { name: 'Activity' })).toBeInTheDocument();
  });

  it('AC-CHG-018: /projects/:id/history shows the project history with child roll-up and kind filters', async () => {
    await renderAt('/projects/p1/history');
    const drawer = screen.getByRole('dialog', { name: 'Activity' });
    expect(within(drawer).getByTestId('record-history')).toHaveTextContent('project:p1:true:true');
  });

  it('AC-CHG-018: the header History entry is keyboard-operable', async () => {
    await renderAt('/projects/p1');
    const activityLine = within(screen.getByTestId('record-holder-line')).getByRole('button', { name: 'History' });
    activityLine.focus();
    await userEvent.keyboard('{Enter}');
    const drawer = await screen.findByRole('dialog', { name: 'Activity' });
    expect(within(drawer).getByTestId('record-history')).toHaveTextContent('project:p1:true:true');
  });

  it('AC-CHG-018: History opens the Activity drawer from every tab and closing it restores focus', async () => {
    const overviewPage = await renderAt('/projects/p1');
    const activityLine = within(screen.getByTestId('record-holder-line')).getByRole('button', { name: 'History' });
    expect(activityLine).toBeInTheDocument();

    await userEvent.click(activityLine);
    expect(screen.getByRole('dialog', { name: 'Activity' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Activity' })).not.toBeInTheDocument());
    expect(activityLine).toHaveFocus();
    overviewPage.unmount();

    const tasksPage = await renderAt('/projects/p1/tasks');
    expect(screen.getByRole('tab', { name: 'Tasks', selected: true })).toBeInTheDocument();
    await userEvent.click(within(screen.getByTestId('record-holder-line')).getByRole('button', { name: 'History' }));
    expect(await screen.findByRole('dialog', { name: 'Activity' })).toBeInTheDocument();
    tasksPage.unmount();
  });
});
