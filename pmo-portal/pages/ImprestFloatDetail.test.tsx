import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import i18next from 'i18next';
import { fireEvent, render, screen, within, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import enWaitingList from '../public/locales/en/waitingList.json';
import idWaitingList from '../public/locales/id/waitingList.json';
import enImprest from '../public/locales/en/imprest.json';
import idImprest from '../public/locales/id/imprest.json';
import idCommon from '../public/locales/id/common.json';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

i18next.addResourceBundle('en', 'waitingList', enWaitingList, true, true);
i18next.addResourceBundle('id', 'waitingList', idWaitingList, true, true);
i18next.addResourceBundle('en', 'imprest', enImprest, true, true);
i18next.addResourceBundle('id', 'imprest', idImprest, true, true);
// The role half of "name (role)" comes from the existing role-label seam (common:admin.roles).
i18next.addResourceBundle('id', 'common', { admin: { roles: idCommon.admin.roles } }, true, true);

const ok = (data: unknown) => ({ data, isPending: false, isError: false, refetch: vi.fn() });
const mut = () => ({ mutateAsync: vi.fn().mockResolvedValue('x'), isPending: false });
const h = vi.hoisted(() => ({
  userId: 'u-fin', realRole: 'Finance' as string,
  floats: null as unknown, position: null as unknown, plans: null as unknown, planLines: null as unknown,
  reps: null as unknown, counts: null as unknown, claims: null as unknown, postings: null as unknown,
  changes: null as unknown, route: null as unknown,
  warmed: [] as string[],
  m: {} as Record<string, { mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }>,
}));
vi.mock('./imprest/RequesterRoutesScope', () => ({ RequesterRoutesScope: ({ children }: { children: ReactNode }) => <>{children}</> })); // proven by its own test
vi.mock('./imprest/OpenRequestsSection', () => ({ OpenRequestsSection: () => <div data-testid="open-requests" /> })); // proven by its own test
vi.mock('./imprest/FloatAmountSection', () => ({ FloatAmountSection: () => null })); // proven by its own test
vi.mock('./imprest/CashAccountSection', () => ({ CashAccountSection: ({ account }: { account: string | null }) => <div data-testid="cash-account">{account ?? 'unset'}</div> }));
vi.mock('@/src/hooks/useImprest', () => ({
  useImprestFloat: () => h.floats,
  useImprestPosition: () => h.position,
  useImprestPlans: (id?: string) => { h.warmed.push(`plans:${id}`); return h.plans; },
  useImprestFloatChanges: (id?: string) => { h.warmed.push(`changes:${id}`); return h.changes ?? { data: { rows: [] } }; },
  useImprestRequesterRoute: () => h.route,
  useImprestPlanLines: () => h.planLines,
  useImprestReplenishments: () => h.reps,
  useImprestCounts: () => h.counts,
  useImprestFloatClaims: () => h.claims,
  useImprestPostingStates: () => h.postings,
  useCreatePlan: () => h.m.createPlan,
  useSavePlanLine: () => h.m.savePlanLine,
  useDeletePlanLine: () => h.m.deletePlanLine,
  useTransitionPlan: () => h.m.transitionPlan,
  useRequestReplenishment: () => h.m.requestReplenishment,
  useTransitionReplenishment: () => h.m.transitionReplenishment,
  useRecordCount: () => h.m.recordCount,
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole as Role, effectiveRole: h.realRole as Role }) }));

import ImprestFloatDetail from './ImprestFloatDetail';

const FLOAT = { id: 'f1', project_id: 'p1', custodian_id: 'u-cust', currency: 'IDR', float_amount: 5000000, project: { name: 'Site Alpha' }, custodian: { full_name: 'Cass Custodian' } };
const POSITION = {
  float_id: 'f1', float_amount: 5000000, cash_book: 1000000, advances_out: 500000, receipts_waiting: 3500000, replenishment_in_flight: 0,
  gap: 0, funded_total: 5000000, last_count_at: '2026-10-30T00:00:00Z', last_count_variance: -5000, month: '2026-11-01',
  plan_lines: [
    { budget_category: 'Vehicle', planned: 800000, drawn: 300000, remaining: 500000, exceptions: [] },
    { budget_category: 'Materials', planned: 0, drawn: 700000, remaining: 0, exceptions: [{ id: 'c9', number: 'EXP-9', kind: 'claim', amount: '700000.00', status: 'Approved' }] },
  ],
};
const REP = { id: 'r1', number: 'REP-1', kind: 'replenishment', amount: 3500000, status: 'Requested', requested_by: 'u-cust', approved_by: null, requested_at: '2026-11-02T00:00:00Z', float_id: 'f1' };
const setViewer = (userId: string, role: string) => { h.userId = userId; h.realRole = role; };
const RouteName = ({ kind }: { kind: 'expense' | 'imprest' }) => {
  const { claimId, floatId } = useParams();
  return <p>{kind === 'expense' ? `Expense record ${claimId}` : `Float record ${floatId}`}</p>;
};
const renderPage = () => render(
  <MemoryRouter initialEntries={['/imprest/f1']}><ToastProvider><Routes>
    <Route path="/imprest/:floatId" element={<ImprestFloatDetail />} />
    <Route path="/imprest" element={<p>Site cash list</p>} />
    <Route path="/expenses/:claimId" element={<RouteName kind="expense" />} />
  </Routes></ToastProvider></MemoryRouter>,
);

describe('/imprest/:floatId (AC-IMP-082)', () => {
  beforeEach(() => {
    setViewer('u-fin', 'Finance');
    h.floats = ok(FLOAT);
    h.position = ok(POSITION);
    h.plans = ok({ rows: [], truncated: false });
    h.planLines = ok([]);
    h.reps = ok({ rows: [REP], truncated: false });
    h.counts = ok({ rows: [], truncated: false });
    h.claims = ok({ rows: [], truncated: false });
    h.postings = ok({ rows: [], truncated: false });
    h.route = ok({ route_kind: 'finance_admin', approvers: [], action: 'approve' });
    h.m = { createPlan: mut(), savePlanLine: mut(), deletePlanLine: mut(), transitionPlan: mut(), requestReplenishment: mut(), transitionReplenishment: mut(), recordCount: mut() };
  });

  it('places the top-up primary and other float decisions in the header', async () => {
    setViewer('u-cust', 'Finance');
    h.reps = ok({ rows: [{ ...REP, amount: 1000000 }], truncated: false });
    h.position = ok({ ...POSITION, gap: 100000 });
    renderPage();
    const header = within(screen.getByTestId('record-header'));
    expect(header.getByRole('button', { name: 'Request top-up' })).toBeVisible();
    expect(header.getByText('Cash in hand')).toBeVisible();
    await userEvent.click(header.getByRole('button', { name: 'More actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Request funding' })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: 'Record count' })).toBeVisible();
  });

  it('docks the permitted top-up on a phone and keeps count in the menu', async () => {
    const previous = window.matchMedia;
    window.matchMedia = ((media: string) => ({ media, matches: false, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn() })) as typeof window.matchMedia;
    try {
      setViewer('u-cust', 'Finance');
      h.reps = ok({ rows: [{ ...REP, amount: 1000000 }], truncated: false });
      renderPage();
      expect(within(screen.getByTestId('record-mobile-primary')).getByRole('button', { name: 'Request top-up' })).toBeVisible();
      await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: 'More actions' }));
      expect(await screen.findByRole('menuitem', { name: 'Record count' })).toBeVisible();
    } finally { window.matchMedia = previous; }
  });

  it('pauses header decisions and figures when a stale position read fails', () => {
    setViewer('u-cust', 'Finance');
    h.position = { data: POSITION, isPending: false, isError: true, refetch: vi.fn() };
    h.reps = ok({ rows: [], truncated: false });
    renderPage();
    const header = within(screen.getByTestId('record-header'));
    expect(header.queryByRole('button', { name: 'Request top-up' })).not.toBeInTheDocument();
    // The fact keeps its place and says it could not load; no figure is drawn.
    expect(header.getByText('Cash in hand')).toBeVisible();
    expect(header.getAllByText('Could not load')).toHaveLength(4);
    expect(screen.queryByTestId('figure-cash')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Request top-up' })).not.toBeInTheDocument();
    expect(screen.getByText("Position could not be loaded.")).toBeVisible();
  });

  it('shows the cash position before loading the purchase suggestions', () => {
    const page = (ready: boolean) => <MemoryRouter initialEntries={['/imprest/f1']}><ToastProvider><Routes>
      <Route path="/imprest/:floatId" element={<AfterFirstDataContext.Provider value={ready}><ImprestFloatDetail /></AfterFirstDataContext.Provider>} />
    </Routes></ToastProvider></MemoryRouter>;
    const view = render(page(false));
    expect(screen.getByTestId('figure-cash')).toBeInTheDocument();
    expect(screen.queryByTestId('open-requests')).not.toBeInTheDocument();
    view.rerender(page(true));
    expect(screen.getByTestId('open-requests')).toBeInTheDocument();
  });

  it('#2109 the plan and change reads start from the route id while the float is still loading', () => {
    h.warmed.length = 0;
    h.floats = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    renderPage();
    expect(h.warmed).toEqual(expect.arrayContaining([expect.stringMatching(/^plans:/), expect.stringMatching(/^changes:/)]));
  });

  it('shows an unknown last count variance as a dash', () => {
    h.position = ok({ ...POSITION, last_count_variance: null });
    renderPage();
    expect(screen.getByText(/Last count.*difference/)).toHaveTextContent('difference —');
  });

  it('lets a person read the full cash count note', async () => {
    const note = 'Cash purchase was missing from the receipt log.';
    h.counts = ok({ rows: [{ id: 'count-1', counted_at: '2026-11-02T00:00:00Z', counted_amount: 990000, book_amount: 1000000, variance: -10000, note }], truncated: false });
    renderPage();
    expect(screen.getByText(note)).toBeVisible();
  });

  it('AC-RSN-005 shows each returned top-up decision on its own row', () => {
    h.reps = ok({ rows: [{ ...REP, status: 'Rejected', decided_notes: 'More detail needed', rejected_at: '2026-11-03T10:00:00Z', rejecter: { full_name: 'Reviewer' } }, { ...REP, id: 'r2', number: 'REP-2', status: 'Rejected', decided_notes: null, rejecter: null }], truncated: false });
    renderPage();
    const row = screen.getByRole('row', { name: /REP-1/ });
    expect(within(row).getByText(/More detail needed/)).toBeInTheDocument();
    expect(within(row).getByText(/Reviewer/)).toHaveTextContent('2026');
    const legacy = within(screen.getByRole('row', { name: /REP-2/ }));
    expect(legacy.getByText(/Reason unavailable/)).toBeInTheDocument();
    expect(legacy.queryByText('Person unavailable')).not.toBeInTheDocument();
  });

  it('AC-IMP-082 the detail shows the plan table with exception items marked', () => {
    renderPage();
    const vehicle = screen.getByRole('row', { name: /Vehicle/ });
    expect(within(vehicle).getByText(/800,000/)).toBeInTheDocument();
    expect(within(vehicle).getByText(/300,000/)).toBeInTheDocument();
    expect(within(vehicle).getByText(/500,000/)).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Materials/ })).getByText('Out of plan')).toBeInTheDocument();
    expect(within(vehicle).queryByText('Out of plan')).toBeNull();
  });

  it('an empty month plan says so in one line and offers New plan for this month, with no table', async () => {
    h.position = ok({ ...POSITION, plan_lines: [] });
    const user = userEvent.setup();
    renderPage();
    const line = screen.getByText('No approved plan this month. Spend is out of plan until one is approved.');
    expect(screen.queryByRole('table', { name: /plan/i })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Budget category' })).toBeNull();
    expect(line).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'New plan' }));
    expect(h.m.createPlan.mutateAsync).toHaveBeenCalledWith({ floatId: 'f1', month: '2026-11-01' });
  });

  it('the month plan and the plan list are one Plans panel with one New plan, whatever the month holds', () => {
    h.position = ok({ ...POSITION, plan_lines: [] });
    h.plans = ok({ rows: [{ id: 'pl1', month: '2026-11-01', status: 'Submitted', number: null, author_id: 'u-cust', float_id: 'f1' }], truncated: false });
    renderPage();
    expect(screen.getByText('No approved plan this month. Spend is out of plan until one is approved.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'New plan' })).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Plans', level: 2 })).toBeInTheDocument();
  });

  it('no replenishments reads as one line with no column headers', () => {
    h.reps = ok({ rows: [], truncated: false });
    renderPage();
    expect(screen.getByText('No top-ups yet')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Number' })).toBeNull();
  });

  it('C5 does not say there are no cash counts while their read is pending', () => {
    h.counts = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    renderPage();
    expect(screen.queryByText('No cash count recorded yet.')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading cash counts…' })).toBeInTheDocument();
  });

  it('C13 names this float by its project, with no reference code, and shows its archived status', () => {
    h.floats = ok({ ...FLOAT, archived_at: '2026-11-01T00:00:00Z' });
    renderPage();
    // The project names the float; a piece of its database id tells the custodian nothing (#2401).
    expect(screen.getByRole('heading', { name: 'Site Alpha' })).toBeInTheDocument();
    expect(within(screen.getByTestId('record-header')).queryByText(/f1/)).toBeNull();
    expect(screen.getByText('Archived')).toBeInTheDocument();
    expect(screen.queryByText('Active')).not.toBeInTheDocument();
  });

  it('the float read error Retry reruns the float query', async () => {
    const retry = vi.fn();
    h.floats = { data: undefined, isPending: false, isError: true, refetch: retry };
    const user = userEvent.setup();
    renderPage();
    const alert = screen.getByText('This site cash could not be loaded.').closest('[role="alert"]') as HTMLElement;
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('AC-IMP-082 the custodian sees Request top-up and not Approve', () => {
    setViewer('u-cust', 'Finance');
    renderPage();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Request top-up' })).toBeNull(); // the Requested one already covers the waiting receipts
    h.reps = ok({ rows: [], truncated: false });
    cleanup();
    renderPage();
    expect(screen.getByRole('button', { name: 'Request top-up' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('AC-IMP-082 a non-custodian Finance user sees Approve on a Requested replenishment', () => {
    renderPage();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Request top-up' })).toBeNull();
  });

  it('AC-IMP-082 a failed position read shows its cause and retries that read, not zeros', async () => {
    const retry = vi.fn();
    h.position = { data: undefined, isPending: false, isError: true, refetch: retry };
    renderPage();
    const errorTitle = screen.getByText("Position could not be loaded.");
    const error = errorTitle.closest('[role="alert"]') as HTMLElement | null;
    expect(error).not.toBeNull();
    expect(within(error!).getByText('No figure is shown and actions are paused until the position loads.')).toBeInTheDocument();
    expect(screen.queryByText(/Books do not balance/)).toBeNull();
    expect(screen.queryByRole('row', { name: /Vehicle/ })).toBeNull();
    await userEvent.click(within(error!).getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('C1: failed receipts and counts reads each have their own retry', async () => {
    const receiptsRetry = vi.fn();
    const countsRetry = vi.fn();
    h.claims = { data: undefined, isPending: false, isError: true, refetch: receiptsRetry };
    h.counts = { data: undefined, isPending: false, isError: true, refetch: countsRetry };
    renderPage();

    const receiptsError = await screen.findByText('These records could not be loaded.');
    const countsError = await screen.findByText('Counts could not be loaded.');
    await userEvent.click(within(receiptsError.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Retry' }));
    await userEvent.click(within(countsError.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Retry' }));
    expect(receiptsRetry).toHaveBeenCalledTimes(1);
    expect(countsRetry).toHaveBeenCalledTimes(1);
  });

  it('AC-IMP-082 receipts already in an open replenishment request cannot be requested again', () => {
    setViewer('u-cust', 'Finance');
    h.reps = ok({ rows: [{ ...REP, status: 'Approved', approved_by: 'u-fin' }], truncated: false });
    renderPage();
    expect(screen.queryByRole('button', { name: 'Request top-up' })).toBeNull();
    cleanup();
    h.reps = ok({ rows: [{ ...REP, amount: 1000000 }], truncated: false }); // only part of the waiting receipts is covered
    renderPage();
    expect(screen.getByRole('button', { name: 'Request top-up' })).toBeInTheDocument();
  });

  it('AC-IMP-082 funded cash the holdings do not explain is flagged as books not balancing, by the shortfall', () => {
    h.position = ok({ ...POSITION, cash_book: 900000, gap: 100000 });
    renderPage();
    expect(screen.getByText('Books do not balance')).toBeInTheDocument();
    expect(within(screen.getByTestId('figure-gap')).getByText(/100,000/)).toBeInTheDocument();
  });

  it('AC-IMP-003 a float not yet funded reads Not yet funded, not a red gap, and the custodian can request funding', () => {
    setViewer('u-cust', 'Finance');
    h.position = ok({ ...POSITION, cash_book: 0, advances_out: 0, receipts_waiting: 0, gap: 5000000, funded_total: 0, last_count_at: null, last_count_variance: null });
    h.reps = ok({ rows: [], truncated: false });
    renderPage();
    expect(screen.getByText('Not funded yet')).toBeInTheDocument();
    expect(screen.queryByText('Books do not balance')).toBeNull();
    expect(screen.getByRole('button', { name: 'Request funding' })).toBeInTheDocument();
  });

  it('AC-IMP-003 confirms a funding request before sending it', async () => {
    setViewer('u-cust', 'Finance');
    h.position = ok({ ...POSITION, cash_book: 0, advances_out: 0, receipts_waiting: 0, gap: 5000000, funded_total: 0, last_count_at: null, last_count_variance: null });
    h.reps = ok({ rows: [], truncated: false });
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Request funding' }));
    const dialog = await screen.findByRole('dialog');
    expect(h.m.requestReplenishment.mutateAsync).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Request funding' }));
    await waitFor(() => expect(h.m.requestReplenishment.mutateAsync).toHaveBeenCalledWith({ floatId: 'f1', kind: 'funding' }));
  });

  it('C9 the phone Back bar opens the Site cash list', async () => {
    renderPage();
    fireEvent.click(screen.getByTestId('mobile-back-bar').querySelector('button')!);
    expect(screen.getByText('Site cash list')).toBeInTheDocument();
  });

  it('C9 a plan exception opens its expense record', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('link', { name: 'EXP-9' }));
    expect(screen.getByText('Expense record c9')).toBeInTheDocument();
  });

  it('C9 a receipt number opens its expense record', async () => {
    h.claims = ok({ rows: [{ id: 'c1', claim_number: 'EXP-1', kind: 'claim', title: 'Fuel', amount: 100000, status: 'Paid', is_plan_exception: false, currency: 'IDR' }], truncated: false });
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('link', { name: 'EXP-1' }));
    expect(screen.getByText('Expense record c1')).toBeInTheDocument();
  });

  it('C1 retries a failed replenishment read from its own error', async () => {
    const retry = vi.fn();
    h.reps = { data: undefined, isPending: false, isError: true, refetch: retry };
    const user = userEvent.setup();
    renderPage();
    const alert = screen.getByText('Top-ups could not be loaded.').closest('[role="alert"]') as HTMLElement;
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('AC-IMP-082 confirms approval of a requested replenishment', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(h.m.transitionReplenishment.mutateAsync).toHaveBeenCalledWith({ id: 'r1', to: 'Approved' }));
  });

  it('AC-IMP-082 records a rejection reason when rejecting a replenishment', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByLabelText(/reason/i), 'Attach receipts first');
    await user.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(h.m.transitionReplenishment.mutateAsync).toHaveBeenCalledWith({ id: 'r1', to: 'Rejected', notes: 'Attach receipts first' }));
  });

  it('AC-IMP-082 confirms cancellation of the custodian\'s requested replenishment', async () => {
    const user = userEvent.setup();
    setViewer('u-cust', 'Finance');
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(h.m.transitionReplenishment.mutateAsync).not.toHaveBeenCalled();
    await user.click(within(dialog).getAllByRole('button', { name: 'Cancel' })[1]);
    await waitFor(() => expect(h.m.transitionReplenishment.mutateAsync).toHaveBeenCalledWith({ id: 'r1', to: 'Cancelled' }));
  });

  it('AC-IMP-003 an enlarged float shows the top-up due, not a defect', () => {
    h.position = ok({ ...POSITION, float_amount: 6000000, gap: 1000000 });
    renderPage();
    expect(within(screen.getByTestId('figure-gap')).getByText(/1,000,000/)).toBeInTheDocument();
    expect(within(screen.getByTestId('figure-gap')).getByText(/1M/)).toHaveAttribute('title', expect.stringContaining('1,000,000')); // #3849
    expect(screen.queryByText('Books do not balance')).toBeNull();
  });

  it('AC-IMP-082 the replenishment confirm names the amount being requested, not every waiting receipt', async () => {
    const user = userEvent.setup();
    setViewer('u-cust', 'Finance');
    h.reps = ok({ rows: [{ ...REP, amount: 1000000 }], truncated: false }); // 1,000,000 of the 3,500,000 waiting is already requested
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Request top-up' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/2,500,000/);
    expect(dialog).not.toHaveTextContent(/3,500,000/);
  });

  it('AC-IMP-082 paying a replenishment confirms and sends the payment reference', async () => {
    const user = userEvent.setup();
    h.reps = ok({ rows: [{ ...REP, status: 'Approved', approved_by: 'u-appr' }], truncated: false });
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Pay' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Payment reference/), 'REF-1');
    await user.click(within(dialog).getByRole('button', { name: 'Pay' }));
    await waitFor(() => expect(h.m.transitionReplenishment.mutateAsync).toHaveBeenCalledWith({ id: 'r1', to: 'Paid', paymentReference: 'REF-1' }));
  });

  it('AC-IMP-082 requesting a replenishment confirms before sending', async () => {
    const user = userEvent.setup();
    setViewer('u-cust', 'Finance');
    h.reps = ok({ rows: [], truncated: false });
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Request top-up' }));
    expect(h.m.requestReplenishment.mutateAsync).not.toHaveBeenCalled();
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Request top-up' }));
    await waitFor(() => expect(h.m.requestReplenishment.mutateAsync).toHaveBeenCalledWith({ floatId: 'f1', kind: 'replenishment' }));
  });

  it('AC-IMP-082 a count that differs from cash needs a note', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Record count' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Counted cash/), '990000');
    const confirm = within(dialog).getByRole('button', { name: 'Record count' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Note/), 'short by petty items');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    await waitFor(() => expect(h.m.recordCount.mutateAsync).toHaveBeenCalledWith({ floatId: 'f1', counted: 990000, note: 'short by petty items' }));
  });

  it('AC-IMP-082 a receipt is Replenished only once its replenishment is Paid', () => {
    h.reps = ok({ rows: [{ ...REP, id: 'r0', status: 'Paid' }, { ...REP, id: 'r5', status: 'Requested' }], truncated: false });
    h.claims = ok({ rows: [
      { id: 'c1', claim_number: 'EXP-1', kind: 'claim', title: 'Diesel', amount: 300000, status: 'Paid', imprest_replenishment_id: 'r0', is_plan_exception: false, currency: 'IDR' },
      { id: 'c3', claim_number: 'EXP-3', kind: 'claim', title: 'Oil', amount: 100000, status: 'Paid', imprest_replenishment_id: 'r5', is_plan_exception: false, currency: 'IDR' },
      { id: 'c2', claim_number: 'EXP-2', kind: 'claim', title: 'Tyres', amount: 200000, status: 'Paid', imprest_replenishment_id: null, is_plan_exception: false, currency: 'IDR' },
    ], truncated: false });
    renderPage();
    expect(within(screen.getByText('EXP-1').closest('tr') as HTMLElement).getByText('Paid, topped up')).toBeInTheDocument();
    expect(within(screen.getByText('EXP-3').closest('tr') as HTMLElement).getByText('Paid, in a top-up request')).toBeInTheDocument();
    expect(within(screen.getByText('EXP-2').closest('tr') as HTMLElement).getByText('Paid, waiting for top-up')).toBeInTheDocument();
  });

  it('C16 a receipt in an open replenishment names the request it sits in', () => {
    h.reps = ok({ rows: [{ ...REP, id: 'r5', number: 'REP-5', status: 'Requested' }], truncated: false });
    h.claims = ok({ rows: [
      { id: 'c3', claim_number: 'EXP-3', kind: 'claim', title: 'Oil', amount: 100000, status: 'Paid', imprest_replenishment_id: 'r5', is_plan_exception: false, currency: 'IDR' },
    ], truncated: false });
    renderPage();
    const li = screen.getByText('EXP-3').closest('tr') as HTMLElement;
    expect(within(li).getByText('Paid, in a top-up request')).toBeInTheDocument();
    expect(li).toHaveTextContent('REP-5');
  });

  it('AC-IMP-082 a settled receipt is marked replenished', () => {
    h.reps = ok({ rows: [{ ...REP, id: 'r0', status: 'Paid' }], truncated: false });
    h.claims = ok({ rows: [
      { id: 'c1', claim_number: 'EXP-1', kind: 'claim', title: 'Diesel', amount: 300000, status: 'Paid', imprest_replenishment_id: 'r0', is_plan_exception: false, currency: 'IDR' },
      { id: 'c2', claim_number: 'EXP-2', kind: 'claim', title: 'Tyres', amount: 200000, status: 'Paid', imprest_replenishment_id: null, is_plan_exception: false, currency: 'IDR' },
    ], truncated: false });
    renderPage();
    expect(within(screen.getByText('EXP-1').closest('tr') as HTMLElement).getByText('Paid, topped up')).toBeInTheDocument();
    expect(within(screen.getByText('EXP-2').closest('tr') as HTMLElement).getByText('Paid, waiting for top-up')).toBeInTheDocument();
  });

  it('AC-IMP-082 a float the viewer cannot see is not found', () => {
    h.floats = ok(null);
    renderPage();
    expect(screen.getByText('Site cash not found')).toBeInTheDocument();
  });

  it('AC-IMP-072 a failed posting is shown beside its replenishment', () => {
    h.postings = ok({ rows: [{ movementId: 'r1', kind: 'replenishment', state: 'failed' }], truncated: false });
    renderPage();
    expect(within(screen.getByRole('row', { name: /REP-1/ })).getByText('ERP posting failed')).toBeInTheDocument();
  });

  it('AC-IMP-072 pending and unconfirmed postings read as such; a posted one shows nothing', () => {
    h.reps = ok({ rows: [REP, { ...REP, id: 'r2', number: 'REP-2' }, { ...REP, id: 'r3', number: 'REP-3' }], truncated: false });
    h.postings = ok({ rows: [{ movementId: 'r1', kind: 'replenishment', state: 'pending' }, { movementId: 'r2', kind: 'replenishment', state: 'uncertain' }], truncated: false });
    renderPage();
    expect(within(screen.getByRole('row', { name: /REP-1/ })).getByText('Posting to ERP')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /REP-2/ })).getByText('ERP posting unconfirmed')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /REP-3/ })).queryByText(/ERP/)).toBeNull();
  });

  it('AC-IMP-072 a failed posting is shown beside the float record it belongs to', () => {
    h.claims = ok({ rows: [{ id: 'c1', claim_number: 'EXP-1', title: 'Fuel', amount: 100000, status: 'Paid', kind: 'claim', is_plan_exception: false, imprest_replenishment_id: null }], truncated: false });
    h.postings = ok({ rows: [{ movementId: 'c1', kind: 'record', state: 'failed' }], truncated: false });
    renderPage();
    expect(within(screen.getByText('EXP-1').closest('tr') as HTMLElement).getByText('ERP posting failed')).toBeInTheDocument();
  });

  it('AC-IMP-072 an unreadable posting status says so rather than implying everything posted', () => {
    const postingsRefetch = vi.fn();
    h.postings = { data: undefined, isPending: false, isError: true, refetch: postingsRefetch };
    renderPage();
    // C1 fix round: this failure is the SHARED error card (same anatomy as the records/counts
    // reads beside it), so the alert is the enclosing card and Retry re-reads only this read.
    const alert = screen.getByText('The ERP posting status could not be loaded.').closest('[role="alert"]') as HTMLElement;
    expect(alert).toBeInTheDocument();
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(postingsRefetch).toHaveBeenCalledTimes(1);
  });

  it('AC-IMP-072 a posting list past the cap says so rather than reading as the complete truth', () => {
    h.postings = ok({ rows: [], truncated: true });
    renderPage();
    expect(screen.getByText(/movements only/)).toHaveAttribute('role', 'status');
  });

  it('AC-IMP-072 a posting list within the cap renders no truncation notice', () => {
    renderPage();
    expect(screen.queryByText(/movements only/)).toBeNull();
  });

  it('the float page shows the bound cash account', () => {
    h.floats = ok({ ...FLOAT, erp_cash_account_ref: 'Site Cash - X' });
    renderPage();
    expect(screen.getByTestId('cash-account')).toHaveTextContent('Site Cash - X');
  });

  describe('fix-waiting item 3: replenishment and limit change who-next notes', () => {
    beforeEach(() => { h.changes = null; });
    afterEach(async () => {
      cleanup();
      await i18next.changeLanguage('en');
    });

    it('names Finance or Admin in English and Bahasa Indonesia when replenishment is Requested', async () => {
      await i18next.changeLanguage('en');
      h.route = ok({ route_kind: 'finance_admin', approvers: [], action: 'approve' });
      h.reps = ok({ rows: [REP], truncated: false });
      renderPage();
      const waiting = screen.getByTestId('rep-waiting-for');
      expect(waiting).toHaveTextContent('Waiting for Finance or Admin');

      cleanup();
      await i18next.changeLanguage('id');
      renderPage();
      const waitingId = screen.getByTestId('rep-waiting-for');
      expect(waitingId).toHaveTextContent('Menunggu Keuangan atau Admin');
    });

    it('an Approved-unpaid replenishment waits for a named payer, not for approval', async () => {
      await i18next.changeLanguage('en');
      h.route = ok({ route_kind: 'finance_admin', approvers: [{ id: 'u-admin', name: 'Sari Admin', role: 'Admin' }], action: 'pay', admin_breakglass: false });
      h.reps = ok({ rows: [{ ...REP, status: 'Approved', approved_by: 'u-fin' }], truncated: false });
      renderPage();
      expect(screen.queryByTestId('rep-waiting-for')).toBeNull();
      expect(screen.getByTestId('rep-payer-waiting-for')).toHaveTextContent('Waiting for Sari Admin (Admin) to pay');

      cleanup();
      await i18next.changeLanguage('id');
      renderPage();
      expect(screen.getByTestId('rep-payer-waiting-for')).toHaveTextContent('Menunggu Sari Admin (Admin) membayar');
    });

    it('an old approval answer cannot render in the Approved pay slot', async () => {
      h.route = ok({ route_kind: 'finance_admin', approvers: [], action: 'approve', admin_breakglass: false });
      h.reps = ok({ rows: [{ ...REP, status: 'Approved', approved_by: 'u-fin' }], truncated: false });
      renderPage();
      expect(screen.queryByTestId('rep-payer-waiting-for')).toBeNull();
    });

    it('Paid and Rejected show neither an approval nor a payer line', async () => {
      for (const nonWaitingStatus of ['Paid', 'Rejected']) {
        cleanup();
        h.reps = ok({ rows: [{ ...REP, status: nonWaitingStatus }], truncated: false });
        renderPage();
        expect(screen.queryByTestId('rep-waiting-for')).toBeNull();
        expect(screen.queryByTestId('rep-payer-waiting-for')).toBeNull();
      }
    });

    it('never claims custodian is eligible approver for replenishment', async () => {
      setViewer('u-cust', 'Field Coordinator');
      h.route = ok({ route_kind: 'finance_admin', approvers: [], action: 'approve' });
      h.reps = ok({ rows: [REP], truncated: false });
      renderPage();
      const waiting = screen.getByTestId('rep-waiting-for');
      expect(waiting).toHaveTextContent('Waiting for Finance or Admin');
      // The custodian cannot approve their own replenishment
      expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    });

    it('names the exact senior approver and role for a proposed limit change, in English and Bahasa Indonesia', async () => {
      await i18next.changeLanguage('en');
      h.route = ok({ route_kind: 'named', approvers: [{ id: 'u-snr', name: 'Sari Senior', role: 'Executive' }], action: 'approve', admin_breakglass: false });
      h.changes = ok({ rows: [{ id: 'ch1', status: 'Proposed', proposed_amount: 8000000 }], truncated: false });
      renderPage();
      const limitWaiting = screen.getByTestId('limit-waiting-for');
      expect(limitWaiting).toHaveTextContent('8,000,000');
      expect(limitWaiting).toHaveTextContent('Waiting for Sari Senior (Executive)');
      expect(limitWaiting.textContent).not.toContain('senior approver');

      cleanup();
      await i18next.changeLanguage('id');
      renderPage();
      expect(screen.getByTestId('limit-waiting-for')).toHaveTextContent('Menunggu Sari Senior (Eksekutif)');
    });

    it('an admin-only limit change says Admin, never "senior approver"', async () => {
      h.route = ok({ route_kind: 'admin', approvers: [], action: 'approve' });
      h.changes = ok({ rows: [{ id: 'ch1', status: 'Proposed', proposed_amount: 8000000 }], truncated: false });
      renderPage();
      expect(screen.getByTestId('limit-waiting-for')).toHaveTextContent('Waiting for Admin');
      expect(screen.getByTestId('limit-waiting-for').textContent).not.toContain('senior approver');
    });

    it('an unavailable limit route keeps the amount but claims no decider', async () => {
      h.route = ok({ route_kind: 'unavailable', approvers: [], action: null });
      h.changes = ok({ rows: [{ id: 'ch1', status: 'Proposed', proposed_amount: 8000000 }], truncated: false });
      renderPage();
      expect(screen.getByTestId('limit-waiting-for')).toHaveTextContent('8,000,000');
      expect(screen.queryByTestId('limit-waiting-route')).toBeNull();
    });

    it('a pending limit route is stated honestly', async () => {
      h.reps = ok({ rows: [], truncated: false });
      h.route = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
      h.changes = ok({ rows: [{ id: 'ch1', status: 'Proposed', proposed_amount: 8000000 }], truncated: false });
      renderPage();
      expect(screen.getByTestId('limit-waiting-route')).toHaveTextContent('Checking who decides…');
    });

    it('an errored limit route is stated honestly and can be retried', async () => {
      const refetch = vi.fn();
      h.reps = ok({ rows: [], truncated: false });
      h.route = { data: undefined, isPending: false, isError: true, refetch };
      h.changes = ok({ rows: [{ id: 'ch1', status: 'Proposed', proposed_amount: 8000000 }], truncated: false });
      renderPage();
      expect(screen.getByTestId('limit-waiting-route')).toHaveTextContent("Couldn't check who decides");
      await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
      expect(refetch).toHaveBeenCalled();
    });

    it('when no limit change is Proposed, shows no limit change waiting line', async () => {
      h.changes = ok({ rows: [], truncated: false });
      renderPage();
      expect(screen.queryByTestId('limit-waiting-for')).toBeNull();
    });
  });
});

// Role-job (owner 2026-11-24): the job — "how much cash is out, and what is behind it?" — signed in as
// the Finance person who watches the float, on the float's own page.
describe('JOB-SITECASH-RECORD a Finance person works the float', () => {
  it('reads the position and follows a receipt back to its expense record', async () => {
    h.claims = ok({
      rows: [{ id: 'c1', claim_number: 'EXP-1', kind: 'claim', title: 'Fuel for the pump', amount: 100000, status: 'Paid', is_plan_exception: false, currency: 'IDR', imprest_replenishment_id: null }],
      truncated: false,
    });
    renderPage();

    // The project names the float in the header and in the trail.
    expect(screen.getAllByText('Site Alpha').length).toBeGreaterThan(0);
    expect(screen.getByText(/Receipts waiting/)).toBeInTheDocument();
    const receipt = screen.getByRole('link', { name: 'EXP-1' });
    expect(receipt).toHaveAttribute('href', '/expenses/c1');

    await userEvent.click(receipt);
    expect(await screen.findByText('Expense record c1')).toBeInTheDocument();
  });

  describe('record header: held line, key facts, hidden figures', () => {
    it('names the custodian as the holder and shows the four cash facts', () => {
      renderPage();
      const header = within(screen.getByTestId('record-header'));
      expect(header.getByTestId('imprest-holder')).toHaveTextContent('Held by Cass Custodian.');
      // The custodian is named once: the meta line carries no "Custodian:" copy.
      expect(header.queryByText(/Custodian:/)).toBeNull();
      expect(header.getByTestId('figure-cash')).toBeVisible();
      expect(header.getByTestId('figure-float')).toBeVisible();
      expect(header.getByTestId('figure-advances')).toBeVisible();
      expect(header.getByTestId('figure-receipts')).toBeVisible();
    });
    it('says the custodian cannot be shown when the read names no one, and holds the facts as loading', () => {
      h.floats = ok({ ...FLOAT, custodian: null });
      h.position = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
      renderPage();
      const header = within(screen.getByTestId('record-header'));
      expect(header.getByTestId('imprest-holder')).toHaveTextContent('The custodian is not available to show.');
      expect(header.getByText('Cash in hand')).toBeVisible();
      expect(header.queryByTestId('figure-cash')).toBeNull();
    });
    it('has no hidden figure for any role, so the hidden-figure line never shows', () => {
      renderPage();
      expect(screen.queryByTestId('record-header-hidden-line')).toBeNull();
    });
  });
});
