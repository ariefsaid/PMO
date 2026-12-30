import React from 'react';
import { createRoot } from 'react-dom/client';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import ProjectSections from '../ProjectSections';
import { PROJECT_TAB_CHUNKS } from '../lazyProjectChunks';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';

const state = vi.hoisted(() => ({
  role: "Finance",
  preloadOrders: vi.fn(),
  preloadTab: vi.fn(),
  billingPending: false,
  billingWait: new Promise<void>(() => {}),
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
  ProjectActivityDrawer: () => null,
  MyOpenTasks: () => null,
  ProjectActivity: () => null,
  ProjectSideActivity: () => null,
}));
vi.mock('../ProjectProfitLossSection', () => ({ default: () => null }));
vi.mock('../ProjectSCurve', () => ({ default: () => null }));
vi.mock('../tabs/BillingTab', () => ({ default: ({ mode }: { mode: string }) => {
  if (state.billingPending) throw state.billingWait;
  return mode === 'contract-time-materials' ? <h2>Time and materials</h2> : null;
} }));
vi.mock('../tabs/WorkOrdersTab', () => ({ default: ({ showOrderList }: { showOrderList?: boolean }) => <button data-testid="contract-order-list" data-visible={showOrderList}>New claim</button> }));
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

// Load the contract modules before measuring viewport mounting. The billing data can still suspend.
beforeAll(async () => {
  await Promise.all(PROJECT_TAB_CHUNKS.contract?.map((chunk) => chunk.preload()) ?? []);
});

beforeEach(() => {
  state.billingPending = false;
  state.drawdown = { committed: 500_000, draft: 100_000, ceiling: 900_000, currency: 'USD', basis: 'net' };
});

 afterEach(() => vi.unstubAllGlobals());
 it('mounts the contract job actions without scrolling when their slot is already near the viewport', async () => {
 // A slot at the top of the page reports itself near the viewport as soon as it is observed.
 vi.stubGlobal('IntersectionObserver', class {
   private cb: (entries: { isIntersecting: boolean }[]) => void;
   constructor(cb: (entries: { isIntersecting: boolean }[]) => void) { this.cb = cb; }
   observe() { this.cb([{ isIntersecting: true }]); }
   disconnect() {}
 });
 render(<FinanceI18nTestProvider><MemoryRouter><ProjectSections project={project} area='contract' setArea={vi.fn()} isPipeline={false} header={<h1>Alpha</h1>} /></MemoryRouter></FinanceI18nTestProvider>);
 expect(await screen.findByRole('button', { name: 'New claim' })).toBeVisible();
 expect(screen.getByTestId('contract-order-list')).toHaveAttribute('data-visible', 'false');
 expect(screen.getByRole('heading', { name: 'Time and materials' })).toBeVisible();
 });

it('offers a new claim while the independent contract tools are still loading', async () => {
  state.billingPending = true;
  // Drawn as the browser draws it. React's act() repeats a background draw without end while a part of it still waits (#3512).
  const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const before = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  try {
    root.render(<FinanceI18nTestProvider><MemoryRouter><ProjectSections project={project} area='contract' setArea={vi.fn()} isPipeline={false} header={<h1>Alpha</h1>} /></MemoryRouter></FinanceI18nTestProvider>);
    expect(await screen.findByRole('button', { name: 'New claim' })).toBeVisible();
  } finally {
    root.unmount();
    host.remove();
    state.billingPending = false;
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = before;
  }
});
