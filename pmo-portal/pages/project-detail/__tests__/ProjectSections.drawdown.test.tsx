import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import ProjectSections from '../ProjectSections';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { OverviewContent, ContractCascade, ProcurementTab, TasksTab, DocumentsTab, BillingTab, BudgetTab } from '../lazyProjectChunks';

// The overview and contract parts load lazily; load them first so the first render is not cold (#3524).
await Promise.all([OverviewContent, ContractCascade, ProcurementTab, TasksTab, DocumentsTab, BillingTab, BudgetTab].map((part) => part.preload()));

const state = vi.hoisted(() => ({
  role: "Finance",
  preloadOrders: vi.fn(),
  preloadTab: vi.fn(),
  drawdown: { committed: 500_000, draft: 100_000, ceiling: 900_000, currency: 'USD', basis: 'net' },
}));

vi.mock('@/src/lib/routeData', () => ({ preloadProjectOrders: state.preloadOrders }));
vi.mock('../lazyProjectChunks', async (importOriginal) => ({
  ...await importOriginal<typeof import('../lazyProjectChunks')>(),
  preloadProjectTab: state.preloadTab,
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: state.role, effectiveRole: state.role, canImpersonate: false, viewAs: vi.fn() }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Finance' }) }));
vi.mock('@/src/components/fx/FxEquivalent', () => ({ default: () => null }));
vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({
    data: {
      project_id: 'p1', contract_invoiced: null, remaining_to_invoice: null, invoices: [], budget: null,
      actuals: { currency: 'USD', as_of: null, total: null, excludes_restricted_rows: false, categories: [] },
      cash_received: { state: 'unavailable', reason: 'not-reported' },
    },
    isPending: false, isError: false, refetch: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useProgressBilling', () => ({
  useBoqItems: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectBilling: () => ({ data: { contractLines: [], contractNet: 10_000, dpBilled: 0, dpRecovered: 0 }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useRevenue', () => ({ useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useProjectDrawdown: () => ({ data: state.drawdown, isPending: false, isError: false, refetch: vi.fn() }),
  useProjectWorkOrders: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({ useWorkOrderBilling: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }), useWorkOrderAcceptanceAge: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
// #1457: the contract cascade reads the org's business day for its overdue figure; this suite renders
// without a QueryClient, so the hook is held at a fixed day like the other money reads above.
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-06-01', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectPosition', () => ({
  useOverdueReceivables: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
  useProjectAttention: () => ({ items: [], isPending: false, error: null, myVisibleTaskKeys: new Set() }),
  useBudgetPosition: () => ({ isPending: false, isError: false, hasBudget: false, canSeeActual: true, rows: [], unknown: 0, refetch: vi.fn() }),
}));
vi.mock('../ProjectAttention', () => ({ ProjectAttention: () => <section aria-label="Project attention" /> }));
vi.mock('../ProjectActivity', () => ({
  ActivityFooter: () => null,
  MyOpenTasks: () => null,
  ProjectActivity: () => null,
  ProjectSideActivity: () => null,
}));
vi.mock('../ProjectProfitLossSection', () => ({ default: () => null }));
vi.mock('../ProjectSCurve', () => ({ default: () => null }));
vi.mock('../tabs/BillingTab', () => ({ default: () => null }));
vi.mock('../tabs/WorkOrdersTab', () => ({ default: () => null }));
vi.mock('../tabs/ProcurementTab', () => ({ default: ({ onCountChange }: { onCountChange?: (count: number | null) => void }) => <button type="button" onClick={() => onCountChange?.(4)}>Resolve procurement count</button> }));
vi.mock('../tabs/TasksTab', () => ({ default: ({ onCountChange }: { onCountChange?: (count: number | null) => void }) => <button type="button" onClick={() => onCountChange?.(5)}>Resolve task count</button> }));
vi.mock('../tabs/DocumentsTab', () => ({ default: ({ onCountChange }: { onCountChange?: (count: number | null) => void }) => <button type="button" onClick={() => onCountChange?.(6)}>Resolve document count</button> }));
vi.mock('../ProjectBlocks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ProjectBlocks')>();
  return {
    ...actual,
    DeliveryBlock: () => <section aria-label="Project delivery" />,
  };
});

const project = {
  id: 'p1', name: 'Alpha', code: 'A-1', status: 'Ongoing Project', currency: 'USD',
  contract_value: 10_000, project_manager_id: 'u-pm', client_id: null, tax_treatment: 'exclusive',
} as unknown as ProjectWithRefs;

beforeEach(() => {
  state.drawdown = { committed: 500_000, draft: 100_000, ceiling: 900_000, currency: 'USD', basis: 'net' };
});

describe('Project contract drawdown (#566 / OD-CR-13)', () => {
  it('P3: the financial overview opens the Budget area from its budget comparison', async () => {
    state.role = 'Finance';
    const setArea = vi.fn();
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FinanceI18nTestProvider><MemoryRouter><ProjectSections project={project} area="overview" setArea={setArea} isPipeline={false} header={<h1>Alpha</h1>} /></MemoryRouter></FinanceI18nTestProvider></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Open budget' }));
    expect(setArea).toHaveBeenCalledWith('budget');
  });

  it('shows the real drawdown figures when the Contract area opens', async () => {
    render(
      <FinanceI18nTestProvider>
        <MemoryRouter>
          <ProjectSections project={project} area="contract" setArea={vi.fn()} isPipeline={false} header={<h1>Alpha</h1>} />
        </MemoryRouter>
      </FinanceI18nTestProvider>,
    );

    const panel = await screen.findByRole('tabpanel', { name: 'Contract' });
    const drawdown = await within(panel).findByTestId('project-drawdown');
    expect(drawdown).toBeVisible();
    expect(drawdown).toHaveTextContent('$500,000');
    expect(drawdown).toHaveTextContent('$100,000');
    expect(drawdown).toHaveTextContent('$900,000');
    expect(within(panel).queryByRole('button', { name: /Drawdown headroom/i })).not.toBeInTheDocument();
  });

  it.each([
    ['procurement', 'Procurement', 4, 'Resolve procurement count'],
    ['tasks', 'Tasks', 5, 'Resolve task count'],
    ['documents', 'Documents', 6, 'Resolve document count'],
  ] as const)('shows the %s count only after its loaded data reports it', async (area, label, count, reportButton) => {
    render(
      <FinanceI18nTestProvider>
        <MemoryRouter>
          <ProjectSections project={project} area={area} setArea={vi.fn()} isPipeline={false} header={<h1>Alpha</h1>} />
        </MemoryRouter>
      </FinanceI18nTestProvider>,
    );

    const tab = screen.getByRole('tab', { name: label });
    expect(tab).toBeInTheDocument();
    await screen.findByRole('tabpanel', { name: label });
    fireEvent.click(await screen.findByRole('button', { name: reportButton }));
    expect(screen.getByRole('tab', { name: `${label} ${count}` })).toBeInTheDocument();
  });
});

it("JOB-BQ5 a permitted claims reader at Engineer level can reach Contract", () => {
  state.role = "Engineer";
  render(<MemoryRouter><ProjectSections project={project} area="overview" setArea={vi.fn()} isPipeline={false} header={<h1>Alpha</h1>} /></MemoryRouter>);
  expect(screen.getByRole("tab", { name: "Contract" })).toBeVisible();
});

it('loads only the orders chunk when the reader points at the tab', async () => {
  const client = new QueryClient();
  const viewer = { id: 'u1', org_id: 'org-1', role: 'Finance', manager_id: null };
  const setArea = vi.fn();
  render(
    <AuthContext.Provider value={{ currentUser: viewer } as AuthContextValue}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ProjectSections project={project} area="procurement" setArea={setArea} isPipeline={false} header={<h1>Project</h1>} />
        </MemoryRouter>
      </QueryClientProvider>
    </AuthContext.Provider>,
  );

  fireEvent.pointerOver(screen.getByRole('tab', { name: 'Work order' }));
  // The preload runs after the page's first paint, once the browser is idle.
  await waitFor(() => expect(state.preloadTab).toHaveBeenCalledWith('orders'));
  expect(state.preloadOrders).not.toHaveBeenCalled();
  expect(setArea).not.toHaveBeenCalled();
});
