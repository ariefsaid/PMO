import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { Role } from '@/src/auth/AuthContext';
import ApprovalsPage from '../Approvals';

const state = vi.hoisted(() => ({
  ownership: { data: undefined as Array<{ domain: string }> | undefined },
  role: 'Project Manager' as Role,
  userId: 'me',
  proc: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  ts: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  reopenable: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  pushes: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn(), retry: { mutate: vi.fn(), isPending: false } },
  links: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  expense: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  invoice: { rows: [] as unknown[], isPending: false, isError: false, enabled: true, refetch: vi.fn() },
  material: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  leave: { data: [] as unknown[], isPending: false, isError: false, enabled: true, prerequisitePending: false, prerequisiteError: false, refetch: vi.fn() },
  imprest: { data: { plans: [] as unknown[], replenishments: [] as unknown[] }, isPending: false, isError: false, enabled: true, refetch: vi.fn() },
  bast: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  database: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  standing: { data: false, isPending: false, isError: false },
  medical: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  invoiceProjects: [{ value: 'proj-1', label: 'Alpha', contractualName: 'Contractual Alpha Programme' }],
  invoiceProjectsPending: false,
  materialRequest: { data: undefined as unknown, isPending: true, isError: false, refetch: vi.fn() },
  materialHeadersPending: false,
  materialHeadersError: false,
  materialHeadersRefetch: vi.fn(),
  procTransition: vi.fn(),
  leaveDecide: vi.fn(),
  authorNames: { data: undefined as Array<{ id: string; full_name: string }> | undefined, isPending: false, isError: false },
  orderNumbers: { data: undefined as Array<{ id: string; wo_number: string | null }> | undefined, isPending: false, isError: false },
  orderNumberIds: vi.fn(),
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: state.userId, org_id: 'org-1' }, role: state.role }),
}));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => state.ownership }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => 'native' }));
vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => state.proc }));
vi.mock('@/src/hooks/useProcurementDetail', () => ({
  useProcurementBulkTransition: () => ({ mutateAsync: vi.fn() }),
  useProcurementDetail: (id?: string) => ({
    data: { id: id ?? 'p1', title: 'Detail', project: { name: 'Apollo', code: 'AP' }, vendor: null, items: [], purchase_requests: [], rfqs: [], quotations: [], purchase_orders: [], receipts: [], invoices: [], payments: [] },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useProcurementMutations: () => ({ transition: { mutateAsync: state.procTransition, isPending: false } }),
}));
vi.mock('@/src/components/procurement/DecisionSupportPanel', () => ({
  DecisionSupportPanel: ({ onEvidenceStateChange }: { onEvidenceStateChange?: (value: 'ready') => void }) => { React.useEffect(() => { onEvidenceStateChange?.('ready'); }, [onEvidenceStateChange]); return <div data-testid="decision-support">Budget</div>; },
}));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useTimesheetsAwaitingApproval: () => state.ts,
  useReopenableApprovedTimesheets: () => state.reopenable,
  useTimesheetMutations: () => ({
    approve: { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false },
    reject: { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false },
    settleBatch: vi.fn(),
    reopenApproved: { mutate: vi.fn(), isPending: false },
    attestNoErpDocument: { mutate: vi.fn(), isPending: false },
  }),
  usePushesNeedingAttention: () => state.pushes,
  useEmployeeLinkConfirm: () => ({
    links: state.links,
    profiles: [{ id: 'prof-1', full_name: 'Jane Q. Doe', email: 'jane@pmo.test', status: 'active' }],
    confirm: { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/hooks/useExpenseClaims', () => ({
  useExpenseClaimsAwaitingDecision: () => state.expense,
  useExpenseClaimLines: () => ({ data: [], isPending: false, isError: false }),
  useExpenseClaimMutations: () => ({ transition: { mutateAsync: vi.fn(), isPending: false }, recordReturn: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useExpenseReceipts', () => ({
  useExpenseReceipts: () => ({ list: { data: [], isPending: false, isError: false }, download: vi.fn() }),
}));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: () => state.authorNames, useProfileNamesByIds: () => state.authorNames }));
vi.mock('@/src/hooks/useWorkOrderNumbers', () => ({
  useWorkOrderNumbersByIds: (ids: readonly string[]) => { state.orderNumberIds(ids); return state.orderNumbers; },
}));
vi.mock('@/src/hooks/useInvoicesAwaitingViewer', () => ({ useInvoicesAwaitingViewer: () => state.invoice }));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useInvoiceProjectOptions: () => ({ data: state.invoiceProjectsPending ? undefined : state.invoiceProjects, isPending: state.invoiceProjectsPending }),
}));
vi.mock('@/pages/approvals/SalesInvoiceApprovalSection', () => ({
  SalesInvoiceApprovalSection: ({ selectedInvoiceId }: { selectedInvoiceId?: string }) => (
    <div data-testid="invoice-preview-stub">Invoice preview {selectedInvoiceId}</div>
  ),
}));
vi.mock('@/src/hooks/useMaterialRequests', () => ({
  useWaitingForMe: () => state.material,
  useMaterialRequest: () => state.materialRequest,
  useStepPins: () => ({ data: [], isPending: false, isError: false }),
  useMaterialRequestHeaders: (ids: string[]) => ({
    data: state.materialHeadersPending || state.materialHeadersError
      ? undefined
      : ids.map((id) => ({ id, number: `MR-${id}`, workOrderId: 'wo-1', projectId: 'p1', neededBy: '2026-12-10', workOrder: null })),
    isPending: state.materialHeadersPending,
    isError: state.materialHeadersError,
    isFetching: false,
    refetch: state.materialHeadersRefetch,
  }),
}));
vi.mock('@/pages/materialRequests/shared', () => ({ RequestWorkOrder: () => <span>WO-1</span> }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useLeave', () => ({
  useLeaveRequests: () => state.leave,
  useLeaveMutations: () => ({
    decide: { mutate: vi.fn(), mutateAsync: state.leaveDecide, isPending: false },
    cancel: { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/hooks/useImprest', () => ({ useImprestAwaiting: () => state.imprest }));
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({ useAcceptancesAwaitingConfirmation: () => state.bast }));
vi.mock('@/src/hooks/useWaitingDecisions', () => ({
  useDatabaseWaiting: () => state.database,
  useDecisionStanding: () => state.standing,
}));
vi.mock('@/src/hooks/useMedicalRelease', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/hooks/useMedicalRelease')>()),
  useMedicalReleases: () => state.medical,
  useCanEnterRelease: () => false,
  useMedicalReleaseMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    decide: { mutateAsync: vi.fn(), isPending: false },
    withdraw: { mutateAsync: vi.fn(), isPending: false },
    reassign: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

const LocationProbe = () => {
  const loc = useLocation();
  return <output data-testid="dq-location">{loc.pathname}{loc.search}</output>;
};

function stubViewport(width: number) {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => {
    const match = /\(min-width:\s*(\d+)px\)/.exec(query);
    const min = match ? Number(match[1]) : 0;
    return {
      matches: width >= min,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    };
  }));
}

function renderApprovals(initialPath = '/approvals', viewportWidth = 1440) {
  stubViewport(viewportWidth);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <ImpersonationProvider realRole={state.role}>
          <ToastProvider>
            <ApprovalsPage />
            <LocationProbe />
          </ToastProvider>
        </ImpersonationProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const makeProc = (id: string, title: string, createdAt: string, totalValue: number, code = `PR-${id}`) => ({
  id,
  title,
  code,
  status: 'Requested',
  requested_by_id: 'other-user',
  requested_by: { full_name: 'Requester One' },
  project: { name: 'Apollo' },
  total_value: totalValue,
  currency: 'USD',
  created_at: createdAt,
});

beforeEach(() => {
  state.ownership = { data: undefined };
  state.role = 'Project Manager';
  state.userId = 'me';
  state.proc = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  state.ts = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  state.reopenable = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  state.pushes = { data: [], isPending: false, isError: false, refetch: vi.fn(), retry: { mutate: vi.fn(), isPending: false } };
  state.links = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  state.expense = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  state.invoice = { rows: [], isPending: false, isError: false, enabled: true, refetch: vi.fn() };
  state.material = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  state.leave = { data: [], isPending: false, isError: false, enabled: true, prerequisitePending: false, prerequisiteError: false, refetch: vi.fn() };
  state.imprest = { data: { plans: [], replenishments: [] }, isPending: false, isError: false, enabled: true, refetch: vi.fn() };
  state.bast = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  state.database = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  state.standing = { data: false, isPending: false, isError: false };
  state.medical = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  state.invoiceProjects = [{ value: 'proj-1', label: 'Alpha', contractualName: 'Contractual Alpha Programme' }];
  state.invoiceProjectsPending = false;
  state.materialHeadersPending = false;
  state.materialHeadersError = false;
  state.materialHeadersRefetch = vi.fn();
  state.procTransition = vi.fn().mockResolvedValue(undefined);
  state.leaveDecide = vi.fn().mockResolvedValue(undefined);
  state.authorNames = { data: undefined, isPending: false, isError: false };
  state.orderNumbers = { data: undefined, isPending: false, isError: false };
  state.orderNumberIds = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Story 6.1 — Unified decision queue with kind chips and numbered pages', () => {
  it('E06-REQ-01 & E06-REQ-05: renders all waiting decision kinds in one queue with title, requester, code, kind, amount, and age', async () => {
    state.role = 'Admin';
    state.proc.data = [makeProc('p1', 'Turbine valve', '2026-11-10T08:00:00Z', 40000, 'PR-77')];
    state.expense.data = [{
      claim: {
        id: 'ex1', claim_number: 'EXP-14', title: 'Site hotel', amount: 650, currency: 'USD',
        status: 'Submitted', claimant_id: 'other', created_at: '2026-11-12T08:00:00Z',
        claimant: { full_name: 'Sari Dewi' }, project: { name: 'Apollo' },
      },
      route: { route: 'project', approvers: [{ id: 'me' }] },
    }];
    state.database.data = [{ kind: 'daily_report', recordId: 'd1', projectId: null, title: 'WO-12 · Foundation', createdAt: '2026-11-15T08:00:00Z' }];

    renderApprovals('/approvals');

    const queue = screen.getByTestId('approvals-queue-region');
    const rows = [...screen.getByTestId('approvals-queue-list').querySelectorAll('button[data-queue-key]')];
    expect(rows).toHaveLength(3);

    // Every kind appears inside the single unified queue (no stacked duplicate sections outside)
    expect(within(queue).getByRole('button', { name: /Turbine valve/i })).toBeInTheDocument();
    expect(within(queue).getByRole('button', { name: /Site hotel/i })).toBeInTheDocument();
    expect(within(queue).getByRole('button', { name: /WO-12 · Foundation/i })).toBeInTheDocument();

    // Row fields on procurement row: title, requester, code, kind, amount, age
    const procRow = within(queue).getByRole('button', { name: /Turbine valve/i });
    expect(within(procRow).getByText('Turbine valve')).toBeInTheDocument();
    expect(within(procRow).getByTestId('queue-row-requester')).toHaveTextContent('Requester One');
    expect(within(procRow).getByTestId('queue-row-code')).toHaveTextContent('PR-77');
    expect(within(procRow).getByTestId('queue-row-kind')).toHaveTextContent('Procurement cases');
    expect(within(procRow).getByTestId('queue-row-amount')).toHaveTextContent('$40,000');
    expect(within(procRow).getByTestId('queue-row-age')).not.toHaveTextContent('NaN');

    // Selecting the expense row previews its existing decision/link controls (INV-1)
    await userEvent.click(within(queue).getByRole('button', { name: /Site hotel/i }));
    const preview = screen.getByTestId('approvals-preview-region');
    expect(within(preview).getByRole('link', { name: /Open claim/i })).toHaveAttribute('href', '/expenses/ex1');
    expect(within(preview).getByText('EXP-14')).toBeInTheDocument();

    // Selecting the daily report row previews its record link (INV-1)
    await userEvent.click(within(queue).getByRole('button', { name: /WO-12 · Foundation/i }));
    expect(within(preview).getByRole('link', { name: 'WO-12 · Foundation' })).toHaveAttribute('href', '/site-reports/d1');
  });

  it('opens the top item when a slower kind arrives with an older request, and keeps an item the person picked', async () => {
    stubViewport(1440);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => <QueryClientProvider client={qc}><MemoryRouter><ImpersonationProvider realRole="Admin"><ToastProvider><ApprovalsPage /></ToastProvider></ImpersonationProvider></MemoryRouter></QueryClientProvider>;
    state.role = 'Admin';
    const report = (id: string, title: string, day: string) => ({ kind: 'daily_report', recordId: id, projectId: null, title, createdAt: `2026-11-${day}T08:00:00Z` });
    state.database.data = [report('d1', 'Late report', '15')];
    state.proc.isPending = true;
    const view = render(tree());
    const row = (name: RegExp) => within(screen.getByTestId('approvals-queue-list')).getByRole('button', { name });
    expect(row(/Late report/)).toHaveAttribute('aria-pressed', 'true');

    state.proc = { ...state.proc, data: [makeProc('p1', 'Turbine valve', '2026-11-10T08:00:00Z', 40000)], isPending: false };
    view.rerender(tree());
    expect(row(/Turbine valve/)).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(row(/Late report/));
    state.database = { ...state.database, data: [report('d0', 'Oldest report', '01'), report('d1', 'Late report', '15')] };
    view.rerender(tree());
    expect(row(/Oldest report/)).toHaveAttribute('aria-pressed', 'false');
    expect(row(/Late report/)).toHaveAttribute('aria-pressed', 'true');
  });

  it('E06-REQ-02: folds permitted kinds beyond 5 under More popover on desktop and switches to NativeSelect below 640px even with 2-3 kinds', async () => {
    state.role = 'Admin';
    state.proc.data = [makeProc('p1', 'Steel', '2026-11-10T08:00:00Z', 1000)];
    state.material.data = [{ requestId: 'm1', stepPosition: 1, role: 'Admin', label: 'Check', actingFor: null, submittedAt: '2026-11-11T08:00:00Z' }];
    state.leave.data = [{ id: 'l1', person_name: 'Dewi', type_name: 'Annual Leave', start_date: '2026-11-12', end_date: '2026-11-13', days: 2, reason: 'Rest', status: 'Pending', can_decide: true, waiting_for_names: [] }];
    state.bast.data = [{ id: 'acc-1', project_id: 'p1', work_order_id: 'wo-9', acceptance_date: '2026-11-14', is_final: false, prepared_by: 'u1', prepared_at: '2026-11-14T08:00:00Z' }];

    // Desktop (>=640px): Admin has procurement, timesheets, expense, invoice, material, leave, work_order_acceptance (7 kinds > 5)
    const view = renderApprovals('/approvals', 1440);
    const scopeGroup = screen.getByRole('group', { name: 'Approvals scope' });
    expect(within(scopeGroup).getByRole('button', { name: /All pending/i })).toHaveAttribute('aria-pressed', 'true');
    const moreBtn = screen.getByTestId('approvals-kind-more');
    expect(moreBtn).toHaveTextContent(/More/i);

    await userEvent.click(moreBtn);
    const moreMenu = screen.getByRole('group', { name: 'More approval kinds' });
    await userEvent.click(within(moreMenu).getByRole('button', { name: /Client acceptances to confirm/i }));
    expect(screen.getByTestId('dq-location')).toHaveTextContent('scope=work_order_acceptance');
    expect(screen.getByTestId('approvals-kind-more')).toHaveTextContent('More · Client acceptances to confirm');
    expect(screen.getByTestId('approvals-kind-more')).toHaveTextContent('1');
    expect(screen.queryByRole('group', { name: 'More approval kinds' })).toBeNull();
    const preview = screen.getByTestId('approvals-preview-region');
    expect(within(preview).getByRole('link', { name: /Client acceptance/i })).toHaveAttribute('href', '/work-orders/wo-9');

    view.unmount();

    // Phone (<640px) with only 2-3 kinds (PM: procurement, timesheets, expense) STILL renders NativeSelect with settled counts
    state.role = 'Project Manager';
    state.material.data = [];
    state.leave.data = [];
    state.bast.data = [];
    renderApprovals('/approvals', 390);
    expect(screen.queryByRole('group', { name: 'Approvals scope' })).toBeNull();
    const select = screen.getByRole('combobox', { name: 'Approvals scope' });
    expect(select).toHaveValue('all');
    expect(within(select).getByRole('option', { name: 'All pending (1)' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: 'Procurement cases (1)' })).toBeInTheDocument();
    await userEvent.selectOptions(select, 'procurement');
    expect(screen.getByTestId('dq-location')).toHaveTextContent('scope=procurement');
  });

  it('E06-REQ-02 & E06-REQ-06: omits switcher for a single permitted kind and enforces role gates + AccessDenied', () => {
    // Engineer with only 1 database kind -> gets page with NO multi-kind switcher
    state.role = 'Engineer';
    state.database.data = [{ kind: 'daily_report', recordId: 'd1', projectId: null, title: 'Site log', createdAt: '2026-11-20T08:00:00Z' }];
    const view = renderApprovals('/approvals', 1440);
    expect(screen.queryByRole('group', { name: 'Approvals scope' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Approvals scope' })).toBeNull();
    expect(screen.getByRole('button', { name: /Site log/i })).toBeInTheDocument();
    view.unmount();

    // Engineer with no standing/work and a failed read -> still denied access
    state.database.data = [];
    state.leave.isError = true;
    renderApprovals('/approvals', 1440);
    expect(screen.getByText(/don't have access to approvals/i)).toBeInTheDocument();
  });

  it.each([
    { now: '2026-11-25T12:00:00Z', order: ['procurement:p-old-large', 'procurement:p-old-small', 'timesheets:ts-old'] },
    { now: '2026-11-25T00:11:00Z', order: ['timesheets:ts-old', 'procurement:p-old-large', 'procurement:p-old-small'] },
  ])('E06-REQ-03: sorts by whole days waiting, then amount with non-money last on ties at $now', ({ now, order }) => {
    // At noon all three older rows tie. Just after midnight only the timesheet has reached day 15.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
    state.role = 'Project Manager';
    state.proc.data = [
      makeProc('p-young-huge', 'Young Huge', '2026-11-24T08:00:00Z', 900000),
      makeProc('p-old-small', 'Old Small', '2026-11-10T08:00:00Z', 2000),
      makeProc('p-old-large', 'Old Large', '2026-11-10T09:00:00Z', 50000),
    ];
    state.ts.data = [{
      id: 'ts-old', user_id: 'u2', week_start_date: '2026-11-10', status: 'Submitted',
      owner: { full_name: 'Old Timesheet' },
      entries: [{ id: 'e1', hours: 8, project: { name: 'Apollo' } }],
    }];

    renderApprovals('/approvals', 1440);
    const list = screen.getByTestId('approvals-queue-list');
    const rowButtons = [...list.querySelectorAll('button[data-queue-key]')];
    expect(rowButtons.map((btn) => btn.getAttribute('data-queue-key'))).toEqual([
      ...order,
      'procurement:p-young-huge', // younger day even with larger amount
    ]);
  });

  it('keeps the chosen kind when the search text arrives before the page has redrawn', () => {
    state.role = 'Project Manager';
    state.proc.data = [makeProc('p1', 'Order 1', '2026-11-10T08:00:00.000Z', 1000)];
    renderApprovals('/approvals', 1440);
    const chip = within(screen.getByRole('group', { name: 'Approvals scope' })).getByRole('button', { name: /Procurement cases/ });
    const box = screen.getByRole('searchbox', { name: 'Search approvals' });
    // One act: both writes happen before the address change is rendered, as on a slow page.
    act(() => {
      fireEvent.click(chip);
      fireEvent.change(box, { target: { value: 'Order' } });
    });
    expect(screen.getByTestId('dq-location')).toHaveTextContent('scope=procurement');
    expect(screen.getByTestId('dq-location')).toHaveTextContent('q=Order');
  });

  it('E06-REQ-04: paginates 25 per page, persists ?page=2 across reload, resets on scope/search, and clamps stale ?page=99', async () => {
    state.role = 'Project Manager';
    state.proc.data = Array.from({ length: 27 }, (_, i) =>
      makeProc(`p${i + 1}`, `Order ${i + 1}`, new Date(Date.UTC(2026, 10, 10 + i, 8)).toISOString(), 1000 * (i + 1)),
    );

    const view = renderApprovals('/approvals?scope=procurement', 1440);
    expect(screen.getByTestId('approvals-queue-pagination-summary')).toHaveTextContent('Showing 1 to 25 of 27');
    expect([...screen.getByTestId('approvals-queue-list').querySelectorAll('button[data-queue-key]')]).toHaveLength(25);
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();

    expect(screen.getByTestId('approvals-queue-pagination-position')).toHaveTextContent('1 / 2');
    // Next -> URL becomes ?scope=procurement&page=2 and Next disables on last page
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('dq-location')).toHaveTextContent('page=2');
    expect(screen.getByTestId('approvals-queue-pagination-summary')).toHaveTextContent('Showing 26 to 27 of 27');
    expect([...screen.getByTestId('approvals-queue-list').querySelectorAll('button[data-queue-key]')]).toHaveLength(2);
    expect(screen.getByTestId('approvals-queue-pagination-position')).toHaveTextContent('2 / 2');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();

    // Click Previous -> returns to page 1 and removes ?page=
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(screen.getByTestId('dq-location')).not.toHaveTextContent('page=');
    expect(screen.getByTestId('approvals-queue-pagination-summary')).toHaveTextContent('Showing 1 to 25 of 27');


    // Go back to page 2 and change search -> resets page back to 1
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('dq-location')).toHaveTextContent('page=2');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search approvals' }), 'Order 1');
    expect(screen.getByTestId('dq-location')).not.toHaveTextContent('page=2');
    expect([...screen.getByTestId('approvals-queue-list').querySelectorAll('button[data-queue-key]')]).toHaveLength(11);

    view.unmount();

    // Reload directly at ?scope=procurement&page=2
    const reloaded = renderApprovals('/approvals?scope=procurement&page=2', 1440);
    expect(screen.getByTestId('approvals-queue-pagination-summary')).toHaveTextContent('Showing 26 to 27 of 27');
    expect(screen.getByRole('button', { name: /Order 26/ })).toBeInTheDocument();
    reloaded.unmount();

    // Stale ?page=99 clamps to ?page=2 once settled
    renderApprovals('/approvals?scope=procurement&page=99', 1440);
    await waitFor(() => expect(screen.getByTestId('dq-location')).toHaveTextContent('page=2'));
    expect(screen.getByTestId('approvals-queue-pagination-summary')).toHaveTextContent('Showing 26 to 27 of 27');
  });

  it('E06-REQ-20: renders the four non-decision sections below the queue with existing actions intact', () => {
    state.role = 'Admin';
    state.proc.data = [makeProc('p1', 'Main pump', '2026-11-10T08:00:00Z', 15000)];
    state.medical.data = [{
      id: 'med-1', person_name: 'Arif Worker', release_date: '2026-11-20', status: 'Pending',
      can_decide: true, decider_active: true, own: false, note: null, decision_note: null,
    }];
    state.pushes.data = [{
      timesheet_id: 'ts-push-1', push_state: 'failed', push_error: 'external-unreachable',
      ts_number: null, week_start_date: '2026-11-02', approved_by: 'me', owner_name: 'Push Owner',
    }];
    state.links.data = [{
      id: 'emp-1', employee_name: 'Jane Doe', employee_number: 'EMP-1', work_email: 'jane@co.test',
      link_proposed_reason: 'unique email match', profile_id: 'prof-1', profile_name: 'Jane Q. Doe', profile_email: 'jane@pmo.test',
    }];
    state.reopenable.data = [{
      id: 'ts-reopen-1', user_id: 'u-other', week_start_date: '2026-11-01', status: 'Approved',
      owner: { full_name: 'History Owner' }, entries: [], mirror: null, pushCommandState: null,
    }];

    renderApprovals('/approvals', 1440);
    const queue = screen.getByTestId('approvals-queue-region');
    const medical = screen.getByRole('region', { name: 'Medical releases' });
    const pushes = screen.getByRole('region', { name: 'ERP pushes needing attention' });
    const links = screen.getByRole('region', { name: 'Employee links awaiting confirmation' });
    const history = screen.getByText('Approved history and corrections');

    // All four render AFTER the queue
    expect(queue.compareDocumentPosition(medical) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(queue.compareDocumentPosition(pushes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(queue.compareDocumentPosition(links) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(queue.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Medical release stays out of the unified decision queue
    expect(within(queue).queryByText('Arif Worker')).toBeNull();
  });

  it('E06-REQ-21: renders KPITileError with no count and no em-dash when a waiting source fails, retries failed reads, and keeps settled rows usable', async () => {
    state.role = 'Project Manager';
    state.proc.data = [makeProc('p1', 'Settled Generator', '2026-11-10T08:00:00Z', 12000)];
    state.leave.isError = true;

    renderApprovals('/approvals', 1440);

    // Waiting count shows KPITileError ("Could not be loaded" + "Retry") with no number and no "—", and header omits countLine
    const errorTile = screen.getByTestId('approvals-waiting-error');
    expect(errorTile).toHaveTextContent(/Could not be loaded/i);
    expect(errorTile).not.toHaveTextContent('—');
    expect(errorTile).not.toHaveTextContent(/\d+/);
    expect(screen.queryByTestId('approvals-waiting-count')).toBeNull();
    expect(screen.getByTestId('list-page-header')).not.toHaveTextContent(/waiting/i);
    expect(screen.getByTestId('list-page-header')).not.toHaveTextContent(/\d+/);

    // Settled procurement row remains usable and selectable
    const queue = screen.getByTestId('approvals-queue-region');
    const row = within(queue).getByRole('button', { name: /Settled Generator/i });
    await userEvent.click(row);
    expect(within(screen.getByTestId('decision-bar')).getByRole('button', { name: /Approve/i })).toBeInTheDocument();

    // Clicking Retry on KPITileError refetches the failed read
    await userEvent.click(within(errorTile).getByRole('button', { name: /Retry/i }));
    expect(state.leave.refetch).toHaveBeenCalled();
  });

  it('preserves ?page=2 across pending-to-settled reload, preserves ?page=2 on read failure, and resets ?page=2 on kind chip change', async () => {
    state.role = 'Project Manager';
    state.proc.isPending = true;
    state.proc.data = [];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    stubViewport(1440);
    const tree = () => (
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/approvals?scope=procurement&page=2']}>
          <ImpersonationProvider realRole={state.role}>
            <ToastProvider>
              <ApprovalsPage />
              <LocationProbe />
            </ToastProvider>
          </ImpersonationProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const view = render(tree());
    // While pending, ?page=2 must not be stripped
    expect(screen.getByTestId('dq-location')).toHaveTextContent('page=2');

    // Read fails with 0 rows: ?page=2 is still preserved before Retry
    state.proc.isPending = false;
    state.proc.isError = true;
    view.rerender(tree());
    expect(screen.getByTestId('dq-location')).toHaveTextContent('page=2');

    // Settle with 7 items -> stays on page 2
    state.proc.isError = false;
    state.proc.data = Array.from({ length: 27 }, (_, i) =>
      makeProc(`p${i + 1}`, `Order ${i + 1}`, new Date(Date.UTC(2026, 10, 10 + i, 8)).toISOString(), 1000 * (i + 1)),
    );
    view.rerender(tree());
    expect(screen.getByTestId('dq-location')).toHaveTextContent('page=2');
    expect(screen.getByTestId('approvals-queue-pagination-summary')).toHaveTextContent('Showing 26 to 27 of 27');

    // Switching kind chip resets page back to 1
    await userEvent.click(within(screen.getByRole('group', { name: 'Approvals scope' })).getByRole('button', { name: /Timesheets/i }));
    expect(screen.getByTestId('dq-location')).toHaveTextContent('scope=timesheets');
    expect(screen.getByTestId('dq-location')).not.toHaveTextContent('page=2');
  });

  it('More trigger displays summed overflow waiting-item count when settled and withholds count while pending', () => {
    state.role = 'Admin';
    state.proc.data = [makeProc('p1', 'Steel', '2026-11-10T08:00:00Z', 1000)];
    state.material.data = [{ requestId: 'm1', stepPosition: 1, role: 'Admin', label: 'Check', actingFor: null, submittedAt: '2026-11-11T08:00:00Z' }];
    state.leave.data = [
      { id: 'l1', person_name: 'Dewi', type_name: 'Annual Leave', start_date: '2026-11-12', end_date: '2026-11-13', days: 2, reason: 'Rest', status: 'Pending', can_decide: true, waiting_for_names: [] },
      { id: 'l2', person_name: 'Budi', type_name: 'Sick Leave', start_date: '2026-11-13', end_date: '2026-11-14', days: 2, reason: 'Flu', status: 'Pending', can_decide: true, waiting_for_names: [] },
    ];
    state.bast.data = [
      { id: 'acc-1', project_id: 'p1', work_order_id: 'wo-9', acceptance_date: '2026-11-14', is_final: false, prepared_by: 'u1', prepared_at: '2026-11-14T08:00:00Z' },
      { id: 'acc-2', project_id: 'p1', work_order_id: 'wo-10', acceptance_date: '2026-11-15', is_final: true, prepared_by: 'u1', prepared_at: '2026-11-15T08:00:00Z' },
      { id: 'acc-3', project_id: 'p1', work_order_id: 'wo-11', acceptance_date: '2026-11-16', is_final: false, prepared_by: 'u1', prepared_at: '2026-11-16T08:00:00Z' },
    ];

    const view = renderApprovals('/approvals', 1440);
    // Overflow kinds: leave (2) + work_order_acceptance (3) = 5 waiting items (not 2 kinds)
    const moreBtn = screen.getByTestId('approvals-kind-more');
    expect(moreBtn).toHaveTextContent('5');
    expect(moreBtn).not.toHaveAttribute('aria-pressed');
    view.unmount();

    // Pending read withholds count badge on More trigger
    state.proc.isPending = true;
    renderApprovals('/approvals', 1440);
    expect(screen.getByTestId('approvals-kind-more')).not.toHaveTextContent(/\d+/);
  });

  it('KPITileError retries standalone procurement or timesheet failure and stays hidden on a healthy single kind scope', async () => {
    state.role = 'Project Manager';
    state.proc.isError = true;
    const view1 = renderApprovals('/approvals?scope=procurement', 1440);
    await userEvent.click(within(screen.getByTestId('approvals-waiting-error')).getByRole('button', { name: /Retry/i }));
    expect(state.proc.refetch).toHaveBeenCalledTimes(1);
    view1.unmount();

    // On a healthy single kind scope (timesheets), an unrelated procurement error does not replace the timesheets count with KPITileError
    state.ts.data = [{
      id: 'ts-1', user_id: 'u2', week_start_date: '2026-11-10', status: 'Submitted',
      owner: { full_name: 'Healthy Timesheet' }, entries: [{ id: 'e1', hours: 8, project: { name: 'Apollo' } }],
    }];
    const view2 = renderApprovals('/approvals?scope=timesheets', 1440);
    expect(screen.queryByTestId('approvals-waiting-error')).toBeNull();
    expect(screen.getByTestId('approvals-waiting-count')).toHaveTextContent('1');
    view2.unmount();

    // Standalone timesheet failure triggers KPITileError retry calling ts.refetch
    state.proc.isError = false;
    state.ts.isError = true;
    renderApprovals('/approvals?scope=timesheets', 1440);
    await userEvent.click(within(screen.getByTestId('approvals-waiting-error')).getByRole('button', { name: /Retry/i }));
    expect(state.ts.refetch).toHaveBeenCalledTimes(1);
  });

  it('excludes medical_release from queue counts/errors and renders MedicalReleaseSection for single-kind viewers and non-all scopes', () => {
    state.role = 'Engineer';
    state.database.data = [{ kind: 'daily_report', recordId: 'd1', projectId: null, title: 'Daily log', createdAt: '2026-11-20T08:00:00Z' }];
    state.medical.data = [{
      id: 'med-1', person_name: 'Arif Worker', release_date: '2026-11-20', status: 'Pending',
      can_decide: true, decider_active: true, own: false, note: null, decision_note: null,
    }];
    const view = renderApprovals('/approvals', 1440);
    // Queue count and header countLine are 1 (daily_report only), NOT 2
    expect(screen.getByTestId('approvals-waiting-count')).toHaveTextContent('1');
    expect(screen.getByTestId('list-page-header')).toHaveTextContent(/1 approval/i);
    expect(screen.getByRole('region', { name: 'Medical releases' })).toBeInTheDocument();
    view.unmount();

    // When ONLY a medical release is pending for a manager (0 decision items), page does NOT render caught-up banner and keeps search
    state.role = 'Project Manager';
    state.database.data = [];
    const medicalOnlyView = renderApprovals('/approvals', 1440);
    expect(screen.queryByTestId('approvals-caught-up')).toBeNull();
    expect(screen.getByRole('searchbox', { name: 'Search approvals' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Medical releases' })).toBeInTheDocument();
    medicalOnlyView.unmount();

    // A medical release read error does not trigger KPITileError on the decision queue
    state.role = 'Engineer';
    state.database.data = [{ kind: 'daily_report', recordId: 'd1', projectId: null, title: 'Daily log', createdAt: '2026-11-20T08:00:00Z' }];
    state.medical.data = [];
    state.medical.isError = true;
    renderApprovals('/approvals', 1440);
    expect(screen.queryByTestId('approvals-waiting-error')).toBeNull();
    expect(screen.getByTestId('approvals-waiting-count')).toHaveTextContent('1');
    expect(screen.getByRole('region', { name: 'Medical releases' })).toBeInTheDocument();
  });

  it('isolates selected imprest item in preview and resolves invoiceProjectNames for display and search', async () => {
    state.role = 'Finance';
    state.imprest.data = {
      plans: [],
      replenishments: [
        { id: 'rep-1', float_id: 'f1', number: 'REP-1', status: 'Requested', requested_by: 'u-cust', approved_by: null, amount: 1000, requested_at: '2026-11-10T08:00:00Z', float: { custodian_id: 'u-cust', project: { name: 'North' }, currency: 'USD' } },
        { id: 'rep-2', float_id: 'f2', number: 'REP-2', status: 'Requested', requested_by: 'u-cust', approved_by: null, amount: 2000, requested_at: '2026-11-11T08:00:00Z', float: { custodian_id: 'u-cust', project: { name: 'South' }, currency: 'USD' } },
      ],
    };
    state.invoice.rows = [{
      id: 'inv-1', project_id: 'proj-1', customer_name: 'Acme Energy', si_number: 'SI-01', author_user_id: 'u-7', author_user_ids: ['u-7'],
      amount: 5000, tax_amount: 0, tax_treatment: 'exclusive', currency: 'USD', created_at: '2026-11-12T08:00:00Z',
    }];

    renderApprovals('/approvals', 1440);
    const preview = screen.getByTestId('approvals-preview-region');
    // Oldest is REP-1 -> preview shows only REP-1, not REP-2
    expect(within(preview).getByRole('link', { name: 'REP-1' })).toBeInTheDocument();
    expect(within(preview).queryByRole('link', { name: 'REP-2' })).toBeNull();

    // Until the author's name arrives the invoice row displays the contractual project name; it matches project-name search
    const invRow = within(screen.getByTestId('approvals-queue-list')).getByRole('button', { name: /Acme Energy/i });
    expect(within(invRow).getByTestId('queue-row-requester')).toHaveTextContent('Contractual Alpha Programme');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search approvals' }), 'Contractual Alpha');
    expect([...screen.getByTestId('approvals-queue-list').querySelectorAll('button[data-queue-key]')]).toHaveLength(1);
    expect(within(screen.getByTestId('approvals-queue-list')).getByRole('button', { name: /Acme Energy/i })).toBeInTheDocument();
  });

  it('restores cross-page procurement selection on Back without racing back to page 1 row 0', async () => {
    state.role = 'Project Manager';
    state.proc.data = Array.from({ length: 27 }, (_, i) =>
      makeProc(`p${i + 1}`, `Order ${i + 1}`, new Date(Date.UTC(2026, 10, 10 + i, 8)).toISOString(), 1000 * (i + 1)),
    );
    const RecordStub = () => {
      const go = useNavigate();
      return <button type="button" onClick={() => go(-1)}>Return to approvals</button>;
    };
    stubViewport(1440);
    Element.prototype.scrollIntoView = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/approvals?scope=procurement']}>
          <ImpersonationProvider realRole={state.role}>
            <ToastProvider>
              <Routes>
                <Route path="/approvals" element={<><ApprovalsPage /><LocationProbe /></>} />
                <Route path="/procurement/:id" element={<RecordStub />} />
              </Routes>
            </ToastProvider>
          </ImpersonationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // Go to page 2, select Order 7, open it, then go Back
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await userEvent.click(screen.getByRole('button', { name: /Order 27/ }));
    await userEvent.click(screen.getByRole('link', { name: 'Open procurement' }));
    await userEvent.click(screen.getByRole('button', { name: 'Return to approvals' }));

    await waitFor(() => {
      expect(screen.getByTestId('dq-location')).toHaveTextContent('page=2');
      expect(screen.getByRole('button', { name: /Order 27/ })).toHaveAttribute('aria-pressed', 'true');
    });
  });

  it('restores non-procurement selection and page on Back navigation from preview record links', async () => {
    state.role = 'Admin';
    state.expense.data = Array.from({ length: 26 }, (_, i) => ({
      claim: {
        id: `ex-${i + 1}`,
        claim_number: `EXP-0${i + 1}`,
        title: `Expense claim ${i + 1}`,
        amount: 100 * (i + 1),
        currency: 'USD',
        status: 'Submitted',
        claimant_id: 'other',
        created_at: new Date(Date.UTC(2026, 10, 10 + i, 8)).toISOString(),
        claimant: { full_name: 'Sari Dewi' },
        project: { name: 'Apollo' },
      },
      route: { route: 'project', approvers: [{ id: 'me' }] },
    }));
    const RecordStub = () => {
      const go = useNavigate();
      return <button type="button" onClick={() => go(-1)}>Return from expense</button>;
    };
    stubViewport(1440);
    Element.prototype.scrollIntoView = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/approvals?scope=expense']}>
          <ImpersonationProvider realRole={state.role}>
            <ToastProvider>
              <Routes>
                <Route path="/approvals" element={<><ApprovalsPage /><LocationProbe /></>} />
                <Route path="/expenses/:id" element={<RecordStub />} />
              </Routes>
            </ToastProvider>
          </ImpersonationProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // Go to page 2 (EXP-026), follow the record link, then return via Back
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await userEvent.click(screen.getByRole('button', { name: /Expense claim 26/ }));
    await userEvent.click(within(screen.getByTestId('approvals-preview-region')).getByRole('link', { name: /Open claim/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Return from expense' }));

    await waitFor(() => {
      expect(screen.getByTestId('dq-location')).toHaveTextContent('page=2');
      expect(screen.getByRole('button', { name: /Expense claim 26/ })).toHaveAttribute('aria-pressed', 'true');
      expect(within(screen.getByTestId('approvals-preview-region')).getByRole('link', { name: /Open claim/i })).toBeInTheDocument();
    });
  });

  it('isolates the selected single row in preview for expense, leave, work_order_acceptance, and database-listed kinds', async () => {
    state.role = 'Admin';
    state.expense.data = [
      {
        claim: { id: 'ex-1', claim_number: 'EXP-1', title: 'Alpha Meal', amount: 50, currency: 'USD', status: 'Submitted', claimant_id: 'o1', created_at: '2026-11-10T08:00:00Z', claimant: { full_name: 'Sari' }, project: { name: 'Apollo' } },
        route: { route: 'project', approvers: [{ id: 'me' }] },
      },
      {
        claim: { id: 'ex-2', claim_number: 'EXP-2', title: 'Beta Flight', amount: 500, currency: 'USD', status: 'Submitted', claimant_id: 'o2', created_at: '2026-11-11T08:00:00Z', claimant: { full_name: 'Budi' }, project: { name: 'Apollo' } },
        route: { route: 'project', approvers: [{ id: 'me' }] },
      },
    ];
    state.leave.data = [
      { id: 'l-1', person_name: 'Dewi One', type_name: 'Annual Leave', start_date: '2026-11-12', end_date: '2026-11-13', days: 2, reason: 'Rest', status: 'Pending', can_decide: true, waiting_for_names: [] },
      { id: 'l-2', person_name: 'Rudi Two', type_name: 'Sick Leave', start_date: '2026-11-13', end_date: '2026-11-14', days: 2, reason: 'Clinic', status: 'Pending', can_decide: true, waiting_for_names: [] },
    ];
    state.bast.data = [
      { id: 'acc-1', project_id: 'p1', work_order_id: 'wo-111', acceptance_date: '2026-11-14', is_final: false, prepared_by: 'u1', prepared_at: '2026-11-14T08:00:00Z' },
      { id: 'acc-2', project_id: 'p1', work_order_id: 'wo-222', acceptance_date: '2026-11-15', is_final: true, prepared_by: 'u1', prepared_at: '2026-11-15T08:00:00Z' },
    ];
    state.database.data = [
      { kind: 'daily_report', recordId: 'dr-1', projectId: null, title: 'Daily Log Alpha', createdAt: '2026-11-16T08:00:00Z' },
      { kind: 'daily_report', recordId: 'dr-2', projectId: null, title: 'Daily Log Beta', createdAt: '2026-11-17T08:00:00Z' },
    ];

    // Expense isolation
    const v1 = renderApprovals('/approvals?scope=expense', 1440);
    await userEvent.click(screen.getByRole('button', { name: /Beta Flight/ }));
    expect(within(screen.getByTestId('approvals-preview-region')).getByText('EXP-2')).toBeInTheDocument();
    expect(within(screen.getByTestId('approvals-preview-region')).queryByText('EXP-1')).toBeNull();
    v1.unmount();

    // Leave isolation
    const v2 = renderApprovals('/approvals?scope=leave', 1440);
    await userEvent.click(screen.getByRole('button', { name: /Rudi Two/ }));
    // The facts line and the leave preview both name the requester.
    expect(within(screen.getByTestId('approvals-preview-region')).getAllByText(/Rudi Two/).length).toBeGreaterThan(0);
    expect(within(screen.getByTestId('approvals-preview-region')).queryByText(/Dewi One/)).toBeNull();
    v2.unmount();

    // BAST isolation
    const v3 = renderApprovals('/approvals?scope=work_order_acceptance', 1440);
    await userEvent.click(screen.getByRole('button', { name: /final/i }));
    const acceptanceLinks = within(screen.getByTestId('approvals-preview-region')).getAllByRole('link');
    expect(acceptanceLinks).toHaveLength(1);
    expect(acceptanceLinks.every((link) => link.getAttribute('href') === '/work-orders/wo-222')).toBe(true);
    v3.unmount();

    // Database-listed kind isolation
    renderApprovals('/approvals?scope=daily_report', 1440);
    await userEvent.click(screen.getByRole('button', { name: /Daily Log Beta/ }));
    expect(within(screen.getByTestId('approvals-preview-region')).getByRole('link', { name: 'Daily Log Beta' })).toBeInTheDocument();
    expect(within(screen.getByTestId('approvals-preview-region')).queryByRole('link', { name: 'Daily Log Alpha' })).toBeNull();
  });

  it('holds ?page=2 and loading state while material headers or invoice projects or dynamic urlScope are pending during search, and surfaces material header errors', async () => {
    state.role = 'Admin';
    state.material.data = Array.from({ length: 26 }, (_, i) => ({
      requestId: `m${i + 1}`,
      stepPosition: 1,
      role: 'Admin',
      label: 'Site review',
      actingFor: null,
      submittedAt: new Date(Date.UTC(2026, 10, 10 + i, 8)).toISOString(),
    }));
    state.materialHeadersPending = true;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    stubViewport(1440);
    const tree = () => (
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/approvals?scope=material&q=MR-m&page=2']}>
          <ImpersonationProvider realRole={state.role}>
            <ToastProvider>
              <ApprovalsPage />
              <LocationProbe />
            </ToastProvider>
          </ImpersonationProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const view = render(tree());
    // Commit 1 while material headers are pending must keep ?page=2 and show loading, never empty-filter
    expect(screen.getByTestId('dq-location')).toHaveTextContent('page=2');
    expect(screen.queryByText('No approvals match')).toBeNull();

    // Once headers settle, ?page=2 stays intact and renders the 6th matching row (MR-m6)
    state.materialHeadersPending = false;
    view.rerender(tree());
    await waitFor(() => {
      expect(screen.getByTestId('dq-location')).toHaveTextContent('page=2');
      expect(screen.getByRole('button', { name: /MR-m26/ })).toBeInTheDocument();
    });

    // If material headers fail, an error banner with retry appears without hiding settled rows
    state.materialHeadersError = true;
    view.rerender(tree());
    await waitFor(() => {
      expect(screen.getByText(/Couldn't load material requests/i)).toBeInTheDocument();
    });
    await userEvent.click(within(screen.getByTestId('approvals-queue-region')).getByRole('button', { name: /Retry/i }));
    expect(state.materialHeadersRefetch).toHaveBeenCalledTimes(1);
    view.unmount();

    // Dynamic urlScope (?scope=daily_report&page=2) while databasePending is true preserves ?page=2 even when procurement is settled
    state.role = 'Project Manager';
    state.material.data = [];
    state.materialHeadersError = false;
    state.proc.data = [makeProc('p1', 'Single Proc', '2026-11-10T08:00:00Z', 1000)];
    state.database.isPending = true;
    state.database.data = [];
    renderApprovals('/approvals?scope=daily_report&page=2', 1440);
    expect(screen.getByTestId('dq-location')).toHaveTextContent('page=2');
  });
});

it('opens the evidence immediately after the selected row on a phone', async () => {
  state.proc.data = [makeProc('first', 'First purchase', '2026-11-10T08:00:00Z', 100), makeProc('second', 'Second purchase', '2026-11-11T08:00:00Z', 200)];
  renderApprovals('/approvals?scope=procurement', 390);
  const queue = screen.getByTestId('approvals-queue-list');
  await userEvent.click(within(queue).getByRole('button', { name: /First purchase/i }));
  const preview = screen.getByTestId('approvals-preview-region');
  const first = within(queue).getByRole('button', { name: /First purchase/i });
  const second = within(queue).getByRole('button', { name: /Second purchase/i });
  expect(first.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(preview.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('shows waiting age inside the selected evidence pane', () => {
  state.proc.data = [makeProc('age', 'Age purchase', '2026-01-01T08:00:00Z', 100)];
  renderApprovals('/approvals?scope=procurement');
  expect(within(screen.getByTestId('approvals-preview-region')).getByTestId('decision-evidence-age')).toHaveTextContent(/days?/i);
});

it('places record-only decisions in an open-record bar', async () => {
  state.database.data = [{ kind: 'daily_report', recordId: 'd1', projectId: null, title: 'Site report', createdAt: '2026-11-15T08:00:00Z' }];
  renderApprovals('/approvals');
  await userEvent.click(screen.getByRole('button', { name: /Site report/i }));
  const bar = screen.getByTestId('decision-bar');
  expect(within(bar).getByRole('link', { name: /open daily report/i })).toHaveAttribute('href', '/site-reports/d1');
  expect(bar).toHaveTextContent('The decision is made on the record page.');
});

it('disables the material record action when its evidence fails to load', async () => {
  state.material.data = [{ requestId: 'm1', stepPosition: 1, role: 'Project Manager', label: 'Check', actingFor: null, submittedAt: '2026-11-11T08:00:00Z' }];
  state.materialHeadersError = true;
  renderApprovals('/approvals?scope=material');
  const queue = screen.getByTestId('approvals-queue-region');
  const rows = within(queue).getAllByRole('button');
  const row = rows.find((candidate) => candidate.getAttribute('aria-pressed') !== null);
  expect(row).toBeDefined();
  await userEvent.click(row!);
  const bar = screen.getByTestId('decision-bar');
  expect(within(bar).getByRole('button', { name: /open material request/i })).toBeDisabled();
  expect(within(bar).getByText(/evidence has not loaded/i)).toBeInTheDocument();
});

it('closes an expense decision dialog when selection changes to another claim', async () => {
  state.expense.data = ['1', '2'].map((id) => ({ claim: { id: `ex${id}`, claim_number: `EXP-${id}`, title: `Claim ${id}`, kind: 'claim', amount: 10, currency: 'USD', status: 'Submitted', claimant_id: 'other', created_at: `2026-11-1${id}T08:00:00Z`, claimant: { full_name: 'Requester' } }, route: null }));
  renderApprovals('/approvals?scope=expense');
  await userEvent.click(screen.getByRole('button', { name: /Claim 1/ }));
  const nextRow = screen.getByRole('button', { name: /Claim 2/ });
  await userEvent.click(within(screen.getByTestId('decision-bar')).getByRole('button', { name: /^reject$/i }));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  fireEvent.click(nextRow);
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
});

it('places the selected purchase actions in the shared bar outside the evidence pane', async () => {
  state.proc.data = [makeProc('p1', 'Shared bar purchase', '2026-11-10T08:00:00Z', 100)];
  renderApprovals('/approvals?scope=procurement');
  const bar = screen.getByTestId('decision-bar');
  expect(await within(bar).findByRole('button', { name: /^approve$/i })).toBeEnabled();
  expect(within(screen.getByTestId('approvals-preview-region')).queryByRole('button', { name: /^approve$/i })).toBeNull();
});

it('blocks the record action when a selected record kind fails to refresh', async () => {
  state.database.data = [{ kind: 'daily_report', recordId: 'd1', projectId: null, title: 'Site report', createdAt: '2026-11-15T08:00:00Z' }];
  state.database.isError = true;
  renderApprovals('/approvals');
  await userEvent.click(screen.getByRole('button', { name: /Site report/i }));
  const bar = screen.getByTestId('decision-bar');
  expect(within(bar).getByRole('button', { name: /open daily report/i })).toBeDisabled();
  expect(within(bar).getByText(/evidence has not loaded/i)).toBeInTheDocument();
  expect(within(screen.getByTestId('approvals-preview-region')).getByRole('button', { name: /retry/i })).toBeInTheDocument();
});

it('docks the shared decision bar above phone navigation for the selected row', async () => {
  state.proc.data = [makeProc('p1', 'Phone purchase', '2026-11-10T08:00:00Z', 100)];
  renderApprovals('/approvals?scope=procurement', 390);
  await userEvent.click(screen.getByRole('button', { name: /Phone purchase/i }));
  const bar = screen.getByTestId('decision-bar');
  expect(bar).toHaveAttribute('data-mobile-action-bar');
  expect(bar).toHaveClass('max-lg:fixed');
  expect(within(bar).getByRole('button', { name: /^approve$/i })).toBeEnabled();
});

it('shows the leave source failure once in the shared bar', async () => {
  state.leave.data = [{ id: 'l1', person_name: 'Dewi', type_name: 'Annual Leave', start_date: '2026-11-12', end_date: '2026-11-13', days: 2, reason: 'Rest', status: 'Pending', can_decide: true, is_mine: false, waiting_for_names: [] }];
  state.leave.isError = true;
  renderApprovals('/approvals?scope=leave');
  await userEvent.click(within(screen.getByTestId('approvals-queue-list')).getByRole('button', { name: /Dewi/i }));
  const bar = screen.getByTestId('decision-bar');
  expect(within(bar).getAllByText(/evidence has not loaded/i)).toHaveLength(1);
  expect(within(bar).getByRole('button', { name: /^approve$/i })).toBeDisabled();
});

it('restores the selected record after opening it from the shared bar', async () => {
  state.database.data = Array.from({ length: 26 }, (_, i) => ({ kind: 'daily_report', recordId: `d${i + 1}`, projectId: null, title: `Site report ${i + 1}`, createdAt: new Date(Date.UTC(2026, 10, 10 + i, 8)).toISOString() }));
  const RecordStub = () => { const go = useNavigate(); return <button onClick={() => go(-1)}>Return to queue</button>; };
  stubViewport(1440);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={['/approvals?scope=daily_report']}><ImpersonationProvider realRole={state.role}><ToastProvider><Routes>
    <Route path="/approvals" element={<><ApprovalsPage /><LocationProbe /></>} />
    <Route path="/site-reports/:id" element={<RecordStub />} />
  </Routes></ToastProvider></ImpersonationProvider></MemoryRouter></QueryClientProvider>);
  await userEvent.click(screen.getByRole('button', { name: 'Next' }));
  await userEvent.click(screen.getByRole('button', { name: /Site report 26/i }));
  await userEvent.click(within(screen.getByTestId('decision-bar')).getByRole('link', { name: /open daily report/i }));
  await userEvent.click(screen.getByRole('button', { name: 'Return to queue' }));
  await waitFor(() => {
    expect(screen.getByTestId('dq-location')).toHaveTextContent('page=2');
    expect(screen.getByRole('button', { name: /Site report 26/i })).toHaveAttribute('aria-pressed', 'true');
  });
});

const claimEntry = (id: string, day: string) => ({
  claim: { id: `ex-${id}`, claim_number: `EXP-${id}`, title: `Site expense ${id}`, amount: 60, currency: 'USD', status: 'Submitted', claimant_id: 'other', created_at: `2026-11-${day}T08:00:00Z`, claimant: { full_name: 'Arnold' }, project: { name: 'Apollo' } },
  route: { route: 'project', approvers: [{ id: 'me' }] },
});

describe('Story 6.5 — a kind not decided in bulk shows its rule', () => {
  it('the expense view names the rule once and every claim box is disabled and described by it', () => {
    state.role = 'Admin';
    state.expense.data = [claimEntry('1', '10'), claimEntry('2', '11')];
    renderApprovals('/approvals?scope=expense');
    const rule = screen.getByTestId('decision-kind-rule');
    expect(rule).toHaveTextContent('Expense claims are decided one by one. Each claim’s receipt is checked first.');
    expect(screen.getAllByText('Expense claims are decided one by one. Each claim’s receipt is checked first.')).toHaveLength(1);
    for (const title of ['Site expense 1', 'Site expense 2']) {
      const box = screen.getByRole('checkbox', { name: `Select ${title}` });
      expect(box).toHaveAttribute('aria-disabled', 'true');
      expect(box).toHaveAccessibleDescription('Expense claims are decided one by one. Each claim’s receipt is checked first.');
    }
    expect(screen.queryByRole('checkbox', { name: 'Select all eligible items' })).toBeNull();
  });

  it('the all view keeps the rule under the claim row and a live box on the purchase row', () => {
    state.role = 'Admin';
    state.proc.data = [makeProc('p1', 'Crane rental', '2026-11-09T08:00:00Z', 900)];
    state.expense.data = [claimEntry('1', '10')];
    renderApprovals('/approvals');
    // The mixed view draws no note above the list; each disabled box keeps its own description.
    expect(screen.queryByTestId('decision-kind-rule')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Select Site expense 1' })).toHaveAccessibleDescription('Expense claims are decided one by one. Each claim’s receipt is checked first.');
    expect(screen.getByRole('checkbox', { name: 'Select Crane rental' })).not.toHaveAttribute('aria-disabled', 'true');
  });
});

const week = (id: string, userId: string, owner: string) => ({
  id, user_id: userId, week_start_date: '2026-11-09', status: 'Submitted',
  owner: { full_name: owner }, entries: [{ id: `${id}-e`, hours: 8, project: { name: 'Apollo' } }],
});

describe('Story 6.6 — timesheet and expense review use the same decision parts', () => {
  it('a timesheet week is ticked in the shared select column and approved from the shared bulk bar', async () => {
    state.ts.data = [week('ts-1', 'u2', 'Dewi Worker'), week('ts-2', 'u3', 'Budi Worker')];
    renderApprovals('/approvals?scope=timesheets');
    await userEvent.click(screen.getByRole('checkbox', { name: /Dewi Worker/ }));
    // The bulk bar sits under the queue rows, inside the queue column, not in the frame-wide decision bar.
    const bulk = within(screen.getByTestId('approvals-queue-region')).getByRole('group', { name: 'Bulk approve' });
    expect(within(screen.getByTestId('decision-bar')).queryByRole('group', { name: 'Bulk approve' })).toBeNull();
    expect(bulk).toHaveTextContent('1 selected');
    expect(within(bulk).getByRole('button', { name: /Approve 1 item/ })).toBeEnabled();
    expect(within(bulk).getByRole('button', { name: 'Clear' })).toBeEnabled();
  });

  it('an open timesheet week keeps Return and Approve in the shared decision bar', async () => {
    state.ts.data = [week('ts-1', 'u2', 'Dewi Worker')];
    renderApprovals('/approvals?scope=timesheets');
    await userEvent.click(screen.getByRole('button', { name: /Dewi Worker/ }));
    const bar = screen.getByTestId('decision-bar');
    expect(within(bar).getByRole('button', { name: /^return$/i })).toBeEnabled();
    expect(within(bar).getByRole('button', { name: /^approve$/i })).toBeEnabled();
  });

  it('an open expense claim keeps Reject and Approve in the shared decision bar, and Reject asks for a reason', async () => {
    state.role = 'Admin';
    state.expense.data = [claimEntry('7', '12')];
    renderApprovals('/approvals?scope=expense');
    await userEvent.click(screen.getByRole('button', { name: /Site expense 7/ }));
    const bar = screen.getByTestId('decision-bar');
    expect(within(bar).getByRole('button', { name: /^approve$/i })).toBeInTheDocument();
    await userEvent.click(within(bar).getByRole('button', { name: /^reject$/i }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(/reason/i);
  });

  it('keeps the approved history and correction section under the queue for a timesheet approver', () => {
    state.ts.data = [week('ts-1', 'u2', 'Dewi Worker')];
    state.reopenable.data = [{
      id: 'ts-reopen-1', user_id: 'u-other', week_start_date: '2026-11-01', status: 'Approved',
      owner: { full_name: 'History Owner' }, entries: [], mirror: null, pushCommandState: null,
    }];
    renderApprovals('/approvals?scope=timesheets');
    expect(screen.getByRole('region', { name: /can be re-opened for correction/i })).toHaveTextContent('History Owner');
  });
});

describe('empty queue', () => {
  it('names the fix with a link to the approved history when history exists', () => {
    state.reopenable.data = [{
      id: 'ts-reopen-1', user_id: 'u-other', week_start_date: '2026-11-01', status: 'Approved',
      owner: { full_name: 'History Owner' }, entries: [], mirror: null, pushCommandState: null,
    }];
    renderApprovals('/approvals', 1440);
    expect(screen.getByTestId('approvals-caught-up')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /open approved history/i });
    expect(link).toHaveAttribute('href', expect.stringMatching(/#approvals-history$/));
    expect(document.getElementById('approvals-history')).not.toBeNull();
  });

  it('drops the ERPNext sentence for an organisation with no accounting connection, and keeps it where one exists', () => {
    state.ownership = { data: [] };
    const view = renderApprovals('/approvals', 1440);
    expect(screen.getByTestId('approvals-caught-up')).toHaveTextContent('Nothing waits for you');
    expect(screen.getByTestId('approvals-caught-up')).not.toHaveTextContent('ERPNext');
    view.unmount();
    state.ownership = { data: [{ domain: 'procurement' }] };
    renderApprovals('/approvals', 1440);
    expect(screen.getByTestId('approvals-caught-up')).toHaveTextContent('ERPNext documents are approved in ERPNext');
  });

  it('shows no history link when there is no history to open', () => {
    renderApprovals('/approvals', 1440);
    expect(screen.getByTestId('approvals-caught-up')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /open approved history/i })).toBeNull();
  });
});

describe('#3863 — after a decision nothing is selected and the next item is one deliberate press', () => {
  const steel = () => makeProc('p1', 'Cement', '2026-11-10T08:00:00Z', 100);
  const three = () => [steel(), makeProc('p2', 'Rebar', '2026-11-11T08:00:00Z', 200), makeProc('p3', 'Paint', '2026-11-12T08:00:00Z', 300)];
  const mount = (path = '/approvals?scope=procurement', width = 1440) => {
    stubViewport(width);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => <QueryClientProvider client={qc}><MemoryRouter initialEntries={[path]}><ImpersonationProvider realRole={state.role}><ToastProvider><ApprovalsPage /><LocationProbe /></ToastProvider></ImpersonationProvider></MemoryRouter></QueryClientProvider>;
    const view = render(tree());
    return { ...view, refresh: () => view.rerender(tree()) };
  };
  const queueRow = (name: RegExp) => within(screen.getByTestId('approvals-queue-list')).queryByRole('button', { name });
  const approveOpenItem = async () => {
    await userEvent.click(within(screen.getByTestId('decision-bar')).getByRole('button', { name: 'Approve' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
  };
  const nothingSelected = () => {
    const list = screen.queryByTestId('approvals-queue-list');
    if (list) for (const button of list.querySelectorAll('button[data-queue-key]')) expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('decision-bar').className).toMatch(/(^| )hidden( |$)/);
    expect(within(screen.getByTestId('decision-bar')).queryByRole('button', { name: 'Approve' })).toBeNull();
  };

  it('hides the approved row at once, selects nothing, and opens the next item from the success line', async () => {
    state.proc.data = three();
    const view = mount();
    expect(queueRow(/Cement/)).toHaveAttribute('aria-pressed', 'true');
    await approveOpenItem();

    // The list read has not returned: the mock still holds the approved purchase.
    expect(await screen.findByTestId('decision-outcome')).toHaveTextContent('Next: Rebar');
    expect(queueRow(/Cement/)).toBeNull();
    nothingSelected();
    expect(screen.getByText('Pick an item above to see it and decide.')).toBeInTheDocument();
    const open = screen.getByRole('button', { name: 'Open next: Rebar' });
    await waitFor(() => expect(open).toHaveFocus());

    // A redraw and the read that drops the purchase do not select anything by themselves.
    state.proc = { ...state.proc, data: (state.proc.data as unknown[]).slice(1) };
    view.refresh();
    nothingSelected();

    await userEvent.click(open);
    expect(queueRow(/Rebar/)).toHaveAttribute('aria-pressed', 'true');
    expect(queueRow(/Rebar/)).toHaveFocus();
    expect(within(screen.getByTestId('decision-bar')).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open next: Rebar' })).toBeNull();
  });

  it('picking a row by hand works after a decision and turns the first selection back on', async () => {
    state.proc.data = three();
    state.database.data = [{ kind: 'daily_report', recordId: 'd1', projectId: null, title: 'Site log', createdAt: '2026-11-20T08:00:00Z' }];
    mount('/approvals');
    await approveOpenItem();
    await screen.findByTestId('decision-outcome');
    await userEvent.click(queueRow(/Paint/)!);
    expect(queueRow(/Paint/)).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(screen.getByRole('group', { name: 'Approvals scope' })).getByRole('button', { name: /Daily reports/i }));
    expect(queueRow(/Site log/)).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the row again when the read returns it changed, as for a second step the same person decides', async () => {
    state.proc.data = three();
    const view = mount();
    await approveOpenItem();
    await screen.findByTestId('decision-outcome');
    expect(queueRow(/Cement/)).toBeNull();
    state.proc = { ...state.proc, data: [{ ...steel(), total_value: 150 }, ...(state.proc.data as unknown[]).slice(1)] };
    view.refresh();
    expect(queueRow(/Cement/)).toBeInTheDocument();
    nothingSelected();
  });

  it('a decided row is gone from the counts and from the bulk selection too', async () => {
    state.proc.data = three();
    mount();
    expect(screen.getByText(/^3 eligible$/i)).toBeInTheDocument();
    await approveOpenItem();
    await screen.findByTestId('decision-outcome');
    expect(screen.getByText(/^2 eligible$/i)).toBeInTheDocument();
    expect(screen.getByTestId('approvals-waiting-count')).toHaveTextContent('2');
  });

  it('a failed decision keeps the row, the selection and the error in the dialog', async () => {
    state.proc.data = three();
    state.procTransition = vi.fn().mockRejectedValue(new Error('network down'));
    mount();
    await approveOpenItem();
    await waitFor(() => expect(state.procTransition).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByTestId('decision-outcome')).toBeNull();
    const kept = document.querySelector('[data-queue-key="procurement:p1"]');
    expect(kept).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the success line after the last item, with no button and with the empty queue message', async () => {
    state.proc.data = [steel()];
    mount();
    await approveOpenItem();
    const line = await screen.findByTestId('decision-outcome');
    expect(line).toHaveTextContent('Cement has been approved');
    expect(within(line).queryByRole('button', { name: /Open next/ })).toBeNull();
    expect(screen.getByText('Nothing waits for you')).toBeInTheDocument();
  });

  it('opens a next item that sits on another page', async () => {
    state.proc.data = Array.from({ length: 26 }, (_, i) => makeProc(`p${i + 1}`, `Order ${i + 1}`, new Date(Date.UTC(2026, 9, 1 + i, 8)).toISOString(), 1000));
    mount('/approvals?scope=procurement&page=2');
    expect(queueRow(/Order 26/)).toHaveAttribute('aria-pressed', 'true');
    await approveOpenItem();
    expect(await screen.findByTestId('decision-outcome')).toHaveTextContent('Next: Order 1');
    await waitFor(() => expect(screen.getByTestId('dq-location')).not.toHaveTextContent('page='));
    nothingSelected();
    await userEvent.click(screen.getByRole('button', { name: 'Open next: Order 1' }));
    expect(document.querySelector('[data-queue-key="procurement:p1"]')).toHaveAttribute('aria-pressed', 'true');
  });

  it('selects nothing when the read drops the decided item before the decision call returns', async () => {
    state.role = 'Admin';
    const leave = (id: string, name: string, day: string) => ({ id, person_name: name, type_name: 'Annual Leave', start_date: day, end_date: day, days: 1, reason: 'Rest', status: 'Pending', can_decide: true, waiting_for_names: [] });
    state.leave.data = [leave('l1', 'Dewi', '2026-11-12'), leave('l2', 'Budi', '2026-11-13')];
    let finish: () => void = () => undefined;
    state.leaveDecide = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const view = mount('/approvals?scope=leave');
    const openKeys = () => [...document.querySelectorAll('button[data-queue-key][aria-pressed="true"]')].map((b) => b.getAttribute('data-queue-key'));
    expect(openKeys()).toEqual(['leave:l1']);
    await userEvent.click(within(screen.getByTestId('decision-bar')).getByRole('button', { name: /^Approve/ }));
    expect(state.leaveDecide).toHaveBeenCalledTimes(1);
    state.leave = { ...state.leave, data: (state.leave.data as unknown[]).slice(1) };
    view.refresh();
    expect(openKeys()).toEqual([]);
    await act(async () => { finish(); });
    expect(await screen.findByTestId('decision-outcome')).toHaveTextContent('Next:');
    expect(openKeys()).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: /^Open next/ }));
    expect(openKeys()).toEqual(['leave:l2']);
  });

  it('still opens the first item when a stale one leaves the list before the person pressed anything', () => {
    state.proc.data = three();
    const view = mount();
    expect(queueRow(/Cement/)).toHaveAttribute('aria-pressed', 'true');
    state.proc = { ...state.proc, data: (state.proc.data as unknown[]).slice(1) };
    view.refresh();
    expect(queueRow(/Rebar/)).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the list with no preview on a phone after a decision', async () => {
    state.proc.data = three();
    mount('/approvals?scope=procurement', 390);
    await userEvent.click(queueRow(/Cement/)!);
    await approveOpenItem();
    await screen.findByTestId('decision-outcome');
    expect(screen.queryByTestId('approvals-preview-region')).toBeNull();
    nothingSelected();
    await userEvent.click(screen.getByRole('button', { name: 'Open next: Rebar' }));
    expect(screen.getByTestId('approvals-preview-region')).toBeInTheDocument();
  });
});

describe('#3863 — an invoice names its work order and the person', () => {
  const invoice = (extra: Record<string, unknown> = {}) => ({
    id: 'inv-1', project_id: 'proj-1', customer_name: 'Acme Energy', reference_number: '4500012345', pmo_native: true,
    author_user_id: 'u-7', author_user_ids: ['u-7'], work_order_id: 'wo-1',
    amount: 5000, tax_amount: 0, tax_treatment: 'exclusive', currency: 'USD', created_at: '2026-11-12T08:00:00Z', ...extra,
  });

  it('shows the work order number, the author and the project, and finds the row by work order number', async () => {
    state.role = 'Finance';
    state.invoice.rows = [invoice()];
    state.authorNames.data = [{ id: 'u-7', full_name: 'Sinta Wibowo' }];
    state.orderNumbers.data = [{ id: 'wo-1', wo_number: 'WO-0042' }];
    renderApprovals('/approvals?scope=invoice', 1440);
    const line = within(screen.getByTestId('approvals-queue-list')).getByRole('button', { name: /Acme Energy/ });
    expect(within(line).getByTestId('queue-row-code')).toHaveTextContent('WO-0042');
    expect(within(line).getByTestId('queue-row-requester')).toHaveTextContent('Sinta Wibowo');
    expect(screen.getByTestId('decision-evidence-code')).toHaveTextContent('WO-0042');
    expect(screen.getByText('Requested by').nextSibling).toHaveTextContent('Sinta Wibowo');
    expect(screen.getByTestId('decision-evidence-project')).toHaveTextContent('Contractual Alpha Programme');
    expect(state.orderNumberIds).toHaveBeenCalledWith(['wo-1']);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search approvals' }), 'WO-0042');
    expect(within(screen.getByTestId('approvals-queue-list')).getByRole('button', { name: /Acme Energy/ })).toBeInTheDocument();
  });

  it('keeps the project name in the row while the names are read or after that read failed', () => {
    state.role = 'Finance';
    state.invoice.rows = [invoice()];
    state.authorNames = { data: undefined, isPending: true, isError: false };
    renderApprovals('/approvals?scope=invoice', 1440);
    expect(screen.getByTestId('queue-row-requester')).toHaveTextContent('Contractual Alpha Programme');
    expect(screen.getByTestId('queue-row-code')).toHaveTextContent('4500012345');
  });

  it('holds the empty-search message while the work order numbers are still being read', () => {
    state.role = 'Finance';
    state.invoice.rows = [invoice()];
    state.orderNumbers = { data: undefined, isPending: true, isError: false };
    renderApprovals('/approvals?scope=invoice&q=WO-0042', 1440);
    expect(screen.queryByText('No approvals match')).toBeNull();
  });
});

describe('#2058 — group lines, the approval chain and the empty states', () => {
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000 - 60_000).toISOString();
  const five = () => [makeProc('p1', 'Rebar', ago(5), 100), makeProc('p2', 'Cement', ago(4), 100), makeProc('p3', 'Paint', ago(2), 100), makeProc('p4', 'Nails', ago(0), 100)];
  const list = () => screen.getByTestId('approvals-queue-list');
  const rows = () => [...list().querySelectorAll('button[data-queue-key]')].map((row) => row.getAttribute('data-queue-key')!.replace('procurement:', ''));
  const line = (name: RegExp) => within(list()).getByRole('button', { name });

  it('draws one line at each change of urgency and reds only the oldest age', () => {
    state.proc.data = five();
    renderApprovals();
    expect(rows()).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(line(/^Overdue/)).toHaveTextContent('OverdueWaited 3 days or more2 overdue2');
    expect(line(/^Today/)).toHaveTextContent('TodayWaited 1 or 2 days1');
    expect(line(/^Later/)).toHaveTextContent('LaterWaited under 1 day1');
    const ages = within(list()).getAllByTestId('queue-row-age');
    expect(ages.map((age) => age.textContent)).toEqual(['5 days', '4 days', '2 days', 'Under 1 day']);
    expect(ages.map((age) => /destructive/.test(age.className))).toEqual([true, false, false, false]);
  });

  it('counts the overdue items beside the waiting count', () => {
    state.proc.data = five();
    renderApprovals();
    expect(screen.getByText('4 approvals waiting · 2 overdue')).toBeInTheDocument();
  });

  it('forms the groups inside the filtered list and draws no empty group', () => {
    state.proc.data = five();
    renderApprovals('/approvals?q=Paint');
    expect(within(list()).queryByRole('button', { name: /^Overdue/ })).toBeNull();
    expect(line(/^Today/)).toBeInTheDocument();
  });

  it('says when a page starts inside a group, with the count of the whole group', () => {
    state.proc.data = Array.from({ length: 27 }, (_, i) => makeProc(`p${i}`, `Order ${i}`, ago(40 - i), 100));
    renderApprovals('/approvals?page=2');
    expect(line(/^Overdue/)).toHaveTextContent('Overdue (continued)Waited 3 days or more27 overdue27 in all');
  });

  it('folds a group with its line, and opens the first group only on a phone', async () => {
    state.proc.data = five();
    renderApprovals('/approvals', 390);
    expect(rows()).toEqual(['p1', 'p2']);
    expect(line(/^Today/)).toHaveAttribute('aria-expanded', 'false');
    expect(line(/^Today/)).toHaveTextContent('1 to 2 days');
    await userEvent.click(line(/^Today/));
    expect(rows()).toEqual(['p1', 'p2', 'p3']);
    await userEvent.click(line(/^Overdue/));
    expect(rows()).toEqual(['p3']);
  });

  it('opens the group that holds the next item', async () => {
    state.proc.data = [makeProc('p1', 'Rebar', ago(5), 100), makeProc('p3', 'Paint', ago(2), 100)];
    renderApprovals('/approvals', 390);
    await userEvent.click(within(list()).getByRole('button', { name: /Rebar/ }));
    await userEvent.click(within(screen.getByTestId('decision-bar')).getByRole('button', { name: 'Approve' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Open next: Paint' }));
    const next = await within(list()).findByRole('button', { name: /Paint/ });
    expect(next).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(next).toHaveFocus());
  });

  it('shows the chain of a material request in its preview, and a retry when only the chain failed', () => {
    state.role = 'Admin';
    state.material.data = [{ requestId: 'm1', stepPosition: 2, role: 'Finance', label: 'Finance check', actingFor: null, submittedAt: ago(3) }];
    const step = (position: number, status: string, extra = {}) => ({ id: `s${position}`, round: 1, position, role: 'Finance', jobRole: null, label: `Check ${position}`, status, decidedBy: null, actedFor: null, decidedAt: null, reason: null, ...extra });
    state.materialRequest = { data: { id: 'm1', status: 'pending', round: 1, submittedAt: ago(3), steps: [step(1, 'approved', { decidedAt: ago(2) }), step(2, 'open')] }, isPending: false, isError: false, refetch: vi.fn() };
    const view = renderApprovals('/approvals?scope=material');
    const preview = screen.getByTestId('approvals-preview-region');
    expect(within(preview).getByRole('region', { name: 'Approval chain' })).toHaveTextContent(/Total waiting 3 days.*Waiting 2 days/);
    view.unmount();
    state.materialRequest = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    renderApprovals('/approvals?scope=material');
    expect(screen.getByText('The approval steps could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open material request' })).toBeInTheDocument();
  });

  it('keeps the kinds and the search on the empty queue', () => {
    renderApprovals();
    expect(screen.getByTestId('approvals-caught-up')).toHaveTextContent('New requests that need your decision appear here.');
    expect(screen.getByRole('searchbox', { name: 'Search approvals' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Approvals scope' })).toBeInTheDocument();
  });

  it('names the filter that hides everything and clears it', async () => {
    state.proc.data = five();
    renderApprovals('/approvals?scope=timesheets&q=besi');
    expect(screen.getByText('No approvals match')).toBeInTheDocument();
    expect(screen.getByText('Search “besi” with the kind “Timesheets”.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByTestId('dq-location')).toHaveTextContent(/^\/approvals$/);
    expect(rows()).toHaveLength(4);
  });
});
