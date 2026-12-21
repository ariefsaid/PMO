/**
 * Enforcement guard — record pages render advance/decide verbs in a canonical placement.
 *
 * These are the ANTI-REGRESSION tests. Each record page that has an advance/approve
 * action MUST render it inside the record template's canonical action slot. If a
 * future record forks the verb into an ad-hoc placement, these tests fail.
 *
 * Covered pages:
 *   1. ProcurementDetails — the "Approve" / "Submit for approval" / lifecycle actions. Since the
 *      procurement record restructure (#1404) they live in the RecordHeader actions slot
 *      (`record-header-actions`, the header's canonical placement contract), not RecordActionZone.
 *   2. IncidentDetail — the "Start Investigating" / "Close Incident" advance button. Since
 *      the incident record decision alignment it lives in the RecordHeader actions slot
 *      (`record-header-actions`), not RecordActionZone.
 *   3. DealBand (pre-win) — the "Advance" / "Mark won" / "Mark lost" buttons, rendered
 *      through RecordActionZone.
 *
 * ProjectDetail (delivery) has no delivery-advance verb at the record level
 * (delivery progress is tracked via tasks/milestone stepper, not a status button),
 * so it is intentionally omitted from this enforcement guard.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '../../../auth/impersonation';

const makeClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

// ─────────────────────────────────────────────────────────────────────────────
// 1. ProcurementDetails
// ─────────────────────────────────────────────────────────────────────────────

const { procDetailState, procMutations } = vi.hoisted(() => ({
  procDetailState: {
    data: undefined as Record<string, unknown> | null | undefined,
    isPending: false,
    isError: false,
    error: null as (Error & { code?: string }) | null,
    refetch: vi.fn(),
  },
  procMutations: {
    transition: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    createQuotation: { mutateAsync: vi.fn(), isPending: false },
    createReceipt: { mutateAsync: vi.fn(), isPending: false },
    createInvoice: { mutateAsync: vi.fn(), isPending: false },
    captureVendorInvoice: { mutateAsync: vi.fn(), isPending: false },
    setEfaktur: { mutateAsync: vi.fn(), isPending: false },
  },
}));

// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useDomainOwnershipMode', async () => await import('@/test/domainOwnershipMock'));
vi.mock('@/src/hooks/useProcurementItemEligibility', () => ({ useProcurementItemEligibility: () => ({ data: true, isPending: false, isError: false, isFetching: false, refetch: vi.fn() }) }));

vi.mock('@/src/hooks/useErpPurchaseLinks', () => ({ useLinkedErpDocuments: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));

vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useProcurementDetail', () => ({
  useProcurementDetail: () => procDetailState,
  useProcurementMutations: () => procMutations,
}));
vi.mock('@/src/hooks/useProcurementCrud', () => ({
  useProcurementCrudMutations: () => ({
    updateHeader: { mutateAsync: vi.fn(), isPending: false },
    createItem: { mutateAsync: vi.fn(), isPending: false },
    updateItem: { mutateAsync: vi.fn(), isPending: false },
    deleteItem: { mutateAsync: vi.fn(), isPending: false },
    selectQuote: { mutateAsync: vi.fn(), isPending: false },
    createDocument: { mutateAsync: vi.fn(), isPending: false },
    deleteDocument: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/auth/impersonation', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) };
});
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' }),
}));
vi.mock('@/src/hooks/useBudget', () => ({
  useProjectBudget: () => ({ data: 1000000, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProjectCommittedSpend: () => ({ data: 0, isPending: false, isError: false }),
  useProjectReservedSpend: () => ({ data: 0, isPending: false, isError: false }),
}));
vi.mock('@/pages/procurement/ProcurementFilesSubsection', () => ({
  ProcurementFilesSubsection: () => null,
}));

const procRecord = {
  id: 'pr1',
  title: 'Office Supplies',
  code: 'PR-001',
  pr_number: 'PR-001',
  status: 'Draft',
  total_value: '5000',
  currency: 'USD',
  project_id: 'p1',
  project: { name: 'HQ Fit-Out' },
  vendor_id: null,
  vendor: null,
  po_number: null,
  vq_number: null,
  requested_by_id: 'u-other',
  requested_by: { full_name: 'Other User' },
  approved_by_id: null,
  approval_notes: null,
  rejection_notes: null,
  items: [{ id: 'li1', name: 'Desk', qty: 1, unit_price: '5000', total_price: '5000' }],
  quotations: [],
  receipts: [],
  invoices: [],
  purchase_requests: [],
  rfqs: [],
  purchase_orders: [],
  payments: [],
  statusEvents: [],
};

vi.mock('@/src/hooks/useVendorWithholdingSlips', () => ({
  useVendorWithholdingCoverage: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useVendorWithholdingRegister: () => ({ data: { pages: [] }, isLoading: false, isError: false, hasNextPage: false, refetch: vi.fn(), fetchNextPage: vi.fn() }),
  useVendorWithholdingSlipMutations: () => ({ record: { mutateAsync: vi.fn(), isPending: false }, correct: { mutateAsync: vi.fn(), isPending: false }, void: { mutateAsync: vi.fn(), isPending: false } }),
}));

import ProcurementDetails from '../../../../pages/ProcurementDetails';

describe('Enforcement: ProcurementDetails renders advance verbs in the canonical RecordHeader actions slot', () => {
  beforeEach(() => {
    procDetailState.data = procRecord;
    procDetailState.isPending = false;
    procDetailState.isError = false;
  });

  it('AC-ENFORCE-PROC: the lifecycle action buttons live inside data-testid="record-header-actions"', () => {
    const qc = makeClient();
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/procurement/pr1']}>
            <Routes>
              <Route path="/procurement/:procurementId" element={<ProcurementDetails />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );
    // The primary lifecycle action must live within the RecordHeader actions slot.
    const zone = screen.getByTestId('record-header-actions');
    expect(zone).toBeInTheDocument();
    // The Submit for approval primary action is inside the slot.
    const submitBtn = within(zone).getByRole('button', { name: /Submit for approval/i });
    expect(submitBtn).toBeInTheDocument();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. IncidentDetail
// ─────────────────────────────────────────────────────────────────────────────

const { incidentState, incidentMutations } = vi.hoisted(() => ({
  incidentState: {
    data: undefined as Record<string, unknown> | null | undefined,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  incidentMutations: {
    update: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    transition: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
  },
}));

vi.mock('@/src/hooks/useIncidents', () => ({
  useIncident: () => incidentState,
  useIncidentMutations: () => incidentMutations,
  useAssigneeOptions: () => ({ data: [] }),
  useIncidentEvidenceMutations: () => ({ upload: { mutateAsync: vi.fn(), isPending: false }, makeTask: { mutateAsync: vi.fn(), isPending: false } }),
  useIncidentFiles: () => ({ data: [] }),
  useSupervisorMayTask: () => false,
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [] }) }));


// IncidentDetail resolves the linked project's name via the project FK options. Partial-mock
// (keep the other FK-option hooks real for ProcurementDetails) — IncidentDetail is rendered
// without a QueryClientProvider, so its useProjectOptions is stubbed to a resolved empty list.
vi.mock('@/src/hooks/useFkOptions', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useProjectOptions: () => ({ data: [] }) };
});

const incidentRecord = {
  id: 'i1',
  org_id: 'org-1',
  incident_date: '2026-03-15',
  type: 'Near Miss',
  severity: 'High',
  location: 'Site A',
  description: 'Slip hazard',
  status: 'Open',
  reported_by: 'u1',
  created_at: '2026-03-15T00:00:00Z',
};

import IncidentDetail from '../../../../pages/IncidentDetail';

describe('Enforcement: IncidentDetail renders advance verbs in the canonical RecordHeader actions slot', () => {
  beforeEach(() => {
    incidentState.data = incidentRecord;
    incidentState.isPending = false;
    incidentState.isError = false;
  });

  it('AC-ENFORCE-INC: the incident advance button lives inside data-testid="record-header-actions"', () => {
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/incidents/i1']}>
          <Routes>
            <Route path="/incidents/:incidentId" element={<IncidentDetail />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );
    const zone = screen.getByTestId('record-header-actions');
    expect(zone).toBeInTheDocument();
    // The advance action ("Start Investigating") must be inside the header actions slot.
    const advanceBtn = within(zone).getByTestId('incident-advance');
    expect(advanceBtn).toBeInTheDocument();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. DealBand
// ─────────────────────────────────────────────────────────────────────────────

const { pipelineMock, pipelineTransitionMock } = vi.hoisted(() => ({
  pipelineMock: {
    data: {
      stages: [],
      projects: [
        {
          id: 'd1',
          name: 'Acme Deal',
          status: 'Tender Submitted',
          contract_value: 1000000, currency: 'USD',
          win_probability: 0.5,
        },
      ],
    },
  },
  pipelineTransitionMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/src/hooks/useDashboard', () => ({ useSalesPipeline: () => pipelineMock }));
vi.mock('@/src/lib/db/projectTransitions', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, transitionProject: pipelineTransitionMock };
});
// The merged tree's DealBand consumes react-query; render under a real QueryClientProvider
// (as the ProcurementDetails section above already does) and stub the eligibility read at the
// hook seam, mirroring the DealBand.queryStatus harness.
vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectWinEligibility: () => ({ data: 'allowed' }),
}));

const pipelineProject = {
  id: 'd1',
  name: 'Acme Deal',
  code: 'OPP-001',
  status: 'Tender Submitted',
  client_id: 'c1',
  project_manager_id: 'u1',
  contract_value: 1000000, currency: 'USD',
  budget: 0,
  spent: 0,
  start_date: null,
  end_date: null,
  contract_date: null,
  decided_at: null,
  customer_contract_ref: null,
  client: { name: 'Acme' },
  pm: { full_name: 'PM User' },
} as never;

import DealBand from '../../../../pages/sales/DealBand';

describe('Enforcement: DealBand renders advance verbs through RecordActionZone', () => {
  it('AC-ENFORCE-PIPE: Advance / Mark won / Mark lost buttons live inside data-testid="record-action-zone"', () => {
    render(
      <QueryClientProvider client={makeClient()}>
        <ImpersonationProvider realRole="Project Manager">
          <ToastProvider>
            <MemoryRouter><DealBand project={pipelineProject} /></MemoryRouter>
          </ToastProvider>
        </ImpersonationProvider>
      </QueryClientProvider>,
    );
    const zone = screen.getByTestId('record-action-zone');
    expect(zone).toBeInTheDocument();
    // The primary action buttons must live inside the zone.
    expect(within(zone).getByRole('button', { name: /Advance to/i })).toBeInTheDocument();
    expect(within(zone).getByRole('button', { name: /Mark won/i })).toBeInTheDocument();
    expect(within(zone).getByRole('button', { name: /Mark lost/i })).toBeInTheDocument();
  });
});
