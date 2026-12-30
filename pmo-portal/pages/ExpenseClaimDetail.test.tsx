import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
// C11: the follow-up task button mounts with its host page now, so every render here runs
// inside the shared test query client and the button's open-task read is stubbed quiet.
const render = ((ui: Parameters<typeof rtlRender>[0], options?: Parameters<typeof rtlRender>[1]) =>
  rtlRender(<QueryClientTestProvider>{ui}</QueryClientTestProvider>, options)) as typeof rtlRender;
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { repositories: { ...actual.repositories, task: { ...actual.repositories.task, findOpenForRecord: async () => null } } };
});

import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { formatCurrency, formatMoneyInputValue } from '@/src/lib/format';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
// The DOM matchers collapse NBSP to a space; Intl emits NBSP between code and digits.
const money = (v: number, c: string) => formatCurrency(v, c, { precision: 'minor' }).replace(/\u00a0/g, ' ');

const h = vi.hoisted(() => ({
  claim: null as unknown,
  read: { isPending: false, isError: false, refetch: vi.fn() },
  route: null as unknown,
  routeError: false,
  retryRoute: vi.fn(),
  lines: null as unknown[] | null,
  outstanding: null as number | null,
  outstandingState: 'ready' as 'ready' | 'loading' | 'error',
  projects: [] as Array<{ id: string; name: string; short_name?: string | null }>,
  agingRows: [] as Array<Record<string, unknown>>,
  floats: [] as Array<Record<string, unknown>>,
  floatReads: 0,
  choiceReads: 0,
  receiptReads: 0,
  userId: 'eng',
  realRole: 'Engineer',
  m: {
    transition: { mutateAsync: vi.fn(), isPending: false }, recordReturn: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false }, addLine: { mutateAsync: vi.fn(), isPending: false },
    updateLine: { mutateAsync: vi.fn(), isPending: false }, removeLine: { mutateAsync: vi.fn(), isPending: false },
  },
}));
vi.mock('@/src/hooks/useExpenseClaims', () => ({
  useExpenseClaim: () => ({ data: h.claim && { ...(h.claim as Record<string, unknown>), float: h.floats.find((f) => f.id === (h.claim as Record<string, unknown>).imprest_float_id) ?? null }, ...h.read }),
  useExpenseClaimLines: () => (h.lines ? { data: h.lines, isPending: false, isError: false, isSuccess: true } : { data: [], isPending: false, isError: false }),
  useExpenseClaimRoute: () => ({ data: h.route, isError: h.routeError, refetch: h.retryRoute }),
  useExpenseAdvanceOutstanding: () => ({ data: h.outstanding, isPending: h.outstandingState === 'loading', isError: h.outstandingState === 'error' }),
  useOwnExpenseAdvances: () => { h.choiceReads += 1; return { data: { rows: h.agingRows, truncated: false }, isPending: false, isError: false, refetch: vi.fn() }; },
  useExpenseClaimMutations: () => h.m,
}));
vi.mock('@/src/hooks/useExpenseReceipts', () => ({
  useExpenseReceipts: () => (h.receiptReads += 1, {
    list: { data: [], isPending: false, isError: false }, upload: { mutate: vi.fn() }, archive: { mutate: vi.fn(), isPending: false },
    download: vi.fn(), progress: null, uploadError: null, clearUploadError: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useImprest', () => ({
  useImprestFloatChoices: () => ({ data: [] }),
  useImprestFloat: () => { h.floatReads += 1; return { data: undefined, isPending: false }; },
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => { h.choiceReads += 1; return { data: h.projects }; } }));
vi.mock('@/src/hooks/useProjectIdentities', () => ({ useProjectIdentityById: (id?: string) => ({ data: h.projects.find((p: { id: string }) => p.id === id) ?? null, isError: false, isFetching: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: h.projects, status: 'ready', onQueryChange: vi.fn(), onOpenChange: vi.fn(), onRetry: vi.fn(), hasMore: false, onLoadMore: vi.fn() }) }));
vi.mock('@/src/hooks/useExpensePostingReadiness', () => ({ useExpensePostingReadiness: () => ({ state: 'inactive', retry: vi.fn() }) }));
// #775 phase B — the Ledger postings card is proven by its own test (AC-EXP-131); it needs a QueryClient this page test does not mount.
vi.mock('./expenses/ExpensePostingsCard', () => ({ ExpensePostingsCard: () => null, ExpensePostingNote: () => null }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }) }));

import ExpenseClaimDetail from './ExpenseClaimDetail';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n } from '@/test/financeI18nTestInstance';

const base = {
  id: 'c1', kind: 'claim', claim_number: 'EXP-2610060001', claimant_id: 'eng', claimant: { full_name: 'Budi Field' },
  project_id: null, project: null, budget_category: 'Special expenses', title: 'Site visit', purpose: null,
  currency: 'IDR', amount: 300, advance_id: null, advance_applied: 0, returned_amount: 0, status: 'Draft',
  approved_by_id: null, payment_reference: null, rejection_notes: null,
};
const renderAt = () =>
  render(
    <MemoryRouter initialEntries={['/expenses/c1']}>
      <ToastProvider>
        <Routes><Route path="/expenses/:claimId" element={<ExpenseClaimDetail />} /></Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
const as = (userId: string, role: string) => { h.userId = userId; h.realRole = role; };

beforeEach(() => {
  h.route = null;
  h.routeError = false;
  h.retryRoute.mockClear();
  h.lines = null;
  h.outstanding = null;
  h.outstandingState = 'ready';
  h.projects = [];
  h.agingRows = [];
  h.floats = [];
  h.floatReads = 0;
  h.choiceReads = 0;
  h.receiptReads = 0;
  h.m.update.mutateAsync.mockReset();
  h.m.update.mutateAsync.mockResolvedValue(undefined);
  h.m.transition.mutateAsync.mockReset();
  h.m.transition.mutateAsync.mockResolvedValue(undefined);
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
});
afterEach(() => resetActiveLocale());

const renderAtWithI18n = () =>
  render(
    <FinanceI18nTestProvider>
      <MemoryRouter initialEntries={['/expenses/c1']}>
        <ToastProvider>
          <Routes><Route path="/expenses/:claimId" element={<ExpenseClaimDetail />} /></Routes>
        </ToastProvider>
      </MemoryRouter>
    </FinanceI18nTestProvider>,
  );

describe('ExpenseClaimDetail', () => {
  it('renders the claim header, overview tab and activity panel together', () => {
    h.claim = { ...base, status: 'Submitted', submitted_at: '2026-11-01T10:00:00Z' };
    as('eng', 'Engineer');
    renderAt();

    const header = screen.getByTestId('record-shell-header-card');
    expect(within(header).getByRole('heading', { name: 'Site visit' })).toBeInTheDocument();
    // A single section shows no tab row; its panel keeps the Overview name.
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByRole('tabpanel', { name: 'Overview' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Activity' })).getByText('Submitted')).toBeInTheDocument();
  });
  it('renders inside the record template with navigation in the top bar', () => {
    h.claim = base;
    as('eng', 'Engineer');
    renderAt();
    const shell = screen.getByTestId('record-shell');
    expect(shell).toContainElement(screen.getByTestId('expense-status'));
    expect(shell).toContainElement(screen.getByTestId('expense-amount'));
    expect(within(shell).queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
  });
  it('reads the receipts card after the first render, not with it', () => {
    let fire: ((entries: Array<{ isIntersecting: boolean }>) => void)[] = [];
    class StubObserver { constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) { fire.push(cb); } observe() {} disconnect() {} }
    vi.stubGlobal('IntersectionObserver', StubObserver);
    try {
      h.claim = base;
      as('eng', 'Engineer');
      renderAt();
      expect(h.receiptReads).toBe(0);
      act(() => { for (const f of fire) f([{ isIntersecting: true }]); });
      expect(h.receiptReads).toBeGreaterThan(0);
    } finally {
      vi.unstubAllGlobals();
      fire = [];
    }
  });
  it('reads the edit form\'s project and advance choices only when the form opens', async () => {
    h.claim = base;
    as('eng', 'Engineer');
    renderAt();
    expect(screen.getByRole('button', { name: 'More actions' })).toBeInTheDocument();
    expect(h.choiceReads).toBe(0);
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit details' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Edit details');
    expect(h.choiceReads).toBeGreaterThan(0);
  });
  it('AC-RLT-015 the follow-up task action is offered on the claim itself (#2587)', async () => {
    h.claim = base;
    as('eng', 'Engineer');
    renderAt();
    // One primary and one menu: the follow-up action sits in the menu.
    await userEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Create follow-up task' })).toBeInTheDocument();
  });

  it('AC-RSN-005 shows rejection details on a returned claim', () => {
    h.claim = { ...base, status: 'Rejected', rejection_notes: 'Add receipt', rejected_at: '2026-11-01T10:00:00Z', rejecter: { full_name: 'Reviewer' } };
    as('eng', 'Engineer'); renderAt();
    expect(screen.getByText(/Add receipt/)).toBeInTheDocument();
    expect(screen.getByText(/Reviewer/)).toBeInTheDocument();
    expect(screen.getByTestId('expense-status')).toHaveTextContent('Returned');
    const banner = screen.getByText(/Returned by Reviewer/).closest('[role="status"]') as HTMLElement;
    expect(banner).toHaveTextContent('Returned by Reviewer');
    expect(within(banner as HTMLElement).getByRole('button', { name: 'Edit and resubmit' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Edit and resubmit' })).toHaveLength(1);
  });
  it('AC-RSN-005 shows unavailable details for an older rejected claim', () => {
    h.claim = { ...base, status: 'Rejected', rejection_notes: null, rejected_at: null, rejecter: null };
    as('eng', 'Engineer'); renderAt();
    expect(screen.getByText(/Reason unavailable/)).toBeInTheDocument();
    expect(screen.queryByText('Person unavailable')).not.toBeInTheDocument();
  });

  it('reopens a returned claim from its banner action', async () => {
    h.claim = { ...base, status: 'Rejected', rejection_notes: 'Add receipt', rejected_at: '2026-11-01T10:00:00Z', rejecter: { full_name: 'Reviewer' } };
    as('eng', 'Engineer');
    const user = userEvent.setup();
    renderAt();

    await user.click(screen.getByRole('button', { name: 'Edit and resubmit' }));
    await waitFor(() => expect(h.m.transition.mutateAsync).toHaveBeenCalledWith({ id: 'c1', to: 'Draft' }));
  });

  it('AC-RSN-005 retains the decision during correction and clears it after resubmission', () => {
    h.claim = { ...base, status: 'Draft', rejection_notes: 'Add receipt', rejected_at: '2026-11-01T10:00:00Z', rejecter: { full_name: 'Reviewer' } };
    as('eng', 'Engineer');
    const { unmount } = renderAt();
    expect(screen.getByText(/Add receipt/)).toBeInTheDocument();
    expect(screen.getByText(/Reviewer/)).toHaveTextContent('2026');
    unmount();
    h.claim = { ...base, status: 'Submitted', rejection_notes: null, rejected_at: null, rejecter: null };
    renderAt();
    expect(screen.queryByText(/Add receipt/)).toBeNull();
    expect(screen.queryByText(/Reviewer/)).toBeNull();
  });

  it('D4: shows minor units on the expense transaction record (an advance states its amount in the header; a claim states it once, as its lines total)', () => {
    h.claim = { ...base, kind: 'advance', amount: 12.5, currency: 'USD' };
    as('eng', 'Engineer');
    renderAt();
    expect(screen.getByTestId('expense-amount')).toHaveTextContent('$12.50');
  });

  it('shows the claim total in the header for an approver', () => {
    h.claim = { ...base, kind: 'claim', status: 'Submitted', amount: 244.5, currency: 'USD' };
    as('pm', 'Project Manager');
    renderAt();
    expect(screen.getByTestId('expense-amount')).toHaveTextContent('$244.50');
  });

  it('AC-002 #1325: the header project link shows the short name and titles the contractual one', () => {
    h.claim = { ...base, project_id: 'project-1', project: { name: 'Contractual Project one', short_name: 'North Terminal' } };
    as('eng', 'Engineer');
    renderAt();
    expect(screen.getByRole('link', { name: 'North Terminal' })).toHaveAttribute('title', 'Contractual Project one');
  });

  it('AC-EXP-061 the claimant of a Draft can add lines and submit', () => {
    h.claim = { ...base };
    as('eng', 'Engineer');
    renderAt();
    expect(screen.getByRole('button', { name: 'Submit for approval' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add line' })).toBeInTheDocument();
  });

  it.each(['Admin', 'Executive', 'Finance', 'Project Manager'])('E06-REQ-13 the detail view of a %s\'s own submitted claim has no Approve or Reject', (role) => {
    h.claim = { ...base, status: 'Submitted', claimant_id: 'me', submitted_at: '2026-11-01T10:00:00Z' };
    h.route = { claimId: 'c1', route: 'project', reason: 'within_budget', approvers: [{ id: 'me', fullName: 'Me' }], requestAmount: 300, lineBudget: 500, lineUsed: 0 };
    as('me', role);
    renderAt();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
  });

  it('AC-EXP-061 a PM the route does not name sees who decides and no Approve', () => {
    h.claim = { ...base, status: 'Submitted' };
    h.route = { claimId: 'c1', route: 'project', reason: 'within_budget', approvers: [{ id: 'pma', fullName: 'Ayu Approver' }], requestAmount: 300, lineBudget: 500, lineUsed: 0 };
    as('pm', 'Project Manager');
    renderAt();
    expect(screen.getByTestId('approval-route-note')).toHaveTextContent('Ayu Approver');
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('AC-IMP-084 only the float custodian may mark an Approved float claim paid', () => {
    h.claim = { ...base, status: 'Approved', approved_by_id: 'pm', imprest_float_id: 'f1' };
    h.floats = [{ id: 'f1', custodian_id: 'cust' }];
    as('fin', 'Finance');
    const { unmount } = renderAt();
    expect(screen.queryByRole('button', { name: 'Mark paid' })).toBeNull();
    unmount();
    as('cust', 'Finance');
    renderAt();
    expect(screen.getByRole('button', { name: 'Mark paid' })).toBeInTheDocument();
  });

  it('AC-IMP-084 a float claim the viewer cannot read the float of falls back to the ordinary rule', () => {
    h.claim = { ...base, status: 'Approved', approved_by_id: 'pm', imprest_float_id: 'f1' };
    h.floats = [];
    as('fin', 'Finance');
    renderAt();
    expect(screen.getByRole('button', { name: 'Mark paid' })).toBeInTheDocument();
  });

  it('FR-IMP-025 an out-of-plan claim says so and names who can decide it', () => {
    h.claim = { ...base, status: 'Submitted', imprest_float_id: 'f1', is_plan_exception: true };
    h.floats = [{ id: 'f1', custodian_id: 'cust' }];
    h.route = { claimId: 'c1', route: 'org', reason: 'within_budget', approvers: [{ id: 's1', fullName: 'Sam Senior' }], requestAmount: 300, lineBudget: 500, lineUsed: 0 };
    as('eng', 'Engineer');
    renderAt();
    const banner = screen.getByTestId('imprest-exception-note');
    expect(banner).toHaveTextContent('Out of plan');
    expect(banner).toHaveTextContent('Sam Senior');
  });

  describe('FR-IMP-025 a Submitted float claim above the month\'s remaining (the server route says so: is_exception)', () => {
    const floatClaim = { ...base, status: 'Submitted', imprest_float_id: 'f1', imprest_month: '2026-11-01', is_plan_exception: false };
    const seniorRoute = { claimId: 'c1', route: 'org', reason: 'within_budget', approvers: [{ id: 's1', fullName: 'Sam Senior' }], requestAmount: 300, lineBudget: 500, lineUsed: 0, isException: true };
    beforeEach(() => { h.claim = floatClaim; h.route = seniorRoute; h.floats = [{ id: 'f1', custodian_id: 'cust' }]; });

    it('FR-IMP-025 the project approver sees no Approve and the banner names the senior set', () => {
      as('pm', 'Project Manager');
      renderAt();
      expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
      expect(screen.getByTestId('imprest-exception-note')).toHaveTextContent('Sam Senior');
    });
    it('FR-IMP-025 a senior set member and an Admin may approve', () => {
      as('s1', 'Executive');
      const { unmount } = renderAt();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
      unmount();
      as('adm', 'Admin');
      renderAt();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    });
    it('FR-IMP-025 with no eligible senior approver the banner says an Admin decides', () => {
      h.route = { ...seniorRoute, route: 'admin', approvers: [] };
      as('pm', 'Project Manager');
      renderAt();
      expect(screen.getByTestId('imprest-exception-note')).toHaveTextContent('Admin');
      expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    });
    it('FR-IMP-025 an item the server does not flag is no exception: the project approver approves it', () => {
      h.route = { ...seniorRoute, route: 'project', approvers: [{ id: 'pm', fullName: 'Pia Project' }], isException: false };
      as('pm', 'Project Manager');
      renderAt();
      expect(screen.queryByTestId('imprest-exception-note')).toBeNull();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    });
    it('FR-IMP-025 a failed route read derives nothing on the client: the RPC decides', () => {
      h.route = null;
      as('pm', 'Project Manager');
      renderAt();
      expect(screen.queryByTestId('imprest-exception-note')).toBeNull();
    });
    it('#2109 the custodian rule reads the float embedded in the claim: no separate float request', () => {
      h.claim = { ...floatClaim, status: 'Approved', approved_by_id: 'pm' };
      as('fin', 'Finance');
      const { unmount } = renderAt();
      expect(screen.queryByRole('button', { name: 'Mark paid' })).toBeNull();
      unmount();
      as('cust', 'Finance');
      renderAt();
      expect(screen.getByRole('button', { name: 'Mark paid' })).toBeInTheDocument();
      expect(h.floatReads).toBe(0);
    });
  });

  it('FR-IMP-025 an in-plan claim shows no exception banner', () => {
    h.claim = { ...base, status: 'Submitted', imprest_float_id: 'f1', is_plan_exception: false };
    as('eng', 'Engineer');
    renderAt();
    expect(screen.queryByTestId('imprest-exception-note')).toBeNull();
  });

  it('AC-UXS-011 the named approver confirms the selected claim identity and amount', async () => {
    h.claim = { ...base, status: 'Submitted' };
    h.route = { claimId: 'c1', route: 'project', reason: 'within_budget', approvers: [{ id: 'pma', fullName: 'Ayu Approver' }], requestAmount: 300, lineBudget: 500, lineUsed: 0 };
    as('pma', 'Project Manager');
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Approve EXP-2610060001 for');
    expect(dialog).toHaveTextContent('Site visit');
    expect(dialog).toHaveTextContent(money(300, 'IDR'));
  });

  it('AC-UXS-011 rejection also restates the record and amount without changing the note or decision', async () => {
    h.claim = { ...base, status: 'Submitted' };
    h.route = { claimId: 'c1', route: 'project', reason: 'within_budget', approvers: [{ id: 'pma', fullName: 'Ayu Approver' }], requestAmount: 300, lineBudget: 500, lineUsed: 0 };
    as('pma', 'Project Manager');
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Reject' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Reject EXP-2610060001');
    expect(dialog).toHaveTextContent('Site visit');
    expect(dialog).toHaveTextContent(money(300, 'IDR'));
    expect(dialog).toHaveTextContent('Reason for rejecting');
    expect(h.m.transition.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-UXS-011 cancellation restates the current claim before its existing safeguard', async () => {
    h.claim = { ...base, status: 'Submitted' };
    as('fin', 'Finance');
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /^Cancel claim$/ }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Cancel EXP-2610060001?');
    expect(dialog).toHaveTextContent('Site visit');
    expect(dialog).toHaveTextContent(money(300, 'IDR'));
    expect(dialog).toHaveTextContent('It stays on record as Cancelled');
    expect(h.m.transition.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-EXP-061 Finance paying an advance-linked claim sees the advance applied and the cash to pay', async () => {
    h.claim = { ...base, status: 'Approved', approved_by_id: 'pm', advance_id: 'adv-1' };
    h.outstanding = 250;
    as('f2', 'Finance');
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'Mark paid' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Site visit');
    expect(dialog).toHaveTextContent(money(300, 'IDR'));
    expect(await screen.findByTestId('pay-preview-applied')).toHaveTextContent(money(250, 'IDR'));
    expect(screen.getByTestId('pay-preview-cash')).toHaveTextContent(money(50, 'IDR'));
    // The headline restates the cash actually paid, not the full claim the advance partly covers.
    expect(dialog).toHaveTextContent(`Mark EXP-2610060001 paid: ${money(50, 'IDR')}?`);
  });

  it.each(['loading', 'error'] as const)('keeps cash payment unknown when the linked advance balance is %s', async (state) => {
    h.claim = { ...base, status: 'Approved', approved_by_id: 'pm', advance_id: 'adv-1' };
    h.outstanding = state === 'error' ? 250 : null;
    h.outstandingState = state;
    as('f2', 'Finance');
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'Mark paid' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading')).not.toHaveTextContent(money(300, 'IDR'));
    expect(within(dialog).getByRole('heading')).not.toHaveTextContent(money(50, 'IDR'));
    expect(screen.getByTestId('pay-preview-cash')).toHaveTextContent('—');
  });

  it('AC-UXS-011 cash-return confirmation keeps the advance and outstanding amount in context', async () => {
    h.claim = { ...base, kind: 'advance', claim_number: 'ADV-2610060001', title: 'Travel advance', amount: 700, status: 'Paid' };
    h.outstanding = 250;
    as('f2', 'Finance');
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'Record cash returned' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('ADV-2610060001 · Travel advance');
    expect(dialog).toHaveTextContent(money(700, 'IDR'));
    expect(dialog).toHaveTextContent(`Up to ${money(250, 'IDR')} is outstanding.`);
    expect(dialog).toHaveTextContent('Amount returned');
    expect(within(dialog).getByLabelText(/Amount returned/).parentElement).toHaveTextContent('IDR');
  });

  it('shows the claim\'s own currency beside Amount returned, not the organisation default', async () => {
    h.claim = { ...base, currency: 'USD', kind: 'advance', claim_number: 'ADV-2610060001', title: 'Travel advance', amount: 700, status: 'Paid' };
    h.outstanding = 250;
    as('f2', 'Finance');
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'Record cash returned' }));
    const dialog = screen.getByRole('dialog');
    const amount = within(dialog).getByLabelText(/Amount returned/);
    expect(amount.parentElement).toHaveTextContent('USD');
    expect(amount).toBeEnabled();
  });

  it('AC-UWC-004 retains claim edit prefill and sends the existing line-derived update patch', async () => {
    h.claim = {
      ...base, title: 'Original visit', project_id: 'project-1',
      project: { name: 'Project one' }, budget_category: 'Special expenses',
      purpose: 'Original purpose', advance_id: 'advance-1',
    };
    h.projects = [{ id: 'project-1', name: 'Contractual Project one', short_name: 'North Terminal' }];
    h.agingRows = [{ advanceId: 'advance-1', claimantId: 'eng', claimNumber: 'ADV-1', outstanding: 50, currency: 'IDR' }];
    as('eng', 'Engineer');
    renderAt();

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit details' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Edit details');
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    const textboxes = within(dialog).getAllByRole('textbox');
    const selects = within(dialog).getAllByRole('combobox');
    expect(textboxes[0]).toHaveValue('Original visit');
    // The project picker leads with the short name (the contractual title is a secondary line).
    expect(selects[0].textContent?.startsWith('North Terminal')).toBe(true);
    expect(selects[1]).toHaveValue('Special expenses');
    expect(textboxes[1]).toHaveValue('Original purpose');
    expect(selects[2]).toHaveTextContent('ADV-1');
    expect(dialog).not.toHaveTextContent(/expense posting to accounting isn't active/i);

    await userEvent.clear(textboxes[0]);
    await userEvent.type(textboxes[0], 'Updated visit');
    await userEvent.click(within(dialog).getByRole('button', { name: "Clear project" }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(h.m.update.mutateAsync).toHaveBeenCalledWith({
      id: 'c1', kind: 'claim',
      patch: expect.objectContaining({ title: 'Updated visit', projectId: null, amount: undefined }),
    }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('AC-UWC-004 retains localized advance edit values after a failed save and retries the parsed amount', async () => {
    h.claim = {
      ...base, kind: 'advance', claim_number: 'ADV-1', title: 'Original advance',
      amount: 1234.5, project_id: null, budget_category: 'Travel', purpose: 'Original purpose',
      advance_id: null, status: 'Draft',
    };
    as('eng', 'Engineer');
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    h.m.update.mutateAsync.mockRejectedValueOnce(new Error('temporary write failure'))
      .mockResolvedValueOnce(undefined);
    renderAtWithI18n();

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit details' }));
    const dialog = screen.getByRole('dialog');
    const textboxes = within(dialog).getAllByRole('textbox');
    const amount = textboxes[1];
    expect(amount).toHaveValue(formatMoneyInputValue(1234.5));
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/expense posting to accounting isn't active/i);
    await userEvent.clear(amount);
    await userEvent.type(amount, '2.500,75');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByTestId('entity-modal-save-error')).toHaveTextContent(/your entries are still here/i);
    expect(amount).toHaveValue('2.500,75');
    expect(textboxes[0]).toHaveValue('Original advance');
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(h.m.update.mutateAsync).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.m.update.mutateAsync).toHaveBeenCalledTimes(2));
    expect(h.m.update.mutateAsync).toHaveBeenLastCalledWith({
      id: 'c1', kind: 'advance',
      patch: expect.objectContaining({ title: 'Original advance', amount: 2500.75 }),
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('AC-EXP-061 the claimant of an Approved claim cannot pay it', () => {
    h.claim = { ...base, status: 'Approved', approved_by_id: 'pm' };
    as('eng', 'Engineer');
    renderAt();
    expect(screen.queryByRole('button', { name: 'Mark paid' })).toBeNull();
  });
});

// Floor tests for the claim record (docs/private/ux-1110/all-screens/floor-tests/expense-claim-record.md).
// Each one drives the real control and asserts the outcome the person gets, never a look.
describe('floor: claim record controls', () => {
  const approverRoute = { claimId: 'c1', route: 'project', reason: 'within_budget', approvers: [{ id: 'pma', fullName: 'Ayu Approver' }], requestAmount: 300, lineBudget: 500, lineUsed: 0 };

  const renderWithDestinations = () =>
    render(
      <MemoryRouter initialEntries={['/expenses/c1']}>
        <ToastProvider>
          <Routes>
            <Route path="/expenses/:claimId" element={<ClaimRoute />} />
            <Route path="/projects/:projectId" element={<ProjectRoute />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );

  it('floor: the header project link opens that project record', async () => {
    h.claim = { ...base, project_id: 'project-1', project: { name: 'Contractual Project one', short_name: 'North Terminal' } };
    as('eng', 'Engineer');
    renderWithDestinations();

    await userEvent.click(screen.getByRole('link', { name: 'North Terminal' }));
    expect(screen.getByText('opened project project-1')).toBeInTheDocument();
  });

  it('floor: the linked advance link opens the advance record', async () => {
    h.claim = { ...base, advance_id: 'adv-1' };
    as('eng', 'Engineer');
    renderWithDestinations();

    await userEvent.click(screen.getByRole('link', { name: 'Settles a cash advance' }));
    expect(screen.getByText('opened claim adv-1')).toBeInTheDocument();
  });

  it('floor: Submit for approval moves a Draft to Submitted', async () => {
    h.claim = { ...base, status: 'Draft' };
    as('eng', 'Engineer');
    renderAt();

    await userEvent.click(screen.getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() => expect(h.m.transition.mutateAsync).toHaveBeenCalledWith({ id: 'c1', to: 'Submitted' }));
    expect(h.m.transition.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it('holds Submit on a claim with no lines and says why, then allows it once a line exists', async () => {
    h.claim = { ...base, status: 'Draft' };
    h.lines = [];
    as('eng', 'Engineer');
    const empty = renderAt();

    const held = screen.getByRole('button', { name: 'Submit for approval' });
    expect(held).toBeDisabled();
    expect(held).toHaveAccessibleDescription('Add a line first');
    await userEvent.click(held);
    expect(h.m.transition.mutateAsync).not.toHaveBeenCalled();
    empty.unmount();

    h.lines = [{ id: 'l1', claim_id: 'c1', expense_date: '2026-11-10', expense_type: 'Meals', description: 'Lunch', amount: 100 }];
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() => expect(h.m.transition.mutateAsync).toHaveBeenCalledWith({ id: 'c1', to: 'Submitted' }));
  });

  it('floor: Edit and resubmit reopens a returned claim so it can be submitted again', async () => {
    const returned = { ...base, status: 'Rejected', rejection_notes: 'Add receipt', rejected_at: '2026-11-01T10:00:00Z', rejecter: { full_name: 'Reviewer' } };
    h.claim = returned;
    as('eng', 'Engineer');
    const rejected = renderAt();

    await userEvent.click(screen.getByRole('button', { name: 'Edit and resubmit' }));
    await waitFor(() => expect(h.m.transition.mutateAsync).toHaveBeenCalledWith({ id: 'c1', to: 'Draft' }));
    rejected.unmount();

    // The state the server hands back after that reopen: Draft, still carrying the decision for correction.
    h.m.transition.mutateAsync.mockClear();
    h.claim = { ...returned, status: 'Draft' };
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() => expect(h.m.transition.mutateAsync).toHaveBeenCalledWith({ id: 'c1', to: 'Submitted' }));
  });

  it('floor: Reject sends the reason the approver typed', async () => {
    h.claim = { ...base, status: 'Submitted' };
    h.route = approverRoute;
    as('pma', 'Project Manager');
    renderAt();

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Reject' }));
    const dialog = screen.getByRole('alertdialog');
    const reason = within(dialog).getByLabelText(/Reason for rejecting/);
    expect(within(dialog).getByRole('button', { name: 'Reject' })).toBeDisabled();
    await userEvent.type(reason, 'Missing the fuel receipt');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    await waitFor(() => expect(h.m.transition.mutateAsync).toHaveBeenCalledWith({ id: 'c1', to: 'Rejected', notes: 'Missing the fuel receipt' }));
  });

  it('floor: Approve sends the note the approver added', async () => {
    h.claim = { ...base, status: 'Submitted' };
    h.route = approverRoute;
    as('pma', 'Project Manager');
    renderAt();

    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Note to the claimant/), 'Checked against the receipts');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(h.m.transition.mutateAsync).toHaveBeenCalledWith({ id: 'c1', to: 'Approved', notes: 'Checked against the receipts' }));
  });

  it('floor: Mark paid sends the payment reference the payer typed', async () => {
    h.claim = { ...base, status: 'Approved', approved_by_id: 'pm' };
    as('f2', 'Finance');
    renderAt();

    await userEvent.click(screen.getByRole('button', { name: 'Mark paid' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Payment reference/), 'TRF-260113-77');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark paid' }));

    await waitFor(() => expect(h.m.transition.mutateAsync).toHaveBeenCalledWith({ id: 'c1', to: 'Paid', paymentReference: 'TRF-260113-77' }));
  });

  it('floor: Record cash returned sends the amount and reference entered', async () => {
    h.claim = { ...base, kind: 'advance', claim_number: 'ADV-2610060001', title: 'Travel advance', amount: 700, status: 'Paid' };
    h.outstanding = 250;
    h.m.recordReturn.mutateAsync.mockReset();
    h.m.recordReturn.mutateAsync.mockResolvedValue(undefined);
    as('f2', 'Finance');
    renderAt();

    await userEvent.click(screen.getByRole('button', { name: 'Record cash returned' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Amount returned/), '100');
    await userEvent.type(within(dialog).getByLabelText(/Reference/), 'RC-88');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record return' }));

    await waitFor(() => expect(h.m.recordReturn.mutateAsync).toHaveBeenCalledWith({ id: 'c1', amount: 100, reference: 'RC-88' }));
  });

  it('floor: confirming Cancel cancels the claim', async () => {
    h.claim = { ...base, status: 'Submitted' };
    as('fin', 'Finance');
    renderAt();

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /^Cancel claim$/ }));
    const dialog = screen.getByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel it' }));

    await waitFor(() => expect(h.m.transition.mutateAsync).toHaveBeenCalledWith({ id: 'c1', to: 'Cancelled' }));
  });

  it('floor: keeping the claim when Cancel is dismissed writes nothing', async () => {
    h.claim = { ...base, status: 'Submitted' };
    as('fin', 'Finance');
    renderAt();

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /^Cancel claim$/ }));
    const dialog = screen.getByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(h.m.transition.mutateAsync).not.toHaveBeenCalled();
  });

  it('floor: each state offers and sends only its own legal transition', async () => {
    h.claim = { ...base, status: 'Draft' };
    as('eng', 'Engineer');
    const draft = renderAt();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() => expect(h.m.transition.mutateAsync).toHaveBeenCalledWith({ id: 'c1', to: 'Submitted' }));
    expect(h.m.transition.mutateAsync).toHaveBeenCalledTimes(1);
    draft.unmount();

    h.m.transition.mutateAsync.mockClear();
    h.claim = { ...base, status: 'Submitted' };
    h.route = approverRoute;
    as('pma', 'Project Manager');
    renderAt();
    expect(screen.queryByRole('button', { name: 'Submit for approval' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(h.m.transition.mutateAsync).toHaveBeenCalledWith({ id: 'c1', to: 'Approved', notes: null }));
    expect(h.m.transition.mutateAsync).toHaveBeenCalledTimes(1);
  });
});

const ClaimRoute: React.FC = () => {
  const { claimId } = useParams<{ claimId: string }>();
  return claimId === 'c1' ? <ExpenseClaimDetail /> : <p>{`opened claim ${claimId}`}</p>;
};

const ProjectRoute: React.FC = () => {
  const { projectId } = useParams<{ projectId: string }>();
  return <p>{`opened project ${projectId}`}</p>;
};

describe('AC-UXS-011 Bahasa confirmations restate identity and amount', () => {
  // Renders under the shipped en+id catalogue instance (the default suite instance has empty
  // resources by design), so these assertions bind to public/locales/id/common.json itself.
  const renderAtId = () =>
    render(
      <FinanceI18nTestProvider>
        <MemoryRouter initialEntries={['/expenses/c1']}>
          <ToastProvider>
            <Routes><Route path="/expenses/:claimId" element={<ExpenseClaimDetail />} /></Routes>
          </ToastProvider>
        </MemoryRouter>
      </FinanceI18nTestProvider>,
    );

  it('localizes the payment title when the advance balance is unknown', async () => {
    await financeTestI18n.changeLanguage('id');
    h.claim = { ...base, status: 'Approved', approved_by_id: 'pm', advance_id: 'adv-1' };
    h.outstanding = null;
    as('f2', 'Finance');
    renderAtId();
    await userEvent.click(screen.getByRole('button', { name: 'Tandai dibayar' }));
    expect(within(screen.getByRole('dialog')).getByRole('heading')).toHaveTextContent('Tandai dibayar · EXP-2610060001');
  });

  it('binds approve, pay, cash-return and cancel to the id catalogue', async () => {
    await financeTestI18n.changeLanguage('id');
    const submitted = { ...base, status: 'Submitted' };
    const route = { claimId: 'c1', route: 'project', reason: 'within_budget', approvers: [{ id: 'pma', fullName: 'Ayu Approver' }], requestAmount: 300, lineBudget: 500, lineUsed: 0 };

    h.claim = submitted; h.route = route; h.outstanding = null;
    as('pma', 'Project Manager');
    let view = renderAtId();
    await userEvent.click(screen.getByRole('button', { name: 'Setujui' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Setujui EXP-2610060001 sebesar');
    expect(screen.getByRole('dialog')).toHaveTextContent('Site visit');
    expect(screen.getByRole('dialog')).toHaveTextContent(money(300, 'IDR'));
    view.unmount();

    h.claim = submitted; h.route = route;
    view = renderAtId();
    await userEvent.click(screen.getByRole('button', { name: 'Tindakan lainnya' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Tolak' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Tolak EXP-2610060001');
    view.unmount();

    h.claim = { ...base, status: 'Approved', approved_by_id: 'pm' }; h.route = null;
    as('f2', 'Finance');
    view = renderAtId();
    await userEvent.click(screen.getByRole('button', { name: 'Tandai dibayar' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Tandai EXP-2610060001 dibayar:');
    expect(screen.getByRole('dialog')).toHaveTextContent(money(300, 'IDR'));
    view.unmount();

    h.claim = { ...base, kind: 'advance', claim_number: 'ADV-2610060001', title: 'Travel advance', amount: 700, status: 'Paid' };
    h.outstanding = 250;
    view = renderAtId();
    await userEvent.click(screen.getByRole('button', { name: 'Catat pengembalian kas' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('ADV-2610060001 · Travel advance');
    expect(screen.getByRole('dialog')).toHaveTextContent(`Maksimal ${money(250, 'IDR')} belum diselesaikan.`);
    view.unmount();

    h.claim = submitted; h.route = null; h.outstanding = null;
    as('fin', 'Finance');
    view = renderAtId();
    await userEvent.click(screen.getByRole('button', { name: 'Tindakan lainnya' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Batalkan klaim' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Batalkan EXP-2610060001?');
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Tetap tercatat sebagai Dibatalkan');
    view.unmount();

    await financeTestI18n.changeLanguage('en');
  });
});

describe('#3566 Back from a claim followed out of the approvals queue', () => {
  const queue = (claim: unknown) => {
    h.claim = claim;
    as('eng', 'Engineer');
    return render(
      <MemoryRouter initialEntries={['/approvals?scope=all', { pathname: '/expenses/c1', state: { pmoRowReturn: true } }]} initialIndex={1}>
        <ToastProvider>
          <Routes>
            <Route path="/approvals" element={<p>queue at all pending</p>} />
            <Route path="/expenses/:claimId" element={<ExpenseClaimDetail />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
  };

  it('a missing or forbidden claim offers a way back to the same queue entry', async () => {
    queue(null);
    await userEvent.setup().click(screen.getByRole('button', { name: /expenses/i }));
    expect(screen.getByText('queue at all pending')).toBeInTheDocument();
  });

  it('a claim opened directly (no queue state) still goes to the expense list', async () => {
    h.claim = null;
    as('eng', 'Engineer');
    render(
      <MemoryRouter initialEntries={['/approvals', '/expenses/c1']} initialIndex={1}>
        <ToastProvider>
          <Routes>
            <Route path="/approvals" element={<p>queue at all pending</p>} />
            <Route path="/expenses" element={<p>expense list</p>} />
            <Route path="/expenses/:claimId" element={<ExpenseClaimDetail />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: /expenses/i }));
    expect(screen.getByText('expense list')).toBeInTheDocument();
  });
});

it('places the approver decision in the primary slot and Reject in the record menu', async () => {
  h.claim = { ...base, status: 'Submitted' };
  h.route = { claimId: 'c1', route: 'project', reason: 'within_budget', approvers: [{ id: 'pma', fullName: 'Ayu Approver' }], requestAmount: 300, lineBudget: 500, lineUsed: 0 };
  as('pma', 'Project Manager');
  renderAt();
  const header = within(screen.getByTestId('record-header'));
  expect(header.getByRole('button', { name: 'Approve' })).toBeVisible();
  expect(header.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
  await userEvent.click(header.getByRole('button', { name: 'More actions' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Reject' }));
  expect(screen.getByRole('alertdialog')).toHaveTextContent('Reason for rejecting');
});

it('places the return reason before the rejected claim identity', () => {
  h.claim = { ...base, status: 'Rejected', rejection_notes: 'Add receipt', rejected_at: '2026-11-01T10:00:00Z' };
  as('eng', 'Engineer');
  renderAt();
  const header = screen.getByTestId('record-header');
  const reason = within(header).getByText('Add receipt');
  const title = within(header).getByRole('heading', { name: 'Site visit' });
  expect(reason.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('offers a retry when the expense approval route cannot load', async () => {
  h.claim = { ...base, status: 'Submitted' };
  h.routeError = true;
  as('eng', 'Engineer');
  renderAt();
  expect(screen.getByText('Could not load who holds this record.')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(h.retryRoute).toHaveBeenCalledOnce();
});

it('docks approval and keeps rejection reachable in the phone menu', async () => {
  const previous = window.matchMedia;
  window.matchMedia = ((media: string) => ({ media, matches: false, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn() })) as typeof window.matchMedia;
  try {
    h.claim = { ...base, status: 'Submitted' };
    h.route = { claimId: 'c1', route: 'project', reason: 'within_budget', approvers: [{ id: 'pma', fullName: 'Ayu Approver' }], requestAmount: 300, lineBudget: 500, lineUsed: 0 };
    as('pma', 'Project Manager');
    renderAt();
    expect(within(screen.getByTestId('record-mobile-primary')).getByRole('button', { name: 'Approve' })).toBeVisible();
    await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Reject' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Reason for rejecting');
  } finally { window.matchMedia = previous; }
});

describe('ExpenseClaimDetail record header (held line, key facts, hidden figures)', () => {
  const line = () => within(screen.getByTestId('record-header')).getByTestId('expense-status-line');
  it('shows the claimant as the holder of a draft and the key facts', () => {
    h.claim = { ...base, status: 'Draft' };
    as('eng', 'Engineer');
    renderAt();
    expect(line()).toHaveTextContent('Held by Budi Field. Next: send it for approval. 0 lines so far.');
    const header = screen.getByTestId('record-header');
    expect(within(header).getByTestId('expense-amount')).toHaveTextContent(money(300, 'IDR'));
    expect(within(header).getByText('EXP-2610060001')).toBeVisible();
  });
  it('shows the approvers as holders of a submitted claim and who can act when the viewer cannot', () => {
    h.claim = { ...base, status: 'Submitted', submitted_at: '2026-11-01T10:00:00Z' };
    h.route = { route: 'named', approvers: [{ fullName: 'Sari Lead', userId: 'u2', role: 'Project Manager' }], isException: false };
    as('eng', 'Engineer');
    renderAt();
    expect(line()).toHaveTextContent('Held by Sari Lead. Next: decide it.');
    expect(line()).toHaveTextContent('Only Sari Lead can do this.');
  });
  it('says nobody holds a cancelled claim', () => {
    h.claim = { ...base, status: 'Cancelled' };
    as('eng', 'Engineer');
    renderAt();
    expect(line()).toHaveTextContent('Held by no one. No next step.');
  });
  it('has no hidden figure: the amount shows for every role and no hidden-figure line appears', () => {
    h.claim = { ...base, status: 'Submitted', submitted_at: '2026-11-01T10:00:00Z' };
    as('fin', 'Finance');
    renderAt();
    expect(screen.getByTestId('expense-amount')).toBeVisible();
    expect(screen.queryByTestId('record-header-hidden-line')).toBeNull();
  });
});

describe('ExpenseClaimDetail record header, second pass', () => {
  it('holds an approved claim with Finance or Admin and names the next step, and says who can act to a viewer who cannot pay', () => {
    h.claim = { ...base, status: 'Approved', approved_at: '2026-11-02T10:00:00Z' };
    as('eng', 'Engineer');
    renderAt();
    const line = within(screen.getByTestId('record-header')).getByTestId('expense-status-line');
    expect(line).toHaveTextContent('Held by Finance or Admin. Next: mark it paid.');
    expect(line).toHaveTextContent('Only Finance or Admin can do this.');
  });
  it('holds an approved site cash claim with the float custodian', () => {
    h.claim = { ...base, status: 'Approved', imprest_float_id: 'f1' };
    as('eng', 'Engineer');
    renderAt();
    expect(within(screen.getByTestId('record-header')).getByTestId('expense-status-line')).toHaveTextContent('Held by the custodian of the site float. Next: mark it paid.');
  });
  it('shows the project and claimant as facts beside the amount and joins the meta line with a dot', () => {
    h.claim = { ...base, status: 'Draft' };
    as('eng', 'Engineer');
    renderAt();
    const header = within(screen.getByTestId('record-header'));
    expect(header.getByText('Project').parentElement).toHaveTextContent('Overhead');
    expect(header.getByText('Claimant').parentElement).toHaveTextContent('Budi Field');
    expect(header.getAllByText('·').length).toBeGreaterThan(0);
  });
});

describe('the record before it can be shown (#2989)', () => {
  beforeEach(() => { h.claim = null; });
  afterEach(() => { h.read = { isPending: false, isError: false, refetch: vi.fn() }; });

  it.each([
    ['loading', { isPending: true, isError: false }],
    ['error', { isPending: false, isError: true }],
  ])('the %s state has a Back bar for the phone only', (_n, state) => {
    h.read = { ...state, refetch: vi.fn() };
    renderAt();
    const bar = screen.getByRole('button', { name: /^back to /i }).parentElement!;
    expect(bar.className).toContain('hidden');
    expect(bar.className).toContain('max-[1100px]:flex');
  });

  it('a failed read says so and offers Retry', async () => {
    h.read = { isPending: false, isError: true, refetch: vi.fn() };
    renderAt();
    expect(screen.getByText('This record could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(h.read.refetch).toHaveBeenCalledTimes(1);
  });

  it('a record that is absent or not visible says Not found', () => {
    renderAt();
    expect(screen.getByRole('heading', { name: 'Not found' })).toBeInTheDocument();
  });
});
