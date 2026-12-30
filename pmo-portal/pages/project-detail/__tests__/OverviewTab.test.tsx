import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { makeTestQueryClient } from '@/test/testQueryClient';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import React from 'react';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import ProjectSections from '../ProjectSections';
import { ProjectMoneyScopeContext } from '@/src/hooks/useProjectMoneyScope';

/**
 * The former OverviewTab was removed when the approved project composition moved to
 * ProjectSections. Keep this guard path bound to the active Overview area and its role lenses.
 * Money arithmetic, honest unknowns and a11y details remain owned by the focused live suites.
 */
const h = vi.hoisted(() => ({ role: 'Finance' as string, attentionArgs: [] as unknown[][] }));

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role, canImpersonate: false, viewAs: vi.fn() }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-pm' } }) }));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (_action: string, entity: string) => entity === 'salesInvoice'
    ? ['Admin', 'Executive', 'Finance', 'Project Manager'].includes(h.role)
    : entity === 'workOrder'
      ? ['Admin', 'Executive', 'Finance', 'Project Manager'].includes(h.role)
      : true,
}));
vi.mock('@/src/hooks/useProjectFinances', () => ({ useProjectFinances: () => ({ isLoading: false, isError: false }) }));
vi.mock('../ProjectAttention', () => ({ ProjectAttention: () => <section aria-label="Project attention" /> }));
vi.mock('../ProjectBlocks', () => ({
  CostBlock: ({ footer }: { footer?: React.ReactNode }) => <section aria-label="Project costs">Cost content{footer}</section>,
  DeliveryBlock: () => <section aria-label="Project delivery">Delivery content</section>,
  MoneyBlock: () => <section aria-label="Project finances">Money content</section>,
}));
vi.mock('../BillingMilestonesBlock', () => ({ BillingMilestonesBlock: () => <section aria-label="Billing milestones" /> }));
vi.mock('../MyOpenTasks', () => ({ MyOpenTasks: () => <section aria-label="My open tasks" /> }));
vi.mock('../ProjectActivity', () => ({
  ProjectActivityDrawer: () => null,
  ProjectActivity: () => <section aria-label="Project activity" />,
  ProjectSideActivity: () => <section aria-label="Project activity" />,
}));
vi.mock('@/src/hooks/useProjectPosition', () => ({
  useOverdueReceivables: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
  useProjectAttention: (...args: unknown[]) => { h.attentionArgs.push(args); return { items: [], isPending: false, error: null, myVisibleTaskKeys: new Set() }; },
}));
vi.mock('../ProjectSCurve', () => ({ default: () => null }));

const project = {
  id: 'p1', name: 'Alpha', code: 'A-1', status: 'Ongoing Project', currency: 'IDR',
  contract_value: 10_000, project_manager_id: 'u-pm', client_id: null,
} as unknown as ProjectWithRefs;

const renderOverview = async (role = 'Finance', moneyInScope = true) => {
  h.role = role;
  const view = render(
    <MemoryRouter>
      <ProjectMoneyScopeContext.Provider value={moneyInScope}>
        <ProjectSections project={project} area="overview" setArea={vi.fn()} isPipeline={false} header={<h1>Alpha</h1>} />
      </ProjectMoneyScopeContext.Provider>
    </MemoryRouter>,
  );
  // The overview body is a lazy chunk: wait for it before asserting.
  await screen.findByRole('region', { name: 'Project delivery' }, { timeout: 8000 });
  return view;
};

beforeEach(() => { h.role = 'Finance'; h.attentionArgs.length = 0; });

describe('active project Overview role composition', () => {
  it('W11 a deal in the money view reads no attention sources; an active project still does', async () => {
    const view = render(
      <QueryClientProvider client={makeTestQueryClient()}>
        <MemoryRouter>
          <ProjectMoneyScopeContext.Provider value>
            <ProjectSections project={project} area="overview" setArea={vi.fn()} isPipeline header={<h1>Alpha</h1>} />
          </ProjectMoneyScopeContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(h.attentionArgs.length).toBeGreaterThan(0), { timeout: 8000 });
    expect(h.attentionArgs.every((args) => (args[2] as { moneyReads?: boolean }).moneyReads === false)).toBe(true);
    view.unmount();
    h.attentionArgs.length = 0;
    await renderOverview();
    expect(h.attentionArgs.every((args) => (args[2] as { moneyReads?: boolean }).moneyReads === true)).toBe(true);
  });

  it('AC-PFIN-019: Finance sees the money cockpit alongside project costs and delivery', async () => {
    await renderOverview();

    const panel = screen.getByRole('tabpanel', { name: 'Overview' });
    const attention = within(panel).getByRole('region', { name: 'Project attention' });
    expect(within(panel).getByRole('region', { name: 'Project finances' })).toHaveTextContent('Money content');
    expect(within(panel).getByRole('region', { name: 'Project costs' })).toBeInTheDocument();
    expect(within(panel).getByRole('region', { name: 'Project delivery' })).toBeInTheDocument();
    const money = within(panel).getByRole('region', { name: 'Project finances' });
    const costs = within(panel).getByRole('region', { name: 'Project costs' });
    const delivery = within(panel).getByRole('region', { name: 'Project delivery' });
    expect(attention.compareDocumentPosition(money) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Owner-approved order (2026-12-23): progress comes before the budget by category.
    expect(money.compareDocumentPosition(delivery) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(delivery.compareDocumentPosition(costs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Project activity' })).toBeInTheDocument();
  });

  it('AC-PFIN-019: an Engineer gets the delivery lens without finance figures', async () => {
    await renderOverview('Engineer');

    const panel = screen.getByRole('tabpanel', { name: 'Overview' });
    expect(within(panel).getByRole('region', { name: 'My open tasks' })).toBeInTheDocument();
    expect(within(panel).getByRole('region', { name: 'Project delivery' })).toBeInTheDocument();
    expect(within(panel).queryByRole('region', { name: 'Project finances' })).not.toBeInTheDocument();
  });

  it('AC-PS1-001: a Project Manager sees the finances of their own project, not of another PM\'s', async () => {
    const { unmount } = await renderOverview('Project Manager');
    expect(within(screen.getByRole('tabpanel', { name: 'Overview' })).getByRole('region', { name: 'Project finances' })).toBeInTheDocument();
    unmount();
    await renderOverview('Project Manager', false);
    expect(within(screen.getByRole('tabpanel', { name: 'Overview' })).queryByRole('region', { name: 'Project finances' })).not.toBeInTheDocument();
  });

  it('AC-009: a Project Manager on another project gets no money tab or figure; the delivery areas stay', async () => {
    await renderOverview('Project Manager', false);
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).not.toContain('Budget');
    expect(tabs).not.toContain('Contract');
    expect(tabs).not.toContain('Procurement');
    expect(tabs).toEqual(expect.arrayContaining(['Overview', 'Tasks', 'Materials', 'Documents']));
    const panel = screen.getByRole('tabpanel', { name: 'Overview' });
    expect(within(panel).queryByRole('region', { name: 'Project finances' })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('region', { name: 'Project costs' })).not.toBeInTheDocument();
    expect(within(panel).getByRole('region', { name: 'Project delivery' })).toBeInTheDocument();
  });

  it('AC-009: on their own project the same Project Manager gets the money tabs', async () => {
    await renderOverview('Project Manager');
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(expect.arrayContaining(['Budget', 'Contract', 'Procurement']));
  });

  it('AC-WOMS-001 the Billing milestones block follows the Phase timeline on an active project', async () => {
    await renderOverview();

    const panel = screen.getByRole('tabpanel', { name: 'Overview' });
    const delivery = within(panel).getByRole('region', { name: 'Project delivery' });
    const milestones = within(panel).getByRole('region', { name: 'Billing milestones' });
    expect(delivery.compareDocumentPosition(milestones) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
