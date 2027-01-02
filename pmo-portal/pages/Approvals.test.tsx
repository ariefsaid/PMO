import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import type { TimesheetAwaitingApproval } from '@/src/lib/db/timesheetTransition';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ApprovalsPage from './Approvals';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';

// ---------------------------------------------------------------------------
// Shared hook state (mutated per test)
// ---------------------------------------------------------------------------
type QueryState = {
  data: TimesheetAwaitingApproval[] | undefined;
  isPending: boolean;
  isError: boolean;
  refetch: ReturnType<typeof vi.fn>;
};
type MutationState = {
  mutate: ReturnType<typeof vi.fn>;
  mutateAsync?: ReturnType<typeof vi.fn>;
  isPending: boolean;
};

const queryState: QueryState = {
  data: undefined,
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};
const approveMutation: MutationState = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
const rejectMutation: MutationState = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };

// P3b (FR-TSP-085, OQ-TSP-10(C)) — the "needs attention" ERP-push queue + the Employee-link confirm
// queue. Default EMPTY (no mirror row / no proposed link — FR-TSP-173: the page must still render
// fully, the badge/section simply absent). Individual tests overwrite these per scenario.
type AttentionRow = {
  timesheet_id: string;
  push_state: string;
  push_error: string | null;
  ts_number: string | null;
  week_start_date: string;
  approved_by: string | null;
  owner_name: string;
};
type ProposedLink = {
  id: string;
  employee_name: string | null;
  employee_number: string | null;
  work_email: string | null;
  link_proposed_reason: string | null;
  profile_id: string | null;
  profile_name: string | null;
  profile_email: string | null;
};
const attentionState: {
  data: AttentionRow[] | undefined;
  isPending: boolean;
  isError: boolean;
  refetch: ReturnType<typeof vi.fn>;
} = {
  data: [],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};
const retryMutation: MutationState = { mutate: vi.fn(), isPending: false };
const linksState: {
  data: ProposedLink[] | undefined;
  isPending: boolean;
  isError: boolean;
  refetch: ReturnType<typeof vi.fn>;
} = {
  data: [],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};
type CandidateProfile = { id: string; full_name: string; email: string; status: string };
const profileOptionsState: CandidateProfile[] = [];
const profileListAvailability = { unavailable: false };
const confirmMutation: MutationState = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
const procurementTransition = vi.hoisted(() => ({ mutateAsync: vi.fn() }));

vi.mock('@/pages/approvals/SalesInvoiceApprovalSection', () => ({ SalesInvoiceApprovalSection: () => null }));
// #784 C-1: the customer invoices awaiting the viewer count toward "all caught up" and the All tab.
const invoiceState = { rows: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };
vi.mock('@/src/hooks/useInvoicesAwaitingViewer', () => ({ useInvoicesAwaitingViewer: () => invoiceState }));
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => 'native' }));
const expenseState = { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };
vi.mock('@/src/hooks/useExpenseClaims', () => ({ useExpenseClaimsAwaitingDecision: () => expenseState }));
const imprestState = { data: { plans: [] as unknown[], replenishments: [] as unknown[] }, isPending: false, isError: false, refetch: vi.fn() };
// A client acceptance (BAST) waiting on the viewer is its own kind from its own caller-filtered read; these tests keep it
// idle so the kind under test is the surface, and the page still shows the same shared list.
const bastState = { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };
vi.mock('@/src/hooks/useWorkOrderAcceptances', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/hooks/useWorkOrderAcceptances')>()),
  useAcceptancesAwaitingConfirmation: () => bastState,
}));
vi.mock('./approvals/ExpenseQueuePreview', () => ({ ExpenseQueuePreview: () => null }));
const databaseState = { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };
vi.mock('@/src/hooks/useWaitingDecisions', () => ({ useDatabaseWaiting: () => databaseState, useDecisionStanding: () => ({ data: undefined, isPending: false, isError: false }) }));
const materialState = { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };
vi.mock('@/src/hooks/useMaterialRequests', () => ({ useMaterialRequest: () => ({ data: undefined, isPending: true, isError: false, refetch: () => {} }), useStepPins: () => ({ data: [] }), useWaitingForMe: () => materialState, useMaterialRequestHeaders: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useMedicalRelease', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/hooks/useMedicalRelease')>()), useMedicalReleases: () => ({ data: [], isPending: false, isError: false, refetch: () => undefined }) }));
vi.mock('@/src/hooks/useImprest', () => ({ useImprestAwaiting: () => imprestState }));
const leaveState = { data: [] as unknown[], isPending: false, isError: false, enabled: false, prerequisitePending: false, prerequisiteError: false, refetch: vi.fn() };
vi.mock('@/src/hooks/useLeave', () => ({ useLeaveRequests: () => leaveState }));
const correctionState = { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };
vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useReopenableApprovedTimesheets: () => correctionState,
  useTimesheetsAwaitingApproval: () => queryState,
  useTimesheetMutations: () => ({
    approve: approveMutation,
    settleBatch: vi.fn(),
    reject: rejectMutation,
    submit: { mutate: vi.fn(), isPending: false },
  }),
  usePushesNeedingAttention: () => ({ ...attentionState, retry: retryMutation }),
  useEmployeeLinkConfirm: () => ({
    links: linksState,
    profiles: profileListAvailability.unavailable ? undefined : profileOptionsState,
    confirm: confirmMutation,
  }),
}));

// N6: /approvals is now the unified inbox — it also reads the procurement queue.
// These timesheet-flow tests keep procurement empty so the timesheet section is
// the surface under test (its behavior is unchanged, just embedded in the inbox).
const procState = { data: [] as unknown[], isPending: false, isError: false };
const procurementReads = vi.hoisted(() => vi.fn());
vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: (opts?: unknown) => { procurementReads(opts); return { ...procState, refetch: vi.fn() }; },
}));
vi.mock('@/src/hooks/useProcurementDetail', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/hooks/useProcurementDetail')>();
  return { ...actual, useProcurementBulkTransition: () => procurementTransition };
});
vi.mock('./approvals/ProcurementApprovalRow', () => ({
  ProcurementApprovalPreview: ({ row }: { row: { id: string; title: string } }) => <span data-testid="procurement-preview-stub" data-row={row.id} />,
}));

// Mutable so a P3b test can flip the signed-in role to Admin/Engineer without a per-test module mock.
const authState = { userId: 'u-mgr', orgId: 'org-1', role: 'Project Manager' as string };

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: authState.userId, org_id: authState.orgId }, role: authState.role }),
}));

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: authState.role, realRole: authState.role }),
  useOptionalRealRole: () => authState.role,
}));

const submittedSheets: TimesheetAwaitingApproval[] = [
  {
    id: 'ts-1',
    user_id: 'u-dave',
    week_start_date: '2026-06-01',
    status: 'Submitted',
    submitted_at: '2026-06-08T17:00:00Z',
    approved_by: null,
    approved_at: null,
    rejected_at: null,
    rejected_by: null,
    rejection_reason: null,
    rejecter: null,
    org_id: 'org-1',
    owner: { full_name: 'Dave Engineer', manager_id: null },
    entries: [
      {
        id: 'e1',
        timesheet_id: 'ts-1',
        project_id: 'pr1',
        entry_date: '2026-06-01',
        hours: 8,
        notes: null,
        org_id: 'org-1',
        work_order_id: null,
        discipline_id: null,
        project: { name: 'Project Alpha', code: 'PA' },
      },
    ],
  },
];

const desktopSheets: TimesheetAwaitingApproval[] = [
  ...submittedSheets,
  {
    ...submittedSheets[0], id: 'ts-2', user_id: 'u-erin', week_start_date: '2026-06-08',
    owner: { full_name: 'Erin Analyst', manager_id: null },
    entries: [{ ...submittedSheets[0].entries[0], id: 'e2', timesheet_id: 'ts-2', entry_date: '2026-06-08' }],
  },
  {
    ...submittedSheets[0], id: 'ts-3', user_id: 'u-frank', week_start_date: '2026-06-15',
    owner: { full_name: 'Frank Planner', manager_id: null },
    entries: [{ ...submittedSheets[0].entries[0], id: 'e3', timesheet_id: 'ts-3', entry_date: '2026-06-15' }],
  },
];

// CW-6: /approvals now splits its two modules into deep-linkable scope tabs. This file
// tests the TIMESHEET section's behavior (approve/return), so it deep-links to that scope
// (`?scope=timesheets`) — the timesheet panel is the surface under test here.
const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="approvals-location">{location.pathname}{location.search}</output>;
};
const renderPage = (scope: 'all' | 'timesheets' | 'procurement' | 'expense' | 'imprest' | 'invoice' = 'timesheets', largeScreen = true) => {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation(() => ({
    matches: largeScreen,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  return render(
    <MemoryRouter initialEntries={[`/approvals?scope=${scope}`]}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <ApprovalsPage />
          <LocationProbe />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
};

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  invoiceState.rows = [];
  invoiceState.isPending = false;
  invoiceState.isError = false;
  expenseState.data = [];
  expenseState.isPending = false;
  expenseState.isError = false;
  imprestState.data = { plans: [], replenishments: [] };
  imprestState.isPending = false;
  imprestState.isError = false;
  imprestState.refetch = vi.fn();
  correctionState.data = [];
  correctionState.isPending = false;
  correctionState.isError = false;
  correctionState.refetch = vi.fn();
  queryState.data = undefined;
  queryState.isPending = false;
  queryState.isError = false;
  queryState.refetch = vi.fn();
  approveMutation.mutate = vi.fn();
  approveMutation.mutateAsync = vi.fn(() => Promise.resolve());
  rejectMutation.mutate = vi.fn();
  rejectMutation.mutateAsync = vi.fn();
  procState.data = [];
  procState.isPending = false;
  procState.isError = false;
  procurementTransition.mutateAsync = vi.fn(() => Promise.resolve());
  attentionState.data = [];
  attentionState.isPending = false;
  attentionState.isError = false;
  attentionState.refetch = vi.fn();
  retryMutation.mutate = vi.fn();
  retryMutation.isPending = false;
  linksState.data = [];
  linksState.isPending = false;
  linksState.isError = false;
  linksState.refetch = vi.fn();
  profileOptionsState.splice(0, profileOptionsState.length);
  profileListAvailability.unavailable = false;
  confirmMutation.mutate = vi.fn();
  confirmMutation.mutateAsync = vi.fn().mockResolvedValue(undefined);
  confirmMutation.isPending = false;
  authState.userId = 'u-mgr';
  authState.orgId = 'org-1';
  authState.role = 'Project Manager';
});

// ---------------------------------------------------------------------------
// C3 — Loading / empty / error+retry states (AC-904)
// ---------------------------------------------------------------------------

describe('Approvals page states', () => {
  it('T8 renders inside the list page template', () => {
    renderPage('timesheets');
    expect(screen.getByTestId('list-page-header')).toHaveTextContent('Approvals');
    expect(screen.getByTestId('list-page-header').closest('[data-slot="card"]')).not.toHaveClass('border-0');
  });

  it('C1: the preview failure retries the correction read it names', async () => {
    correctionState.isError = true;
    renderPage('timesheets');

    const previewTitle = screen.getByText('The selected queue could not be loaded.');
    const previewError = previewTitle.closest('[role="alert"]');
    expect(previewError).not.toBeNull();
    await userEvent.click(within(previewError as HTMLElement).getByRole('button', { name: 'Retry' }));
    expect(correctionState.refetch).toHaveBeenCalledTimes(1);
  });

  it('PERF-APPR-1: the queue reads only Requested procurements, not the whole org list', () => {
    renderPage('procurement');
    expect(procurementReads).toHaveBeenCalledWith({ status: 'Requested', enabled: true });
    expect(procurementReads).not.toHaveBeenCalledWith(undefined);
  });

  it('keeps the procurement queue idle for an Engineer who cannot decide it', () => {
    authState.role = 'Engineer';
    renderPage('all');
    expect(procurementReads).not.toHaveBeenCalledWith({ status: 'Requested' });
    expect(procurementReads).toHaveBeenCalledWith({ status: 'Requested', enabled: false });
  });

  it('AC-904: Approvals page renders approvals-loading skeleton while pending, approvals-empty when no submitted sheets, error + Retry that re-runs the query (NFR-TS-UI-001)', () => {
    // Loading
    queryState.isPending = true;
    queryState.data = undefined;
    renderPage();
    expect(screen.getAllByTestId('liststate-loading').length).toBeGreaterThan(0);
  });

  it('AC-904 / N6: nothing in EITHER queue → the inbox shows the page-level "all caught up" empty', () => {
    queryState.isPending = false;
    queryState.data = [];
    procState.data = [];
    renderPage();
    expect(screen.getByText(/nothing waits for you/i)).toBeInTheDocument();
  });

  it('AC-NAR-002 (C-1) a customer invoice awaiting the viewer keeps the page out of "all caught up" and counts in the All tab', () => {
    authState.role = 'Admin';
    queryState.data = [];
    procState.data = [];
    invoiceState.rows = [{ id: 'si-1' }, { id: 'si-2' }];
    renderPage('all');
    expect(screen.queryByTestId('approvals-caught-up')).toBeNull();
    const scope = screen.getByLabelText('Approvals scope');
    expect(within(scope).getByText('All pending').closest('[role="tab"], button')).toHaveTextContent('2');
  });

  it('AC-NAR-002 (C-1) while the invoices awaiting the viewer are still loading, the page does not claim "all caught up"', () => {
    queryState.data = [];
    procState.data = [];
    invoiceState.isPending = true;
    renderPage();
    expect(screen.queryByTestId('approvals-caught-up')).toBeNull();
  });

  // The clear-queue claim lists only scopes available to this viewer.
  it('AC-NAR-002 (C-1): caught-up scope omits customer invoices this viewer cannot approve', () => {
    queryState.data = [];
    procState.data = [];
    renderPage();
    expect(screen.getByTestId('approvals-caught-up')).not.toHaveTextContent(/customer invoices/i);
  });

  it('AC-904: timesheet error + Retry re-runs the query (NFR-TS-UI-001)', () => {
    // A non-empty proc count keeps the page out of the caught-up collapse so the
    // timesheet section (and its error+Retry) renders independently.
    procState.data = [{ id: 'pr1', status: 'Requested', requested_by_id: 'someone' }];
    queryState.isPending = false;
    queryState.isError = true;
    queryState.data = undefined;
    const refetchMock = vi.fn();
    queryState.refetch = refetchMock;
    renderPage();
    const retryBtn = within(screen.getByTestId('approvals-waiting-error')).getAllByRole('button', { name: /retry/i });
    expect(retryBtn).toHaveLength(1);
    fireEvent.click(retryBtn[0]);
    expect(refetchMock).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------
// C3 — Data renders (AC-904)
// ---------------------------------------------------------------------------

describe('Approvals page data', () => {
  it('renders submitted sheets with owner full_name and the formatted week label', () => {
    queryState.isPending = false;
    queryState.isError = false;
    queryState.data = submittedSheets;
    renderPage();
    const preview = screen.getByRole('region', { name: /Approval preview/i });
    expect(within(preview).getByText('Dave Engineer')).toBeInTheDocument();
    // Week of 2026-06-01 → "Week of 1 Jun" (formatted, TZ-safe). The facts line also names the waiting-since day.
    expect(within(preview).getAllByText(/1 Jun/).length).toBeGreaterThan(0);
  });

  it('renders summed hours per sheet', () => {
    queryState.isPending = false;
    queryState.isError = false;
    queryState.data = submittedSheets;
    renderPage();
    const preview = screen.getByRole('region', { name: /Approval preview/i });
    // 8 hours in entries, written in the viewer's number format with its unit (#2089), as the amount fact of the evidence header
    expect(within(within(preview).getByRole('list', { name: 'Decision facts' })).getByText('8 hours')).toBeInTheDocument();
  });

  it('FR-L10N-020: a procurement queue row renders its OWN currency, not USD', () => {
    procState.data = [{ id: 'pr1', title: 'Structural steel', status: 'Requested', requested_by_id: 'someone', total_value: 1000, currency: 'EUR' }];
    render(
      <MemoryRouter initialEntries={['/approvals?scope=procurement']}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ToastProvider>
            <ApprovalsPage />
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.getAllByText('€1,000').length).toBeGreaterThan(0);
    expect(screen.queryByText('$1,000')).not.toBeInTheDocument();
  });
});

it('C9 the site-cash approval link opens its float record', async () => {
  authState.role = 'Admin';
  expenseState.data = [{ claim: { id: 'ex1', created_at: '2026-06-03', status: 'Submitted', claimant_id: 'other', claim_number: 'EXP-1', title: 'Travel', amount: 250, currency: 'USD', claimant: { full_name: 'Colleague' } }, route: { route: 'project', approvers: [{ id: 'u-mgr' }] } }];
  imprestState.data = { plans: [], replenishments: [{
    id: 'rep-1', float_id: 'f1', number: 'REP-1', status: 'Requested', requested_by: 'u-cust', approved_by: null,
    amount: 1000, float: { custodian_id: 'u-cust', project: { name: 'North Terminal' }, currency: 'IDR' },
  }] };
  const user = userEvent.setup();
  // fix-waiting: site cash is its own kind in the shared waiting list, so it has its own scope (deliberate UX change; the goal, opening the float, is unchanged).
  renderPage('imprest');
  await user.click(screen.getByRole('link', { name: 'REP-1' }));
  expect(screen.getByTestId('approvals-location')).toHaveTextContent('/imprest/f1');
});

// ---------------------------------------------------------------------------
// C4 — Approve/Reject buttons wired to mutations (AC-911 UI, FR-TS-005)
// ---------------------------------------------------------------------------

describe('Approvals desktop bulk actions (AC-912)', () => {
  it('AC-912: the queue shows labelled desktop checkboxes while preserving the selected preview', async () => {
    queryState.data = desktopSheets;
    renderPage();
    expect(screen.getByRole('checkbox', { name: /Dave Engineer.*Week of 1 Jun/i })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Erin Analyst.*Week of 8 Jun/i })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: /Approval preview/i })).getByText('Dave Engineer')).toBeInTheDocument();
  });

  it('AC-912: partial desktop selection approves exactly the selected sheets after one confirmation', async () => {
    queryState.data = desktopSheets;
    approveMutation.mutateAsync = vi.fn(() => Promise.resolve());
    renderPage();
    await userEvent.click(screen.getByRole('checkbox', { name: /Dave Engineer.*Week of 1 Jun/i }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Erin Analyst.*Week of 8 Jun/i }));
    await userEvent.click(screen.getByRole('button', { name: /Approve 2/i }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Approve 2/i }));
    await waitFor(() => expect(approveMutation.mutateAsync).toHaveBeenCalledTimes(2));
    expect(approveMutation.mutateAsync).toHaveBeenNthCalledWith(1, { id: 'ts-1', batch: true });
    expect(approveMutation.mutateAsync).toHaveBeenNthCalledWith(2, { id: 'ts-2', batch: true });
    expect(await screen.findByTestId('decision-outcome')).toHaveTextContent(/2 approved/i);
  });

  it('AC-912: scope=all selects both eligible kinds', async () => {
    queryState.data = desktopSheets;
    procState.data = [{ id: 'pr-1', title: 'Structural steel', status: 'Requested', requested_by_id: 'someone', total_value: 1000, currency: 'EUR' }];
    renderPage('all');
    expect(screen.getAllByRole('checkbox')).toHaveLength(5);
    expect(screen.getByRole('button', { name: /Structural steel/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all eligible items' }));
    expect(screen.getByRole('checkbox', { name: /select structural steel/i })).toBeChecked();
    expect(screen.getByRole('button', { name: /Approve 4 items/i })).toBeEnabled();
  });

  it('AC-912: empty and procurement-only scopes have no timesheet selection', () => {
    queryState.data = [];
    renderPage();
    expect(screen.queryByRole('checkbox', { name: /select Dave Engineer/i })).not.toBeInTheDocument();

    queryState.data = desktopSheets;
    procState.data = [{ id: 'pr-1', title: 'Structural steel', status: 'Requested', requested_by_id: 'someone', total_value: 1000, currency: 'EUR' }];
    renderPage('procurement');
    expect(screen.queryByRole('checkbox', { name: /select Dave Engineer/i })).not.toBeInTheDocument();
  });

  describe('S-18 UX-061: the header shows eligibility before selection', () => {
    it('the header shows how many of the queued sheets can be bulk-approved', async () => {
      queryState.data = desktopSheets; // 3 Submitted sheets, all approvable
      renderPage();
      expect(screen.getByText(/^3 eligible$/i)).toBeInTheDocument();
    });

    it('a sheet that is no longer approvable narrows the announced eligible count, and its checkbox never appears', async () => {
      // ts-2 raced to Approved since it was queued — still listed, but not bulk-approvable.
      queryState.data = [
        desktopSheets[0],
        { ...desktopSheets[1], status: 'Approved' },
      ];
      renderPage();
      expect(screen.getByText(/^1 eligible$/i)).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: /Dave Engineer.*Week of 1 Jun/i })).toBeInTheDocument();
      expect(screen.queryByRole('checkbox', { name: /Erin Analyst/i })).not.toBeInTheDocument();
    });
  });
});

describe('Approvals procurement bulk approval (AC-1578)', () => {
  it('AC-1578: selecting all from a mixed selection selects every purchase', async () => {
    authState.role = 'Project Manager';
    procState.data = [
      { id: 'pr-1', title: 'Roof package', status: 'Requested', requested_by_id: 'u-requester-1', total_value: 100, currency: 'USD', created_at: '2026-06-01T00:00:00Z' },
      { id: 'pr-2', title: 'HVAC package', status: 'Requested', requested_by_id: 'u-requester-2', total_value: 200, currency: 'USD', created_at: '2026-06-02T00:00:00Z' },
    ];
    renderPage('procurement');

    const roof = screen.getByRole('checkbox', { name: /select roof package/i });
    const hvac = screen.getByRole('checkbox', { name: /select hvac package/i });
    const selectAll = screen.getByRole('checkbox', { name: /select all eligible items/i });
    await userEvent.click(roof);
    expect(roof).toBeChecked();
    expect(hvac).not.toBeChecked();

    await userEvent.click(selectAll);
    expect(roof).toBeChecked();
    expect(hvac).toBeChecked();

    await userEvent.click(selectAll);
    expect(roof).not.toBeChecked();
    expect(hvac).not.toBeChecked();
    expect(screen.queryByRole('group', { name: 'Bulk approve' })).not.toBeInTheDocument();
  });

  it('AC-1578: approves every selected purchase and reports the all-success result', async () => {
    authState.role = 'Project Manager';
    procState.data = [
      { id: 'pr-1', title: 'Roof package', status: 'Requested', requested_by_id: 'u-requester-1', total_value: 100, currency: 'USD', created_at: '2026-06-01T00:00:00Z' },
    ];
    renderPage('procurement');

    await userEvent.click(screen.getByRole('checkbox', { name: /select all eligible items/i }));
    await userEvent.click(screen.getByRole('button', { name: /approve 1/i }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /approve 1/i }));

    await waitFor(() => expect(procurementTransition.mutateAsync).toHaveBeenCalledExactlyOnceWith({ id: 'pr-1', to: 'Approved' }));
    expect(await screen.findByTestId('decision-outcome')).toHaveTextContent(/purchases approved/i);
  });

  it('AC-1578: selects purchase rows and reports per-row failures without cancelling successful approvals', async () => {
    authState.role = 'Project Manager';
    procState.data = [
      { id: 'pr-1', title: 'Roof package', status: 'Requested', requested_by_id: 'u-requester-1', total_value: 100, currency: 'USD', created_at: '2026-06-01T00:00:00Z' },
      { id: 'pr-2', title: 'HVAC package', status: 'Requested', requested_by_id: 'u-requester-2', total_value: 200, currency: 'USD', created_at: '2026-06-02T00:00:00Z' },
    ];
    procurementTransition.mutateAsync = vi.fn(({ id }: { id: string }) => (
      id === 'pr-2' ? Promise.reject(new Error('not authorized for this approval route')) : Promise.resolve()
    ));
    renderPage('procurement');

    await userEvent.click(screen.getByRole('checkbox', { name: /select all eligible items/i }));
    await userEvent.click(screen.getByRole('button', { name: /approve 2/i }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Roof package');
    expect(dialog).toHaveTextContent('HVAC package');
    await userEvent.click(within(dialog).getByRole('button', { name: /approve 2/i }));

    await waitFor(() => expect(procurementTransition.mutateAsync).toHaveBeenCalledTimes(2));
    expect(procurementTransition.mutateAsync).toHaveBeenNthCalledWith(1, { id: 'pr-1', to: 'Approved' });
    expect(procurementTransition.mutateAsync).toHaveBeenNthCalledWith(2, { id: 'pr-2', to: 'Approved' });
    const banner = await screen.findByTestId('decision-outcome');
    expect(banner).toHaveAttribute('role', 'alert');
    expect(banner).toHaveTextContent(/1 approved, 1 failed/i);
    expect(banner).toHaveTextContent('HVAC package');
  });

  it('AC-1578: reports the purchase when every selected approval is refused', async () => {
    authState.role = 'Project Manager';
    procState.data = [
      { id: 'pr-1', title: 'Roof package', status: 'Requested', requested_by_id: 'u-requester-1', total_value: 100, currency: 'USD', created_at: '2026-06-01T00:00:00Z' },
    ];
    procurementTransition.mutateAsync = vi.fn(() => Promise.reject(new Error('not authorized for this approval route')));
    renderPage('procurement');

    await userEvent.click(screen.getByRole('checkbox', { name: /select all eligible items/i }));
    await userEvent.click(screen.getByRole('button', { name: /approve 1/i }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /approve 1/i }));

    const banner = await screen.findByTestId('decision-outcome');
    expect(banner).toHaveAttribute('role', 'alert');
    expect(banner).toHaveTextContent(/1 failed/i);
    expect(banner).toHaveTextContent('Roof package');
  });
});

// ---------------------------------------------------------------------------
// S-18 / UX-060 — ONE approval queue grammar at phone width. The old stacked branch rendered
// procurement expand-rows AND a separate timesheet "Team approvals queue" with its own Select —
// two interaction systems in one inbox. Phone now renders the SAME queue + preview grammar as
// desktop (stacked), preserving each type's evidence and decision rules.
// ---------------------------------------------------------------------------
describe('S-18 UX-060: phone width renders the unified queue + preview grammar', () => {
  it('procurement and timesheet items share ONE queue region and ONE preview region — no second queue system', async () => {
    queryState.data = submittedSheets;
    procState.data = [{ id: 'pr-1', title: 'Structural steel', status: 'Requested', requested_by_id: 'someone', total_value: 1000, currency: 'EUR' }];
    renderPage('all', false);

    const queue = screen.getByTestId('approvals-queue-region');
    // #2058: on a phone only the first group starts open; its line opens the next one.
    await userEvent.click(within(queue).getByRole('button', { name: /^Later/ }));
    expect(within(queue).getByRole('button', { name: /Structural steel/i })).toBeInTheDocument();
    expect(within(queue).getByRole('button', { name: /Dave Engineer/i })).toBeInTheDocument();

    // The two retired interaction systems are gone from the inbox entirely.
    expect(screen.queryByTestId('approvals-timesheets-mobile-section')).not.toBeInTheDocument();
    expect(screen.queryByText(/team approvals queue/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/procurement awaiting you/i)).not.toBeInTheDocument();

    expect(screen.queryByTestId('approvals-preview-region')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^approve$/i })).not.toBeInTheDocument();
    await userEvent.click(within(queue).getByRole('button', { name: /Structural steel/i }));
    const preview = screen.getByTestId('approvals-preview-region');
    expect(within(preview).getByRole('heading', { name: /Structural steel/i })).toBeInTheDocument();
  });

  it('a payment request and the purchase that it decides stand as one row', () => {
    procState.data = [{ id: 'pr-1', title: 'Structural steel', status: 'Requested', requested_by_id: 'someone', total_value: 1000, currency: 'EUR' }, { id: 'pr-2', title: 'Crane rental', status: 'Requested', requested_by_id: 'someone', total_value: 1000, currency: 'EUR' }];
    databaseState.data = [{ kind: 'payment_request', recordId: 'r1', projectId: null, title: 'PP-0001 · Steel bill', createdAt: '2026-01-01T00:00:00Z', requesterName: 'Ada', amount: 1110, currency: 'EUR', projectName: 'Tower A', purchaseId: 'pr-1' }];
    onTestFinished(() => { databaseState.data = []; procState.data = []; });
    renderPage('all', true);
    const rows = [...screen.getByTestId('approvals-queue-list').querySelectorAll('button[data-queue-key]')].map((row) => row.getAttribute('data-queue-key'));
    expect(rows.sort()).toEqual(['payment_request:r1', 'procurement:pr-2']);
  });

  it('selecting a timesheet row previews it in the same preview region with its decision controls', async () => {
    queryState.data = submittedSheets;
    procState.data = [{ id: 'pr-1', title: 'Structural steel', status: 'Requested', requested_by_id: 'someone', total_value: 1000, currency: 'EUR' }];
    renderPage('all', false);

    await userEvent.click(screen.getByRole('button', { name: /Dave Engineer/i }));
    const preview = screen.getByTestId('approvals-preview-region');
    expect(within(preview).getByText('Dave Engineer')).toBeInTheDocument();
    expect(within(screen.getByTestId('decision-bar')).getByRole('button', { name: /^approve$/i })).toBeInTheDocument();
    expect(within(screen.getByTestId('decision-bar')).getByRole('button', { name: /^return$/i })).toBeInTheDocument();
  });

  it('shows the eligible count and supports selecting and clearing on a phone', async () => {
    queryState.data = desktopSheets;
    renderPage('timesheets', false);
    const week = screen.getByRole('checkbox', { name: /Dave Engineer.*Week of 1 Jun/i });
    expect(screen.getByText(/^3 eligible$/i)).toBeInTheDocument();
    await userEvent.click(week);
    expect(week).toBeChecked();
    const bar = screen.getByRole('group', { name: 'Bulk approve' });
    expect(within(bar).getByText(/1 selected/)).toBeVisible();
    await userEvent.click(within(bar).getByRole('button', { name: 'Clear' }));
    expect(week).not.toBeChecked();
  });
});

describe('approval queue summary', () => {
  it('names and counts the timesheets awaiting my decision', () => {
    queryState.data = submittedSheets;
    renderPage('timesheets');

    const waiting = screen.getByTestId('approvals-waiting-summary');
    expect(within(waiting).getByRole('heading', { name: /^\d+ waiting$/ })).toBeInTheDocument();
    expect(within(waiting).getByTestId('approvals-waiting-count')).toHaveTextContent(String(submittedSheets.length));
  });
});

// ---------------------------------------------------------------------------
// S-18 / RF-042 — the empty inbox explains PMO scope: documents entered directly in ERP are
// approved in ERP, so "all caught up" must never claim no approvals exist anywhere.
// ---------------------------------------------------------------------------
it('S-18 RF-042: the caught-up empty state scopes the claim to PMO and points ERP-entered documents to ERP', () => {
  queryState.data = [];
  procState.data = [];
  renderPage('all');
  const caughtUp = screen.getByTestId('approvals-caught-up');
  expect(caughtUp).toHaveTextContent(/in PMO/i);
  expect(caughtUp).toHaveTextContent(/ERPNext/i);
  // The clear-queue summary names only scopes available to this role in the inbox.
  expect(caughtUp).toHaveTextContent(/procurement/i);
  expect(caughtUp).toHaveTextContent(/timesheets/i);
  expect(caughtUp).not.toHaveTextContent(/customer invoices/i);
});

it('S-18: Finance sees only approval kinds that Finance can act on', () => {
  authState.role = 'Finance';
  queryState.data = [];
  procState.data = [];
  renderPage('all');
  const caughtUp = screen.getByTestId('approvals-caught-up');
  expect(caughtUp).toHaveTextContent(/procurement/i);
  expect(caughtUp).toHaveTextContent(/expense claims/i);
  expect(caughtUp).toHaveTextContent(/customer invoices/i);
  expect(caughtUp).not.toHaveTextContent(/timesheets/i);
});

// ---------------------------------------------------------------------------
// C4 — Approve/Reject buttons wired to mutations (AC-911 UI, FR-TS-005)
// ---------------------------------------------------------------------------

describe('Approvals page actions', () => {
  it("T2/AC-911 (UI): an Approvals row offers Approve and Return; Approve opens a default-tone confirm and the approve mutation fires only on Confirm, then toasts (FR-TS-005)", async () => {
    queryState.isPending = false;
    queryState.isError = false;
    queryState.data = submittedSheets;
    renderPage();

    expect(screen.getByRole('region', { name: /Approval preview/i })).toHaveTextContent('Dave Engineer');
    const approveBtn = within(screen.getByTestId('decision-bar')).getByRole('button', { name: /^approve$/i });
    // "Return" is the IA-3 label for the reject transition (sends the week back).
    const returnBtn = within(screen.getByTestId('decision-bar')).getByRole('button', { name: /^return$/i });
    expect(approveBtn).toBeInTheDocument();
    expect(returnBtn).toBeInTheDocument();

    await userEvent.click(approveBtn);
    // Owner rule: nothing approves on the first click.
    expect(approveMutation.mutateAsync).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();

    // C2d: the decision commit is awaited (`mutateAsync`) so the dialog stays open until the
    // write settles; the recorded decision payload is unchanged.
    await userEvent.click(within(dialog).getByRole('button', { name: /^Approve$/i }));
    expect(approveMutation.mutateAsync).toHaveBeenCalledTimes(1);
    expect(approveMutation.mutateAsync).toHaveBeenCalledWith({ id: 'ts-1' });
    // One decision, one message: inside the queue it is the in-page banner, not a toast.
    expect(await screen.findByTestId('decision-outcome')).toHaveTextContent(/approved/i);
  });

  it('T3: Return requires a reason and the reject mutation fires only on Confirm', async () => {
    queryState.isPending = false;
    queryState.isError = false;
    queryState.data = submittedSheets;
    renderPage();

    expect(screen.getByRole('region', { name: /Approval preview/i })).toHaveTextContent('Dave Engineer');
    await userEvent.click(within(screen.getByTestId('decision-bar')).getByRole('button', { name: /^return$/i }));
    expect(rejectMutation.mutateAsync).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: /^Return$/i });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByRole('textbox', { name: /reason for returning/i }), 'Please correct the hours');
    await userEvent.click(confirm);
    // C2d: the decision commit is awaited (`mutateAsync`); the reason still rides in `notes`.
    expect(rejectMutation.mutateAsync).toHaveBeenCalledTimes(1);
    expect(rejectMutation.mutateAsync).toHaveBeenCalledWith(
      { id: 'ts-1', notes: 'Please correct the hours' },
    );
  });
});

// ---------------------------------------------------------------------------
// P3b — the ERP push "needs attention" + Employee-link Confirm operator surfaces (AC-TSP-051)
// ---------------------------------------------------------------------------
describe('Approvals page — P3b ERP push attention + Employee-link confirm (AC-TSP-051)', () => {
  const failedRow = {
    timesheet_id: 'ts-99',
    push_state: 'failed',
    // ⚑ I-14: `employee-unlinked` is ERP-side and a retry can never fix it, so Retry is now WITHHELD
    // for it — this row proves the RETRY contract, so it carries a genuinely retryable cause.
    push_error: 'external-unreachable',
    ts_number: null,
    week_start_date: '2026-01-05',
    approved_by: 'u-mgr',
    owner_name: 'Dave Engineer',
  };
  const proposedLink = {
    id: 'emp-1',
    employee_name: 'Jane Doe',
    employee_number: 'HR-EMP-00087',
    work_email: 'jane@co.test',
    link_proposed_reason: 'unique work_email match',
    profile_id: 'profile-1',
    profile_name: 'Jane Q. Doe',
    profile_email: 'jane.doe@pmo.test',
  };

  it('AC-TSP-051: an authorized approver (the sheet\'s own approved_by) sees the failure + reason + a Retry affordance', async () => {
    authState.userId = 'u-mgr';
    authState.role = 'Project Manager';
    attentionState.data = [failedRow];
    renderPage();

    expect(screen.getByText('Dave Engineer')).toBeInTheDocument();
    expect(screen.getByText(/could not be reached/i)).toBeInTheDocument();
    const retryBtn = screen.getByRole('button', { name: /retry/i });
    expect(retryBtn).toBeInTheDocument();

    await userEvent.click(retryBtn);
    expect(retryMutation.mutate).toHaveBeenCalledWith(
      { timesheetId: 'ts-99' },
      expect.anything(),
    );
  });

  // NOTE: the "sees the failure but no Retry" negative case is unreachable AT THIS PAGE by
  // construction — `canApproveTimesheets` (Admin·Exec·PM, gating the whole ERP-attention section's
  // visibility) is a strict subset of the push_timesheet privileged set (Admin·Exec·PM·Finance), so
  // every role that can even see this section is retry-privileged. The canRetry=false render path
  // (a viewer who is neither the approver nor privileged) is proven at the component layer instead:
  // `src/components/timesheets/PushStateBadge.test.tsx` ("a non-privileged viewer sees the failure but
  // NO Retry affordance").

  it('FR-TSP-173: with NO mirror row (attention queue empty) the page renders fully — no ERP section, no error state', () => {
    attentionState.data = [];
    queryState.data = submittedSheets;
    renderPage();
    expect(screen.queryByText(/could not be reached/i)).not.toBeInTheDocument();
    // The ordinary approvals surface still renders (never blocked by the ERP badge's absence).
    expect(screen.getByRole('region', { name: /Approval preview/i })).toBeInTheDocument();
  });

  it('AC-TSP-092(ux): an Admin sees a proposed Employee link + match reason + a Confirm affordance', async () => {
    authState.role = 'Admin';
    linksState.data = [proposedLink];
    profileOptionsState.push({ id: 'profile-1', full_name: 'Jane Q. Doe', email: 'jane.doe@pmo.test', status: 'active' });
    renderPage();

    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    expect(screen.getByText(/unique work_email match/)).toBeInTheDocument();
    const confirmBtn = screen.getByRole('button', { name: /^confirm: /i });

    await userEvent.click(confirmBtn);
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /confirm link/i }));
    expect(confirmMutation.mutateAsync!).toHaveBeenCalledWith(
      { erpEmployeeId: 'emp-1', profileId: 'profile-1' },
    );
  });

  it('AC-S30-001: an unavailable candidate list keeps the approvals page usable and withholds identity confirmation', () => {
    authState.role = 'Admin';
    linksState.data = [{
      ...proposedLink,
      employee_name: 'Synthetic ERP Worker',
      employee_number: 'WORKER-019',
      work_email: 'worker-019@example.test',
      profile_id: null,
      profile_name: null,
      profile_email: null,
    }];
    profileListAvailability.unavailable = true;
    renderPage();

    expect(screen.getByRole('heading', { name: 'Approvals' })).toBeInTheDocument();
    expect(screen.getByText(/No active PMO profiles are available/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^confirm: /i })).not.toBeInTheDocument();
  });

  it('AC-S30-003: an Admin explicitly selects the alternate identity and a failed confirmation keeps it for retry', async () => {
    authState.role = 'Admin';
    linksState.data = [{
      ...proposedLink,
      id: 'emp-unlinked',
      employee_name: 'Synthetic ERP Worker',
      employee_number: 'WORKER-017',
      work_email: 'worker-017@example.test',
      link_proposed_reason: 'No confident PMO match was found',
      profile_id: null,
      profile_name: null,
      profile_email: null,
    }];
    profileOptionsState.push(
      { id: 'profile-a', full_name: 'Casey Reviewer', email: 'candidate-a@example.test', status: 'active' },
      { id: 'profile-b', full_name: 'Casey Reviewer', email: 'candidate-b@example.test', status: 'active' },
    );
    confirmMutation.mutateAsync = vi.fn()
      .mockRejectedValueOnce(new Error('synthetic conflict'))
      .mockResolvedValueOnce(undefined);
    renderPage();

    const chooser = screen.getByRole('combobox', { name: 'PMO user to attribute hours to' });
    await userEvent.click(chooser);
    await userEvent.click(await screen.findByRole('option', { name: 'Casey Reviewer · candidate-b@example.test' }));
    expect(screen.getByText(/Hours would be attributed to/)).toHaveTextContent('Casey Reviewer');
    expect(confirmMutation.mutateAsync).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /^confirm: /i }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Synthetic ERP Worker');
    expect(dialog).toHaveTextContent('candidate-b@example.test');
    await userEvent.click(within(dialog).getByRole('button', { name: /confirm link/i }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/couldn't confirm this employee link/i);
    expect(chooser).toHaveTextContent('candidate-b@example.test');
    await userEvent.click(within(dialog).getByRole('button', { name: /confirm link/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(confirmMutation.mutateAsync).toHaveBeenNthCalledWith(1, { erpEmployeeId: 'emp-unlinked', profileId: 'profile-b' });
    expect(confirmMutation.mutateAsync).toHaveBeenNthCalledWith(2, { erpEmployeeId: 'emp-unlinked', profileId: 'profile-b' });
  });

  it('AC-TSP-092(ux): a non-Admin sees the proposed link but NO Confirm affordance', () => {
    authState.role = 'Project Manager';
    linksState.data = [proposedLink];
    profileOptionsState.push({ id: 'profile-1', full_name: 'Jane Q. Doe', email: 'jane.doe@pmo.test', status: 'active' });
    renderPage();

    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^confirm: /i })).not.toBeInTheDocument();
  });

  // ⚑ I-13 (rendered Discover pass) — Retry gave ZERO feedback: no toast, no state change, no console
  // error, while the budget Retry two screens away toasts. `useTimesheetApproval` had no `onError` on
  // either path, so a failed re-drive was indistinguishable from a successful one AND from a dead
  // button. Both outcomes are now stated.
  it('I-13 a Retry that FAILS says so — a silent retry is indistinguishable from a dead button', async () => {
    authState.userId = 'u-mgr';
    authState.role = 'Project Manager';
    attentionState.data = [failedRow];
    retryMutation.mutate = vi.fn((_vars, opts) => opts?.onError?.(new Error('ERPNext is unreachable')));
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await findToastAnnouncement('alert', /could not be pushed|update failed/i)).toBeInTheDocument();
  });

  it('I-13 a Retry that SUCCEEDS says so too', async () => {
    authState.userId = 'u-mgr';
    authState.role = 'Project Manager';
    attentionState.data = [failedRow];
    retryMutation.mutate = vi.fn((_vars, opts) => opts?.onSuccess?.());
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await findToastAnnouncement('status', /pushed to ERPNext/i)).toBeInTheDocument();
  });

  // ⚑ I-12 — axe `landmark-unique`: `<section aria-label="Employee links awaiting confirmation">`
  // wrapped a `<div role="region">` carrying the IDENTICAL accessible name, so a screen-reader user
  // met the same landmark twice with nothing distinguishing them.
  it('I-12 the Employee-link queue is ONE landmark, not two with the same name', () => {
    authState.role = 'Admin';
    linksState.data = [proposedLink];
    renderPage();
    expect(screen.getAllByRole('region', { name: /Employee links awaiting confirmation/i })).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// T18 — Supplementary read errors and scoped retry (AC-T18-APP-001..003)
// ---------------------------------------------------------------------------
describe('Approvals page — T18 supplementary read errors and scoped retry (AC-T18-APP-001..003)', () => {
  const sampleFailedRow: AttentionRow = {
    timesheet_id: 'ts-attention-1',
    push_state: 'failed',
    push_error: 'external-unreachable',
    ts_number: null,
    week_start_date: '2026-01-05',
    approved_by: 'u-mgr',
    owner_name: 'Dave Engineer',
  };

  const sampleProposedLink: ProposedLink = {
    id: 'emp-link-1',
    employee_name: 'Jane Doe',
    employee_number: 'HR-EMP-00087',
    work_email: 'jane@co.test',
    link_proposed_reason: 'unique work_email match',
    profile_id: 'profile-1',
    profile_name: 'Jane Q. Doe',
    profile_email: 'jane.doe@pmo.test',
  };

  it('AC-T18-APP-001: Given the push list fails and employee links remain healthy, when the user sees and retries its labelled error, then only push query refetch fires, not the push mutation or employee read, and normal inbox/other section remain usable; successful nonempty data returns after refetch', async () => {
    authState.role = 'Admin';
    queryState.data = submittedSheets;
    attentionState.isError = true;
    attentionState.data = [];
    linksState.isError = false;
    linksState.data = [sampleProposedLink];
    profileOptionsState.push({ id: 'profile-1', full_name: 'Jane Q. Doe', email: 'jane.doe@pmo.test', status: 'active' });

    const view = renderPage('all');

    // Push error region is visible and labelled
    const pushRegion = screen.getByRole('region', { name: /ERP pushes needing attention/i });
    expect(pushRegion).toBeInTheDocument();
    expect(within(pushRegion).getByRole('alert')).toBeInTheDocument();

    // Employee link section remains healthy and usable
    const linkRegion = screen.getByRole('region', { name: /Employee links awaiting confirmation/i });
    expect(linkRegion).toBeInTheDocument();
    expect(within(linkRegion).getByText('Jane Doe')).toBeInTheDocument();

    // Normal inbox / preview region remain usable
    expect(within(screen.getByRole('region', { name: /Approvals queue/i })).getByText(/Dave Engineer/)).toBeInTheDocument();

    // User retries the labelled push error
    const retryBtn = within(pushRegion).getByRole('button', { name: /retry/i });
    await userEvent.click(retryBtn);

    // Only push refetch fires — zero write mutations and zero employee refetch
    expect(attentionState.refetch).toHaveBeenCalledTimes(1);
    expect(linksState.refetch).not.toHaveBeenCalled();
    expect(queryState.refetch).not.toHaveBeenCalled();
    expect(retryMutation.mutate).not.toHaveBeenCalled();
    expect(confirmMutation.mutate).not.toHaveBeenCalled();
    expect(confirmMutation.mutateAsync).not.toHaveBeenCalled();

    // Model rerender to successful nonempty list after refetch
    attentionState.isError = false;
    attentionState.data = [sampleFailedRow];
    view.rerender(
      <MemoryRouter initialEntries={['/approvals?scope=all']}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ToastProvider>
            <ApprovalsPage />
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );

    const recoveredPushRegion = screen.getByRole('region', { name: /ERP pushes needing attention/i });
    expect(within(recoveredPushRegion).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(recoveredPushRegion).getByText('Dave Engineer')).toBeInTheDocument();
  });

  it('AC-T18-APP-002: Given the employee review fails and push remains healthy, when the user retries its labelled error, then only links.refetch fires, not link confirmation or push query, and successful links/profiles return; other inbox remains usable', async () => {
    authState.role = 'Admin';
    queryState.data = submittedSheets;
    attentionState.isError = false;
    attentionState.data = [sampleFailedRow];
    linksState.isError = true;
    linksState.data = [];
    profileOptionsState.push({ id: 'profile-1', full_name: 'Jane Q. Doe', email: 'jane.doe@pmo.test', status: 'active' });

    const view = renderPage('all');

    // Employee link error region is visible and labelled
    const linkRegion = screen.getByRole('region', { name: /Employee links awaiting confirmation/i });
    expect(linkRegion).toBeInTheDocument();
    expect(within(linkRegion).getByRole('alert')).toBeInTheDocument();

    // Push attention section is healthy and usable
    const pushRegion = screen.getByRole('region', { name: /ERP pushes needing attention/i });
    expect(pushRegion).toBeInTheDocument();
    expect(within(pushRegion).getByText('Dave Engineer')).toBeInTheDocument();

    // Normal inbox remains usable
    expect(within(screen.getByRole('region', { name: /Approvals queue/i })).getByText(/Dave Engineer/)).toBeInTheDocument();

    // User retries the labelled employee link error
    const retryBtn = within(linkRegion).getByRole('button', { name: /retry/i });
    await userEvent.click(retryBtn);

    // Only links.refetch fires — zero confirm mutations and zero push refetch
    expect(linksState.refetch).toHaveBeenCalledTimes(1);
    expect(attentionState.refetch).not.toHaveBeenCalled();
    expect(confirmMutation.mutate).not.toHaveBeenCalled();
    expect(confirmMutation.mutateAsync).not.toHaveBeenCalled();
    expect(queryState.refetch).not.toHaveBeenCalled();
    expect(retryMutation.mutate).not.toHaveBeenCalled();

    // Model rerender to successful nonempty list after refetch
    linksState.isError = false;
    linksState.data = [sampleProposedLink];
    view.rerender(
      <MemoryRouter initialEntries={['/approvals?scope=all']}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ToastProvider>
            <ApprovalsPage />
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );

    const recoveredLinkRegion = screen.getByRole('region', { name: /Employee links awaiting confirmation/i });
    expect(within(recoveredLinkRegion).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(recoveredLinkRegion).getByText('Jane Doe')).toBeInTheDocument();
  });

  it('AC-T18-APP-003: Given both fail, two individually named regions and retry controls remain separately operable; pending/success-empty/ineligible remain silent; handles stale data background errors and recovery to empty', async () => {
    authState.role = 'Admin';
    queryState.data = submittedSheets;
    attentionState.isError = true;
    attentionState.data = [sampleFailedRow]; // stale data retained from previous read
    linksState.isError = true;
    linksState.data = [sampleProposedLink]; // stale data retained
    profileOptionsState.push({ id: 'profile-1', full_name: 'Jane Q. Doe', email: 'jane.doe@pmo.test', status: 'active' });

    const view = renderPage('all');

    // Both named regions render and show honest error even with stale data present
    const pushRegion = screen.getByRole('region', { name: /ERP pushes needing attention/i });
    const linkRegion = screen.getByRole('region', { name: /Employee links awaiting confirmation/i });
    expect(pushRegion).toBeInTheDocument();
    expect(linkRegion).toBeInTheDocument();
    expect(within(pushRegion).getByRole('alert')).toBeInTheDocument();
    expect(within(linkRegion).getByRole('alert')).toBeInTheDocument();

    // Rest of inbox remains usable
    expect(screen.getByRole('region', { name: /Approvals queue/i })).toBeInTheDocument();

    // Separately operable retry controls: click push retry
    const pushRetryBtn = within(pushRegion).getByRole('button', { name: /retry/i });
    await userEvent.click(pushRetryBtn);
    expect(attentionState.refetch).toHaveBeenCalledTimes(1);
    expect(linksState.refetch).not.toHaveBeenCalled();
    expect(retryMutation.mutate).not.toHaveBeenCalled();
    expect(confirmMutation.mutate).not.toHaveBeenCalled();

    // Click employee link retry
    const linkRetryBtn = within(linkRegion).getByRole('button', { name: /retry/i });
    await userEvent.click(linkRetryBtn);
    expect(linksState.refetch).toHaveBeenCalledTimes(1);
    expect(attentionState.refetch).toHaveBeenCalledTimes(1);
    expect(retryMutation.mutate).not.toHaveBeenCalled();
    expect(confirmMutation.mutate).not.toHaveBeenCalled();

    // Recovery to empty: refetch returns empty queues (not error)
    attentionState.isError = false;
    attentionState.data = [];
    linksState.isError = false;
    linksState.data = [];
    view.rerender(
      <MemoryRouter initialEntries={['/approvals?scope=all']}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ToastProvider>
            <ApprovalsPage />
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );

    // Both sections disappear silently when empty
    expect(screen.queryByRole('region', { name: /ERP pushes needing attention/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Employee links awaiting confirmation/i })).not.toBeInTheDocument();

    // Pending / loading state (including disabled/no-org pending): remains silent
    attentionState.isPending = true;
    attentionState.data = undefined;
    linksState.isPending = true;
    linksState.data = undefined;
    view.rerender(
      <MemoryRouter initialEntries={['/approvals?scope=all']}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ToastProvider>
            <ApprovalsPage />
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('region', { name: /ERP pushes needing attention/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Employee links awaiting confirmation/i })).not.toBeInTheDocument();

    // Ineligible role: sections never mount
    authState.role = 'Finance';
    attentionState.isPending = false;
    attentionState.isError = true;
    linksState.isPending = false;
    linksState.isError = true;
    view.rerender(
      <MemoryRouter initialEntries={['/approvals?scope=all']}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ToastProvider>
            <ApprovalsPage />
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('region', { name: /ERP pushes needing attention/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Employee links awaiting confirmation/i })).not.toBeInTheDocument();
  });
});

// AC-NBR-030 — settled queue rows remain available while another read is pending or failed (no whole-list gate on the slowest read).
describe('AC-NBR-030 per-group loading', () => {
  const settledProc = { id: 'pr-settled', title: 'Settled steel order', status: 'Requested', requested_by_id: 'someone', total_value: 1500, currency: 'USD', created_at: '2026-06-01T00:00:00Z' };

  it('(P) invoices pending, procurement + timesheets settled: settled rows render, no caught-up', () => {
    authState.role = 'Admin';
    queryState.data = [];
    procState.data = [settledProc];
    invoiceState.isPending = true;
    renderPage('all');
    expect(within(screen.getByTestId('approvals-queue-region')).getByRole('button', { name: /Settled steel order/i })).toBeInTheDocument();
    expect(screen.queryByTestId('approvals-caught-up')).toBeNull();
  });

  it('(P) a pending timesheet read does not hold settled procurement rows', () => {
    authState.role = 'Admin';
    queryState.data = undefined;
    queryState.isPending = true;
    procState.data = [settledProc];
    renderPage('all');
    const queue = screen.getByTestId('approvals-queue-region');
    expect(within(queue).getByRole('button', { name: /Settled steel order/i })).toBeInTheDocument();
    expect(within(queue).getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('approvals-caught-up')).toBeNull();
  });

  it('(F) a failed timesheet read leaves settled procurement rows available and reports its own failure', () => {
    authState.role = 'Admin';
    queryState.data = undefined;
    queryState.isError = true;
    procState.data = [settledProc];
    renderPage('all');
    const queue = screen.getByTestId('approvals-queue-region');
    expect(within(queue).getByRole('button', { name: /Settled steel order/i })).toBeInTheDocument();
    expect(within(queue).getByText(/Couldn't load timesheets/)).toBeInTheDocument();
    expect(within(queue).getByTestId('approvals-waiting-error')).toBeInTheDocument();
    expect(screen.queryByTestId('approvals-caught-up')).toBeNull();
  });
});

describe('#3566 Back from an opened procurement restores the queue selection', () => {
  const Record = () => { const go = useNavigate(); return <button onClick={() => go(-1)}>record back</button>; };
  const mount = () => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    return render(
      <MemoryRouter initialEntries={['/approvals?scope=procurement']}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ToastProvider>
            <Routes>
              <Route path="/approvals" element={<ApprovalsPage />} />
              <Route path="/procurement/:id" element={<Record />} />
            </Routes>
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
  };
  const rows = (...ids: string[]) => ids.map((id) => ({ id, title: `Item ${id}`, status: 'Requested', requested_by_id: 'someone', total_value: 10, currency: 'EUR' }));
  const settle = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  it('reselects the second item and focuses its Open link', async () => {
    procState.data = rows('a', 'b');
    Element.prototype.scrollIntoView = vi.fn();
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByText('Item b'));
    await user.click(await screen.findByRole('link', { name: 'Open procurement' }));
    await user.click(screen.getByText('record back'));
    await settle(); await settle();
    expect(screen.getByRole('link', { name: 'Open procurement' })).toBe(document.activeElement);
  });

  it('an item that left the queue while away restores nothing', async () => {
    procState.data = rows('a', 'b');
    Element.prototype.scrollIntoView = vi.fn();
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByText('Item b'));
    await user.click(await screen.findByRole('link', { name: 'Open procurement' }));
    procState.data = rows('a');
    await user.click(screen.getByText('record back'));
    await settle(); await settle();
    expect(screen.queryByRole('link', { name: 'Open procurement' })).not.toBe(document.activeElement);
  });
});

describe('#3566 Back restores the item, its preview and the link for every kind that opens a record', () => {
  const Record = () => { const go = useNavigate(); return <button onClick={() => go(-1)}>record back</button>; };
  const claim = (id: string) => ({ route: null, claim: { id, title: `Claim ${id}`, claim_number: null, kind: 'claim', status: 'Submitted', amount: 10, currency: 'EUR', claimant_id: 'someone', project_id: null, budget_category: null, created_at: `2026-01-0${id}T00:00:00Z`, submitted_at: `2026-01-0${id}T00:00:00Z`, claimant: { full_name: 'Sam Reed' }, project: null } });
  const invoice = (id: string) => ({ id, si_number: `INV-${id}`, status: 'Submitted', amount: 10, currency: 'EUR', invoice_date: `2026-01-0${id}`, created_at: `2026-01-0${id}T00:00:00Z`, project: null, customer: null });
  const plan = (id: string) => ({ id, float_id: `f${id}`, month: `2026-0${id}-01`, status: 'Submitted', submitted_at: `2026-01-0${id}T00:00:00Z`, submitted_by: 'someone', lines: [], float: { custodian_id: 'someone', currency: 'EUR', project: { name: `Site ${id}` } } });
  const acceptance = (id: string) => ({ id, project_id: 'p1', work_order_id: `w${id}`, acceptance_date: `2026-01-0${id}`, is_final: false, prepared_by: 'someone', prepared_at: `2026-01-0${id}T00:00:00Z` });
  const material = (id: string) => ({ requestId: `m${id}`, stepPosition: 1, role: 'Project Manager', status: 'pending', since: `2026-01-0${id}T00:00:00Z` });
  const listed = (id: string) => ({ kind: 'daily_report', recordId: `d${id}`, projectId: null, title: `Report ${id}`, createdAt: `2026-01-0${id}T00:00:00Z` });
  const kinds: [kind: string, seed: () => void, record: RegExp][] = [
    ['expense', () => { expenseState.data = [claim('1'), claim('2')]; }, /^\/expenses\//],
    ['invoice', () => { invoiceState.rows = [invoice('1'), invoice('2')]; }, /^\/sales-invoices\//],
    ['imprest', () => { imprestState.data = { plans: [plan('1'), plan('2')], replenishments: [] }; }, /^\/imprest\//],
    ['work_order_acceptance', () => { bastState.data = [acceptance('1'), acceptance('2')]; }, /^\/work-orders\//],
    ['material', () => { materialState.data = [material('1'), material('2')]; }, /^\/material-requests\//],
    // Every kind the database lists shares one section, so one of them stands for all.
    ['daily_report', () => { databaseState.data = [listed('1'), listed('2')]; }, /^\/site-reports\//],
  ];
  afterEach(() => { bastState.data = []; materialState.data = []; databaseState.data = []; });

  it.each(kinds)('%s', async (_kind, seed, record) => {
    authState.role = 'Admin';
    onTestFinished(() => { authState.role = 'Project Manager'; });
    seed();
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/approvals?scope=all']}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ToastProvider><Routes><Route path="/approvals" element={<ApprovalsPage />} /><Route path="*" element={<Record />} /></Routes></ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    const rows = () => screen.getByTestId('approvals-queue-list').querySelectorAll<HTMLElement>('button[data-queue-key]');
    const openers = () => [...screen.getByTestId('approvals-preview-region').querySelectorAll<HTMLAnchorElement>('a[data-return-open]')];
    await waitFor(() => expect(rows()).toHaveLength(2));
    const key = rows()[1].dataset.queueKey;
    for (let nth = 0; nth < 3; nth += 1) {
      await user.click(rows()[1]);
      await waitFor(() => expect(openers().length).toBeGreaterThan(0));
      const opener = openers()[nth];
      if (!opener) break;
      const { href, dataset: { returnOpen } } = opener;
      expect(new URL(href).pathname).toMatch(record);
      await user.click(opener);
      await user.click(screen.getByText('record back'));
      await waitFor(() => expect(document.activeElement).toHaveAttribute('data-return-open', returnOpen));
      expect(document.activeElement).toHaveAttribute('href', new URL(href).pathname);
      expect([...rows()].find((row) => row.getAttribute('aria-pressed') === 'true')?.dataset.queueKey).toBe(key);
    }
  });
});

describe('E13 PM-2 start on the Approvals page', () => {
  type Tap = { event: string; properties: Record<string, unknown> };
  const win = window as unknown as { __pmoAnalyticsTap?: Tap[] };
  const jobEvents = () => (win.__pmoAnalyticsTap ?? []).filter((e) => e.event.startsWith('user_job_'));
  beforeEach(async () => {
    (await import('@/src/lib/analytics/jobs')).__resetJobsForTests();
    win.__pmoAnalyticsTap = [];
  });
  afterEach(() => { delete win.__pmoAnalyticsTap; });

  it('sends one start with job_id PM-2 once per visit when an item waits', async () => {
    queryState.data = submittedSheets;
    renderPage('timesheets');
    // Story 13.3: CF-AP-6 (approver clears the queue) starts beside PM-2 on the same page.
    await waitFor(() => expect(jobEvents()).toHaveLength(3));
    expect(jobEvents()).toEqual([
      { event: 'user_job_started', properties: { job_id: 'PM-2' } },
      { event: 'user_job_started', properties: { job_id: 'CF-AP-6' } },
      { event: 'user_job_started', properties: { job_id: 'CF-AP-4' } },
    ]);
  });

  it('does not start CF-AP-4 while only the purchase queue is visible', async () => {
    queryState.data = submittedSheets;
    procState.data = [{ id: 'pr-1', title: 'Steel', status: 'Requested', requested_by_id: 'someone', total_value: 1000, currency: 'EUR' }];
    renderPage('procurement');
    await waitFor(() => expect(jobEvents().some((e) => e.properties.job_id === 'PM-2')).toBe(true));
    expect(jobEvents().some((e) => e.properties.job_id === 'CF-AP-4')).toBe(false);
  });

  it('E13 AR-2 starts once per visit when a PMO invoice waits in the queue', async () => {
    authState.role = 'Finance';
    invoiceState.rows = ['1', '2'].map((id) => ({ id, pmo_native: true, status: 'Draft', amount: 10, currency: 'EUR', created_at: '2026-01-01T00:00:00Z', customer_name: `Client ${id}` }));
    renderPage('invoice');
    await waitFor(() => expect(jobEvents().filter((e) => e.properties.job_id === 'AR-2')).toEqual([{ event: 'user_job_started', properties: { job_id: 'AR-2' } }]));
  });

  it('E13 AR-2 does not start for an accounting-system invoice or another queue', async () => {
    authState.role = 'Finance';
    invoiceState.rows = [{ id: '1', pmo_native: false, status: 'Draft', amount: 10, currency: 'EUR', created_at: '2026-01-01T00:00:00Z', customer_name: 'Client' }];
    renderPage('invoice');
    await waitFor(() => expect(jobEvents().some((e) => e.properties.job_id === 'PM-2')).toBe(true));
    expect(jobEvents().some((e) => e.properties.job_id === 'AR-2')).toBe(false);
  });

  it('opens a fresh executive attempt for the next purchase without counting reselection twice', async () => {
    const { trackJobDone } = await import('@/src/lib/analytics/jobs');
    authState.role = 'Executive';
    procState.data = ['Steel', 'Gravel'].map(title => ({ id: title, title, status: 'Requested', requested_by_id: 'someone', total_value: 1000, currency: 'EUR' }));
    renderPage('procurement');
    await userEvent.click(await screen.findByRole('button', { name: /Steel/i }));
    trackJobDone('DIR-2');
    await userEvent.click(screen.getByRole('button', { name: /Gravel/i }));
    trackJobDone('DIR-2');
    expect(jobEvents().filter(e => e.properties.job_id === 'DIR-2').map(e => e.event)).toEqual([
      'user_job_started', 'user_job_done', 'user_job_started', 'user_job_done',
    ]);
  });

  it('sends nothing when no item waits', () => {
    queryState.data = [];
    renderPage('timesheets');
    expect(jobEvents()).toEqual([]);
  });
});

it('starts an executive attempt and transfers it only through the selected record link', async () => {
  const lifecycle = await import('@/src/lib/analytics/jobs/executiveDecision');
  const start = vi.spyOn(lifecycle, 'beginExecutiveDecision');
  const transfer = vi.spyOn(lifecycle, 'allowExecutiveDecisionDestination');
  authState.role = 'Executive';
  procState.data = [{ id: 'pr-1', title: 'Structural steel', status: 'Requested', requested_by_id: 'someone', total_value: 1000, currency: 'EUR' }];
  renderPage('procurement');
  await waitFor(() => expect(start).toHaveBeenCalledWith({ userId: 'u-mgr', orgId: 'org-1', role: 'Executive' }));
  await userEvent.click(screen.getByRole('button', { name: /Structural steel/i }));
  await userEvent.click(await screen.findByRole('link', { name: 'Open procurement' }));
  expect(transfer).toHaveBeenCalledWith('/procurement/pr-1');
  start.mockRestore();
  transfer.mockRestore();
});
