/**
 * #879 — Project tabs keep focus on arrow keys (AC owner).
 *
 * AC: Given focus on a project tab, when the user presses ArrowRight, then focus
 * moves to the next tab and stays in the tab bar (also ArrowLeft, Home, End per the
 * WAI-ARIA tabs pattern). The journey runs through the real ProjectDetail wiring
 * (Tabs → setArea → navigate), with tab contents stubbed — we test focus, not panels.
 *
 * AppShell's focus-on-route-change exemption is ALSO asserted at its owning layer
 * (AppShell.tabFocus.test.tsx); this journey renders the page inside the real AppShell —
 * exactly as App.tsx composes it — so the user-visible contract (focus stays in the tab
 * bar, <main> never steals it) is bound end-to-end at the page layer too (WCAG 2.4.3).
 *
 * Owning layer: Vitest/RTL — pure FE logic, no DB required.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppShell } from '@/src/components/shell';
import type { Role } from '@/src/auth/AuthContext';
import React from 'react';
// The signed-in Project Manager manages the project under test: a Project Manager reads money for their own projects.
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-pm' } }) }));
vi.mock('@/src/hooks/useProjectOverviewRead', () => ({ useProjectOverviewRead: () => ({ isLoading: false }) }));
vi.mock('../BillingMilestonesBlock', () => ({ BillingMilestonesBlock: () => null }));
vi.mock('@/pages/project-detail/ProjectFinancesSection', () => ({ ProjectFinancesSection: () => null }));

// ── Shared project fixture (on-hand, delivery stage) ──────────────────────────

const projData = [
  {
    id: 'p1',
    name: 'Test Project',
    status: 'Ongoing Project',
    budget: 100_000,
    spent: 0,
    archived_at: null,
    created_at: '',
    last_update: '',
    org_id: 'o1',
    contract_value: 200_000,
    currency: 'USD',
    win_probability: 1,
    stage_id: null,
    code: null,
    customer_contract_ref: null,
    client: null,
    client_id: null,
    project_manager_id: 'u-pm',
    pm: null,
  },
];

// ── Module mocks (same harness as ProjectDetail.defaultTab.test.tsx) ─────────

vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => ({ data: projData, isPending: false }),
  // The work-order tab reads its project choices through the lighter picker read (#3350).
  useProjectPickerOptions: () => ({ data: [], isPending: false, isLoading: false }),
  useProject: (id: string) => ({
    isPending: false,
    isError: false,
    refetch: vi.fn(),
    data: projData.find((p) => p.id === id) ?? null,
  }),
  useClientCompanies: () => ({ data: [] }),
  useProjectManagers: () => ({ data: [] }),
  useProjectMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    updateHeader: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setContractValue: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/lib/db/opportunity', () => ({
  useOpportunity: () => ({ data: undefined, isPending: false }),
}));
vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectTransition: () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isError: false,
    error: null,
    isPending: false,
  }),
}));

// Stub tab contents — we test which tab is focused/active, not what's inside them.
vi.mock('../tabs/BudgetTab', () => ({ default: () => <div data-testid="tab-budget">Budget</div> }));
vi.mock('../tabs/ProcurementTab', () => ({ default: () => <div data-testid="tab-procurement">Procurement</div> }));
vi.mock('../tabs/TasksTab', () => ({ default: () => <div data-testid="tab-tasks">Tasks</div> }));
vi.mock('../tabs/DocumentsTab', () => ({ default: () => <div data-testid="tab-documents">Documents</div> }));
vi.mock('../../sales/DealBand', () => ({ default: () => <div>Pipeline</div> }));
vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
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
vi.mock('@/src/hooks/useProcurements', () => ({
  useProjectCommittedSpend: () => ({ data: 0, isPending: false, isError: false, refetch: vi.fn() }),
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectPosition', () => ({
  useProjectAttention: () => ({ items: [], isPending: false }),
  useOverdueReceivables: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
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
vi.mock('../ProjectDetailHeader', () => ({
  default: () => <div data-testid="stubbed-header">Header</div>,
  hasFinanceView: (role: Role | null): boolean => {
    if (!role) return false;
    return (['Admin', 'Executive', 'Finance', 'Project Manager'] as Role[]).includes(role);
  },
}));
vi.mock('@/src/components/comments/CommentsSection', () => ({ CommentsSection: () => null }));
vi.mock('@/pages/project-detail/ProjectErpLink', () => ({ ProjectErpLink: () => null }));

import ProjectDetail from '../ProjectDetail';

const renderAs = async (realRole: Role, path: string) => {
  const view = render(
    <ImpersonationProvider realRole={realRole}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          {/* Real shell, real route-focus effect: an arrow-key tab switch IS a pathname
              change, so a missing exemption would yank focus to <main> right here. */}
          <AppShell rail={null} header={null}>
            <Routes>
              <Route path="/projects/:projectId/:tab" element={<ProjectDetail />} />
              <Route path="/projects/:projectId" element={<ProjectDetail />} />
            </Routes>
          </AppShell>
        </MemoryRouter>
      </ToastProvider>
    </ImpersonationProvider>,
  );
  // #1344: the old wait named project-detail-panel-loading, an id the demand-loading change
  // (#1469) retired — it asserted nothing and returned before the panel's Suspense fallback
  // cleared, racing the skeleton on a loaded machine (#1198 fixed the defaultTab fixture;
  // same binding here). Tab surfaces are stubbed modules, so once the record lands the
  // fallback clears in microtasks — the wait just refuses to assert before it has.
  const panel = screen.getByRole('tabpanel');
  await waitFor(() => expect(within(panel).queryByTestId('project-detail-panel-loading')).not.toBeInTheDocument());
  return view;
};

const tablist = () => screen.getByRole('tablist', { name: /project sections/i });
const main = () => screen.getByRole('main');
// toHaveFocus/toContainElement matchers are typed for HTMLElement — narrow activeElement.
const activeEl = () => document.activeElement as HTMLElement | null;

describe('#879: project tabs keep focus on arrow keys (WCAG 2.4.3)', () => {
  it('AC #879: given focus on a project tab, ArrowRight moves focus to the next tab and it stays in the tab bar', async () => {
    await renderAs('Admin', '/projects/p1');
    const overviewTab = screen.getByRole('tab', { name: 'Overview' });
    overviewTab.focus();
    expect(overviewTab).toHaveFocus();

    fireEvent.keyDown(overviewTab, { key: 'ArrowRight' });

    // Focus moved to the NEXT tab (the work orders, #2805) — not to the main content, not stuck on the old tab.
    const nextTab = screen.getByRole('tab', { name: 'Work order' });
    await waitFor(() => expect(nextTab).toHaveAttribute('aria-selected', 'true'), { timeout: 10000 });
    expect(nextTab).toHaveFocus();
    expect(nextTab).toHaveAttribute('aria-selected', 'true');
    expect(tablist()).toContainElement(activeEl());
    expect(main()).not.toHaveFocus();
    // The URL followed the tab switch (tab lives in the route param).
  });

  it('AC #879: ArrowLeft walks back up the tab bar (Overview ← after one step left from the work orders)', async () => {
    await renderAs('Admin', '/projects/p1/orders');
    const ordersTab = screen.getByRole('tab', { name: 'Work order' });
    ordersTab.focus();

    fireEvent.keyDown(ordersTab, { key: 'ArrowLeft' });

    const overviewTab = screen.getByRole('tab', { name: 'Overview' });
    await waitFor(() => expect(overviewTab).toHaveAttribute('aria-selected', 'true'), { timeout: 10000 });
    expect(overviewTab).toHaveFocus();
    expect(overviewTab).toHaveAttribute('aria-selected', 'true');
    expect(tablist()).toContainElement(activeEl());
    expect(main()).not.toHaveFocus();
  });

  it('AC #879: Home jumps to the first tab and End to the last, focus staying in the tab bar', async () => {
    await renderAs('Admin', '/projects/p1/tasks');
    const tasksTab = screen.getByRole('tab', { name: 'Tasks' });
    tasksTab.focus();

    await userEvent.keyboard('{Home}');
    const overviewTab = screen.getByRole('tab', { name: 'Overview' });
    await waitFor(() => expect(overviewTab).toHaveFocus());
    expect(tablist()).toContainElement(activeEl());
    expect(main()).not.toHaveFocus();

    await userEvent.keyboard('{End}');
    const documentsTab = screen.getByRole('tab', { name: 'Documents' });
    await waitFor(() => expect(documentsTab).toHaveFocus());
    expect(tablist()).toContainElement(activeEl());
    await waitFor(() => expect(documentsTab).toHaveAttribute('aria-selected', 'true'));
    expect(main()).not.toHaveFocus();
  });
});
