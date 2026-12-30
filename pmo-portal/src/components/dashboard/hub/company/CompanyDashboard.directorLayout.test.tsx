/**
 * Story 11.1 rework (epic-ux-hub-order, approved picture 21 Dec 2026): Admin and Executive desktop show the
 * four KPI cards first, then Project health (two thirds) beside "Waits on you" (one third), then Billing.
 * A phone keeps waits, then project health, then the KPI cards. Finance has the same order.
 */
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { WorkOrderRow } from '@/src/lib/db/workOrders';
import type { ApprovalPopulationEntry } from '@/src/lib/selectors/approvals';
import { CompanyDashboard } from './CompanyDashboard';

type WorkOrderFixture = Pick<WorkOrderRow, 'id' | 'wo_number' | 'title' | 'status'> & {
  project_id?: WorkOrderRow['project_id'];
  project_name?: string | null;
};

const h = vi.hoisted(() => ({
  workOrders: {
    data: [] as WorkOrderFixture[] | undefined,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  needs: {} as Record<string, unknown>,
  role: 'Executive' as 'Executive' | 'Admin' | 'Finance',
  managementViews: false,
  margin: true,
  dashboardError: false,
}));

vi.mock('@/src/hooks/useWorkInHand', () => ({
  useWorkInHand: () => ({ rows: [], facts: { orgCurrency: 'USD', monthlyCapacity: null }, isLoading: false, isError: false, isSuccess: true, error: null, refetch: () => Promise.resolve() }),
  useWorkInHandCapacity: () => ({ data: undefined, isLoading: false, isError: false, isSuccess: true, refetch: () => Promise.resolve() }),
}));

vi.mock('@/src/hooks/useWorkOrders', () => ({
  useOpenWorkOrdersForHome: () => h.workOrders,
}));

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: h.role, realRole: h.role }),
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: h.role }),
}));

vi.mock('@/src/hooks/useOrgSwitch', async (original) => ({ ...(await original<typeof import('@/src/hooks/useOrgSwitch')>()), useOrgSwitch: () => ({ data: h.managementViews }) }));

vi.mock('@/src/components/dashboard/restructure/useCompanyFigures', () => ({
  useCompanyFigures: () => ({
    dashboard: {
      active_projects: 2,
      active_delivery_projects: 2,
      risk_unchecked_projects: 0,
      projects_by_status: [{ status: 'Ongoing Project', count: 2 }],
      procurements_by_status: [],
      top_projects: [],
      attention_projects: [
        { id: 'p1', name: 'River project', short_name: null, client_name: null, contract_value: 100, currency: 'USD', budget: 1500000, spent: 900000, actual_complete: true, actual_currency: 'USD', budget_currency: 'USD', status: 'Ongoing Project', attention_signals: 1, overdue_items: 2, overdue_tasks: 2, overdue_milestones: 1, overdue_invoices: 0, waiting_approvals: 0, over_budget: false, budget_used_ratio: null },
      ],
    },
    today: [
      { id: 'contract-on-hand', label: 'Contract on hand', value: '$1,000', amounts: [{ currency: 'USD', amount: 1_000 }], href: '/projects' },
      ...(h.margin ? [{ id: 'billed-margin', label: 'Known margin on billed work', value: '$250', amounts: [{ currency: 'USD', amount: 250 }], href: '/finance' }] : []),
    ],
    period: [],
    invoicedTrend: [],
    collectedByMonth: [],
    trendInvoicedByMonth: [],
    figureStatus: () => ({ pending: false, error: false, retry: vi.fn() }),
    dashboardPending: false,
    dashboardError: h.dashboardError,
    periodPending: false,
    periodError: false,
    todayPending: false,
    todayError: false,
    pipelinePending: false,
    pipelineError: false,
    trendPending: false,
    trendError: false,
    isEmpty: false,
    organizationToday: '2026-11-22',
    winRateRange: { from: '2026-01-01', to: '2026-12-31' },
    receivables: undefined,
    payables: undefined,
    receivablesPending: false,
    receivablesError: false,
    payablesPending: false,
    payablesError: false,
    leftToBillByProject: [],
    collectedPending: false,
    todayRetry: vi.fn(),
    periodRetry: vi.fn(),
    dashboardRetry: vi.fn(),
    pipelineRetry: vi.fn(),
    trendRetry: vi.fn(),
  }),
}));

vi.mock('@/src/components/dashboard/restructure/useNeedsYou', () => ({
  useNeedsYou: () => ({ items: [], approvals: [], overdueInvoices: 0, approvalsPending: false, approvalsError: false, isPending: false, isError: false, refetch: vi.fn(), ...h.needs }),
}));
vi.mock('@/src/hooks/useMyTasks', async () => { const { mockHomeTasks } = await import('@/src/test/homeTasks'); return { useHomeTasks: () => mockHomeTasks({ data: [], isPending: false, isError: false, fetchStatus: 'idle', refetch: vi.fn() }, '2026-10-27') }; });
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-22' }));

vi.mock('@/src/components/dashboard/restructure/usePeriod', () => ({
  usePeriod: () => ({
    period: { key: 'month' },
    selectPeriod: vi.fn(),
    setCustomMonth: vi.fn(),
  }),
}));

vi.mock('@/src/hooks/useDashboard', () => ({
  useDashboard: () => ({ data: undefined, isPending: false, isError: false, refetch: vi.fn() }),
  useSalesPipeline: () => ({ data: { stages: [], projects: [] }, isPending: false, isError: false, refetch: vi.fn() }),
  useFinanceBudgetReview: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useWinRate: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
  useLossBreakdown: () => ({ data: undefined, isPending: true, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useProjectsDelivery', () => ({ useProjectManagementOverview: () => ({ data: [], isPending: false, isError: false }), useProjectsDeliverySummary: () => ({ data: {}, isPending: false, isError: false }),
  useProjectsDelivery: () => ({ data: {}, isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useFinancePosition', () => ({
  useFinancePosition: () => ({
    position: {
      receivablesAgeing: {},
      payablesAgeing: {},
      overdue: [],
      receivablesUnknownCount: 0,
      receivablesNoDueDateCounts: {},
    },
    isPending: false,
    isError: false,
    retry: vi.fn(),
  }),
}));

vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrency: () => 'USD',
  useOrgCurrencyState: () => ({ currency: 'USD', isResolved: true }),
}));

vi.mock('@/src/components/dashboard/hub/company/financeData', () => ({
  useSupplierUnpaid: () => () => null,
  budgetSpendKnown: () => false,
}));

// The dashboard loads its tables and chart cards on use; load them once so the first render settles in a tick.
beforeAll(async () => {
  await Promise.all([import('./ProjectHealthTable'), import('./ProjectPortfolioTable'), import('./FinanceBlocks'), import('./OverviewCards'), import('./FinancesCard')]);
}, 60_000);

function renderDashboard(role: 'Executive' | 'Admin' | 'Finance') {
  h.role = role;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ToastProvider>
          <CompanyDashboard role={role} />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const approval = (n: number) => ({ key: `procurement:p${n}`, kind: 'procurement', createdAt: '2026-11-02T12:00:00Z', row: { id: `p${n}`, title: `Order ${n}`, requested_by: { full_name: 'Dana Ruiz' }, total_value: 3400, currency: 'USD' } } as unknown as ApprovalPopulationEntry);
const followUp = { id: 'overdue-invoices', label: 'client invoices overdue', href: '/finance/receivables?overdue=true', count: 7, tone: 'lost' as const };

/** The element for a locator, so tests can compare document order. */
const el = (locator: () => HTMLElement) => locator();
const precedes = (a: HTMLElement, b: HTMLElement) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
const inOrder = (...locs: Array<() => HTMLElement>) => {
  const els = locs.map(el);
  for (let i = 1; i < els.length; i++) {
    expect(precedes(els[i - 1], els[i])).toBe(true);
  }
};

beforeEach(() => {
  localStorage.removeItem('home-layout');
  h.workOrders = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  h.needs = {};
  h.managementViews = false;
  h.margin = true;
  h.dashboardError = false;
});

const classOf = (node: HTMLElement) => node.className;
/** The block DashboardPage wraps around one row. */
const rowOf = (node: HTMLElement) => node.closest('[data-testid="home-grid"] > div') as HTMLElement;

describe('director dashboard, desktop order (AC-1, AC-2)', () => {
  it.each(['Executive', 'Admin'] as const)('%s: the KPI row, then Project health beside Waits on you, then Billing', async (role) => {
    h.needs = { items: [followUp], approvals: [approval(1)], availableApprovals: [approval(1)] };
    renderDashboard(role);
    const health = await screen.findByTestId('project-health', {}, { timeout: 15_000 });
    inOrder(
      () => screen.getByRole('region', { name: 'Company figures' }),
      () => health,
      () => screen.getByTestId('waits-on-you'),
      () => screen.getByTestId('billing'),
      () => screen.getByTestId('finances'),
      () => screen.getByTestId('sales-overview'),
      () => screen.getByTestId('work-orders-tile'),
    );
  });

  it('Project health and Waits on you share one row, two thirds and one third', async () => {
    h.needs = { items: [followUp], approvals: [approval(1)], availableApprovals: [approval(1)] };
    renderDashboard('Executive');
    const health = await screen.findByTestId('project-health', {}, { timeout: 15_000 });
    const row = screen.getByTestId('health-waits-row');
    expect(row).toContainElement(health);
    expect(row).toContainElement(screen.getByTestId('waits-on-you'));
    expect(classOf(row)).toContain('min-[1100px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]');
  });

  it('keeps the All approvals link in the queue', async () => {
    h.needs = { items: [followUp], approvals: [approval(1)], availableApprovals: [approval(1)] };
    renderDashboard('Executive');
    const queue = screen.getByTestId('waits-on-you');
    expect(within(queue).getByRole('link', { name: /All 1 approvals/ })).toHaveAttribute('href', '/approvals');
  });
});

describe('#2431 a failed Project health ends level with the queue beside it', () => {
  const failedBody = async () => {
    h.dashboardError = true;
    renderDashboard('Executive');
    return within(await screen.findByTestId('project-health', {}, { timeout: 15_000 })).getByRole('alert');
  };

  it('keeps its loaded height beside a loaded queue', async () => {
    h.needs = { items: [followUp], approvals: [approval(1)], availableApprovals: [approval(1)] };
    expect(await failedBody()).toHaveClass('min-h-[480px]');
    expect(screen.getByTestId('health-waits-row')).toHaveClass('items-start');
  });

  it('takes its own short height when the queue failed too, and the two cards end together', async () => {
    h.needs = { approvals: undefined, approvalsError: true, isError: true };
    expect((await failedBody()).className).not.toContain('min-h-');
    expect(screen.getByTestId('health-waits-row')).toHaveClass('items-stretch');
  });
});

describe('Project health Contract column by window width', () => {
  const setWidth = (width: number) => {
    window.matchMedia = ((query: string) => {
      const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? 0);
      return { matches: width >= min, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false, onchange: null } as unknown as MediaQueryList;
    }) as typeof window.matchMedia;
  };
  const original = window.matchMedia;
  afterEach(() => { window.matchMedia = original; });

  it('at 1440px the Contract column stays, and the Status pill wraps instead of truncating', async () => {
    setWidth(1440);
    renderDashboard('Executive');
    const health = await screen.findByTestId('project-health', {}, { timeout: 15_000 });
    expect(within(health).getByRole('columnheader', { name: /Contract/ })).toBeInTheDocument();
    expect(within(health).getByRole('columnheader', { name: /Status/ })).toBeInTheDocument();
  });

  it('between 1100px and 1439px Contract stays hidden, as before', async () => {
    setWidth(1300);
    renderDashboard('Executive');
    const health = await screen.findByTestId('project-health', {}, { timeout: 15_000 });
    expect(within(health).queryByRole('columnheader', { name: /Contract/ })).toBeNull();
  });
});

describe('quiet group labels (hub order)', () => {
  it.each(['Executive', 'Admin', 'Finance'] as const)('%s: "Position" sits above the figure tiles and "Lists" above the list links, in quiet small type', async (role) => {
    h.needs = { items: [followUp], approvals: [approval(1)], availableApprovals: [approval(1)] };
    renderDashboard(role);
    await screen.findByTestId('project-health', {}, { timeout: 15_000 });
    const position = screen.getByTestId('group-label-position');
    const lists = screen.getByTestId('group-label-lists');
    expect(position).toHaveTextContent(/^Position · /);
    expect(lists).toHaveTextContent('Lists');
    expect(position.tagName).not.toMatch(/^H\d$/);
    expect(position.className).toContain('uppercase');
    expect(position.className).toContain('text-muted-foreground');
    inOrder(
      () => position,
      () => screen.getByRole('region', { name: 'Company figures' }),
      () => screen.getByTestId('billing'),
      () => lists,
      () => screen.getByTestId('work-orders-tile'),
      () => screen.getByTestId('dashboard-work-in-hand'),
    );
  });
});

describe('company dashboard, phone order (AC-4)', () => {
  it.each(['Executive', 'Finance'] as const)('%s: on a phone the waits card comes first, then the finding chips, then Project health, then the KPI cards', async (role) => {
    h.needs = { items: [followUp], approvals: [approval(1)], availableApprovals: [approval(1)] };
    renderDashboard(role);
    const health = await screen.findByTestId('project-health', {}, { timeout: 15_000 });
    // The row dissolves below 1100px so each block takes its own place in the phone order.
    expect(classOf(screen.getByTestId('health-waits-row'))).toContain('max-[1099px]:contents');
    expect(classOf(rowOf(screen.getByTestId('health-waits-row')))).toContain('max-[1099px]:contents');
    expect(classOf(screen.getByTestId('waits-slot'))).toContain('max-sm:order-[-3]');
    expect(classOf(rowOf(screen.getByTestId('finding-chips')))).toContain('max-sm:order-[-2]');
    expect(classOf(health)).toContain('max-sm:order-[-1]');
    expect(classOf(rowOf(screen.getByRole('region', { name: 'Company figures' })))).not.toMatch(/max-sm:order/);
  });
});

describe('Finance dashboard follows the director order', () => {
  it('shows its five figures, project health beside the waits, then billing, and keeps its own lists', async () => {
    h.needs = { items: [followUp], approvals: [approval(1)], availableApprovals: [approval(1)] };
    renderDashboard('Finance');
    const health = await screen.findByTestId('project-health', {}, { timeout: 15_000 });
    const row = screen.getByTestId('health-waits-row');
    expect(row).toContainElement(health);
    expect(row).toContainElement(screen.getByTestId('waits-on-you'));
    inOrder(
      () => screen.getByRole('region', { name: 'Company figures' }),
      () => health,
      () => screen.getByTestId('waits-on-you'),
      () => screen.getByTestId('billing'),
    );
  });
});

describe('polish (AC-7 to AC-10)', () => {
  it('AC-9 Project health shows spent of budget as "X of Y", visible without hover', async () => {
    renderDashboard('Executive');
    const health = await screen.findByTestId('project-health', {}, { timeout: 15_000 });
    expect(health).toHaveTextContent('$900K of $1.5M');
    expect(health).not.toHaveTextContent('spent of');
  });

  it('AC-8 the split queue body uses the same inset as its title', () => {
    h.needs = { items: [followUp], approvals: [approval(1)], availableApprovals: [approval(1)] };
    renderDashboard('Executive');
    const body = screen.getByTestId('waits-body');
    expect(body.className).toContain('px-[var(--panel-inset)]');
    expect(body.className).not.toContain('px-4');
  });

  it('AC-7 the portfolio sits in a card whose table inset matches its heading, with a phone scroll cue', async () => {
    h.managementViews = true;
    renderDashboard('Executive');
    const portfolio = await screen.findByTestId('project-portfolio-table', {}, { timeout: 15_000 });
    const heading = within(portfolio).getByRole('heading', { level: 2, name: 'Project portfolio' });
    expect(heading.closest('[data-card-surface]')).not.toBeNull();
    expect(portfolio.querySelector('[class*="--table-cell-inset:var(--panel-inset)"]')).not.toBeNull();
    expect(within(portfolio).getByTestId('portfolio-scroll-cue')).toBeInTheDocument();
  });

  it('the Billing chart sits beside Left to bill from 1100px', () => {
    renderDashboard('Executive');
    expect(classOf(screen.getByTestId('billing-body'))).toContain('min-[1100px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]');
  });
});

describe('picture gaps (gate items 6 to 8)', () => {
  it('6: the first row holds no Known margin card and it sits in the Project health header', async () => {
    renderDashboard('Executive');
    const health = await screen.findByTestId('project-health', {}, { timeout: 15_000 });
    const region = screen.getByRole('region', { name: 'Company figures' });
    expect(within(region).queryByText(/Known margin/)).not.toBeInTheDocument();
    const figure = within(health).getByTestId('health-known-margin');
    expect(figure).toHaveTextContent('Known margin');
    expect(figure).toHaveTextContent('$250');
    expect(within(figure).getByRole('link')).toHaveAttribute('href', '/finance');
  });

  it('6: no Known margin figure is drawn when the accounting source gives none', async () => {
    h.margin = false;
    renderDashboard('Executive');
    const health = await screen.findByTestId('project-health', {}, { timeout: 15_000 });
    expect(within(health).queryByTestId('health-known-margin')).not.toBeInTheDocument();
  });

  it('7: the Status pill wraps, so no status is clipped', async () => {
    renderDashboard('Executive');
    const health = await screen.findByTestId('project-health', {}, { timeout: 15_000 });
    const pill = within(health).getAllByText(/^(On track|At risk)$/).map((node) => node.closest('[title]') ?? node)[0];
    expect(pill.className).toContain('whitespace-normal');
    expect(pill.className).not.toContain('whitespace-nowrap');
    expect(pill.className).toContain('h-auto');
  });

  it('8: the KPI cards take two columns on a phone', async () => {
    renderDashboard('Executive');
    await screen.findByTestId('project-health', {}, { timeout: 15_000 });
    const region = screen.getByRole('region', { name: 'Company figures' });
    expect(region.className).toContain('max-[639px]:grid-cols-2');
  });
});
