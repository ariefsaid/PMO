/**
 * Wave-3 procurement-detail flow correctness tests.
 *
 * AC-W3-N1 — VI form must NOT offer "Paid" as a status option; Mark as Paid
 *             remains the sole authority for the PR→Paid transition.
 * AC-W3-D10 — Draft PR with no line items blocks Submit Request + shows a gate.
 * AC-W3-O3  — "mark supplier invoiced" opens an inline capture that performs the
 *             transition + VI-create together; cancel leaves status unchanged.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// OD-TAX-1 (#548): the inline VI capture PRE-SELECTS the org's `default_tax_treatment`. Only the
// org READ is stubbed — `useTaxTreatmentPreselect` stays the shipped implementation, so the real
// seeding behaviour runs here against a controllable org row.
const orgDefault = vi.hoisted(() => ({ value: 'exclusive' as string | undefined }));
vi.mock('@/src/hooks/useProcurementFilesBatch', () => ({ useProcurementFilesBatch: () => ({ data: undefined, isError: false }) }));
vi.mock('@/src/hooks/useDomainOwnershipMode', async () => await import('@/test/domainOwnershipMock'));
vi.mock('@/src/hooks/useProcurementItemEligibility', () => ({ useProcurementItemEligibility: () => ({ data: true, isPending: false, isError: false, isFetching: false, refetch: vi.fn() }) }));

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
import { render as rtlRender, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
// C11: the follow-up task button mounts with its host page now, so every render here runs
// inside the shared test query client and the button's open-task read is stubbed quiet.
const render = ((ui: Parameters<typeof rtlRender>[0], options?: Parameters<typeof rtlRender>[1]) =>
  rtlRender(<QueryClientTestProvider>{ui}</QueryClientTestProvider>, options)) as typeof rtlRender;
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { repositories: {
    ...actual.repositories,
    task: { ...actual.repositories.task, findOpenForRecord: async () => null },
    // These ordinary-purchase fixtures have no saved rental checks.
    equipmentAvailability: { ...actual.repositories.equipmentAvailability, savedRentalChecks: async () => [] },
  } };
});

import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

const EN_LOCALE = { locale: 'en', numberLocale: 'en-US', timezone: 'UTC' };
const ID_LOCALE = { locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' };

afterEach(() => resetActiveLocale());

// ---------------------------------------------------------------------------
// Shared mutable hook state
// ---------------------------------------------------------------------------
const detailState = {
  data: undefined as Record<string, unknown> | undefined,
  isPending: false,
  isError: false,
  error: null as (Error & { code?: string }) | null,
  refetch: vi.fn(),
};

const mockTransition = vi.fn().mockResolvedValue(undefined);
const mockCreateInvoice = vi.fn().mockResolvedValue({ id: 'i-new', vi_number: 'VI-001' });
const mockCaptureVendorInvoice = vi.fn().mockResolvedValue({ id: 'vi-new', vi_number: 'VI-001' });
const mockCreateReceipt = vi.fn().mockResolvedValue({ id: 'r-new' });
const mockCreateQuotation = vi.fn().mockResolvedValue({ id: 'q-new' });

// The per-phase file sub-section has its own unit test + needs a QueryClient;
// stub it here so the page tests stay focused on the lifecycle behavior.
// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  useProcurementRecordMutations: () => ({
    createPurchaseRequest: { mutateAsync: vi.fn(), isPending: false },
    createRfq: { mutateAsync: vi.fn(), isPending: false },
    createPurchaseOrder: { mutateAsync: vi.fn(), isPending: false },
    createPayment: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

vi.mock('@/pages/procurement/ProcurementFilesSubsection', () => ({
  ProcurementFilesSubsection: () => null,
}));

vi.mock('@/src/hooks/useProcurementDetail', () => ({
  useProcurementDetail: () => detailState,
  useProcurementMutations: () => ({
    transition: { mutateAsync: mockTransition, isPending: false, error: null },
    createQuotation: { mutateAsync: mockCreateQuotation, isPending: false, error: null },
    createReceipt: { mutateAsync: mockCreateReceipt, isPending: false, error: null },
    createInvoice: { mutateAsync: mockCreateInvoice, isPending: false, error: null },
    captureVendorInvoice: { mutateAsync: mockCaptureVendorInvoice, isPending: false, error: null },
    setEfaktur: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

const mockUpdateHeader = vi.fn().mockResolvedValue(undefined);
const mockCreateItem = vi.fn().mockResolvedValue({ id: 'it-new' });
const mockUpdateItem = vi.fn().mockResolvedValue(undefined);
const mockDeleteItem = vi.fn().mockResolvedValue(undefined);
const mockSelectQuote = vi.fn().mockResolvedValue(undefined);
const mockCreateDocument = vi.fn().mockResolvedValue({ id: 'd-new' });
const mockDeleteDocument = vi.fn().mockResolvedValue(undefined);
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

vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => ({ data: [{ value: 'proj-1', label: 'HQ Fit-Out' }] }),
  useVendorOptions: () => ({ data: [{ value: 'v1', label: 'Apex Supply', sub: 'Vendor' }] }),
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-finance', org_id: 'org-1' }, role: 'Finance' }),
}));

let mockEffectiveRole = 'Finance';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: mockEffectiveRole, realRole: mockEffectiveRole }),
}));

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
// N8 (AC-IXD-PROC-W5-2): DecisionSupportPanel now mounts in ProcurementDetails.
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
  useVendorWithholdingSlipMutations: () => ({ record: { mutateAsync: vi.fn(), isPending: false }, correct: { mutateAsync: vi.fn(), isPending: false }, void: { mutateAsync: vi.fn(), isPending: false } }),
}));

vi.mock('@/src/hooks/useProjects', () => import('@/pages/__tests__/helpers/projectScopeMock'));
vi.mock('@/src/hooks/useErpPurchases', () => import('@/pages/__tests__/helpers/erpPurchasesMock'));
import { headerActions, recordFromMenu } from '@/pages/__tests__/helpers/procurementHeader';
import ProcurementDetails from '../ProcurementDetails';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
const baseProcurement = {
  id: 'proc-w3',
  code: 'PROC-2026-W3',
  title: 'Network Switches',
  status: 'Draft' as const,
  total_value: 0, currency: 'USD',
  pr_number: 'PR-2606090001',
  po_number: null,
  vq_number: null,
  approval_notes: null,
  rejection_notes: null,
  requested_by_id: 'u-eng',
  approved_by_id: null,
  vendor_id: null,
  project_id: 'proj-1',
  org_id: 'org-1',
  created_at: '2026-06-09T00:00:00Z',
  updated_at: '2026-06-09T00:00:00Z',
  project: { name: 'HQ Fit-Out', code: 'PRJ-001' },
  vendor: null,
  requested_by: { full_name: 'Eng User' },
  approved_by: null,
  items: [],
  quotations: [],
  receipts: [],
  invoices: [],
  purchase_requests: [],
  rfqs: [],
  purchase_orders: [],
  payments: [],
  statusEvents: [],
};

/** A Received PR ready for "mark supplier invoiced" with a different user as approver (not u-finance). */
const receivedProcurement = {
  ...baseProcurement,
  status: 'Received' as const,
  total_value: 50000, currency: 'USD',
  approved_by_id: 'u-pm',
  approved_by: { full_name: 'PM User' },
  receipts: [
    {
      id: 'r-1',
      procurement_id: 'proc-w3',
      gr_number: 'GR-2606090001',
      status: 'Complete' as const,
      receipt_date: '2026-06-09',
      org_id: 'org-1',
      created_at: '2026-06-09T00:00:00Z',
    },
  ],
};

/** A Vendor Invoiced PR (after transition, for VI form tests). */
const vendorInvoicedProcurement = {
  ...baseProcurement,
  status: 'Vendor Invoiced' as const,
  total_value: 50000, currency: 'USD',
  approved_by_id: 'u-pm',
  approved_by: { full_name: 'PM User' },
};

const renderPage = (id = 'proc-w3') =>
  render(
    <MemoryRouter initialEntries={[`/procurement/${id}`]}>
      <Routes>
        <Route path="/procurement/:procurementId" element={<ProcurementDetails />} />
      </Routes>
    </MemoryRouter>,
  );

// ---------------------------------------------------------------------------
// AC-W3-N1 — VI form status options: Received + Scheduled, NOT Paid
// ---------------------------------------------------------------------------
describe('AC-W3-N1: VI form does not offer "Paid" status; Mark as Paid is the sole PR→Paid authority', () => {
  beforeEach(() => {
    mockEffectiveRole = 'Finance';
    mockTransition.mockClear();
    mockCreateInvoice.mockClear();
    toast.mockClear();
  });

  it('AC-W3-N1: the VI capture (now inline on mark supplier invoiced) offers Received and Scheduled but NOT Paid', async () => {
    detailState.data = { ...receivedProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();

    // Open the inline capture by clicking "Mark Vendor Invoiced"
    await userEvent.click(headerActions().getByRole('button', { name: 'Record supplier invoice' }));

    // The inline capture form should be visible
    const viStatusSelect = screen.getByTestId('vi-status-select');
    expect(viStatusSelect).toHaveAccessibleName('Invoice status');
    const options = within(viStatusSelect).getAllByRole('option');
    const optionValues = options.map((o) => (o as HTMLOptionElement).value);

    expect(optionValues).toContain('Received');
    expect(optionValues).toContain('Scheduled');
    // Paid must NOT appear — Mark as Paid is the sole PR→Paid authority
    expect(optionValues).not.toContain('Paid');
  });

  it('AC-W3-N1: "Mark as Paid" action button is still present for Finance on Vendor Invoiced (the sole PR→Paid path)', () => {
    detailState.data = {
      ...vendorInvoicedProcurement,
      approved_by_id: 'u-pm', // not u-finance — no SoD-b block
    };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();
    expect(headerActions().getByRole('button', { name: 'Record payment' })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// AC-W3-D10 — Draft with no line items blocks Submit Request
// ---------------------------------------------------------------------------
describe('AC-W3-D10: Draft PR with zero line items gates Submit for approval', () => {
  // The viewer (u-finance) is the requester: submit is the requester's act (OD-PROC-1), so the
  // line-item gate is exercised for the person who can actually submit.
  const REQUESTER = { requested_by_id: 'u-finance' };
  beforeEach(() => {
    mockEffectiveRole = 'Engineer';
    mockTransition.mockClear();
    toast.mockClear();
  });

  it('AC-W3-D10: a Draft PR with NO line items shows the add-line-items gate message and no enabled Submit for approval button', () => {
    detailState.data = { ...baseProcurement, ...REQUESTER, items: [], total_value: 0, currency: 'USD' };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();

    // No enabled "Submit Request" button
    const submitBtn = headerActions().queryByRole('button', { name: 'Submit for approval' });
    // Either not present, or present but disabled
    if (submitBtn) {
      expect(submitBtn).toBeDisabled();
    }

    // Gate message indicating user must add line items
    expect(screen.getByText(/add at least one line item before submitting/i)).toBeInTheDocument();
  });

  it('AC-W3-D10: a Draft PR with ≥1 line item (total > 0) shows an enabled Submit for approval', () => {
    detailState.data = {
      ...baseProcurement,
      ...REQUESTER,
      total_value: 500, currency: 'USD',
      items: [
        {
          id: 'it1',
          org_id: 'org-1',
          procurement_id: 'proc-w3',
          name: 'Network switch',
          description: null,
          quantity: 5,
          rate: 100,
          amount: 500,
        },
      ],
    };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();

    // The "Submit Request" action must be enabled (not disabled)
    const submitBtn = headerActions().getByRole('button', { name: 'Submit for approval' });
    expect(submitBtn).not.toBeDisabled();

    // Gate message must NOT appear
    expect(screen.queryByText(/add at least one line item before submitting/i)).toBeNull();
  });

  it('AC-W3-D10: the gate keys on line-item PRESENCE, not a non-zero total — a single zero-rate line enables Submit', () => {
    // Pins the semantics: a legitimate zero-rate line (amount 0, total_value 0) should NOT be
    // blocked — the gate is `items.length === 0`, not `total_value > 0`.
    detailState.data = {
      ...baseProcurement,
      ...REQUESTER,
      total_value: 0, currency: 'USD',
      items: [
        { id: 'it0', org_id: 'org-1', procurement_id: 'proc-w3', name: 'No-charge sample',
          description: null, quantity: 1, rate: 0, amount: 0 },
      ],
    };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();
    expect(headerActions().getByRole('button', { name: 'Submit for approval' })).not.toBeDisabled();
    expect(screen.queryByText(/add at least one line item before submitting/i)).toBeNull();
  });

  it('AC-W3-D10: the empty-items gate does NOT block non-Draft statuses (e.g. Requested)', () => {
    // A Requested PR with no items (shouldn't happen in practice but must not regress)
    detailState.data = {
      ...baseProcurement,
      status: 'Requested' as const,
      items: [],
      total_value: 0, currency: 'USD',
    };
    detailState.isPending = false;
    detailState.isError = false;
    mockEffectiveRole = 'Finance';
    renderPage();

    // No "add line items" gate at Requested
    expect(screen.queryByText(/add at least one line item before submitting/i)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// AC-W3-O3 — "mark supplier invoiced" opens inline capture; submit fires both
//             transition + createInvoice; cancel leaves status unchanged.
// ---------------------------------------------------------------------------
describe('AC-W3-O3: mark supplier invoiced opens inline capture and performs transition + VI-create together', () => {
  beforeEach(() => {
    mockEffectiveRole = 'Finance';
    orgDefault.value = 'exclusive';
    setActiveLocale(EN_LOCALE);
    mockTransition.mockClear().mockResolvedValue(undefined);
    mockCreateInvoice.mockClear().mockResolvedValue({ id: 'i-new', vi_number: 'VI-001' });
    // harden #2: the capture now goes through the ONE atomic RPC (transition + invoice + event).
    mockCaptureVendorInvoice.mockClear().mockResolvedValue({ id: 'vi-new', vi_number: 'VI-001' });
    toast.mockClear();
  });

  it('AC-W3-O3: clicking "mark supplier invoiced" opens the inline capture form (ref + date + status)', async () => {
    detailState.data = { ...receivedProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();

    await userEvent.click(headerActions().getByRole('button', { name: 'Record supplier invoice' }));

    // The inline capture should appear with invoice fields
    expect(screen.getByTestId('vi-inline-capture')).toBeInTheDocument();
    expect(screen.getByTestId('vi-status-select')).toBeInTheDocument();
    expect(screen.getByTestId('vi-date-input')).toBeInTheDocument();
    // #2552: as high as the fields beside it on a phone.
    expect(screen.getByTestId('vi-date-input')).toHaveClass('min-h-11');
    // #505/#548: and the two tax fields, the treatment pre-selected to the ORG's default (OD-TAX-1)
    // rather than empty — a starting point the recorder can change, never a forced answer.
    await waitFor(() =>
      expect((screen.getByTestId('vi-tax-treatment-select') as HTMLSelectElement).value).toBe('exclusive'),
    );
    expect(screen.getByTestId('vi-tax-amount-input')).toBeInTheDocument();
  });

  it('AC-W3-O3: the inline capture shows the purchase currency beside the PPh amount', async () => {
    detailState.data = { ...receivedProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();

    await userEvent.click(headerActions().getByRole('button', { name: 'Record supplier invoice' }));
    await userEvent.selectOptions(screen.getByTestId('vi-pph-type-select'), 'pph23');
    expect(await screen.findByLabelText('PPh amount · USD')).toBeInTheDocument();
  });

  it('#505: the inline capture cannot be submitted until the tax treatment is chosen', async () => {
    // ⚑ The org states nothing readable — since #548 that is the only route to an unanswered
    // treatment on this form, and the #505 guard behind it is unchanged.
    orgDefault.value = undefined;
    detailState.data = { ...receivedProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();

    await userEvent.click(headerActions().getByRole('button', { name: 'Record supplier invoice' }));
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    expect(screen.getByTestId('btn-submit-vi-capture')).toBeDisabled();
    expect(screen.getByTestId('vi-tax-required-hint')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('btn-submit-vi-capture'));
    // The case does not advance and no invoice is written on an unanswered treatment.
    expect(mockCaptureVendorInvoice).not.toHaveBeenCalled();
    expect(mockTransition).not.toHaveBeenCalled();

    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'inclusive');
    expect(screen.getByTestId('btn-submit-vi-capture')).toBeEnabled();
  });

  it('AC-W3-O3: submitting the inline capture fires the atomic capture (transition + VI-create) with the captured values', async () => {
    detailState.data = { ...receivedProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();

    await userEvent.click(headerActions().getByRole('button', { name: 'Record supplier invoice' }));

    // Select a status and set the date in the inline form
    const statusSelect = screen.getByTestId('vi-status-select');
    await userEvent.selectOptions(statusSelect, 'Scheduled');

    // #505: state the tax facts — a deliberate step added to the journey (the invoice's amount is
    // ambiguous without them). The goal oracle below is unchanged.
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'exclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');

    // Submit the inline capture
    await userEvent.click(screen.getByTestId('btn-submit-vi-capture'));

    // harden #2: the transition + VI-create happen atomically through the ONE RPC, carrying the
    // captured status. The two separate FE writes are no longer used.
    await waitFor(() => {
      expect(mockCaptureVendorInvoice).toHaveBeenCalledWith(
        // #505: 0 is a real answer ("no tax"), so it arrives as the number 0, never as null.
        expect.objectContaining({ status: 'Scheduled', taxTreatment: 'exclusive', taxAmount: 0 }),
      );
    });
    expect(mockTransition).not.toHaveBeenCalled();
    expect(mockCreateInvoice).not.toHaveBeenCalled();
  });

  it('AC-PLC-009: rejects en-US vendor-invoice amount with excess precision before the atomic write', async () => {
    setActiveLocale(EN_LOCALE);
    detailState.data = { ...receivedProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();
    await userEvent.click(headerActions().getByRole('button', { name: 'Record supplier invoice' }));
    await userEvent.type(screen.getByTestId('vi-amount-input'), '1.234');
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'exclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    await userEvent.click(screen.getByTestId('btn-submit-vi-capture'));

    expect(await screen.findByRole('alert')).toHaveTextContent(/amount|decimal/i);
    expect(mockCaptureVendorInvoice).not.toHaveBeenCalled();
  });

  it('AC-PLC-009: passes id-ID grouped vendor-invoice amount as 1234 to the atomic write', async () => {
    setActiveLocale(ID_LOCALE);
    detailState.data = { ...receivedProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();
    await userEvent.click(headerActions().getByRole('button', { name: 'Record supplier invoice' }));
    await userEvent.type(screen.getByTestId('vi-amount-input'), '1.234');
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'exclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    await userEvent.click(screen.getByTestId('btn-submit-vi-capture'));

    await waitFor(() => expect(mockCaptureVendorInvoice).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 1234, taxAmount: 0 }),
    ));
  });

  it('AC-W3-O3: cancelling the inline capture leaves the status unchanged (no transition, no VI-create)', async () => {
    detailState.data = { ...receivedProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();

    await userEvent.click(headerActions().getByRole('button', { name: 'Record supplier invoice' }));

    expect(screen.getByTestId('vi-inline-capture')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('btn-cancel-vi-capture'));

    // The form should close
    expect(screen.queryByTestId('vi-inline-capture')).not.toBeInTheDocument();

    // Neither mutation should have fired
    expect(mockCaptureVendorInvoice).not.toHaveBeenCalled();
    expect(mockTransition).not.toHaveBeenCalled();
    expect(mockCreateInvoice).not.toHaveBeenCalled();
  });

  it('AC-W3-O3: the inline capture appears in the action panel (the decision zone), not in a separate VI form card', async () => {
    detailState.data = { ...receivedProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    renderPage();

    // Before clicking: the header's "Record supplier invoice" action is offered
    const recordBtn = headerActions().getByRole('button', { name: 'Record supplier invoice' });
    expect(recordBtn).toBeInTheDocument();
    expect(screen.queryByTestId('vi-inline-capture')).toBeNull();

    // After clicking: the inline capture opens in the action panel, and no separate VI form card appears
    await userEvent.click(recordBtn);
    expect(within(screen.getByTestId('record-action-zone')).getByTestId('vi-inline-capture')).toBeInTheDocument();
    expect(screen.queryByTestId('form-create-vi')).toBeNull();
  });

  it('AC-W3-O3 (harden #2): a capture failure warns and leaves the panel OPEN for retry — the atomic RPC rolled everything back (no partial state)', async () => {
    detailState.data = { ...receivedProcurement };
    detailState.isPending = false;
    detailState.isError = false;
    // The single atomic RPC fails → both the transition and the invoice are rolled back server-side.
    mockCaptureVendorInvoice.mockClear().mockRejectedValueOnce(
      Object.assign(new Error('invoice insert failed'), { code: '23503' }),
    );
    toast.mockClear();
    renderPage();

    await userEvent.click(headerActions().getByRole('button', { name: 'Record supplier invoice' }));
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'inclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '100');
    await userEvent.click(screen.getByTestId('btn-submit-vi-capture'));

    // Exactly one atomic call was made; the two legacy writes are never used.
    await waitFor(() => expect(mockCaptureVendorInvoice).toHaveBeenCalledTimes(1));
    expect(mockTransition).not.toHaveBeenCalled();
    expect(mockCreateInvoice).not.toHaveBeenCalled();
    // Deliberate UX change: the inline panel STAYS OPEN so the user can correct + retry, and a
    // warning toast surfaces. (Previously the panel closed on a partial failure.)
    expect(screen.getByTestId('vi-inline-capture')).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'warning');
  });

  describe('#2081 the invoice capture row works from the keyboard', () => {
    async function openRow(user: ReturnType<typeof userEvent.setup>) {
      detailState.data = { ...receivedProcurement };
      detailState.isPending = false;
      detailState.isError = false;
      renderPage();
      await user.click(headerActions().getByRole('button', { name: 'Record supplier invoice' }));
      await waitFor(() => expect(screen.getByTestId('vi-tax-treatment-select')).toHaveValue('exclusive'));
      await user.type(screen.getByTestId('vi-tax-amount-input'), '0');
    }

    it('Enter saves once, also when it is pressed again or Esc is pressed while the save runs', async () => {
      const user = userEvent.setup();
      mockCaptureVendorInvoice.mockImplementation(() => new Promise(() => {}));
      await openRow(user);
      await user.type(screen.getByTestId('vi-amount-input'), '1500{Enter}{Enter}{Escape}');
      await waitFor(() => expect(mockCaptureVendorInvoice).toHaveBeenCalled());
      await user.click(screen.getByTestId('btn-submit-vi-capture'));
      expect(mockCaptureVendorInvoice).toHaveBeenCalledOnce();
      expect(mockCaptureVendorInvoice).toHaveBeenCalledWith(expect.objectContaining({ amount: 1500 }));
      expect(screen.getByTestId('vi-inline-capture')).toBeInTheDocument();
    });

    it('Enter saves again after a refused save', async () => {
      const user = userEvent.setup();
      mockCaptureVendorInvoice.mockRejectedValueOnce(new Error('refused'));
      await openRow(user);
      await user.type(screen.getByTestId('vi-amount-input'), '1500{Enter}');
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'warning'));
      await user.type(screen.getByTestId('vi-amount-input'), '{Enter}');
      await waitFor(() => expect(mockCaptureVendorInvoice).toHaveBeenCalledTimes(2));
    });

    it('Enter in the date field saves the date just typed, and saves nothing when the date cannot be read', async () => {
      const user = userEvent.setup();
      await openRow(user);
      const date = screen.getByTestId('vi-date-input');
      await user.clear(date);
      await user.type(date, 'someday{Enter}');
      await new Promise((done) => window.setTimeout(done, 20));
      expect(mockCaptureVendorInvoice).not.toHaveBeenCalled();
      await user.clear(date);
      await user.type(date, '5 Jan 2026{Enter}');
      await waitFor(() => expect(mockCaptureVendorInvoice).toHaveBeenCalledWith(expect.objectContaining({ invoiceDate: '2026-01-05' })));
    });

    it('Esc cancels and returns to the button that opened the row', async () => {
      const user = userEvent.setup();
      await openRow(user);
      await user.type(screen.getByTestId('vi-amount-input'), '1500{Escape}');
      expect(screen.queryByTestId('vi-inline-capture')).not.toBeInTheDocument();
      expect(mockCaptureVendorInvoice).not.toHaveBeenCalled();
      await waitFor(() => expect(headerActions().getByRole('button', { name: 'Record supplier invoice' })).toHaveFocus());
    });

    it('a wrong amount gets the focus, from Enter and from the button', async () => {
      const user = userEvent.setup();
      await openRow(user);
      const amount = screen.getByTestId('vi-amount-input');
      await user.type(amount, '1.234');
      await user.click(screen.getByTestId('btn-submit-vi-capture'));
      await waitFor(() => expect(amount).toHaveFocus());
      expect(amount).toHaveAccessibleDescription(/no more than 2 decimal places/);
      await user.type(screen.getByTestId('vi-ref-input'), 'INV-1{Enter}');
      await waitFor(() => expect(amount).toHaveFocus());
      expect(mockCaptureVendorInvoice).not.toHaveBeenCalled();
    });

    it('a date that cannot be read refuses the save and gets the focus, from Enter and from the button', async () => {
      const user = userEvent.setup();
      await openRow(user);
      const date = screen.getByTestId('vi-date-input');
      // The earlier date stays in the form until the typed text is read, as in a person overtyping it.
      await user.click(date);
      fireEvent.change(date, { target: { value: 'not a date' } });
      await user.click(screen.getByTestId('btn-submit-vi-capture'));
      await waitFor(() => expect(date).toHaveFocus());
      expect(date).toHaveAttribute('aria-invalid', 'true');
      expect(mockCaptureVendorInvoice).not.toHaveBeenCalled();
      await user.type(screen.getByTestId('vi-ref-input'), 'INV-1{Enter}');
      await waitFor(() => expect(date).toHaveFocus());
      expect(mockCaptureVendorInvoice).not.toHaveBeenCalled();
    });

    it('a wrong amount gets the focus when it also turns the save button off', async () => {
      const user = userEvent.setup();
      await openRow(user);
      await user.type(screen.getByLabelText(/Nominal tax rate/), '11');
      const amount = screen.getByTestId('vi-amount-input');
      await user.type(amount, '1.234');
      expect(screen.getByTestId('btn-submit-vi-capture')).toBeDisabled();
      expect(screen.getByTestId('btn-submit-vi-capture')).toHaveAccessibleDescription('Enter a valid invoice amount first');
      await user.type(screen.getByTestId('vi-ref-input'), 'INV-1{Enter}');
      await waitFor(() => expect(amount).toHaveFocus());
      expect(amount).toHaveAttribute('aria-invalid', 'true');
    });

    it('the save button that is off says why', async () => {
      const user = userEvent.setup();
      await openRow(user);
      const save = screen.getByTestId('btn-submit-vi-capture');
      expect(save).toBeEnabled();
      expect(save).not.toHaveAccessibleDescription();
      await user.clear(screen.getByTestId('vi-date-input'));
      expect(save).toBeDisabled();
      expect(save).toHaveAccessibleDescription('Enter the invoice date first');
      expect(screen.getByText('Enter the invoice date first')).toBeVisible();
      await user.type(screen.getByTestId('vi-date-input'), '2026-01-05');
      await user.selectOptions(screen.getByTestId('vi-pph-type-select'), 'pph23');
      expect(save).toHaveAccessibleDescription('Enter the invoice amount and the tax withheld first');
      await user.selectOptions(screen.getByTestId('vi-pph-type-select'), '');
      await user.clear(screen.getByTestId('vi-tax-amount-input'));
      expect(save).toHaveAccessibleDescription(/State the tax treatment and the tax amount/);
    });
  });

  // The standalone "Create Vendor Invoice" recovery trigger became "Record another document" → Supplier invoice
  // (#1404). Recording more than one supplier bill per case is now deliberate, so the old "hidden once an
  // invoice exists" half has no equivalent: what still holds is that the happy path (invoice present) does
  // not re-prompt for an invoice — the header offers the next step, Record payment.
  it('AC-W3-O3 (review): the recovery path is offered at Vendor Invoiced with NO invoice; with one present the header moves on to payment', async () => {
    // No invoice yet (e.g. after a partial failure): the supplier-invoice form is reachable to recover.
    detailState.data = { ...vendorInvoicedProcurement, invoices: [] };
    detailState.isPending = false;
    detailState.isError = false;
    const { unmount } = renderPage();
    await recordFromMenu('Supplier invoice');
    expect(screen.getByTestId('form-create-vi')).toBeInTheDocument();
    unmount();

    // An invoice already exists (happy path): nothing re-prompts for it; the next step is payment.
    detailState.data = {
      ...vendorInvoicedProcurement,
      invoices: [
        { id: 'i-1', procurement_id: 'proc-w3', vi_number: 'VI-001', status: 'Scheduled',
          invoice_date: '2026-06-09', org_id: 'org-1', created_at: '2026-06-09T00:00:00Z' },
      ],
    };
    renderPage();
    expect(screen.queryByTestId('form-create-vi')).toBeNull();
    expect(headerActions().getByRole('button', { name: 'Record payment' })).toBeInTheDocument();
  });
});

// Case-reference register (#1020) has its own tests; isolate it from the details-page harness.
vi.mock('@/src/hooks/useErpPurchaseLinks', () => import('@/pages/__tests__/helpers/erpPurchaseLinksMock'));
vi.mock('@/src/hooks/useErpJournalLines', () => import('@/pages/__tests__/helpers/erpJournalLinesMock'));
vi.mock('@/src/hooks/useProcurementGates', () => import('@/pages/__tests__/helpers/procurementGatesMock'));
vi.mock('@/src/hooks/useProcurementMicrosoftReferences', () => ({ useProcurementMicrosoftReferences: () => ({ query: { data: [] } }) }));
vi.mock('@/pages/procurement/ProcurementMicrosoftReferences', () => ({ ProcurementMicrosoftReferences: () => null }));
