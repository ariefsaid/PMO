import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { clearOwnershipCache, setTaskOwnership } from '@/src/lib/adapterSeam/ownershipCache';
const ap2Test = vi.hoisted(() => ({ realMutations: false, transition: vi.fn(), createPayment: vi.fn() }));
const itemEligibility = vi.hoisted(() => ({ data: true, isPending: false, isError: false, isFetching: false, refetch: vi.fn() }));
const recordPush = vi.hoisted(() => ({ status: 'idle' as string, error: null }));
const linkedDocumentModule = vi.hoisted(() => ({ loaded: false }));
vi.mock('@/src/components/history/RecordHistoryLink', () => ({ RecordHistoryLink: ({ entityType, entityId, hideAmounts }: { entityType: string; entityId: string; hideAmounts?: boolean }) => <button type="button" data-testid="history-link" data-entity={`${entityType}:${entityId}`} data-hide={String(Boolean(hideAmounts))}>History</button> }));
vi.mock('./procurement/LinkErpDocumentsDialog', async (importOriginal) => {
  linkedDocumentModule.loaded = true;
  return importOriginal<typeof import('./procurement/LinkErpDocumentsDialog')>();
});
vi.mock('@/src/hooks/useProcurementFilesBatch', () => ({ useProcurementFilesBatch: () => ({ data: undefined, isError: false }) }));
// #1671: the shared ownership mock plus the org-binding answer the Void bill control reads; unset reads as "not known" (control hidden).
const orgBinding = vi.hoisted(() => ({ bound: null as boolean | null }));
const purchaseReader = vi.hoisted(() => ({ allowed: false }));
vi.mock('@/src/hooks/usePurchaseCaseRead', () => ({ usePurchaseCaseRead: () => purchaseReader.allowed }));
afterEach(() => { purchaseReader.allowed = false; });
vi.mock('@/src/hooks/useDomainOwnershipMode', async () => {
  const shared = await import('@/test/domainOwnershipMock');
  return { useDomainOwnershipMode: (domain: string) => ({ ...shared.useDomainOwnershipMode(domain), orgBound: orgBinding.bound }) };
});

vi.mock('@/src/hooks/useProcurementItemEligibility', () => ({ useProcurementItemEligibility: () => itemEligibility }));
afterEach(() => { clearOwnershipCache(); itemEligibility.data = true; itemEligibility.isPending = false; itemEligibility.isError = false; itemEligibility.isFetching = false; recordPush.status = 'idle'; orgBinding.bound = null; subcontractPosition.data = []; subcontractPosition.isPending = false; subcontractPosition.isError = false; });

// OD-TAX-1 (#548): the money forms now PRE-SELECT the org's `default_tax_treatment`, which is a
// live org read (`useOrgTaxDefault` → react-query + AuthContext). Only the READ is stubbed here —
// `useTaxTreatmentPreselect` stays the real implementation, so this suite renders the shipped
// seeding behaviour without needing a QueryClientProvider/AuthProvider it otherwise has no use for.
// The pre-selection rule itself is owned by src/hooks/useOrgTaxDefault.test.tsx.
const orgDefault = vi.hoisted(() => ({ value: 'exclusive' as string | undefined }));
vi.mock('@/src/hooks/useOrgTaxDefault', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return { ...actual, useOrgTaxDefault: () => orgDefault.value };
});
vi.mock('@/src/hooks/useOrgFeatures', () => ({
  useOrgFeatures: () => ({
    data: { procurement: true, procurement_full: true },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

import { render as rtlRender, act, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
// C11: the follow-up task button mounts with its host page now, so every render here runs
// inside the shared test query client and the button's open-task read is stubbed quiet.
const render = ((ui: Parameters<typeof rtlRender>[0], options?: Parameters<typeof rtlRender>[1]) =>
  rtlRender(<QueryClientTestProvider>{ui}</QueryClientTestProvider>, options)) as typeof rtlRender;
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { repositories: { ...actual.repositories, task: { ...actual.repositories.task, findOpenForRecord: async () => null } } };
});

import { setPricesHidden } from '@/src/lib/priceReadPath';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { jobTap, resetJobTap } from '@/src/test/jobTap';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { MemoryRouter, Route, Routes } from 'react-router';

// Clicks the Confirm button inside the active confirm dialog (the
// confirm-before-write gate now wraps every mutation). Works for both the
// default (role="dialog") and destructive (role="alertdialog") surfaces.
async function confirmInDialog(label: RegExp | string) {
  // Wait for whichever surface mounted, then click its confirm button.
  const dialog = await screen.findByRole('dialog').catch(() => screen.findByRole('alertdialog'));
  await userEvent.click(within(dialog).getByRole('button', { name: label }));
}

// ---------------------------------------------------------------------------
// Mutable hook state (mutable so each test can set it via beforeEach)
// ---------------------------------------------------------------------------
const detailState = {
  data: undefined as Record<string, unknown> | undefined,
  isPending: false,
  isFetching: false,
  isError: false,
  error: null as (Error & { code?: string }) | null,
  refetch: vi.fn(),
};
const linkedDocsState = vi.hoisted(() => ({ data: [] as Record<string, unknown>[], isError: false, isPending: false, refetch: vi.fn() }));

const mockTransition = vi.fn().mockResolvedValue(undefined);
const mockCreateQuotation = vi.fn().mockResolvedValue({ id: 'q-new' });
const mockCreateReceipt = vi.fn().mockResolvedValue({ id: 'r-new' });
const mockCreateInvoice = vi.fn().mockResolvedValue({ id: 'i-new' });
const mockCreatePurchaseOrder = vi.fn().mockResolvedValue({ id: 'po-new' });
const mockCaptureVendorInvoice = vi.fn().mockResolvedValue({ id: 'vi-new' });
const mockCaptureSubcontractVendorInvoice = vi.fn().mockResolvedValue({ id: 'vi-sub-new' });
const subcontractPosition = vi.hoisted(() => ({
  data: [] as Record<string, unknown>[],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
}));
vi.mock('@/src/hooks/useSubcontract', () => ({ usePoPosition: () => subcontractPosition }));
vi.mock('@/pages/procurement/SubcontractLinesSection', () => ({ SubcontractLinesSection: () => null }));

// The per-phase file sub-section has its own unit test + needs a QueryClient;
// stub it here so the page tests stay focused on the lifecycle behavior.
// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
const fastTrack = vi.hoisted(() => ({ bills: [] as unknown[], saveTax: vi.fn() }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  useFastTrackBills: () => ({ data: fastTrack.bills, isPending: false, isError: false, refetch: vi.fn() }),
  usePaymentRequestMutations: () => ({ setFirstPaymentTax: { mutateAsync: fastTrack.saveTax } }),
  useProcurementRecordMutations: () => ({
    createPurchaseRequest: { mutateAsync: vi.fn(), isPending: false },
    createRfq: { mutateAsync: vi.fn(), isPending: false },
    createPurchaseOrder: { mutateAsync: mockCreatePurchaseOrder, isPending: false },
    createPayment: { mutateAsync: (...args: unknown[]) => ap2Test.createPayment(...args), isPending: false },
    pendingPush: recordPush,
  }),
}));

vi.mock('@/pages/procurement/ProcurementFilesSubsection', () => ({
  ProcurementFilesSubsection: () => null,
}));

// LedgerFileCell's AttachButton calls useProcurementFiles → useQuery → needs a QueryClient.
// Stub the hook so ProcurementDetails tests stay QueryClient-free.
vi.mock('@/src/hooks/useProcurementFiles', () => ({
  useProcurementFiles: vi.fn(() => ({
    list: { data: [], isPending: false, isError: false },
    upload: { mutate: vi.fn(), isPending: false },
    archive: { mutate: vi.fn(), isPending: false },
    download: vi.fn(async () => 'https://signed/url'),
    progress: null,
    uploadError: null,
    cancelUpload: vi.fn(),
    clearUploadError: vi.fn(),
  })),
}));

const mockApproveAmount = vi.fn().mockResolvedValue(undefined);
const receiptWaiting = vi.hoisted(() => ({ data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn(), calls: [] as unknown[][] }));
vi.mock('@/src/hooks/useOperationalWaitingRoute', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return {
    ...actual,
    useOperationalWaitingRoute: (kind: string, recordId: string | undefined, enabled: boolean) => {
      receiptWaiting.calls.push([kind, recordId, enabled]);
      return receiptWaiting;
    },
  };
});
vi.mock('@/src/hooks/useProcurementDetail', async (original) => {
  const actual = await original<typeof import('@/src/hooks/useProcurementDetail')>();
  return {
  useProcurementDetail: () => detailState,
  useProcurementMutations: (id: string) => ap2Test.realMutations ? actual.useProcurementMutations(id) : ({
    transition: { mutateAsync: mockTransition, isPending: false, error: null },
    createQuotation: { mutateAsync: mockCreateQuotation, isPending: false, error: null },
    createReceipt: { mutateAsync: mockCreateReceipt, isPending: false, error: null },
    createInvoice: { mutateAsync: mockCreateInvoice, isPending: false, error: null },
    captureVendorInvoice: { mutateAsync: mockCaptureVendorInvoice, isPending: false, error: null },
    captureSubcontractVendorInvoice: { mutateAsync: mockCaptureSubcontractVendorInvoice, isPending: false, error: null },
    setEfaktur: { mutateAsync: vi.fn(), isPending: false },
    approveAmount: { mutateAsync: mockApproveAmount, isPending: false },
  }),
};
});

// CRUD slice hooks (editing paths). Stubbed so the detail-page tests can assert
// the affordances + delegation without a live repository.
const mockUpdateHeader = vi.fn().mockResolvedValue(undefined);
const mockCreateItem = vi.fn().mockResolvedValue({ id: 'it-new' });
const mockUpdateItem = vi.fn().mockResolvedValue(undefined);
const mockDeleteItem = vi.fn().mockResolvedValue(undefined);
const mockSelectQuote = vi.fn().mockResolvedValue(undefined);
const mockCreateDocument = vi.fn().mockResolvedValue({ id: 'd-new' });
const mockDeleteDocument = vi.fn().mockResolvedValue(undefined);
const docsState = {
  data: [] as Record<string, unknown>[],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};
vi.mock('@/src/hooks/useProcurementCrud', () => ({
  useProcurementCrudMutations: () => ({
    updateHeader: { mutateAsync: mockUpdateHeader, isPending: false },
    createItem: { mutateAsync: mockCreateItem, isPending: false },
    updateItem: { mutateAsync: mockUpdateItem, isPending: false },
    deleteItem: { mutateAsync: mockDeleteItem, isPending: false },
    selectQuote: { mutateAsync: mockSelectQuote, isPending: false },
    createDocument: { mutateAsync: mockCreateDocument, isPending: false },
    deleteDocument: { mutateAsync: mockDeleteDocument, isPending: false },
  }),
}));

// FK pickers (header edit project/vendor, quotation vendor) read cached option
// hooks; stub them so the detail test needs no QueryClient.
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => ({ data: [{ value: 'proj-1', label: 'HQ Fit-Out' }] }),
  useVendorOptions: () => ({ data: [{ value: 'v1', label: 'Apex Supply', sub: 'Vendor' }, { value: 'v-syn', label: 'Synergy Systems', sub: 'Vendor' }, { value: 'v-apx', label: 'Apex Supply', sub: 'Vendor' }] }),
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-alice', org_id: 'org-1', built_in_role: mockBuiltInRole }, role: 'Finance' }),
}));

// Default role — overridden in specific tests. ADR-0016: the page now gates write
// affordances on the REAL JWT role, so the mock returns realRole alongside
// effectiveRole (equal here — no impersonation in these specs). Behavior is unchanged;
// this mirrors the realRole field already supplied by the Budget/StatusControl tests.
let mockEffectiveRole = 'Finance';
let mockBuiltInRole: string | null = null;
let mockRealRole: string | null = null; // null = same as the effective role
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: mockEffectiveRole, realRole: mockRealRole ?? mockEffectiveRole }),
  useOptionalRealRole: () => mockRealRole ?? mockEffectiveRole,
}));

// Toast: the IA-3 detail page emits a success toast on transition. Tabs are
// gone — back-nav is a plain react-router navigate (AC-NAV-007).
const navigate = vi.fn();
const toast = vi.fn();
vi.mock('react-router', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useNavigate: () => navigate };
});
vi.mock('@/src/components/blocks/Toast', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useToast: () => ({ toast }) };
});

// S05: the budget panel also reads the project's canonical Budget used; stubbed like its other reads (these tests mount no QueryClient).
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({
  useProjectBudgetPositions: () => ({ data: undefined, isPending: false, isError: false }),
}));
// N8 (AC-IXD-PROC-W5-2): DecisionSupportPanel is now mounted in ProcurementDetails.
// Stub useProjectBudget so the panel renders a real (non-loading) state without a
// QueryClientProvider — the detail-page tests assert existing lifecycle behavior, not
// the budget panel itself (that is covered by DecisionSupportPanel.test.tsx).
vi.mock('@/src/hooks/useBudget', () => ({
  useProjectBudget: () => ({ data: 1000000, isPending: false, isError: false }),
}));
// N8 (AC-IXD-PROC-W5-2): DecisionSupportPanel also reads committed spend.
vi.mock('@/src/hooks/useProcurements', () => ({
  useProjectCommittedSpend: () => ({ data: 0, isPending: false, isError: false }),
  useProjectReservedSpend: () => ({ data: 0, isPending: false, isError: false }),
}));

vi.mock('@/src/hooks/useVendorWithholdingSlips', () => ({
  useVendorWithholdingCoverage: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useVendorWithholdingRegister: () => ({ data: { pages: [] }, isLoading: false, isError: false, hasNextPage: false, refetch: vi.fn(), fetchNextPage: vi.fn() }),
  useVendorWithholdingSlipMutations: () => ({
    record: { mutateAsync: vi.fn(), isPending: false },
    correct: { mutateAsync: vi.fn(), isPending: false },
    void: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

import ProcurementDetails from './ProcurementDetails';
import { analyticsClient } from '@/src/lib/analytics/client';
import { repositories } from '@/src/lib/repositories';

beforeEach(() => {
  mockRealRole = null;
  linkedDocsState.isError = false; linkedDocsState.isPending = false;
  receiptWaiting.data = undefined; receiptWaiting.isPending = false; receiptWaiting.isError = false;
  receiptWaiting.refetch.mockReset(); receiptWaiting.calls.length = 0;
});

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
const baseProcurement = {
  id: 'proc-001',
  code: 'PROC-2026-001',
  title: 'Workstations for HQ',
  status: 'Requested' as const,
  total_value: 50000,
  currency: 'USD',
  pr_number: 'PR-2606040001',
  po_number: null,
  vq_number: null,
  approval_notes: null,
  rejection_notes: null,
  requested_by_id: 'u-alice',
  approved_by_id: null,
  vendor_id: null,
  project_id: 'proj-1',
  org_id: 'org-1',
  created_at: '2026-06-04T00:00:00Z',
  updated_at: '2026-06-04T00:00:00Z',
  project: { name: 'HQ Fit-Out', code: 'PRJ-001', budget: 1000000, spent: 500000, project_manager_id: 'u-alice' },
  vendor: null,
  requested_by: { full_name: 'Alice Manager' },
  approved_by: null,
  items: [],
  quotations: [],
  receipts: [],
  invoices: [],
  // I1/I3 (design-review): the ERP-canonical record arrays are required for stepper
  // refs and sparse tile derivation. Base fixture starts empty (no records yet).
  purchase_requests: [],
  rfqs: [],
  purchase_orders: [],
  payments: [],
  statusEvents: [],
};

const orderedProcurement = {
  ...baseProcurement,
  status: 'Ordered' as const,
  pr_number: 'PR-2601100001',
  po_number: 'PO-2601100001',
  approved_by_id: 'u-finance',
  approved_by: { full_name: 'Finance User' },
  quotations: [
    {
      id: 'q-1',
      procurement_id: 'proc-001',
      vendor_id: 'v-1',
      total_amount: 48000,
      currency: 'USD',
      vq_number: 'VQ-2601100001',
      is_selected: true,
      reference: 'VQ-2601100001',
      received_date: '2026-01-10',
      org_id: 'org-1',
      created_at: '2026-01-10T00:00:00Z',
    },
  ],
  receipts: [
    {
      id: 'r-1',
      procurement_id: 'proc-001',
      gr_number: 'GR-2601100001',
      status: 'Partial' as const,
      receipt_date: '2026-01-15',
      org_id: 'org-1',
      created_at: '2026-01-15T00:00:00Z',
    },
  ],
  invoices: [],
  // I1 (design-review): stepper PO ref now comes from purchase_orders, not po_number header column.
  purchase_requests: [
    {
      id: 'pr-rec-1',
      pr_number: 'PR-2601100001',
      status: 'Submitted',
      date: '2026-01-05',
      reference_number: null,
      amount: 50000,
      currency: 'USD',
      procurement_id: 'proc-001',
      org_id: 'org-1',
      created_at: '2026-01-05T00:00:00Z',
    },
  ],
  purchase_orders: [
    {
      id: 'po-rec-1',
      po_number: 'PO-2601100001',
      status: 'Issued',
      date: '2026-01-10',
      reference_number: null,
      amount: 48000,
      currency: 'USD',
      procurement_id: 'proc-001',
      org_id: 'org-1',
      created_at: '2026-01-10T00:00:00Z',
    },
  ],
};

// A PR right after the user selected a quote: status 'Quote Selected', no PO yet,
// the chosen quotation flagged is_selected + the header total/vendor synced by the
// select-quote RPC (PROC-004 re-review fixture).
const quoteSelectedProcurement = {
  ...baseProcurement,
  status: 'Quote Selected' as const,
  total_value: 148000, currency: 'USD',
  po_number: null,
  vendor_id: 'v-syn',
  vendor: { name: 'Synergy Systems' },
  requested_by_id: 'u-other',
  quotations: [
    {
      id: 'q-lo',
      procurement_id: 'proc-001',
      vendor_id: 'v-syn',
      total_amount: 148000,
      currency: 'USD',
      vq_number: 'VQ-2602050001',
      is_selected: true,
      reference: 'SYN-Q-220',
      received_date: '2026-02-05',
      file_url: null,
      org_id: 'org-1',
      created_at: '2026-02-05T00:00:00Z',
    },
    {
      id: 'q-hi',
      procurement_id: 'proc-001',
      vendor_id: 'v-apx',
      total_amount: 152000,
      currency: 'USD',
      vq_number: 'VQ-2602050002',
      is_selected: false,
      reference: 'APX-Q-101',
      received_date: '2026-02-06',
      file_url: null,
      org_id: 'org-1',
      created_at: '2026-02-06T00:00:00Z',
    },
  ],
  receipts: [],
  invoices: [],
};

const paidProcurement = {
  ...orderedProcurement,
  status: 'Paid' as const,
  invoices: [
    {
      id: 'i-1',
      procurement_id: 'proc-001',
      vi_number: 'VI-2601100001',
      status: 'Paid' as const,
      invoice_date: '2026-01-20',
      org_id: 'org-1',
      created_at: '2026-01-20T00:00:00Z',
    },
  ],
};

// ---------------------------------------------------------------------------
// Render helper (renders at the route path so useParams works)
// ---------------------------------------------------------------------------
// The page is now a tabbed record shell (`/procurement/:id/:tab?`, default Overview).
// `tab` deep-links a panel so a test can land on the tab that owns the content it
// asserts (line items / documents / supplier quotes). Goals unchanged — only the journey
// step "land on the owning tab" is made explicit (the content moved behind a tab).
const renderPage = (id = 'proc-001', tab?: string, query = '', initialEntries?: string[], Signed: React.ComponentType<{ children: React.ReactNode }> = React.Fragment) =>
  render(
    <MemoryRouter initialEntries={initialEntries ?? [`/procurement/${id}${tab ? `/${tab}` : ''}${query}`]}>
      <Signed><Routes>
        <Route path="/procurement/:procurementId" element={<ProcurementDetails />} />
        <Route path="/procurement/:procurementId/:tab" element={<ProcurementDetails />} />
      </Routes></Signed>
    </MemoryRouter>
  );

const chooseRecordKind = async (label: string) => {
  const header = screen.getByTestId('record-header');
  await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
  await userEvent.click(await screen.findByRole('menuitem', { name: label }));
};

it('opens purchase details without loading the accounting document linking dialog', () => {
  mockEffectiveRole = 'Finance';
  detailState.data = { ...baseProcurement };
  renderPage('proc-001', 'details');
  expect(screen.getByTestId('procurement-detail-dl')).toBeInTheDocument();
  expect(linkedDocumentModule.loaded).toBe(false);
});

it('AC-PURCHASE-READ lets the procurement manager inspect another manager’s order without gaining actions', () => {
  mockEffectiveRole = 'Project Manager';
  purchaseReader.allowed = true;
  detailState.data = { ...orderedProcurement, requested_by_id: 'other-requester', project: { ...baseProcurement.project, project_manager_id: 'other-manager' } };
  renderPage();
  expect(screen.queryByTestId('procurement-no-access')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: orderedProcurement.title })).toBeInTheDocument();
  expect(screen.getByText('PO-2601100001')).toBeInTheDocument();
  expect(screen.getAllByText('VQ-2601100001').length).toBeGreaterThan(0);
  expect(screen.queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
  expect(screen.getByRole('tab', { name: /^Overview/ })).toBeInTheDocument();
  expect(screen.getByTestId('record-shell')).toContainElement(screen.getByRole('tablist', { name: /procurement sections/i }));
  expect(screen.getByText('GR-2601100001')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /edit|approve|order|record|add/i })).not.toBeInTheDocument();
});

it('AC-NAV-007 returns from a full procurement page through browser history', async () => {
  navigate.mockClear();
  renderPage('proc-001', undefined, '', ['/procurement?status=Requested&q=Workstations', '/procurement/proc-001']);
  await userEvent.click(screen.getByRole('button', { name: /Back to Procurement/i }));
  expect(navigate).toHaveBeenCalledWith(-1);
});

it.each(['Approved', 'Rejected', 'Ordered'] as const)('JOB-PU4-READ named decider retains status after %s without ordering rights', (status) => {
  mockEffectiveRole = 'Project Manager';
  purchaseReader.allowed = false;
  detailState.data = { ...orderedProcurement, status, approved_by_id: status === 'Rejected' ? null : 'u-alice', statusEvents: status === 'Rejected' ? [{ id: 'decision', procurement_id: 'proc-001', from_status: 'Requested', to_status: 'Rejected', actor_id: 'u-alice', notes: null, created_at: '2026-06-05T00:00:00Z', org_id: 'org-1' }] : [], requested_by_id: 'other-requester', project: { ...baseProcurement.project, project_manager_id: 'other-manager' }, approvalRoute: { procurementId: 'proc-001', route: 'project', reason: 'within_budget', approvers: [{ id: 'u-alice', fullName: 'Alice' }], requestAmount: 50000, lineBudget: 100000, lineUsed: 50000 } };
  renderPage();
  expect(screen.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', status);
  expect(screen.getByRole('tab', { name: /^Overview/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /edit|approve|order|record|add/i })).not.toBeInTheDocument();
});

it('AC-PURCHASE-READ keeps an unrelated manager outside the inspection scope', () => {
  mockEffectiveRole = 'Project Manager';
  purchaseReader.allowed = false;
  detailState.data = { ...orderedProcurement, requested_by_id: 'other-requester', project: { ...baseProcurement.project, project_manager_id: 'other-manager' } };
  renderPage();
  expect(screen.getByTestId('procurement-no-access')).toBeInTheDocument();
});

it('AC-EMX-001 an equipment manager opens a rental purchase someone else raised; not a non-rental one (2908)', () => {
  mockEffectiveRole = 'Project Manager';
  mockBuiltInRole = 'equipment_manager';
  purchaseReader.allowed = false;
  const unrelated = { ...orderedProcurement, requested_by_id: 'other-requester', project: { ...baseProcurement.project, project_manager_id: 'other-manager' } };
  try {
    detailState.data = { ...unrelated, rental_from: '2026-11-01', rental_to: '2026-11-30' };
    const { unmount } = renderPage();
    expect(screen.queryByTestId('procurement-no-access')).not.toBeInTheDocument();
    unmount();
    detailState.data = { ...unrelated, rental_from: null, rental_to: null };
    renderPage();
    expect(screen.getByTestId('procurement-no-access')).toBeInTheDocument();
  } finally { mockBuiltInRole = null; }
});

it('AC-EMX-001 an equipment officer opens the rental the server returned and records its invoice, dates set or not; a buyer does not', async () => {
  mockEffectiveRole = 'Engineer';
  purchaseReader.allowed = false;
  detailState.data = { ...orderedProcurement, requested_by_id: 'other-requester', rental_from: null, rental_to: null };
  try {
    mockBuiltInRole = 'equipment_officer';
    const signedIn = { currentUser: { id: 'u-alice', org_id: 'org-1', built_in_role: 'equipment_officer' } } as unknown as AuthContextValue;
    const { unmount } = renderPage(undefined, undefined, undefined, undefined, ({ children }) => <AuthContext.Provider value={signedIn}>{children}</AuthContext.Provider>);
    expect(screen.queryByTestId('procurement-no-access')).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: /more procurement actions/i }));
    expect(await screen.findByRole('menuitem', { name: 'Supplier invoice' })).toBeInTheDocument();
    unmount();
    mockBuiltInRole = 'buyer';
    renderPage();
    expect(screen.getByTestId('procurement-no-access')).toBeInTheDocument();
  } finally { mockBuiltInRole = null; }
});

// ---------------------------------------------------------------------------
// D1 — AC-804: loading / empty / error+retry states (NFR-PROC-UI-001)
// ---------------------------------------------------------------------------
describe('AC-804: ProcurementDetails loading/empty/error states (NFR-PROC-UI-001)', () => {
  beforeEach(() => {
    detailState.data = undefined;
    detailState.isPending = false;
    detailState.isError = false;
    detailState.error = null;
    detailState.refetch = vi.fn();
    mockEffectiveRole = 'Finance';
  });

  it('AC-804: renders procurement-loading skeleton while pending', () => {
    detailState.isPending = true;
    renderPage();
    expect(screen.getByTestId('procurement-loading')).toBeInTheDocument();
  });

  it('AC-804: renders the no-access state when query resolves with no data', () => {
    detailState.isPending = false;
    detailState.data = undefined;
    renderPage();
    // A resolved-but-empty record is the same honest "no access / not found"
    // state as an RLS-filtered miss (polish #3) — no blank main area.
    expect(screen.getByTestId('procurement-no-access')).toBeInTheDocument();
  });

  it('AC-804: renders error state with Retry button when query errors', () => {
    detailState.isError = true;
    renderPage();
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
  });

  it('AC-804: clicking Retry calls refetch', () => {
    detailState.isError = true;
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(detailState.refetch).toHaveBeenCalledTimes(1);
  });

  it('I7: the loading state keeps the "Back to Procurement" escape route', () => {
    detailState.isPending = true;
    renderPage();
    expect(screen.getByRole('button', { name: /Back to Procurement/i })).toBeInTheDocument();
  });

  it('I7: the error state keeps the "Back to Procurement" escape route', () => {
    detailState.isError = true;
    renderPage();
    expect(screen.getByRole('button', { name: /Back to Procurement/i })).toBeInTheDocument();
  });

  it('I7: the not-found state keeps the "Back to Procurement" escape route', () => {
    detailState.data = undefined;
    renderPage();
    expect(screen.getByRole('button', { name: /Back to Procurement/i })).toBeInTheDocument();
  });

  it.each([
    ['loading', { isPending: true, isError: false }],
    ['not-found', { isPending: false, isError: false }],
    ['error', { isPending: false, isError: true }],
  ])('#707: the %s state shows the Back bar only at phone width (hidden on desktop)', (_n, s) => {
    Object.assign(detailState, s);
    renderPage();
    const bar = screen.getByRole('button', { name: /Back to Procurement/i }).parentElement!;
    expect(bar.className).toContain('hidden');
    expect(bar.className).toContain('max-[1100px]:flex');
  });

  it('AC-NAV-007: "Back to Procurement" navigates to the Procurement module index (no tab)', async () => {
    // Director ruling (2026-09-29): the destination stays canonical `/procurement` while a
    // direct link with no captured list context now additionally carries validated clean
    // return state.
    navigate.mockClear();
    detailState.isPending = true;
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /Back to Procurement/i }));
    expect(navigate).toHaveBeenCalledWith('/procurement', { state: {} });
  });
});

// ---------------------------------------------------------------------------
// Batch-A cleanup: E4 (no disabled Audit trail), H2 (no success BackBar),
// G5 (stat tiles use "Pending"/"None yet", not em-dash)
// ---------------------------------------------------------------------------
describe('ProcurementDetails — Batch-A cleanup (E4 / H2 / G5)', () => {
  beforeEach(() => {
    detailState.data = { ...baseProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    mockEffectiveRole = 'Finance';
  });

  it('CW-3a: the Procurement detail opens with the shared RecordHeader (icon + name + status)', () => {
    renderPage();
    const header = screen.getByTestId('record-header');
    expect(header).toBeInTheDocument();
    expect(within(header).getByRole('heading', { name: /Workstations for HQ/i })).toBeInTheDocument();
    // the status pill is part of the one shared header anatomy
    expect(within(header).getByTestId('procurement-status-badge')).toBeInTheDocument();
  });

  it('AC-1404: the four procurement stages show as a compact tracker', () => {
    renderPage();
    const tracker = screen.getByTestId('procurement-stage-tracker');
    expect(within(tracker).getAllByRole('listitem')).toHaveLength(4);
    expect(within(tracker).getByText('Request')).toBeInTheDocument();
    expect(within(tracker).getByText('Order')).toBeInTheDocument();
    expect(within(tracker).getByText('Receive')).toBeInTheDocument();
    expect(within(tracker).getByText('Pay')).toBeInTheDocument();
  });

  it('H2: the success render has no ALWAYS-VISIBLE BackBar; the mobile BackBar is CSS-hidden on desktop', () => {
    renderPage();
    // The record is loaded; the RecordHeader heading is present.
    expect(screen.getByRole('heading', { name: /Workstations for HQ/i })).toBeInTheDocument();
    // C-IMP-1 (AC-S6-3): a mobile BackBar IS in the DOM for mobile back-nav (≤920px),
    // but it is `hidden` above 1100px, where the top bar shows the parent — CSS-only, single render.
    expect(within(screen.getByTestId('mobile-back-bar')).getByRole('button').parentElement).toHaveClass('hidden');
  });

  it('E4: the success render has no disabled "Audit trail" stub action', () => {
    renderPage();
    expect(screen.queryByRole('button', { name: /Audit trail/i })).toBeNull();
  });

  it('AC-1404: the money card labels requested and ordered amounts from their sources', () => {
    renderPage();
    // On a request the budget impact carries the request's total, so the money block does not repeat it.
    const budget = screen.getByRole('heading', { name: /budget impact/i }).closest('section') as HTMLElement;
    expect(within(budget).getByText('Procurement total')).toBeInTheDocument();
    expect(within(budget).getAllByText('$50,000').length).toBeGreaterThan(0);
    expect(within(budget).queryByText('50,000')).not.toBeInTheDocument();
    expect(screen.queryByText('Request total')).not.toBeInTheDocument();
    // Nothing ordered is no figure, so no empty "Ordered" is drawn.
    expect(screen.queryByText('Order total')).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// AC-IXD-PROC-004 — the selected-quote row binds from Quote Selected
// (PROC-004 re-review). Before the fix the binding only appeared at Ordered/Paid
// (keyed off the PO-committed quote), so a freshly-selected quote read
// "Pending — N received" and no row carried the "Selected" pill.
// ---------------------------------------------------------------------------
describe('AC-IXD-PROC-004: selected-quote binds on the Quote Selected state (PROC-004)', () => {
  beforeEach(() => {
    detailState.data = { ...quoteSelectedProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    detailState.error = null;
    mockEffectiveRole = 'Finance';
  });

  it('PROC-004: selected and lowest-price pills appear only on the chosen lowest quote row', () => {
    renderPage('proc-001', 'quotes');
    const section = screen.getByTestId('vendor-quotes');
    const quoteRows = Array.from(section.querySelectorAll('tr'));
    const chosenRow = quoteRows.find((row) => row.textContent?.includes('VQ-2602050001'));
    expect(chosenRow).toBeInTheDocument();
    expect(chosenRow).toHaveTextContent('$148,000');
    expect(chosenRow).toHaveTextContent('Synergy Systems');
    expect(within(chosenRow as HTMLElement).getByText('Selected')).toBeInTheDocument();
    expect(within(chosenRow as HTMLElement).getByText('Lowest price')).toBeInTheDocument();

    const higherQuoteRow = quoteRows.find((row) => row.textContent?.includes('VQ-2602050002'));
    expect(higherQuoteRow).toBeInTheDocument();
    expect(higherQuoteRow).toHaveTextContent('$152,000');
    expect(higherQuoteRow).toHaveTextContent('+$4,000');
    expect(within(higherQuoteRow as HTMLElement).queryByText('Selected')).not.toBeInTheDocument();
    expect(within(higherQuoteRow as HTMLElement).queryByText('Lowest price')).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// D2 — AC-805: role-gated cosmetic action bar (FR-PROC-006, UI gate)
// ---------------------------------------------------------------------------
describe('AC-805: role-gated transition actions (FR-PROC-006, UI gate)', () => {
  beforeEach(() => {
    detailState.isPending = false;
    detailState.isError = false;
    detailState.refetch = vi.fn();
  });

  it('AC-805: Engineer viewing Requested procurement is NOT offered Approve/Reject', () => {
    mockEffectiveRole = 'Engineer';
    detailState.data = { ...baseProcurement, status: 'Requested' };
    renderPage();
    expect(screen.queryByRole('button', { name: /approve/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reject/i })).not.toBeInTheDocument();
  });

  it('AC-805: Finance viewer IS offered Approve and Reject for Requested procurement', async () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    expect(screen.getByRole('button', { name: /approve/i })).toBeInTheDocument();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    expect(await screen.findByRole('menuitem', { name: 'Return' })).toBeInTheDocument();
  });

  it('AC-S20-001: the approver has one primary action with request and budget evidence on the page', async () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    const budgetEvidence = screen.getByRole('heading', { name: /budget impact/i });
    // The request's total sits in the budget impact, beside the budget it is measured against.
    const money = budgetEvidence.closest('section') as HTMLElement;
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Workstations for HQ')).toBeInTheDocument();
    expect(screen.getAllByText('PROC-2026-001').length).toBeGreaterThan(0);
    expect(within(money).getAllByText('$50,000').length).toBeGreaterThan(0);
    // The primary decision is in the shared record header.
    expect(within(header).getByRole('button', { name: 'Approve' }).className).toContain('bg-primary');
    expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(1);
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    expect(await screen.findByRole('menuitem', { name: 'Return' })).toBeInTheDocument();
    expect(await screen.findByRole('menuitem', { name: 'Cancel procurement' })).toBeInTheDocument();
    expect(budgetEvidence).toBeInTheDocument();
  });

  it('S05: an approver deciding a purchase for a project still in the pipeline sees its tender stage at the decision heading', () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other', project: { ...baseProcurement.project, status: 'Tender Submitted' } };
    renderPage();
    const heading = screen.getByRole('heading', { name: /budget impact/i }).parentElement as HTMLElement;
    expect(within(heading).getByText('Tender submitted')).toBeInTheDocument();
  });

  it('S05: a won, running project shows no tender stage', () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other', project: { ...baseProcurement.project, status: 'Ongoing Project' } };
    renderPage();
    const heading = screen.getByRole('heading', { name: /budget impact/i }).parentElement as HTMLElement;
    expect(within(heading).queryByText('Ongoing')).not.toBeInTheDocument();
    expect(within(heading).queryByText('Tender submitted')).not.toBeInTheDocument();
  });

  it('AC-S20-002: policy and separation-of-duties detail follows financial evidence without losing its explanation', () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    const evidence = screen.getByRole('heading', { name: /budget impact/i });
    const policy = screen.getByTestId('sod-ready-hint');
    expect(evidence.compareDocumentPosition(policy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(policy).toHaveTextContent(/requester cannot approve their own/i);
  });

  it('AC-805: no Approve/Reject for Draft status (not a legal transition from Draft)', () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Draft' };
    renderPage();
    expect(screen.queryByRole('button', { name: /approve/i })).not.toBeInTheDocument();
  });

  it('AC-805: Submit for approval (Draft → Requested) is offered to Engineer', () => {
    mockEffectiveRole = 'Engineer';
    detailState.data = { ...baseProcurement, status: 'Draft' };
    renderPage();
    expect(screen.getByRole('button', { name: /submit for approval/i })).toBeInTheDocument();
  });

  it('AC-805: Paid status shows no transition actions (terminal)', () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...paidProcurement };
    renderPage();
    expect(screen.queryByRole('button', { name: /approve/i })).not.toBeInTheDocument();
    // "Mark as Paid" is the lifecycle transition button (terminal state: must not appear).
    // Use an exact/anchored match to avoid colliding with "Add Payment" (record capture).
    expect(screen.queryByRole('button', { name: /mark as paid/i })).not.toBeInTheDocument();
  });

  it('item G: a destructive action is a quiet OUTLINE at rest; the solid red is only in the confirm dialog', async () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    const rejectBtn = await screen.findByRole('menuitem', { name: /return/i });
    // at rest: outline (background fill + input border), NOT the solid destructive fill
    // Reject remains in the overflow menu; its destructive confirmation is the actual action.
    await userEvent.click(rejectBtn);
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: /return/i });
    expect(confirm).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// D2 — AC-805: transition button wires to mutation (FR-PROC-006)
// ---------------------------------------------------------------------------
describe('AC-805: transition mutations called on action click', () => {
  beforeEach(() => {
    detailState.isPending = false;
    detailState.isError = false;
    detailState.refetch = vi.fn();
    mockTransition.mockClear();
    mockEffectiveRole = 'Finance';
  });

  it('AC-805: clicking Approve then confirming calls transition mutation with Approved', async () => {
    // Finance user, not the requester → allowed
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /approve/i }));
    // confirm-before-write: the mutation has NOT fired on the first click
    expect(mockTransition).not.toHaveBeenCalled();
    await confirmInDialog(/approve/i);
    await waitFor(() => expect(mockTransition).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'Approved' })
    ));
  });

  it('AC-805 / AC-IXD-WP-003: clicking Submit for approval (a routine forward step) fires the transition on a SINGLE click — no confirm (OD-UX-1)', async () => {
    mockEffectiveRole = 'Engineer';
    // AC-W3-D10: Submit is only enabled when ≥1 line item exists; give the fixture an item.
    detailState.data = {
      ...baseProcurement,
      status: 'Draft',
      total_value: 500, currency: 'USD',
      items: [{ id: 'it1', org_id: 'org-1', procurement_id: 'proc-001', name: 'Widget', description: null, quantity: 1, rate: 500, amount: 500 }],
    };
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /submit for approval/i }));
    // OD-UX-1: routine reversible forward steps are single-click + a toast, no modal.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(mockTransition).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'Requested' })
    ));
  });
});

// ---------------------------------------------------------------------------
// AC-805 / OD-PROC-1 — Approve/Reject optional notes input
// ---------------------------------------------------------------------------
describe('AC-805: Approve/Reject notes input (OD-PROC-1 optional Notes)', () => {
  beforeEach(() => {
    detailState.isPending = false;
    detailState.isError = false;
    detailState.refetch = vi.fn();
    mockTransition.mockClear();
    mockEffectiveRole = 'Finance';
  });

  it('AC-805: entering notes + Approve + confirm calls transition mutation with the notes argument', async () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    await userEvent.type(screen.getByTestId('procurement-notes-input'), 'Within budget — approved.');
    await userEvent.click(screen.getByRole('button', { name: /approve/i }));
    await confirmInDialog(/approve/i);
    await waitFor(() =>
      expect(mockTransition).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'Approved', notes: 'Within budget — approved.' })
      )
    );
  });

  it('AC-805 / #1578: Return confirm requires a reason, then passes it as the notes', async () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /return/i }));
    // Reject is destructive → alertdialog surface
    const dialog = await screen.findByRole('dialog');
    expect(mockTransition).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('button', { name: /return/i })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/reason for returning/i), 'Over budget.');
    await confirmInDialog(/return/i);
    await waitFor(() =>
      expect(mockTransition).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'Rejected', notes: 'Over budget.' })
      )
    );
  });

  it('AC-805: a failed procurement rejection keeps its trimmed reason for a successful retry', async () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    mockTransition.mockRejectedValueOnce(Object.assign(new Error('permission denied for table procurements'), { code: '42501' }));
    renderPage();
    await userEvent.type(screen.getByTestId('procurement-notes-input'), 'Approval-only note');
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /return/i }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('PROC-2026-001');
    expect(dialog).toHaveTextContent('Workstations for HQ');

    const reason = within(dialog).getByLabelText(/reason for returning/i);
    await userEvent.type(reason, '  Over budget.  ');
    await userEvent.click(within(dialog).getByRole('button', { name: /return/i }));

    const failedDialog = await screen.findByRole('dialog');
    expect(within(failedDialog).getByRole('alert')).toHaveTextContent("You don't have permission to do that.");
    expect(within(failedDialog).getByLabelText(/reason for returning/i)).toHaveValue('  Over budget.  ');

    await userEvent.click(within(failedDialog).getByRole('button', { name: /return/i }));
    await waitFor(() => expect(mockTransition).toHaveBeenCalledTimes(2));
    expect(mockTransition).toHaveBeenNthCalledWith(1, { to: 'Rejected', notes: 'Over budget.' });
    expect(mockTransition).toHaveBeenNthCalledWith(2, { to: 'Rejected', notes: 'Over budget.' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('AC-805: notes input is NOT shown when no Approve/Reject action is available', () => {
    detailState.data = { ...baseProcurement, status: 'Draft' };
    renderPage();
    expect(screen.queryByTestId('procurement-notes-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('procurement-notes-reveal')).not.toBeInTheDocument();
  });

  it('AC-805 / IxD: an approver can enter an optional note beside the approval action', () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    expect(screen.getByLabelText(/approval note \(optional\)/i)).toBe(screen.getByTestId('procurement-notes-input'));
  });
});

// ---------------------------------------------------------------------------
// D3 — Document trail renders numbers + receipt/invoice status
// (covered end-to-end by AC-816; verified here as part of D3)
// ---------------------------------------------------------------------------
describe('Document trail renders PR/VQ/PO/GR/VI numbers (AC-816 data)', () => {
  beforeEach(() => {
    detailState.isPending = false;
    detailState.isError = false;
    mockEffectiveRole = 'Finance';
  });

  it('renders PR number from an actual purchase_request record (I1: not the header column)', () => {
    // I1 (design-review): the stepper derives its PR ref from the purchase_request
    // record array, not the denormalized pr_number header column. The test now
    // requires an actual purchase_request row for the PR# to appear in the stepper.
    detailState.data = {
      ...baseProcurement,
      status: 'Requested',
      pr_number: 'PR-2606040001',
      purchase_requests: [
        {
          id: 'pr-rec-1',
          pr_number: 'PR-2606040001',
          status: 'Submitted',
          date: '2026-06-04',
          reference_number: null,
          amount: 50000,
          procurement_id: 'proc-001',
          org_id: 'org-1',
          created_at: '2026-06-04T00:00:00Z',
        },
      ],
    };
    renderPage();
    // PR# appears in the lifecycle bar stepper (from the purchase_request record).
    expect(screen.getAllByText('PR-2606040001').length).toBeGreaterThanOrEqual(1);
  });

  it('renders VQ number, PO number, GR number and status from Ordered procurement', () => {
    detailState.data = orderedProcurement;
    renderPage('proc-001', 'timeline');
    // Numbers may appear in both the doc-trail panel and the section body — use getAllByText
    expect(screen.getAllByText('PO-2601100001').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('VQ-2601100001').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('GR-2601100001').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Partial').length).toBeGreaterThanOrEqual(1);
  });

  it('AC-PR-019 one page shows the stage tracker, history, both IDs per record, without navigating away', async () => {
    mockEffectiveRole = 'Admin';
    detailState.data = {
      ...paidProcurement,
      purchase_requests: [
        { ...orderedProcurement.purchase_requests[0], pr_number: 'PR-2509100001', reference_number: 'REQ-2025-0142' },
      ],
      purchase_orders: [
        { ...orderedProcurement.purchase_orders[0], po_number: 'PO-2509200001', reference_number: 'PO-SV-2509-0142' },
      ],
      statusEvents: [
        { id: 'event-1', procurement_id: 'proc-001', from_status: 'Requested', to_status: 'Approved', actor_id: 'u-finance', notes: 'Within approved project budget', created_at: '2026-06-04T00:00:00Z', org_id: 'org-1', actor: { full_name: 'Finance User' } },
      ],
    };
    renderPage();

    expect(screen.getByTestId('procurement-stage-tracker')).toBeInTheDocument();
    const timeline = screen.getByTestId('procurement-timeline');
    expect(within(timeline).getAllByRole('listitem').length).toBeGreaterThan(0);

    // The Files tab is reached through the tab bar (navigation is stubbed here, so land on it by URL).
    await userEvent.click(screen.getByRole('tab', { name: /^Files/ }));
    expect(navigate).toHaveBeenCalledWith(expect.stringContaining('/procurement/proc-001/files'), expect.anything());
    cleanup();
    renderPage('proc-001', 'files');
    const ledger = await screen.findByTestId('procurement-ledger');
    expect(within(ledger).getByText('System #')).toBeInTheDocument();
    expect(within(ledger).getByText('External ref')).toBeInTheDocument();
    expect(within(ledger).getAllByText('PR-2509100001').length).toBeGreaterThanOrEqual(1);
    expect(within(ledger).getByText('REQ-2025-0142')).toBeInTheDocument();
    expect(within(ledger).getAllByText('PO-2509200001').length).toBeGreaterThanOrEqual(1);
    expect(within(ledger).getByText('PO-SV-2509-0142')).toBeInTheDocument();
    // Still the same case page (the shell never left it).
    expect(screen.getByTestId('record-header')).toBeInTheDocument();
  });

  it('renders VI number and status from Paid procurement', () => {
    detailState.data = paidProcurement;
    renderPage();
    expect(screen.getAllByText('VI-2601100001').length).toBeGreaterThanOrEqual(1);
  });

  it('renders total_value formatted and grouped, never raw (money never raw)', () => {
    detailState.data = { ...baseProcurement, total_value: 50000, currency: 'USD' };
    renderPage();
    // The total may appear in the budget evidence, which owns it at the request stage.
    expect(screen.getAllByText('$50,000').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('50000')).not.toBeInTheDocument();
  });

  it('renders procurement title in the header', () => {
    detailState.data = baseProcurement;
    renderPage();
    expect(screen.getByRole('heading', { name: /Workstations for HQ/i })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Additional branch coverage: mid-flow statuses
// ---------------------------------------------------------------------------
describe('Action bar covers mid-flow transitions', () => {
  beforeEach(() => {
    detailState.isPending = false;
    detailState.isError = false;
    mockEffectiveRole = 'Finance';
  });

  it('Received status offers Record supplier invoice for Finance', () => {
    detailState.data = { ...baseProcurement, status: 'Received', requested_by_id: 'u-other' };
    renderPage();
    expect(within(screen.getByTestId('record-header')).getByRole('button', { name: 'Record supplier invoice' })).toBeInTheDocument();
  });

  it('Vendor Invoiced status offers Record payment for Finance (not the approver)', () => {
    detailState.data = {
      ...baseProcurement,
      status: 'Vendor Invoiced',
      requested_by_id: 'u-other',
      approved_by_id: 'u-someone-else',
    };
    renderPage();
    expect(within(screen.getByTestId('record-header')).getByRole('button', { name: 'Record payment' })).toBeInTheDocument();
  });

  it('SoD-b: Record payment is NOT offered to the Finance user who approved the request', async () => {
    // current user is u-alice (Finance). They also approved → the RPC's SoD-b
    // ALWAYS rejects pay-by-approver, so the UI must not offer the action.
    mockEffectiveRole = 'Finance';
    detailState.data = {
      ...baseProcurement,
      status: 'Vendor Invoiced',
      requested_by_id: 'u-other',
      approved_by_id: 'u-alice',
    };
    renderPage();
    expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    await screen.findByRole('menu');
    expect(screen.queryByRole('menuitem', { name: /mark as paid/i })).not.toBeInTheDocument();
  });

  it('FR-PFE-005 payment-first: a Draft purchase with a recorded payment shows Mark as Paid to Finance, not to its approver', async () => {
    const withPayment = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-other', payments: [{ id: 'pay-1', status: 'Scheduled', amount: 100 }] };
    detailState.data = { ...withPayment, approved_by_id: 'u-someone-else' };
    const first = renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    expect(await screen.findByRole('menuitem', { name: /mark as paid/i })).toBeInTheDocument();
    first.unmount();
    detailState.data = { ...withPayment, approved_by_id: 'u-alice' };
    renderPage();
    const newHeader = screen.getByTestId('record-header');
    await userEvent.click(within(newHeader).getByRole('button', { name: /more procurement actions/i }));
    expect(screen.queryByRole('menuitem', { name: /mark as paid/i })).not.toBeInTheDocument();
  });

  it('a Draft purchase with no payment recorded has no secondary paid transition', async () => {
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-other', payments: [] };
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    await screen.findByRole('menu');
    expect(screen.queryByRole('menuitem', { name: /mark as paid/i })).not.toBeInTheDocument();
  });

  it('ADR-0093: a Requested purchase offers no record action; an approver is told to approve, the requester to wait', () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    const first = renderPage('proc-001', 'files');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(screen.queryByTestId('ledger-capture-open')).not.toBeInTheDocument();
    first.unmount();
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-alice' };
    renderPage('proc-001', 'files');
    expect(screen.getByTestId('procurement-holder')).toHaveTextContent('Held by project manager or Finance. Next: approve it or return it.');
    expect(screen.queryByTestId('ledger-capture-open')).not.toBeInTheDocument();
  });

  it.each([
    ['Draft', ['Purchase request', 'Quote request', 'Purchase order', 'Supplier invoice', 'Payment', 'Link from accounting system']],
    ['Vendor Quoted', ['Purchase request', 'Quote request', 'Purchase order', 'Supplier invoice', 'Payment', 'Add quotation', 'Link from accounting system']],
  ] as const)('AC-PFE-010: Finance capture in %s follows its role and sourcing stage', async (status, expected) => {
    detailState.data = { ...baseProcurement, status, requested_by_id: 'u-other' };
    renderPage('proc-001', 'files');
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    // Finance keeps its document rights; supplier quotations start after Request quotations.
    // It is neither the requester nor a receiver, so neither stage offers a receipt.
    const menu = await screen.findByRole('menu', { name: /more procurement actions/i });
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(expect.arrayContaining([...expected]));
    expect(within(menu).queryByRole('menuitem', { name: 'Receipt' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Supplier invoice' }));
    expect(screen.getByTestId('form-create-vi')).toBeInTheDocument();
  });

  it('D2 C1/C2: a goods receipt chosen as the first document is written through the page confirm, and only then reported', async () => {
    mockEffectiveRole = 'Project Manager';
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-other' };
    mockCreateReceipt.mockClear(); toast.mockClear();
    renderPage('proc-001', 'files');
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Receipt' }));
    await userEvent.click(screen.getByTestId('btn-save-gr'));
    // Staged, not written: nothing is created and nothing is toasted until the confirm.
    expect(mockCreateReceipt).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(await screen.findByText(/This records a complete goods receipt against procurement case/)).toBeInTheDocument();
    await confirmInDialog(/save gr/i);
    await waitFor(() => expect(mockCreateReceipt).toHaveBeenCalledTimes(1));
    expect(mockCreateReceipt).toHaveBeenCalledWith(expect.objectContaining({ status: 'Complete' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Goods receipt recorded', undefined, 'success'));
  });

  it('D2 C1/C2: a supplier invoice chosen as the first document is written through the page confirm, and only then reported', async () => {
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-other' };
    mockCreateInvoice.mockClear(); toast.mockClear();
    renderPage('proc-001', 'files');
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Supplier invoice' }));
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'exclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    await userEvent.click(screen.getByTestId('btn-save-vi'));
    expect(mockCreateInvoice).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    await confirmInDialog(/save supplier invoice/i);
    await waitFor(() => expect(mockCreateInvoice).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Supplier invoice recorded', undefined, 'success'));
  });

  it('AC-OPP-081 an Odoo org\'s picked taxes travel from the form, through the confirm, into the bill', async () => {
    setTaskOwnership([{ domain: 'procurement', externalTier: 'odoo' }]);
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-other' };
    mockCreateInvoice.mockClear();
    renderPage('proc-001', 'files');
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Supplier invoice' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'PPN 11%' }));
    await userEvent.click(screen.getByTestId('btn-save-vi'));
    await confirmInDialog(/save supplier invoice/i);
    await waitFor(() => expect(mockCreateInvoice).toHaveBeenCalledWith(expect.objectContaining({ taxIds: ['7'] })));
  });

  it('AC-OPP-090 saving a purchase order from the procurement capture form creates it', async () => {
    setTaskOwnership([{ domain: 'procurement', externalTier: 'odoo' }]);
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-other' };
    mockCreatePurchaseOrder.mockClear().mockResolvedValue({ id: 'po-new' });
    renderPage('proc-001', 'files');
    await chooseRecordKind('Purchase order');
    await userEvent.type(screen.getByTestId('purchase_order-ref-input'), 'PO-090');
    await userEvent.type(screen.getByTestId('purchase_order-amount-input'), '1000');
    await userEvent.click(screen.getByTestId('purchase_order-save-btn'));

    await waitFor(() => expect(mockCreatePurchaseOrder).toHaveBeenCalledWith(expect.objectContaining({
      referenceNumber: 'PO-090',
      status: 'Draft',
      amount: 1000,
    })));
    expect(screen.queryByTestId('form-capture-purchase_order')).not.toBeInTheDocument();
  });

  it('AC-OPP-080 what Odoo has not settled shows on the case\'s first screen, not only under the documents tab', async () => {
    setTaskOwnership([{ domain: 'procurement', externalTier: 'odoo' }]);
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-other' };
    odooPurchase.commands = [{ id: 'c1', kind: 'payment', state: 'held', lastError: null, updatedAt: new Date().toISOString(), actorUserId: 'someone-else' }];
    try {
      renderPage('proc-001');
      expect(await screen.findByTestId('odoo-case-status')).toHaveTextContent('Needs a decision');
    } finally { odooPurchase.commands = []; }
  });

  it('FR-SCA-051 routes the existing supplier-invoice form through the capped subcontract RPC', async () => {
    detailState.data = {
      ...baseProcurement,
      status: 'Vendor Invoiced',
      requested_by_id: 'u-other',
      is_subcontract: true,
      purchase_orders: [{ id: 'po-sub-1', procurement_id: 'proc-001', po_number: 'PO-SUB-1', status: 'Issued', date: '2026-10-20', amount: 10000, currency: 'IDR', org_id: 'org-1', created_at: '2026-10-20T00:00:00Z' }],
      invoices: [],
    };
    subcontractPosition.data = [{
      boq_item_id: 'boq-1', item_code: 'L1', description: 'Concrete', unit: 'm3', rate: 100,
      po_qty: 100, revision: 1, verified: 100, verified_not_on_po: 0, verified_at: null,
      disputed: 0, billed: 0, payable: 100,
    }];
    mockCreateInvoice.mockClear();
    mockCaptureSubcontractVendorInvoice.mockClear();
    renderPage('proc-001', 'files');
    await chooseRecordKind('Supplier invoice');
    const line = await screen.findByRole('textbox', { name: 'L1 Concrete' });
    await waitFor(() => expect(line).toHaveValue('100'));
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'exclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    await userEvent.click(screen.getByTestId('btn-save-vi'));
    await confirmInDialog(/save supplier invoice/i);

    await waitFor(() => expect(mockCaptureSubcontractVendorInvoice).toHaveBeenCalledWith(expect.objectContaining({
      amount: 10000,
      lines: [{ boqItemId: 'boq-1', quantity: 100, rate: 100 }],
    })));
    expect(mockCreateInvoice).not.toHaveBeenCalled();
  });

  it('an Engineer can record a receipt for their procurement but sees no Finance document kinds', async () => {
    mockEffectiveRole = 'Engineer';
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-alice' };
    renderPage('proc-001', 'files');
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    expect(await screen.findByRole('menuitem', { name: 'Receipt' })).toBeInTheDocument();
    await screen.findByRole('menu');
    expect(screen.queryByRole('menuitem', { name: 'Supplier invoice' })).toBeNull();
    await screen.findByRole('menu');
    expect(screen.queryByRole('menuitem', { name: 'Payment' })).toBeNull();
  });

  it('D2 C3: Mark as Paid is not offered on a purchase with nothing on it, and one line says why', () => {
    detailState.data = { ...baseProcurement, status: 'Vendor Invoiced', requested_by_id: 'u-other', approved_by_id: 'u-someone-else', total_value: 0, items: [], invoices: [] };
    renderPage();
    expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
    expect(screen.getByText('Add a line item or a document with an amount before marking this paid.')).toBeInTheDocument();
  });

  it('Quote Selected status shows Record order for Finance', () => {
    detailState.data = { ...baseProcurement, status: 'Quote Selected', requested_by_id: 'u-other' };
    renderPage();
    expect(within(screen.getByTestId('record-header')).getByRole('button', { name: 'Record order' })).toBeInTheDocument();
  });

  it('Rejected status shows Rework button for requester', () => {
    mockEffectiveRole = 'Engineer';
    detailState.data = { ...baseProcurement, status: 'Rejected', requested_by_id: 'u-alice' };
    renderPage();
    expect(within(screen.getByTestId('record-header')).getByRole('button', { name: 'Rework' })).toBeInTheDocument();
  });

  it('renders approval_notes when present', () => {
    detailState.data = { ...baseProcurement, status: 'Approved', statusEvents: [{ id: 'approved-note', procurement_id: 'proc-001', from_status: 'Requested', to_status: 'Approved', actor_id: 'u-alice', notes: 'Looks good.', created_at: '2026-06-05T00:00:00Z', org_id: 'org-1' }] };
    renderPage();
    expect(screen.getAllByText('Looks good.').length).toBeGreaterThan(0);
  });

  it('renders rejection_notes when present', () => {
    detailState.data = { ...baseProcurement, status: 'Rejected', statusEvents: [{ id: 'rejected-note', procurement_id: 'proc-001', from_status: 'Requested', to_status: 'Rejected', actor_id: 'u-alice', notes: 'Over budget.', created_at: '2026-06-05T00:00:00Z', org_id: 'org-1' }] };
    renderPage();
    expect(screen.getAllByText('Over budget.').length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// AC-806: RPC error surfaces in the UI (FR-PROC-003/004)
// ---------------------------------------------------------------------------
describe('AC-806: mutation error renders in UI', () => {
  beforeEach(() => {
    detailState.isPending = false;
    detailState.isError = false;
    mockEffectiveRole = 'Finance';
  });

  it('AC-806: shows the classified transition error inside the still-open confirm dialog', async () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    mockTransition.mockRejectedValueOnce(Object.assign(new Error('permission denied for table procurements'), { code: '42501' }));
    await userEvent.click(screen.getByRole('button', { name: /approve/i }));
    await confirmInDialog(/approve/i);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('alert')).toHaveTextContent("You don't have permission to do that.");
    mockTransition.mockResolvedValue(undefined);
  });
});

// ---------------------------------------------------------------------------
// P1/P2 — confirm severity + sub-task (b) error-code classification
// ---------------------------------------------------------------------------
describe('Confirm severity + error-code classified toast (P1/P2, sub-task b)', () => {
  beforeEach(() => {
    detailState.isPending = false;
    detailState.isError = false;
    mockEffectiveRole = 'Finance';
    mockTransition.mockClear().mockResolvedValue(undefined);
    toast.mockClear();
  });

  it('AC-PMC-008: a NULL-amount invoice falls back to the procurement total in the Paid confirmation', async () => {
    detailState.data = {
      ...baseProcurement,
      status: 'Vendor Invoiced',
      requested_by_id: 'u-other',
      approved_by_id: 'u-someone-else',
      total_value: 620,
      invoices: [{
        id: 'i-null', procurement_id: 'proc-001', vi_number: 'VI-NULL', status: 'Received',
        invoice_date: '2026-01-20', amount: null, tax_treatment: 'exclusive', tax_amount: null,
        withheld_amount: null, org_id: 'org-1', created_at: '2026-01-20T00:00:00Z',
      }],
    };
    renderPage();
    await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: 'Record payment' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('$620');
    expect(mockTransition).not.toHaveBeenCalled();
  });

  it('P1: a forward action (Mark as Paid) opens a DEFAULT-tone popover confirm', async () => {
    detailState.data = {
      ...baseProcurement,
      status: 'Vendor Invoiced',
      requested_by_id: 'u-other',
      approved_by_id: 'u-someone-else',
    };
    renderPage();
    await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: 'Record payment' }));
    // default tone => role="dialog", NOT alertdialog
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(mockTransition).not.toHaveBeenCalled();
  });

  it('P2: a destructive action (Cancel procurement) opens an alertdialog; only confirm fires the transition', async () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-alice' };
    renderPage();
    // requester (u-alice) may cancel a Requested PR (canCancel early). The page
    // terminal action reads "Cancel procurement" (double-negative cleanup, polish #2).
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Cancel procurement' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(mockTransition).not.toHaveBeenCalled();
    // commit button reads "Cancel procurement" (disambiguated from the dialog's own dismiss)
    await confirmInDialog(/cancel procurement/i);
    await waitFor(() =>
      expect(mockTransition).toHaveBeenCalledWith(expect.objectContaining({ to: 'Cancelled' })),
    );
  });

  it('sub-task b: a P0001 failure toasts the illegal-stage headline + verbatim detail', async () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    const e = Object.assign(new Error('illegal transition Requested→Approved'), { code: 'P0001' });
    mockTransition.mockRejectedValueOnce(e);
    await userEvent.click(screen.getByRole('button', { name: /approve/i }));
    await confirmInDialog(/approve/i);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "That move isn't allowed from the current stage.",
        expect.stringContaining('illegal transition'),
        'warning',
      ),
    );
  });

  it('sub-task b: a 42501 failure toasts the not-permitted (SoD) headline', async () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    const e = Object.assign(new Error('permission denied for transition_procurement'), { code: '42501' });
    mockTransition.mockRejectedValueOnce(e);
    await userEvent.click(screen.getByRole('button', { name: /approve/i }));
    await confirmInDialog(/approve/i);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "You don't have permission to do that.",
        // AC-ERR-002: the SoD-specific copy, not Postgres's own "permission denied for
        // transition_procurement" — an internal function name is not product copy.
        'Your role does not allow this change. Ask an administrator if you think it should.',
        'warning',
      ),
    );
  });
});

// ---------------------------------------------------------------------------
// D3 — GR creation panel (AC-816 UI support)
// ---------------------------------------------------------------------------
describe('GR creation panel (D3, AC-816 UI support)', () => {
  beforeEach(() => {
    detailState.isPending = false;
    detailState.isError = false;
    // AC-AUTHZ (0018): GR creation authority = requester OR PM (not Finance).
    // Tests that exercise the GR form use PM role or make the user the requester.
    mockEffectiveRole = 'Project Manager';
    mockCreateReceipt.mockClear();
    mockCreateReceipt.mockResolvedValue({ id: 'r-new' });
  });

  it('offers a receipt capture for PM on Received status', async () => {
    detailState.data = { ...baseProcurement, status: 'Received', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    await chooseRecordKind('Receipt');
    expect(screen.getByTestId('form-create-gr')).toBeInTheDocument();
  });

  it('offers a receipt capture for PM on Ordered status', async () => {
    detailState.data = { ...baseProcurement, status: 'Ordered', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    expect(await screen.findByRole('menuitem', { name: 'Receipt' })).toBeInTheDocument();
  });

  it('does NOT expose another requester’s receipt capture to an Engineer', () => {
    mockEffectiveRole = 'Engineer';
    detailState.data = { ...baseProcurement, status: 'Received', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    expect(screen.getByTestId('procurement-no-access')).toBeInTheDocument();
  });

  it('AC-OPP-090 mints a new command intent after a confirmed receipt before a bill is captured', async () => {
    mockEffectiveRole = 'Admin';
    setTaskOwnership([{ domain: 'procurement', externalTier: 'odoo' }]);
    detailState.data = { ...baseProcurement, status: 'Ordered', requested_by_id: 'u-other', receipts: [], invoices: [] };
    mockCreateReceipt.mockClear();
    mockCreateInvoice.mockClear();
    renderPage('proc-001', 'files');

    await chooseRecordKind('Receipt');
    await userEvent.click(screen.getByTestId('btn-save-gr'));
    await confirmInDialog(/save gr/i);
    await waitFor(() => expect(mockCreateReceipt).toHaveBeenCalledTimes(1));
    const receiptIntent = mockCreateReceipt.mock.calls[0][0].intent;
    act(() => { detailState.data = { ...detailState.data, status: 'Received' }; });

    await chooseRecordKind('Supplier invoice');
    await userEvent.click(screen.getByTestId('btn-save-vi'));
    await confirmInDialog(/save supplier invoice/i);
    await waitFor(() => expect(mockCreateInvoice).toHaveBeenCalledTimes(1));
    const invoiceIntent = mockCreateInvoice.mock.calls[0][0].intent;

    expect(receiptIntent?.idempotencyKey).toEqual(expect.any(String));
    expect(invoiceIntent?.idempotencyKey).toEqual(expect.any(String));
    expect(invoiceIntent?.idempotencyKey).not.toBe(receiptIntent?.idempotencyKey);
  });

  // AC-AUTHZ: GR form mirrors the Ordered→Received authority — requester OR PM, not Finance.
  it('AC-AUTHZ: an Engineer requester can choose a receipt capture', async () => {
    mockEffectiveRole = 'Engineer';
    // u-alice is the mocked currentUser — making them the requester.
    detailState.data = { ...baseProcurement, status: 'Ordered', requested_by_id: 'u-alice', receipts: [], invoices: [] };
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    expect(await screen.findByRole('menuitem', { name: 'Receipt' })).toBeInTheDocument();
  });

  it('AC-AUTHZ: Finance does NOT see the receipt capture (Finance excluded from Ordered→Received authority)', async () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Ordered', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    await screen.findByRole('menu');
    expect(screen.queryByRole('menuitem', { name: 'Receipt' })).toBeNull();
  });

  it('clicking Create GR shows the form', async () => {
    detailState.data = { ...baseProcurement, status: 'Received', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    await chooseRecordKind('Receipt');
    expect(screen.getByTestId('form-create-gr')).toBeInTheDocument();
    expect(screen.getByTestId('gr-status-select')).toBeInTheDocument();
  });

  it('P3: submitting GR form opens a confirm; createReceipt fires only on confirm', async () => {
    detailState.data = { ...baseProcurement, status: 'Received', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    await chooseRecordKind('Receipt');
    await userEvent.click(screen.getByTestId('btn-save-gr'));
    // confirm-before-write: not fired yet
    expect(mockCreateReceipt).not.toHaveBeenCalled();
    await confirmInDialog(/save gr/i);
    await waitFor(() =>
      expect(mockCreateReceipt).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'Complete' })
      )
    );
  });

  it('F2-27 keeps a failed staged receipt confirmation open and reuses its command intent on retry', async () => {
    detailState.data = { ...baseProcurement, status: 'Received', requested_by_id: 'u-other', receipts: [], invoices: [] };
    mockCreateReceipt
      .mockRejectedValueOnce(Object.assign(new Error('This receipt cannot be recorded yet.'), { code: 'P0001' }))
      .mockResolvedValueOnce({ id: 'r-new' });
    renderPage();
    await chooseRecordKind('Receipt');
    await userEvent.type(screen.getByTestId('gr-ref-input'), 'GR-RETRY');
    await userEvent.click(screen.getByTestId('btn-save-gr'));
    let dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /save GR/i }));

    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('This receipt cannot be recorded yet.');
    expect(screen.getByTestId('form-create-gr')).toBeInTheDocument();
    const firstIntent = mockCreateReceipt.mock.calls[0][0].intent;

    await userEvent.click(within(dialog).getByRole('button', { name: /save GR/i }));
    await waitFor(() => expect(mockCreateReceipt).toHaveBeenCalledTimes(2));
    expect(mockCreateReceipt.mock.calls[1][0].intent).toEqual(firstIntent);
    expect(screen.queryByTestId('form-create-gr')).not.toBeInTheDocument();
  });

  it('F2-05 keeps capture values when the user tries Cancel or route Back', async () => {
    detailState.data = { ...baseProcurement, status: 'Received', requested_by_id: 'u-other', receipts: [], invoices: [] };
    navigate.mockClear();
    renderPage();
    await chooseRecordKind('Receipt');
    await userEvent.type(screen.getByTestId('gr-ref-input'), 'GR-KEEP');
    const form = screen.getByTestId('form-create-gr');

    await userEvent.click(within(form).getByRole('button', { name: /^Cancel$/i }));
    let dialog = await screen.findByRole('dialog', { name: 'Discard your changes?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByTestId('gr-ref-input')).toHaveValue('GR-KEEP');

    fireEvent.click(screen.getByTestId('mobile-back-bar').querySelector('button')!);
    dialog = await screen.findByRole('dialog', { name: 'Discard your changes?' });
    expect(navigate).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));
    expect(screen.getByTestId('gr-ref-input')).toHaveValue('GR-KEEP');
  });

  it('cancelling GR form hides the form', async () => {
    detailState.data = { ...baseProcurement, status: 'Received', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    await chooseRecordKind('Receipt');
    // The form Cancel is a type="button" without danger styling — find it within the form
    const form = screen.getByTestId('form-create-gr');
    const cancelBtns = screen.getAllByRole('button', { name: /^Cancel$/i });
    // The form-level Cancel button is inside the form; click it
    const formCancelBtn = cancelBtns.find((btn) => form.contains(btn));
    await userEvent.click(formCancelBtn!);
    expect(screen.queryByTestId('form-create-gr')).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// D3 — VI creation panel (AC-816 UI support)
// ---------------------------------------------------------------------------
describe('VI creation panel (D3, AC-816 UI support)', () => {
  beforeEach(() => {
    detailState.isPending = false;
    detailState.isError = false;
    orgDefault.value = 'exclusive';
    mockEffectiveRole = 'Finance';
    mockCreateInvoice.mockClear();
    mockCreateInvoice.mockResolvedValue({ id: 'i-new' });
  });

  it('offers a supplier invoice capture for Finance on an invoiced procurement', async () => {
    detailState.data = { ...baseProcurement, status: 'Vendor Invoiced', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    await chooseRecordKind('Supplier invoice');
    expect(screen.getByTestId('form-create-vi')).toBeInTheDocument();
  });

  it('does NOT expose another requester’s supplier invoice capture to an Engineer', () => {
    mockEffectiveRole = 'Engineer';
    detailState.data = { ...baseProcurement, status: 'Vendor Invoiced', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    expect(screen.getByTestId('procurement-no-access')).toBeInTheDocument();
  });

  it('clicking Create VI shows the form', async () => {
    detailState.data = { ...baseProcurement, status: 'Vendor Invoiced', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    await chooseRecordKind('Supplier invoice');
    expect(screen.getByTestId('form-create-vi')).toBeInTheDocument();
    expect(screen.getByTestId('vi-status-select')).toBeInTheDocument();
  });

  it('P4: submitting VI form opens a confirm; createInvoice fires only on confirm', async () => {
    detailState.data = { ...baseProcurement, status: 'Vendor Invoiced', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    await chooseRecordKind('Supplier invoice');
    // #505: stating the tax treatment + amount is now part of recording a vendor invoice.
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'inclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '450');
    await userEvent.click(screen.getByTestId('btn-save-vi'));
    expect(mockCreateInvoice).not.toHaveBeenCalled();
    await confirmInDialog(/save supplier invoice/i);
    await waitFor(() =>
      expect(mockCreateInvoice).toHaveBeenCalledWith(
        // #505: the staged tax facts survive the confirm hop and reach the mutation.
        expect.objectContaining({ status: 'Received', taxTreatment: 'inclusive', taxAmount: 450 })
      )
    );
  });

  it('#505: the VI form cannot be saved until a tax treatment is chosen', async () => {
    // ⚑ The org states nothing readable. Since #548 (OD-TAX-1) the control opens pre-selected to
    // the org default, so this is the one route left to an UNANSWERED treatment — and the #505
    // guard behind it is unchanged and still refuses the write.
    orgDefault.value = undefined;
    detailState.data = { ...baseProcurement, status: 'Vendor Invoiced', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    await chooseRecordKind('Supplier invoice');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    expect(screen.getByTestId('btn-save-vi')).toBeDisabled();
    await userEvent.click(screen.getByTestId('btn-save-vi'));
    // No confirm dialog, no write: the incomplete invoice never leaves the form.
    expect(mockCreateInvoice).not.toHaveBeenCalled();
  });

  it('cancelling VI form hides the form', async () => {
    detailState.data = { ...baseProcurement, status: 'Vendor Invoiced', requested_by_id: 'u-other', receipts: [], invoices: [] };
    renderPage();
    await chooseRecordKind('Supplier invoice');
    // Two "Cancel" buttons now (GR and VI) — use getAllByRole and click the VI one (last)
    const cancelBtns = screen.getAllByRole('button', { name: /^Cancel$/i });
    await userEvent.click(cancelBtns[cancelBtns.length - 1]);
    expect(screen.queryByTestId('form-create-vi')).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// CRUD slice — line items / quotations / select-quote / header-edit / documents
// (AC-PROC-002..005). Verifies the sections wire in + gate by status/role.
// ---------------------------------------------------------------------------
const draftByAlice = {
  ...baseProcurement,
  status: 'Draft' as const,
  requested_by_id: 'u-alice', // u-alice is the mocked currentUser → requester
  items: [
    {
      id: 'it1', org_id: 'org-1', procurement_id: 'proc-001',
      name: 'Welding wire', description: null, quantity: 10, rate: 50, amount: 500,
    },
  ],
};

describe('CRUD slice: line items, quotations, header-edit, documents (AC-PROC-002..005)', () => {
  beforeEach(() => {
    detailState.data = draftByAlice;
    detailState.isPending = false;
    detailState.isError = false;
    docsState.data = [];
    docsState.isPending = false;
    docsState.isError = false;
    mockEffectiveRole = 'Project Manager';
    mockUpdateHeader.mockClear();
    mockCreateItem.mockClear();
    mockDeleteItem.mockClear();
    mockSelectQuote.mockClear();
    mockCreateDocument.mockClear();
  });

  it('AC-PROC-003: line items section renders the editable add-row while Draft for the requester', () => {
    renderPage('proc-001', 'items');
    expect(screen.getByTestId('line-items-section')).toBeInTheDocument();
    expect(screen.getByTestId('line-item-add-row')).toBeInTheDocument();
    expect(screen.getByText('Welding wire')).toBeInTheDocument();
  });

  it('keeps external item values read-only when the case has external evidence', async () => {
    setTaskOwnership([{ domain: 'procurement', externalTier: 'erpnext' }]);
    itemEligibility.data = false;
    renderPage('proc-001', 'items');
    await userEvent.click(screen.getByRole('button', { name: /edit welding wire/i }));
    expect(screen.getByLabelText(/edit quantity for welding wire/i)).toBeDisabled();
    expect(screen.getByLabelText(/edit unit price for welding wire/i)).toBeDisabled();
    expect(screen.getByLabelText(/edit description for welding wire/i)).toBeEnabled();
    expect(screen.getByTestId('line-item-add-row')).toBeInTheDocument();
  });

  it('keeps values read-only while a case command is being submitted', async () => {
    setTaskOwnership([{ domain: 'procurement', externalTier: 'erpnext' }]);
    recordPush.status = 'pushing';
    renderPage('proc-001', 'items');
    await userEvent.click(screen.getByRole('button', { name: /edit welding wire/i }));
    expect(screen.getByLabelText(/edit quantity for welding wire/i)).toBeDisabled();
    expect(screen.getByLabelText(/edit unit price for welding wire/i)).toBeDisabled();
  });

  it('AC-PROC-003: line items are READ-ONLY once the PR leaves Draft (no add-row)', () => {
    detailState.data = { ...draftByAlice, status: 'Approved' as const };
    renderPage('proc-001', 'items');
    expect(screen.getByTestId('line-items-section')).toBeInTheDocument();
    expect(screen.queryByTestId('line-item-add-row')).toBeNull();
  });

  it('AC-PROC-002: the Draft-header edit affordance shows for the requester while Draft', async () => {
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    expect(await screen.findByTestId('edit-header')).toBeInTheDocument();
  });

  it('offers header editing to the Engineer requester', async () => {
    mockEffectiveRole = 'Engineer';
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    expect(await screen.findByTestId('edit-header')).toBeInTheDocument();
  });

  it('lets an Engineer requester save a Draft header', async () => {
    mockEffectiveRole = 'Engineer';
    mockUpdateHeader.mockResolvedValue(undefined);
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    fireEvent.click(await screen.findByTestId('edit-header'));
    const form = screen.getByTestId('header-edit-card');
    await userEvent.clear(within(form).getByLabelText(/Title/));
    await userEvent.type(within(form).getByLabelText(/Title/), 'Updated request');
    await userEvent.click(within(form).getByRole('button', { name: /save/i }));
    expect(mockUpdateHeader).toHaveBeenCalledWith(expect.objectContaining({ title: 'Updated request' }));
  });

  it('keeps the header editor open and does not report a denied save as successful', async () => {
    mockEffectiveRole = 'Engineer';
    mockUpdateHeader.mockRejectedValueOnce({ code: '42501', message: 'denied' });
    toast.mockClear();
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    fireEvent.click(await screen.findByTestId('edit-header'));
    const form = screen.getByTestId('header-edit-card');
    await userEvent.clear(within(form).getByLabelText(/Title/));
    await userEvent.type(within(form).getByLabelText(/Title/), 'Updated request');
    await userEvent.click(within(form).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(mockUpdateHeader).toHaveBeenCalled());
    expect(screen.getByTestId('header-edit-card')).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalledWith('Procurement updated', 'Header saved', 'success');
  });

  it('AC-PROC-002: header-edit is HIDDEN for a non-requester (record-scoped gate)', async () => {
    // Edit is scoped to Draft/Rejected AND requester/Admin — a non-requester PM must not see it.
    detailState.data = { ...draftByAlice, requested_by_id: 'u-someone-else' };
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    expect(screen.queryByTestId('edit-header')).toBeNull();
  });

  it('AC-PROC-004: the Select-quote action shows at Vendor Quoted for a sourcing role', () => {
    detailState.data = {
      ...baseProcurement,
      status: 'Vendor Quoted' as const,
      requested_by_id: 'u-other',
      quotations: [
        {
          id: 'q2', org_id: 'org-1', procurement_id: 'proc-001', vendor_id: 'v2',
          total_amount: 2944, currency: 'USD', vq_number: 'VQ-2', is_selected: false, reference: null,
          received_date: '2026-06-01', file_url: null,
        },
      ],
    };
    renderPage('proc-001', 'quotes');
    // VendorQuotesTab renders desktop + mobile branches so there may be 2 buttons.
    expect(screen.getAllByRole('button', { name: /select quote vq-2/i }).length).toBeGreaterThanOrEqual(1);
  });

  it('AC-PROC-005: the Files tab renders the case ledger for a manager (capture affordance shown)', () => {
    // Slice 2: ProcurementDocumentsSection → ProcurementLedger (case ledger DataTable).
    // The 'documents-section' testid is replaced by 'procurement-ledger'; the 'add-document'
    // testid (old metadata form) is replaced by 'ledger-capture-row'.
    renderPage('proc-001', 'files');
    expect(screen.getByTestId('procurement-ledger')).toBeInTheDocument();
    // canManageFiles (PM = MASTER_DATA write) → capture row shows
    expect(screen.getByTestId('ledger-capture-row')).toBeInTheDocument();
  });

  describe('#1671 the Void bill control follows who owns the books', () => {
    const subcontractBill = () => {
      detailState.data = {
        ...baseProcurement,
        status: 'Vendor Invoiced',
        is_subcontract: true,
        purchase_orders: [{ id: 'po-1', po_number: 'PO-1', amount: 62000, currency: 'USD', status: 'Issued', created_at: '2026-06-01T00:00:00Z', org_id: 'org-1', procurement_id: 'proc-001' }],
        invoices: [{ id: 'invoice-1', procurement_id: 'proc-001', po_id: 'po-1', vi_number: 'VI-1', amount: 62000, currency: 'USD', status: 'Received', invoice_date: '2026-06-02', created_at: '2026-06-02T00:00:00Z', org_id: 'org-1', voided_at: null, external_ref: null, erp_docstatus: null, erp_cancelled_at: null, tax_treatment: 'exclusive' }],
      };
    };
    const rowMenu = () => screen.getAllByRole('button', { name: 'Row actions' })[0];

    it('is offered where PMO owns the books (no active external binding)', async () => {
      mockEffectiveRole = 'Finance';
      orgBinding.bound = false;
      subcontractBill();
      renderPage('proc-001', 'files');
      await userEvent.click(rowMenu());
      expect(await screen.findByRole('menuitem', { name: 'Void bill' })).toBeInTheDocument();
    });

    it.each<[boolean | null, string]>([[true, 'an active external binding'], [null, 'an unknown binding state']])('is not rendered with %s (%s)', async (bound) => {
      mockEffectiveRole = 'Finance';
      orgBinding.bound = bound;
      subcontractBill();
      renderPage('proc-001', 'files');
      const menus = screen.queryAllByRole('button', { name: 'Row actions' });
      if (menus.length > 0) await userEvent.click(menus[0]);
      expect(screen.queryByRole('menuitem', { name: 'Void bill' })).toBeNull();
    });
  });

  it('AC-PROC-005: an Engineer sees the redacted document timeline without financial amounts', () => {
    mockEffectiveRole = 'Engineer';
    detailState.data = {
      ...baseProcurement,
      status: 'Vendor Invoiced',
      requested_by_id: 'u-alice',
      invoices: [{ id: 'invoice-1', procurement_id: 'proc-001', vi_number: 'VI-1', amount: 62000, currency: 'USD', status: 'Received', invoice_date: '2026-06-02', created_at: '2026-06-02T00:00:00Z', org_id: 'org-1' }],
      payments: [{ id: 'payment-1', procurement_id: 'proc-001', amount: 12000, currency: 'USD', status: 'Paid', date: '2026-06-03', created_at: '2026-06-03T00:00:00Z', org_id: 'org-1' }],
    };
    renderPage('proc-001', 'files');
    expect(screen.getByTestId('procurement-timeline')).toBeInTheDocument();
    expect(screen.getByText('VI-1')).toBeInTheDocument();
    expect(screen.getByText('Invoices and payments are handled by Finance.')).toBeInTheDocument();
    expect(screen.queryByText('$62,000')).toBeNull();
    expect(screen.queryByText('$12,000')).toBeNull();
    expect(screen.queryByTestId('ledger-capture-row')).toBeNull();
  });

  it('AC-PROC-003: an Engineer requester CAN edit their own Draft line items', () => {
    mockEffectiveRole = 'Engineer';
    renderPage('proc-001', 'items');
    // u-alice is the requester AND the mocked currentUser → the add-row shows for the Engineer requester.
    expect(screen.getByTestId('line-item-add-row')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// UI-POLISH — One-Blue + copy disambiguation + no-access deep-link
// ---------------------------------------------------------------------------
describe('UI-POLISH: procurement detail surface refinements', () => {
  beforeEach(() => {
    detailState.isPending = false;
    detailState.isError = false;
    detailState.error = null;
    detailState.refetch = vi.fn();
    mockTransition.mockClear();
    mockEffectiveRole = 'Finance';
  });

  it('UIP-009: a Requested procurement shows its Purchase Request status in the record header', () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    expect(within(screen.getByTestId('record-header')).getByText('Requested', { exact: true })).toBeInTheDocument();
  });

  // #2437: the header holds the status badge AND the money band, so a figure label must never repeat the status word.
  const statusWordCount = (word: string) => {
    const header = screen.getByTestId('record-header');
    const walker = document.createTreeWalker(header, NodeFilter.SHOW_TEXT);
    let count = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if ((node.textContent ?? '').trim().toLowerCase() === word.toLowerCase()) count += 1;
    }
    return count;
  };
  const request = { id: 'pr-1', procurement_id: 'proc-001', pr_number: 'PR-1', amount: 50000, currency: 'USD', status: 'Submitted', created_at: '2026-06-01T00:00:00Z', org_id: 'org-1' };
  const invoice = { id: 'invoice-1', procurement_id: 'proc-001', vi_number: 'VI-1', amount: 50000, currency: 'USD', status: 'Received', invoice_date: '2026-06-02', created_at: '2026-06-02T00:00:00Z', org_id: 'org-1' };
  const payment = { id: 'payment-1', procurement_id: 'proc-001', amount: 50000, currency: 'USD', status: 'Paid', date: '2026-06-03', created_at: '2026-06-03T00:00:00Z', org_id: 'org-1' };
  it.each([
    ['Requested', 'Requested', { purchase_requests: [request] }],
    ['Approved', 'Approved', { purchase_requests: [request] }],
    ['Vendor Invoiced', 'Supplier invoice', { purchase_requests: [request], invoices: [invoice] }],
    ['Paid', 'Paid', { purchase_requests: [request], invoices: [invoice], payments: [payment] }],
  ] as const)('the header names the %s status once: the badge, never again as a money label (#2437)', (status, word, records) => {
    detailState.data = { ...baseProcurement, status, requested_by_id: 'u-other', ...records };
    renderPage();
    expect(screen.getByTestId('procurement-money-summary')).toBeInTheDocument();
    expect(statusWordCount(word)).toBe(1);
  });

  it('in Bahasa the header names the Paid status once (#2437)', async () => {
    const { default: i18next } = await import('i18next');
    const { I18nextProvider } = await import('react-i18next');
    const { readFileSync } = await import('node:fs');
    const load = (lng: string, ns: string) => JSON.parse(readFileSync(`public/locales/${lng}/${ns}.json`, 'utf8'));
    const i18n = i18next.createInstance();
    await i18n.init({
      lng: 'id', fallbackLng: 'en', ns: ['common', 'status', 'procurementRecord'], defaultNS: 'common',
      resources: Object.fromEntries(['en', 'id'].map((lng) => [lng, { common: load(lng, 'common'), status: load(lng, 'status'), procurementRecord: load(lng, 'procurementRecord') }])),
      interpolation: { escapeValue: false },
    });
    detailState.data = { ...baseProcurement, status: 'Paid', requested_by_id: 'u-other', purchase_requests: [request], invoices: [invoice], payments: [payment] };
    render(
      <QueryClientTestProvider><I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/procurement/proc-001']}>
          <Routes><Route path="/procurement/:procurementId" element={<ProcurementDetails />} /></Routes>
        </MemoryRouter>
      </I18nextProvider></QueryClientTestProvider>,
    );
    expect(within(screen.getByTestId('procurement-status-badge')).getByText('Dibayar')).toBeInTheDocument();
    expect(statusWordCount('Dibayar')).toBe(1);
  });

  it('AC-CONFIRM-001: Reject opens the existing destructive confirm without changing status', async () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /^Return$/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /^Return$/ })).toBeVisible();
    expect(mockTransition).not.toHaveBeenCalled();
    expect(screen.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Requested');
    await userEvent.click(within(dialog).getByRole('button', { name: /cancel/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mockTransition).not.toHaveBeenCalled();
    expect(screen.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Requested');
  });

  it('polish#1: Reject is available from the overflow menu', async () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    expect(await screen.findByRole('menuitem', { name: /^return$/i })).toBeInTheDocument();
  });

  // Polish #2 — the three "Cancel"s disambiguate: page action = "Cancel procurement",
  // and the confirm dialog's dismiss = "Keep request" (not "Cancel").
  it('polish#2: the PR cancel confirm dismiss reads "Keep request", not "Cancel"', async () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-alice' };
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Cancel procurement' }));
    const dialog = await screen.findByRole('alertdialog');
    // dismiss is the non-destructive button: "Keep request"
    expect(within(dialog).getByRole('button', { name: /^keep procurement$/i })).toBeInTheDocument();
    // the dialog must NOT carry a bare "Cancel" dismiss (the double-negative tell)
    expect(within(dialog).queryByRole('button', { name: /^cancel$/i })).toBeNull();
  });

  it('polish#2: "Keep procurement" dismisses the dialog WITHOUT firing the transition', async () => {
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-alice' };
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: /more procurement actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Cancel procurement' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /^keep procurement$/i }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(mockTransition).not.toHaveBeenCalled();
  });

  // Polish #3 — an Engineer deep-linking a record they cannot read (RLS no-rows,
  // PGRST116) gets a clear "no access" state, not a blank main area or a raw error.
  it('polish#3: a no-access (PGRST116) record renders a "no access" gate, not a generic error', () => {
    mockEffectiveRole = 'Engineer';
    detailState.isError = true;
    detailState.error = Object.assign(new Error('no rows'), { code: 'PGRST116' });
    detailState.data = undefined;
    renderPage();
    const gate = screen.getByTestId('procurement-no-access');
    expect(gate).toBeInTheDocument();
    expect(gate).toHaveTextContent(/don.?t have access to this record/i);
    // it must NOT fall through to the generic "Couldn't load" transient-error state
    expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
  });

  it('polish#3: a genuine transient error (no PGRST116 code) still shows the retry error state', () => {
    detailState.isError = true;
    detailState.error = new Error('network down');
    detailState.data = undefined;
    renderPage();
    expect(screen.queryByTestId('procurement-no-access')).toBeNull();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });
});

// Case-reference register (#1020) has its own tests; isolate it from the details-page harness.
vi.mock('@/src/hooks/useErpPurchaseLinks', () => ({
  useLinkedErpDocuments: () => linkedDocsState,
  useUnlinkErpDocument: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useLinkErpDocuments: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/hooks/useErpJournalLines', () => import('@/pages/__tests__/helpers/erpJournalLinesMock'));
vi.mock('@/src/hooks/useOdoo', () => ({
  useMasterRecords: () => ({ data: { rows: [{ external_id: '7', name: 'PPN 11%', code: null, attrs: {} }], total: 1 }, isError: false }),
  useMasterSummary: () => ({ data: { asOf: new Date().toISOString() } }),
}));
const odooPurchase = vi.hoisted(() => ({ commands: [] as unknown[] }));
vi.mock('@/src/hooks/useOdooPurchase', () => ({
  useOdooPurchaseCommands: () => ({ data: odooPurchase.commands, isError: false }),
  useOdooUnreachable: () => ({ unreachable: false, lastOkAt: null }),
  useResolveHeldPayment: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/hooks/useOdooRevenue', () => ({
  useOdooRevenueCommands: () => ({ data: [], isError: false }),
  useResolveHeldRevenueCommand: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/hooks/useProcurementGates', () => import('@/pages/__tests__/helpers/procurementGatesMock'));
vi.mock('@/src/hooks/useErpPurchases', () => ({ useErpOrphans: () => ({ data: [], isError: false, isPending: false }) }));
vi.mock('@/src/hooks/useProcurementMicrosoftReferences', () => ({ useProcurementMicrosoftReferences: () => ({ query: { data: [] } }) }));
vi.mock('@/pages/procurement/ProcurementMicrosoftReferences', () => ({ ProcurementMicrosoftReferences: () => null }));
const poSettingsMock = vi.hoisted(() => ({
  data: { enabled: false, signatureBlocks: [], authorisedCollectors: [] },
}));
vi.mock('@/src/hooks/usePurchaseOrderSettings', () => ({
  usePurchaseOrderSettings: () => poSettingsMock,
}));

describe('0349: approved-amount ceiling and quote re-route (AC-SEC-220/221)', () => {
  const invoicedOver = {
    ...baseProcurement,
    status: 'Vendor Invoiced' as const,
    requested_by_id: 'u-other',
    approved_by_id: 'u-approver',
    approved_total_value: 1000,
    paymentCeiling: { ok: false, reason: 'vendor bill exceeds approved amount', billedNet: 1200, approvedAmount: 1000 },
    paymentEligibility: 'allowed',
  };
  beforeEach(() => {
    detailState.isPending = false;
    detailState.isFetching = false;
    detailState.isError = false;
    mockEffectiveRole = 'Finance';
    mockApproveAmount.mockClear();
    mockSelectQuote.mockClear();
    toast.mockClear();
  });

  it('requires a current approval decision while confirming', async () => {
    detailState.data = invoicedOver;
    const view = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Approve higher amount' }));
    const refresh = () => view.rerender(<QueryClientTestProvider><MemoryRouter initialEntries={['/procurement/proc-001']}><Routes><Route path="/procurement/:procurementId" element={<ProcurementDetails />} /></Routes></MemoryRouter></QueryClientTestProvider>);
    detailState.isFetching = true; refresh();
    expect(screen.getByText('Checking approval eligibility…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    detailState.isFetching = false; detailState.isError = true; refresh();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(mockApproveAmount).not.toHaveBeenCalled();
    detailState.isError = false; detailState.data = { ...invoicedOver, paymentEligibility: 'routing' }; refresh();
    expect(screen.queryByRole('button', { name: 'Approve higher amount' })).not.toBeInTheDocument();
    expect(screen.getByText('A designated approver must approve the higher amount.')).toBeInTheDocument();
    detailState.data = invoicedOver; refresh();
    fireEvent.click(screen.getByRole('button', { name: 'Approve higher amount' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(mockApproveAmount).toHaveBeenCalledWith(1200));
  });

  it('AC-SEC-220: a blocked payment explains the overage and lets an eligible approver approve the billed amount', async () => {
    detailState.data = invoicedOver;
    renderPage();
    expect(screen.getByTestId('payment-ceiling-note')).toHaveTextContent('Billed amount exceeds the approved amount by');
    fireEvent.click(screen.getByRole('button', { name: 'Approve higher amount' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(mockApproveAmount).toHaveBeenCalledWith(1200));
  });

  it('uses the server decision to explain why a bill recorder cannot approve', () => {
    detailState.data = { ...invoicedOver, paymentEligibility: 'bill_recorder' };
    renderPage();
    expect(screen.queryByRole('button', { name: 'Approve higher amount' })).toBeNull();
    expect(screen.getByText('The person who recorded the bill cannot approve the higher amount.')).toBeInTheDocument();
  });

  it('AC-SEC-220: the requester sees the explanation but no approval action', () => {
    detailState.data = { ...invoicedOver, requested_by_id: 'u-alice' };
    renderPage();
    expect(screen.getByTestId('payment-ceiling-note')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve higher amount' })).toBeNull();
  });

  it('AC-SEC-220: an Engineer cannot open another requester’s procurement or see its payment ceiling', () => {
    mockEffectiveRole = 'Engineer';
    detailState.data = invoicedOver;
    renderPage();
    expect(screen.getByTestId('procurement-no-access')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve higher amount' })).toBeNull();
  });

  it('AC-SEC-220: a refused higher-amount approval surfaces a classified message', async () => {
    mockApproveAmount.mockRejectedValueOnce(Object.assign(new Error('separation of duties: the bill recorder cannot approve the billed amount'), { code: '42501' }));
    detailState.data = invoicedOver;
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Approve higher amount' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.any(String), expect.anything(), 'warning'));
  });

  it('AC-SEC-220: within the approved amount there is no ceiling message', async () => {
    detailState.data = { ...invoicedOver, paymentCeiling: { ok: true, reason: null, billedNet: 900, approvedAmount: 1000 } };
    renderPage();
    expect(screen.queryByTestId('payment-ceiling-note')).toBeNull();
  });

  const quoted = (amount: number) => ({
    ...baseProcurement,
    status: 'Vendor Quoted' as const,
    requested_by_id: 'u-other',
    approved_total_value: 1000,
    quotations: [{
      id: 'q9', org_id: 'org-1', procurement_id: 'proc-001', vendor_id: 'v2',
      total_amount: amount, currency: 'USD', vq_number: 'VQ-9', is_selected: false, reference: null,
      received_date: '2026-06-01', file_url: null,
    }],
  });
  const selectFirstQuote = async () => {
    fireEvent.click(screen.getAllByRole('button', { name: /select quote vq-9/i })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Select quote' }));
    await waitFor(() => expect(mockSelectQuote).toHaveBeenCalledWith('q9'));
  };

  it('AC-SEC-221: selecting a quote above the approved amount says the request went back for approval', async () => {
    detailState.data = quoted(1500);
    renderPage('proc-001', 'quotes');
    await selectFirstQuote();
    await waitFor(() => expect(toast).toHaveBeenCalledWith(
      'Quote selected',
      'The quote is above the approved amount, so the procurement went back for approval.',
      'success',
    ));
  });

  it('AC-SEC-221: selecting a quote within the approved amount still reports Quote Selected', async () => {
    detailState.data = quoted(900);
    renderPage('proc-001', 'quotes');
    await selectFirstQuote();
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Quote selected', 'The procurement advanced to Quote Selected', 'success'));
  });
});

describe('AC-1404: procurement detail composition and role-safe actions', () => {
  beforeEach(() => {
    detailState.data = { ...baseProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    linkedDocsState.data = [];
    mockEffectiveRole = 'Finance';
  });

  it('AC-1404: Finance sees one filled Record payment action on an invoiced procurement', () => {
    detailState.data = {
      ...baseProcurement,
      status: 'Vendor Invoiced',
      requested_by_id: 'u-other',
      invoices: [{ id: 'invoice-1', procurement_id: 'proc-001', vi_number: 'VI-1', amount: 62000, currency: 'USD', status: 'Received', invoice_date: '2026-06-02', created_at: '2026-06-02T00:00:00Z', org_id: 'org-1' }],
    };
    renderPage();

    const headerAction = within(screen.getByTestId('record-header')).getByRole('button', { name: 'Record payment' });
    expect(headerAction.className).toMatch(/bg-primary/);
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeInTheDocument();
  });

  it('#2955: the Files ledger payment button and the page action carry different names', () => {
    detailState.data = {
      ...baseProcurement,
      status: 'Vendor Invoiced',
      requested_by_id: 'u-other',
      invoices: [{ id: 'invoice-1', procurement_id: 'proc-001', vi_number: 'VI-1', amount: 62000, currency: 'USD', status: 'Received', invoice_date: '2026-06-02', created_at: '2026-06-02T00:00:00Z', org_id: 'org-1' }],
    };
    renderPage('proc-001', 'files');

    expect(screen.getAllByRole('button', { name: 'Record payment' })).toHaveLength(1);
    expect(screen.getByTestId('ledger-capture-open')).toHaveAccessibleName('Add payment record');
  });

  it('AC-1404: an approver sees Approve and the approval-limit line, while the requester sees a waiting note', () => {
    detailState.data = {
      ...baseProcurement,
      requested_by_id: 'u-other',
      approvalRoute: { procurementId: 'proc-001', route: 'project', reason: 'within_budget', approvers: [{ id: 'u-alice', fullName: 'Alice Manager' }], requestAmount: 50000, lineBudget: 100000, lineUsed: 50000 },
    };
    renderPage();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(screen.getAllByText('Within your limit').length).toBeGreaterThan(0);

    detailState.data = { ...baseProcurement, requested_by_id: 'u-alice' };
    renderPage();
    expect(screen.getAllByTestId('procurement-holder').at(-1)!).toHaveTextContent('Held by project manager or Finance. Next: approve it or return it.');
  });

  it('AC-1404: Engineer sees no supplier-invoice or payment amounts', () => {
    mockEffectiveRole = 'Engineer';
    detailState.data = {
      ...baseProcurement,
      status: 'Vendor Invoiced',
      requested_by_id: 'u-alice',
      invoices: [{ id: 'invoice-1', procurement_id: 'proc-001', vi_number: 'VI-1', amount: 62000, currency: 'USD', status: 'Received', invoice_date: '2026-06-02', created_at: '2026-06-02T00:00:00Z', org_id: 'org-1' }],
      payments: [{ id: 'payment-1', procurement_id: 'proc-001', amount: 12000, currency: 'USD', status: 'Paid', date: '2026-06-03', created_at: '2026-06-03T00:00:00Z', org_id: 'org-1' }],
    };
    renderPage();

    expect(screen.getByText('Invoices and payments are handled by Finance.')).toBeInTheDocument();
    expect(screen.queryByText('$62,000')).toBeNull();
    expect(screen.queryByText('$12,000')).toBeNull();
  });

  it('AC-1404: timeline orders a linked accounting-system invoice and an approval note by date', () => {
    linkedDocsState.data = [{ id: 'erp-invoice-1', doctype: 'Purchase Invoice', name: 'ACC-INV-1', docDate: '2026-06-05', grandTotal: 62000, outstandingAmount: 62000 }];
    detailState.data = {
      ...baseProcurement,
      statusEvents: [{ id: 'event-1', procurement_id: 'proc-001', from_status: 'Requested', to_status: 'Approved', actor_id: 'u-finance', notes: 'Within approved project budget', created_at: '2026-06-04T00:00:00Z', org_id: 'org-1', actor: { full_name: 'Finance User' } }],
    };
    renderPage('proc-001', 'timeline');

    const rows = screen.getAllByTestId('procurement-timeline-row');
    const noteRow = rows.findIndex((row) => row.textContent?.includes('Within approved project budget'));
    const invoiceRow = rows.findIndex((row) => row.textContent?.includes('ACC-INV-1'));
    expect(noteRow).toBeGreaterThanOrEqual(0);
    expect(invoiceRow).toBeGreaterThan(noteRow);
    expect(rows[invoiceRow]).toHaveTextContent('from accounting system');
  });

  it('AC-1404: ?record=receipt opens the receipt capture form on arrival', () => {
    detailState.data = { ...orderedProcurement, requested_by_id: 'u-alice' };
    renderPage('proc-001', 'timeline', '?record=receipt');

    expect(screen.getByTestId('form-create-gr')).toBeInTheDocument();
  });

  it('AC-1404: a Project Manager can open only a procurement for a project they manage', () => {
    mockEffectiveRole = 'Project Manager';
    detailState.data = { ...baseProcurement, requested_by_id: 'u-other' };
    const first = renderPage();
    expect(screen.getByTestId('record-header')).toBeInTheDocument();

    first.unmount();
    detailState.data = { ...baseProcurement, requested_by_id: 'u-other', project: { ...baseProcurement.project, project_manager_id: 'u-someone-else' } };
    renderPage();
    expect(screen.getByTestId('procurement-no-access')).toBeInTheDocument();
  });

  it('SEC-RS-1: a Project Manager opens an overhead procurement they raised (no project)', () => {
    mockEffectiveRole = 'Project Manager';
    detailState.data = { ...baseProcurement, status: 'Draft', project_id: null, project: null, requested_by_id: 'u-alice' };
    renderPage();
    expect(screen.queryByTestId('procurement-no-access')).toBeNull();
    expect(screen.getByTestId('record-header')).toBeInTheDocument();
  });

  it("SEC-RS-1: a Project Manager opens their own procurement on another manager's project", () => {
    mockEffectiveRole = 'Project Manager';
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-alice', project: { ...baseProcurement.project, project_manager_id: 'u-someone-else' } };
    renderPage();
    expect(screen.queryByTestId('procurement-no-access')).toBeNull();
    expect(screen.getByTestId('record-header')).toBeInTheDocument();
  });

  it("SEC-RS-1: a Project Manager still cannot open a colleague's overhead procurement", () => {
    mockEffectiveRole = 'Project Manager';
    detailState.data = { ...baseProcurement, project_id: null, project: null, requested_by_id: 'u-other' };
    renderPage();
    expect(screen.getByTestId('procurement-no-access')).toBeInTheDocument();
  });
});

describe('Procurement detail restructure fixes', () => {
  beforeEach(() => {
    detailState.data = { ...baseProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    detailState.error = null;
    linkedDocsState.data = [];
    mockEffectiveRole = 'Finance';
  });

  it('shows a skipped request stage and an unknown requested amount when an order exists', () => {
    detailState.data = {
      ...orderedProcurement,
      status: 'Vendor Invoiced',
      total_value: 110500,
      purchase_requests: [],
      purchase_orders: [
        { ...orderedProcurement.purchase_orders[0], id: 'po-first', po_number: 'PO-2609020001', amount: 84000, date: '2025-09-02', created_at: '2025-09-02T00:00:00Z' },
        { ...orderedProcurement.purchase_orders[0], id: 'po-second', po_number: 'PO-2609180002', amount: 26500, date: '2025-09-18', created_at: '2025-09-18T00:00:00Z' },
      ],
      receipts: [],
      invoices: [],
      payments: [],
    };

    renderPage();

    const tracker = screen.getByTestId('procurement-stage-tracker');
    const requestLabel = within(tracker).getByText('Request');
    expect(requestLabel).toHaveClass('text-muted-foreground');
    expect(within(tracker).getByText('No purchase request: started at the order')).toBeInTheDocument();
    expect(within(tracker).getByText(/2 Sep/)).toBeInTheDocument();

    // No request was recorded, so the money card draws no Requested figure (and never the order total in its place).
    const money = screen.getByTestId('procurement-money-summary');
    expect(within(money).queryByText('Requested')).not.toBeInTheDocument();
    expect(within(money).getByText('$110,500')).toBeInTheDocument();   // the order total, labelled Ordered
  });

  it('draws no figure for an empty ordered, invoiced, or paid amount, and never a zero', () => {
    renderPage();

    const money = screen.getByTestId('procurement-money-summary');
    for (const kind of ['Order total', 'Invoiced', 'Payments']) expect(within(money).queryByText(kind)).not.toBeInTheDocument();
    expect(money).not.toHaveTextContent('$0');
  });

  it('shows the engineer approval wait in the header', () => {
    mockEffectiveRole = 'Engineer';
    detailState.data = { ...baseProcurement };

    renderPage();

    const header = screen.getByTestId('record-header');
    expect(within(header).getByTestId('procurement-holder')).toHaveTextContent('Held by project manager or Finance. Next: approve it or return it.');
    expect(within(header).getByTestId('procurement-holder')).toHaveTextContent('Only project manager or Finance can do this.');
    expect(screen.queryByTestId('sod-ready-hint')).toBeNull();
  });

  it('shows the raised event and the complete status progression in the timeline', () => {
    detailState.data = {
      ...baseProcurement,
      status: 'Paid',
      statusEvents: [
        { id: 'submitted', procurement_id: 'proc-001', from_status: 'Draft', to_status: 'Requested', actor_id: 'u-alice', notes: null, created_at: '2026-06-04T01:00:00Z', org_id: 'org-1', actor: { full_name: 'Alice Manager' } },
        { id: 'approved', procurement_id: 'proc-001', from_status: 'Requested', to_status: 'Approved', actor_id: 'u-finance', notes: 'Budget approved', created_at: '2026-06-05T01:00:00Z', org_id: 'org-1', actor: { full_name: 'Finance User' } },
        { id: 'returned', procurement_id: 'proc-001', from_status: 'Requested', to_status: 'Rejected', actor_id: 'u-finance', notes: 'Choose a supplier first', created_at: '2026-06-06T01:00:00Z', org_id: 'org-1', actor: { full_name: 'Finance User' } },
        { id: 'cancelled', procurement_id: 'proc-001', from_status: 'Approved', to_status: 'Cancelled', actor_id: 'u-alice', notes: 'Project cancelled', created_at: '2026-06-07T01:00:00Z', org_id: 'org-1', actor: { full_name: 'Alice Manager' } },
        { id: 'paid', procurement_id: 'proc-001', from_status: 'Vendor Invoiced', to_status: 'Paid', actor_id: 'u-finance', notes: null, created_at: '2026-06-08T01:00:00Z', org_id: 'org-1', actor: { full_name: 'Finance User' } },
      ],
    };

    renderPage('proc-001', 'timeline');

    const rows = screen.getAllByTestId('procurement-timeline-row');
    expect(rows).toHaveLength(6);
    expect(rows[0]).toHaveTextContent('Procurement raised');
    expect(rows[0]).toHaveTextContent('Alice Manager');
    expect(rows[0]).toHaveTextContent('4 Jun');
    expect(screen.getByText('Submitted for approval')).toBeInTheDocument();
    expect(screen.getByText('Approved')).toBeInTheDocument();
    expect(screen.getByText('Returned or rejected')).toBeInTheDocument();
    expect(screen.getByText('Choose a supplier first')).toBeInTheDocument();
    expect(screen.getByText('Cancelled')).toBeInTheDocument();
    expect(rows[5]).toHaveTextContent('Paid');
  });

  describe('JOB-PU24 things that exist but were not found', () => {
    it('the requester is told who a request goes to, not just that it waits', () => {
      detailState.data = {
        ...baseProcurement, requested_by_id: 'u-alice',
        approvalRoute: { procurementId: 'proc-001', route: 'org', reason: 'within_budget', approvers: [{ id: 'u-ed', fullName: 'Edi Direktur' }], requestAmount: 60000000, lineBudget: null, lineUsed: null },
      };
      renderPage();
      expect(screen.getByTestId('procurement-holder')).toHaveTextContent('Held by Edi Direktur, senior approver. Next: approve it or return it.');
    });

    it('the printable purchase order is a visible action beside the order, not only inside the More menu', () => {
      poSettingsMock.data = { enabled: true, signatureBlocks: [], authorisedCollectors: [] };
      detailState.data = { ...baseProcurement, purchase_orders: [{ id: 'po-101', po_number: 'PO-101' } as never] };
      renderPage('proc-001');
      expect(screen.getByTestId('print-purchase-order-inline')).toBeInTheDocument();
    });

    it('when printing is off, the order says why and which role turns it on', () => {
      poSettingsMock.data = { enabled: false, signatureBlocks: [], authorisedCollectors: [] };
      detailState.data = { ...baseProcurement, purchase_orders: [{ id: 'po-101', po_number: 'PO-101' } as never] };
      renderPage('proc-001');
      expect(screen.queryByTestId('print-purchase-order-inline')).toBeNull();
      expect(screen.getByTestId('po-print-off')).toHaveTextContent(/An Admin turns it on in Administration, Purchasing rules, Purchase order printing/);
    });
  });

  describe('AC-POP-001 / AC-POP-002: purchase order print action in ProcurementDetails', () => {
    it('AC-POP-002: when PO print is disabled, more menu does not include Print purchase order', async () => {
      poSettingsMock.data = { enabled: false, signatureBlocks: [], authorisedCollectors: [] };
      detailState.data = {
        ...baseProcurement,
        purchase_orders: [{ id: 'po-101', po_number: 'PO-101' } as never],
      };
      renderPage('proc-001');
      const trigger = await screen.findByRole('button', { name: /more procurement actions/i });
      await userEvent.click(trigger);
      expect(screen.queryByTestId('print-purchase-order')).toBeNull();
    });

    it('keeps print in the menu when an eligible state decision is primary', async () => {
      mockEffectiveRole = 'Project Manager';
      poSettingsMock.data = { enabled: true, signatureBlocks: [], authorisedCollectors: [] };
      detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-alice', purchase_orders: [{ id: 'po-101', po_number: 'PO-101' } as never] };
      renderPage('proc-001');
      expect(screen.getByRole('button', { name: /submit for approval/i })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: /more procurement actions/i }));
      expect(await screen.findByRole('menuitem', { name: 'Print purchase order' })).toBeVisible();
    });

    it('AC-POP-001: when PO print is enabled and no decision exists, print is primary', async () => {
      poSettingsMock.data = { enabled: true, signatureBlocks: [], authorisedCollectors: [] };
      detailState.data = {
        ...baseProcurement,
        purchase_orders: [{ id: 'po-101', po_number: 'PO-101' } as never],
      };
      renderPage('proc-001');
      expect(await screen.findByTestId('print-purchase-order-inline')).toBeInTheDocument();
    });
  });
});

// #1122 Waiting 3: an Ordered purchase (the delivery/receipt wait, NOT a BAST) is assigned to the people the database's
// receipt list names, instead of advertising every Finance/Executive.
describe('AC-WAIT-071/073: who an Ordered purchase is assigned to', () => {
  it('reads the receipt route only while the purchase is Ordered, and only for someone who cannot record the receipt', () => {
    mockEffectiveRole = 'Engineer';
    detailState.data = { ...baseProcurement, requested_by_id: 'u-other' };
    renderPage();
    expect(receiptWaiting.calls.at(-1)).toEqual(['delivery_record', 'proc-001', false]);

    detailState.data = { ...orderedProcurement, requested_by_id: 'u-other' };
    renderPage();
    expect(receiptWaiting.calls.at(-1)).toEqual(['delivery_record', 'proc-001', true]);

    // The people who can record it themselves never see the line, so the route is not read for them.
    mockEffectiveRole = 'Project Manager';
    renderPage();
    expect(receiptWaiting.calls.at(-1)).toEqual(['delivery_record', 'proc-001', false]);

    // Viewing as an Engineer changes nothing: the line and its read both follow the real role, so an Admin never sees it.
    mockEffectiveRole = 'Engineer'; mockRealRole = 'Admin';
    renderPage();
    expect(receiptWaiting.calls.at(-1)).toEqual(['delivery_record', 'proc-001', false]);
    expect(screen.queryByTestId('procurement-holder')).toBeNull();
    mockRealRole = null;
    mockEffectiveRole = 'Finance';
  });

  it('renders exactly the people the receipt list names, with their actual roles', () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...orderedProcurement, requested_by_id: 'u-other' };
    receiptWaiting.data = {
      approvers: [
        { id: 'u-admin', name: 'Ada Admin', role: 'Admin' },
        { id: 'u-req', name: 'Oscar Requester', role: 'Engineer' },
        { id: 'u-pm', name: 'Pia PM', role: 'Project Manager' },
      ],
      routeKind: 'delivery_record',
    };
    renderPage();
    expect(screen.getByTestId('procurement-holder')).toHaveTextContent('Held by Ada Admin or Oscar Requester or Pia PM, Admin or Engineer or Project Manager. Next: record the receipt.');
  });

  it('does not repeat the wait for the requester who already has the receipt action', () => {
    detailState.data = { ...orderedProcurement, requested_by_id: 'u-alice' };
    receiptWaiting.data = { approvers: [{ id: 'u-alice', name: 'Alice Manager', role: 'Engineer' }], routeKind: 'delivery_record' };
    renderPage();
    expect(screen.queryByTestId('procurement-holder')).toBeNull();
  });

  it('says nothing while the route is still being read', () => {
    detailState.data = { ...orderedProcurement, requested_by_id: 'u-other' };
    receiptWaiting.isPending = true;
    renderPage();
    expect(screen.queryByTestId('procurement-holder')).toBeNull();
  });

  it('says nothing rather than inventing a person when the route names nobody', () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...orderedProcurement, requested_by_id: 'u-other' };
    receiptWaiting.data = { approvers: [], routeKind: 'delivery_record' };
    renderPage();
    expect(screen.queryByTestId('procurement-holder')).toBeNull();
  });

  it('offers a retry when the route could not be read', async () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...orderedProcurement, requested_by_id: 'u-other' };
    receiptWaiting.isError = true;
    renderPage();
    const header = screen.getByTestId('record-header');
    await userEvent.click(within(header).getByRole('button', { name: 'Retry' }));
    expect(receiptWaiting.refetch).toHaveBeenCalled();
  });
});

it('withholds incomplete detail figures and retries failed accounting documents', async () => {
  mockEffectiveRole = 'Finance';
  Object.assign(detailState, { data: orderedProcurement, isPending: false, isError: false, error: null });
  linkedDocsState.isError = true;
  renderPage();
  expect(screen.getByText('Linked accounting documents could not be loaded.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
  expect(linkedDocsState.refetch).toHaveBeenCalled();
});

it('withholds detail figures while linked accounting documents are loading', () => {
  mockEffectiveRole = 'Finance';
  Object.assign(detailState, { data: orderedProcurement, isPending: false, isError: false, error: null });
  linkedDocsState.isPending = true;
  renderPage();
  expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
  expect(screen.queryByTestId('procurement-money-summary')).not.toBeInTheDocument();
});

describe('E13 ENG-5 a requester sees where the request stands (partly)', () => {
  it('sends a start and a done once for the requester of a request past Draft', () => {
    resetJobTap();
    mockEffectiveRole = 'Engineer';
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-alice' };
    renderPage();
    expect(jobTap()).toEqual(['started:ENG-5', 'done:ENG-5']);
  });

  it('sends nothing for a Draft, or for a person who is not the requester', () => {
    resetJobTap();
    mockEffectiveRole = 'Engineer';
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-alice' };
    renderPage();
    cleanup();
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Requested', requested_by_id: 'u-other' };
    renderPage();
    expect(jobTap()).toEqual([]);
  });
});


describe('AP-2 real payment page boundaries', () => {
  beforeEach(() => {
    resetJobTap();
    ap2Test.realMutations = true;
    ap2Test.transition.mockReset().mockResolvedValue(undefined);
    vi.spyOn(repositories.procurement, 'transition').mockImplementation((...args) => ap2Test.transition(...args));
    ap2Test.createPayment.mockReset().mockResolvedValue({ id: 'payment-1' });
    detailState.isPending = false;
    detailState.isError = false;
    detailState.data = { ...baseProcurement, status: 'Vendor Invoiced', requested_by_id: 'u-other', approved_by_id: 'u-someone-else' };
    mockEffectiveRole = 'Finance';
    vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
  });
  afterEach(() => { ap2Test.realMutations = false; vi.restoreAllMocks(); });
  const events = () => vi.mocked(analyticsClient.capture).mock.calls.filter(([name, props]) => (name === 'user_job_started' || name === 'user_job_done') && (props as { job_id?: string }).job_id === 'AP-2');
  const openConfirmation = async () => { await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: 'Record payment' })); return screen.findByRole('dialog'); };
  const openCapture = async () => { await chooseRecordKind('Payment'); return screen.findByTestId('form-capture-payment'); };

  it('starts again when the payment capture is cancelled then reopened', async () => {
    renderPage();
    await openCapture();
    await userEvent.click(screen.getByTestId('payment-cancel-btn'));
    await openCapture();
    expect(events()).toEqual([['user_job_started', { job_id: 'AP-2' }], ['user_job_started', { job_id: 'AP-2' }]]);
  });

  it('starts again when the mark-paid dialog is cancelled then reopened', async () => {
    renderPage();
    const dialog = await openConfirmation();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await openConfirmation();
    expect(events()).toEqual([['user_job_started', { job_id: 'AP-2' }], ['user_job_started', { job_id: 'AP-2' }]]);
    expect(ap2Test.transition).not.toHaveBeenCalled();
  });

  it('starts a fresh attempt after a saved capture and cancelled confirmation', async () => {
    renderPage();
    await openCapture();
    await userEvent.type(screen.getByTestId('payment-ref-input'), 'reference');
    await userEvent.type(screen.getByTestId('payment-amount-input'), '100');
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    await waitFor(() => expect(screen.queryByTestId('form-capture-payment')).not.toBeInTheDocument());
    const dialog = await openConfirmation();
    expect(events()).toHaveLength(1);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await openConfirmation();
    expect(events()).toEqual([['user_job_started', { job_id: 'AP-2' }], ['user_job_started', { job_id: 'AP-2' }]]);
  });

  it('keeps the start and command identity when a capture save fails and is retried', async () => {
    ap2Test.createPayment.mockRejectedValueOnce(new Error('refused'));
    renderPage();
    await openCapture();
    await userEvent.type(screen.getByTestId('payment-ref-input'), 'reference');
    await userEvent.type(screen.getByTestId('payment-amount-input'), '100');
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    await screen.findByTestId('record-capture-error');
    expect(events()).toEqual([['user_job_started', { job_id: 'AP-2' }]]);
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    await waitFor(() => expect(ap2Test.createPayment).toHaveBeenCalledTimes(2));
    expect(ap2Test.createPayment.mock.calls[0][0].intent).toEqual(ap2Test.createPayment.mock.calls[1][0].intent);
    await waitFor(() => expect(screen.queryByTestId('form-capture-payment')).not.toBeInTheDocument());
    const dialog = await openConfirmation();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark as Paid' }));
    await waitFor(() => expect(events()).toHaveLength(2));
    expect(events()).toEqual([['user_job_started', { job_id: 'AP-2' }], ['user_job_done', { job_id: 'AP-2', duration_ms: expect.any(Number) }]]);
  });

  it.each([true, false])('preserves the capture start through confirmation and a successful or failed transition: %s', async (ok) => {
    if (!ok) ap2Test.transition.mockRejectedValueOnce(new Error('refused'));
    renderPage();
    await openCapture();
    await userEvent.type(screen.getByTestId('payment-ref-input'), 'reference');
    await userEvent.type(screen.getByTestId('payment-amount-input'), '100');
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    await waitFor(() => expect(ap2Test.createPayment).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId('form-capture-payment')).not.toBeInTheDocument());
    const dialog = await openConfirmation();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark as Paid' }));
    await waitFor(() => expect(ap2Test.transition).toHaveBeenCalledTimes(1));
    expect(ap2Test.transition).toHaveBeenCalledWith('proc-001', 'Paid', undefined);
    if (ok) await waitFor(() => expect(events()).toHaveLength(2));
    else await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Mark as Paid' })).toBeEnabled());
    expect(events()).toEqual(ok ? [['user_job_started', { job_id: 'AP-2' }], ['user_job_done', { job_id: 'AP-2', duration_ms: expect.any(Number) }]] : [['user_job_started', { job_id: 'AP-2' }]]);
    if (!ok) {
      await userEvent.click(within(dialog).getByRole('button', { name: 'Mark as Paid' }));
      await waitFor(() => expect(ap2Test.transition).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(events()).toEqual([['user_job_started', { job_id: 'AP-2' }], ['user_job_done', { job_id: 'AP-2', duration_ms: expect.any(Number) }]]));
    }
  });
});

describe('the Paid step of a purchase with a direct bill and a fast track bill', () => {
  const bill = (id: string, payment_request_id: string | null) => ({ id, procurement_id: 'proc-001', payment_request_id, vi_number: id, reference_number: id, amount: 1000, tax_amount: 0, tax_treatment: 'exclusive', withheld_amount: 0, withheld_pph_type: null, voided_at: null, status: 'Received', invoice_date: '2026-06-02', created_at: '2026-06-02T00:00:00Z', org_id: 'org-1' });
  const markPaid = async (may_choose_tax: boolean) => {
    fastTrack.bills = [{ invoice_id: 'b2', procurement_id: 'proc-001', request_id: 'r2', number: 'R-2', tax_confirmed: false, estimated_withheld: null, estimated_withheld_type: null, may_choose_tax }];
    renderPage();
    await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: 'Record payment' }));
    const dialog = await screen.findByRole('dialog');
    return { dialog, confirm: within(dialog).getByRole('button', { name: 'Mark as Paid' }) };
  };
  beforeEach(() => {
    ap2Test.realMutations = true;
    ap2Test.transition.mockReset().mockResolvedValue(undefined);
    fastTrack.saveTax.mockReset().mockResolvedValue(undefined);
    vi.spyOn(repositories.procurement, 'transition').mockImplementation((...args) => ap2Test.transition(...args));
    detailState.isPending = false;
    detailState.isError = false;
    detailState.data = { ...baseProcurement, status: 'Vendor Invoiced', requested_by_id: 'u-other', approved_by_id: 'u-someone-else', invoices: [bill('b1', null), bill('b2', 'r2')], payments: [] };
    mockEffectiveRole = 'Finance';
  });
  afterEach(() => { ap2Test.realMutations = false; fastTrack.bills = []; vi.restoreAllMocks(); });

  it('needs no tax from a person who may not pay the fast track bill', async () => {
    const { dialog, confirm } = await markPaid(false);
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
    await userEvent.click(confirm);
    await waitFor(() => expect(ap2Test.transition).toHaveBeenCalledWith('proc-001', 'Paid', undefined));
    expect(fastTrack.saveTax).not.toHaveBeenCalled();
  });
  it('saves the tax first when the person may pay the fast track bill', async () => {
    const { dialog, confirm } = await markPaid(true);
    expect(confirm).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('radio', { name: 'None' }));
    await userEvent.click(confirm);
    await waitFor(() => expect(ap2Test.transition).toHaveBeenCalled());
    expect(fastTrack.saveTax).toHaveBeenCalledWith({ invoiceId: 'b2', withheldType: null, withheldAmount: 0 });
    expect(fastTrack.saveTax.mock.invocationCallOrder[0]).toBeLessThan(ap2Test.transition.mock.invocationCallOrder[0]);
  });
});

describe('procurement record header: held line, key facts, hidden figures', () => {
  it('shows the project, supplier and total as key facts and the requester as holder of a draft', () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-other', requested_by: { full_name: 'Rina Requester' }, total_value: 1500, currency: 'USD' };
    renderPage();
    const header = within(screen.getByTestId('record-header'));
    expect(header.getByTestId('procurement-holder')).toHaveTextContent('Held by Rina Requester. Next: submit it for approval.');
    expect(header.getByText('Project')).toBeVisible();
    expect(header.getByText('Supplier')).toBeVisible();
    expect(header.getByTestId('procurement-total-fact')).toHaveTextContent('1,500');
    expect(header.queryByTestId('record-header-hidden-line')).toBeNull();
    // The stages are a flat band with no card of their own, and the meta line joins its parts with a dot.
    const band = screen.getByTestId('procurement-stage-row');
    expect(band.className).not.toMatch(/border|rounded/);
    expect(within(screen.getByTestId('record-meta')).getByText('·')).toBeInTheDocument();
  });

  it('names the supplier and total once in the hidden-figure line when the role cannot see prices, and draws neither', () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-other', requested_by: { full_name: 'Rina Requester' } };
    setPricesHidden(true, true);
    try {
      renderPage();
      const header = within(screen.getByTestId('record-header'));
      expect(header.getByTestId('record-header-hidden-line')).toHaveTextContent('2 figures hidden for your role: Supplier, Total value · Ask an administrator for access');
      expect(header.queryByTestId('procurement-total-fact')).toBeNull();
      expect(header.getByText('Project')).toBeVisible();
    } finally { setPricesHidden(false, true); }
  });

  it('shows History in the header, reading the purchase history with amounts shown when the role may see prices', () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-other', requested_by: { full_name: 'Rina Requester' } };
    renderPage();
    const link = within(screen.getByTestId('record-header')).getByTestId('history-link');
    expect(link).toHaveAttribute('data-entity', `procurement:${baseProcurement.id}`);
    expect(link).toHaveAttribute('data-hide', 'false');
  });

  it('keeps amounts hidden in the header History when the role may not see prices', () => {
    mockEffectiveRole = 'Finance';
    detailState.data = { ...baseProcurement, status: 'Draft', requested_by_id: 'u-other', requested_by: { full_name: 'Rina Requester' } };
    setPricesHidden(true, true);
    try {
      renderPage();
      expect(within(screen.getByTestId('record-header')).getByTestId('history-link')).toHaveAttribute('data-hide', 'true');
    } finally { setPricesHidden(false, true); }
  });
});

describe('ProcurementDetails unsaved header edit (#2080)', () => {
  const openEdit = async () => {
    detailState.data = { ...draftByAlice };
    renderPage();
    await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: /more procurement actions/i }));
    fireEvent.click(await screen.findByTestId('edit-header'));
  };
  const leave = () => fireEvent.click(screen.getByRole('button', { name: /back to procurement/i, hidden: true }));

  it('asks before Back drops a typed title, and Stay keeps it', async () => {
    await openEdit();
    const title = within(screen.getByTestId('header-edit-card')).getByLabelText(/title/i);
    fireEvent.change(title, { target: { value: 'Typed title' } });
    leave();

    fireEvent.click(await screen.findByRole('button', { name: 'Stay' }));
    expect(title).toHaveValue('Typed title');
  });

  it('leaves an untouched header edit without a question', async () => {
    await openEdit();
    leave();
    expect(screen.queryByRole('button', { name: 'Stay' })).not.toBeInTheDocument();
  });
});

describe('#2058 — the approval chain and the note popover on a purchase', () => {
  const requested = () => ({ ...baseProcurement, status: 'Requested', requested_by_id: 'u-other', requested_by: { full_name: 'Agus Pratama' } });

  it('shows the approval chain under the header', () => {
    detailState.data = requested();
    renderPage();
    expect(within(screen.getByRole('region', { name: 'Approval chain' })).getByText('Agus Pratama')).toBeInTheDocument();
  });

  it('opens a note box on Approve and sends the note', async () => {
    detailState.data = requested();
    renderPage();
    await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: /^approve/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve Workstations for HQ?' });
    expect(dialog).toHaveTextContent('Shown to Agus Pratama and in the history.');
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Note (optional)' }), 'Within the plan.');
    await userEvent.click(within(dialog).getByRole('button', { name: /^approve/i }));
    await waitFor(() => expect(mockTransition).toHaveBeenCalledWith({ to: 'Approved', notes: 'Within the plan.' }));
  });

  it('starts from the note typed on the page, and a cleared note is not sent', async () => {
    detailState.data = requested();
    renderPage();
    await userEvent.type(screen.getByTestId('procurement-notes-input'), 'Typed first');
    await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: /^approve/i }));
    const box = within(await screen.findByRole('dialog')).getByRole('textbox', { name: 'Note (optional)' });
    expect(box).toHaveValue('Typed first');
    await userEvent.clear(box);
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^approve/i }));
    await waitFor(() => expect(mockTransition).toHaveBeenCalledWith({ to: 'Approved', notes: undefined }));
  });
});
