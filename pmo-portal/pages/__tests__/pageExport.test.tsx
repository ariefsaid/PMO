/**
 * AC-EXP-008 (in-page wiring): Companies, Incidents, Procurement, and SalesPipeline each
 * render a live (enabled) Export button in their toolbar when data is available. The
 * canonical AC-EXP-008 stub-gone proof lives in SalesPipeline.export.test.tsx; this file
 * confirms the shared <ExportButton> is wired into every v1 page's toolbar.
 */

import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';

// ── Stub the export seam so no real serialization/download happens in tests ──
// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useErpPurchases', () => import('@/pages/__tests__/helpers/erpPurchasesMock'));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/components/export/useExport', () => ({
  useExport: () => ({ exportXlsx: vi.fn(), busy: false }),
}));

// ── Shared mocks ─────────────────────────────────────────────────────────────
vi.mock('react-router', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    useSearchParams: () => [new URLSearchParams(), vi.fn()],
  };
});
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-admin', org_id: 'org-1' }, role: 'Admin' }),
}));

// ── Companies mocks ──────────────────────────────────────────────────────────
vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyOptions: () => ({
    data: [{ id: '1', name: 'Acme', type: 'Client' }],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  // #1989: the directory reads one server page + an on-demand export read.
  useCompaniesPage: () => ({
    data: { rows: [{ id: '1', name: 'Acme', type: 'Client' }], total: 1 },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useCompanyDirectoryDetails: () => ({ data: undefined, isPending: false, isError: false }),
  useCompaniesTotal: () => ({ data: 1 }),
  useCompaniesExportAll: () => ({ mutateAsync: vi.fn().mockResolvedValue([]), isPending: false }),
  useCompanyMutations: () => ({
    create: { mutateAsync: vi.fn() },
    update: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

// ── Incidents mocks ──────────────────────────────────────────────────────────
vi.mock('@/src/hooks/useIncidents', () => ({
  useIncidentsPage: () => ({
    allTotal: 1,
    list: {
    data: { total: 1, rows: [
      {
        id: 'i1',
        type: 'Slip',
        severity: 'Low',
        status: 'Open',
        incident_date: '2026-01-01',
        location: 'Site A',
        description: '',
      },
    ] },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
    },
  }),
  useIncidentsExportAll: () => ({ mutateAsync: vi.fn().mockResolvedValue([]), isPending: false }),
  useIncidentMutations: () => ({
    create: { mutateAsync: vi.fn() },
    update: { mutateAsync: vi.fn(), isPending: false },
    transition: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
  }),
  useAssigneeOptions: () => ({ data: [] }),
  useIncidentEvidenceMutations: () => ({ upload: { mutateAsync: vi.fn(), isPending: false }, makeTask: { mutateAsync: vi.fn(), isPending: false } }),
  useIncidentFiles: () => ({ data: [] }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [] }) }));


// ── Procurement mocks ──────────────────────────────────────────────────────
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => ({ data: [] }),
  useVendorOptions: () => ({ data: [] }),
}));
const { procState } = vi.hoisted(() => ({
  procState: {
    data: [
      {
        id: 'p1',
        title: 'Widgets',
        code: 'PR-001',
        status: 'Draft',
        total_value: 5000, currency: 'USD',
        created_at: '2026-01-01T00:00:00Z',
        project: { name: 'Project A' },
        requested_by: { full_name: 'Alice', id: 'u1' },
        requested_by_id: 'u1',
      },
    ],
    isPending: false,
    isError: false,
    refetch: () => undefined,
  },
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => procState,
  useProjectProcurements: () => procState,
}));
vi.mock('@/src/hooks/useProcurementCrud', () => ({
  useCreateProcurement: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

// ── SalesPipeline mocks ───────────────────────────────────────────────────────
vi.mock('@/src/hooks/useDashboard', () => ({
  useSalesPipeline: () => ({
    data: {
      stages: [],
      projects: [
        {
          id: 'sp1',
          name: 'Deal 1',
          client_name: 'Client A',
          status: 'Qualified',
          contract_value: 10000, currency: 'USD',
          win_probability: 0.5,
        },
      ],
    },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useLostDeals: () => ({ data: [] }),
  useWonDeals: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
// ── Projects mocks ────────────────────────────────────────────────────────────
vi.mock('@/src/hooks/useProjects', () => ({
  useProject: () => ({ data: null }),
  useProjects: () => ({
    data: [
      { id: 'p1', name: 'Alpha Build', code: 'PRJ-001', status: 'Ongoing Project',
        client_id: 'c1', project_manager_id: 'u1', contract_value: 1_000_000, currency: 'USD',
        budget: 900_000, spent: 500_000, end_date: null, client: { name: 'Acme' },
        pm: { full_name: 'Alice PM' }, customer_contract_ref: null,
        contract_date: null, decided_at: null },
    ],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useProjectMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    updateHeader: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    setContractValue: { mutateAsync: vi.fn(), isPending: false },
  }),
  useClientCompanies: () => ({ data: [] }),
  useProjectManagers: () => ({ data: [] }),
  useProjectsMilestoneDates: () => ({ data: [], isPending: false }),
}));
vi.mock('@/src/hooks/useMyTasks', () => ({ useMyTasks: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({
  useProjectsDelivery: () => ({ data: {} }),
  useProjectsDeliverySummary: () => ({ data: {} }),
}));
vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectTransition: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isError: false, error: null, isPending: false }),
}));
vi.mock('@/src/auth/impersonation', () => ({
  ImpersonationProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useEffectiveRole: () => ({ effectiveRole: 'Admin', realRole: 'Admin', canImpersonate: false, viewAs: vi.fn() }),
}));

// ── render helper ─────────────────────────────────────────────────────────────
const wrap = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ImpersonationProvider realRole="Admin">
        <MemoryRouter>
          <ToastProvider>{ui}</ToastProvider>
        </MemoryRouter>
      </ImpersonationProvider>
    </QueryClientProvider>,
  );

// ── lazy page imports (dynamic import avoids circular-ref issues in test isolation)
let Companies: React.ComponentType;
let Incidents: React.ComponentType;
let ProcurementPage: React.ComponentType;
let SalesPipeline: React.ComponentType;
let ProjectsPage: React.ComponentType;

// 60s timeout: these five page graphs are the heaviest imports in the suite (recharts + the
// export stack) and can exceed the default 10s hookTimeout on a loaded machine — pre-existing
// flake (reproduced on pristine HEAD), surfaced by the 2026-07-04 audit-wave verify runs.
beforeAll(async () => {
  ({ default: Companies } = await import('../Companies'));
  ({ default: Incidents } = await import('../Incidents'));
  ({ default: ProcurementPage } = await import('../Procurement'));
  ({ default: SalesPipeline } = await import('../SalesPipeline'));
  ({ default: ProjectsPage } = await import('../Projects'));
}, 60_000);

describe('Page-level Export button integration (AC-EXP-008)', () => {
  it('AC-EXP-008: Companies page renders a live (enabled) Export button', () => {
    wrap(<Companies />);
    const btn = screen.getByRole('button', { name: /export/i });
    expect(btn).toBeInTheDocument();
    expect(btn).not.toBeDisabled();
  });

  it('AC-EXP-008: Incidents page renders a live (enabled) Export button', () => {
    wrap(<Incidents />);
    const btn = screen.getByRole('button', { name: /export/i });
    expect(btn).toBeInTheDocument();
    expect(btn).not.toBeDisabled();
  });

  it('AC-EXP-008: Procurement page exposes a live (enabled) Export button in Export & import', async () => {
    wrap(<ProcurementPage />);
    await userEvent.setup().click(screen.getByRole('button', { name: /^Export & import$/i }));
    const btn = screen.getByRole('button', { name: /^export( list)?$/i });
    expect(btn).toBeInTheDocument();
    expect(btn).not.toBeDisabled();
  });

  it('AC-EXP-008: SalesPipeline Export is now a live button, not the disabled Reports stub', () => {
    wrap(<SalesPipeline />);
    const btn = screen.getByRole('button', { name: /export/i });
    expect(btn).toBeInTheDocument();
    // Key assertion: it must be ENABLED (not the disabled "arrives with Reports" stub)
    expect(btn).not.toBeDisabled();
  });

  it('AC-EXP-008: Projects page renders a live (enabled) Export button in Export and import', async () => {
    wrap(<ProjectsPage />);
    await userEvent.setup().click(screen.getByRole('button', { name: /^Export and import/i }));
    const btn = await screen.findByRole('button', { name: /^export$/i });
    expect(btn).toBeInTheDocument();
    expect(btn).not.toBeDisabled();
  });
});
