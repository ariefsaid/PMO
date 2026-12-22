import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { Link, MemoryRouter, Route, Routes } from 'react-router';

const ok = (data: unknown) => ({ data, isPending: false, isError: false, refetch: vi.fn() });
const mut = () => ({ mutateAsync: vi.fn().mockResolvedValue('x'), isPending: false });
const h = vi.hoisted(() => ({
  route: { data: { route_kind: 'admin', action: 'approve', approvers: [], admin_breakglass: false } as unknown, isPending: false, isError: false },
  userId: 'u-adm', role: 'Admin' as string, changes: null as unknown,
  m: {} as Record<string, { mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }>,
}));
vi.mock('@/src/hooks/useImprest', () => ({
  useImprestRequesterRoute: () => h.route,
  useImprestFloatChanges: () => h.changes, useDecideFloatChange: () => h.m.decide, useProposeFloatAmount: () => h.m.propose,
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));

import { FloatAmountSection } from './FloatAmountSection';

const change = (over: Record<string, unknown> = {}) => ({ id: 'c1', float_id: 'f1', proposed_amount: 5000000, proposed_by: 'u-fin', proposer: { full_name: 'Finn Finance' }, decider: null, status: 'Proposed', proposed_at: '2026-11-02T00:00:00Z', notes: null, ...over });
const renderIt = () => render(<MemoryRouter initialEntries={['/float']}><Link to="/next">Continue</Link><Routes><Route path="/float" element={<ToastProvider><FloatAmountSection floatId="f1" custodianId="u-cust" currency="IDR" /></ToastProvider>} /><Route path="/next" element={<p>Next page</p>} /></Routes></MemoryRouter>);

describe('FR-IMP-002 float amount', () => {
  beforeEach(() => {
    h.userId = 'u-adm'; h.role = 'Admin';
    h.route = { data: { route_kind: 'admin', action: 'approve', approvers: [], admin_breakglass: false }, isPending: false, isError: false };
    h.changes = ok({ rows: [change()], truncated: false });
    h.m = { decide: mut(), propose: mut() };
  });

  it("PU10 Finance Manager outside the named senior route has no decision action", () => {
 h.userId = "manager"; h.role = "Finance";
 h.route.data = { route_kind: "named", action: "approve", approvers: [{ id: "someone-else" }], admin_breakglass: true };
 renderIt();
 expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
 expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
 });
  it("PU10 named Finance Manager sees the action and an unavailable route fails closed", () => {
 h.userId = "manager"; h.role = "Finance";
 h.route.data = { route_kind: "named", action: "approve", approvers: [{ id: "manager" }], admin_breakglass: true };
 const view = renderIt();
 expect(screen.getByRole("button", { name: "Approve" })).toBeVisible();
 view.unmount(); h.route.isError = true; renderIt();
 expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
 });
  it('FR-IMP-002 an approver other than the proposer approves the proposed amount after a confirm', async () => {
    const user = userEvent.setup();
    renderIt();
    expect(screen.getByText(/awaiting a senior approver/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(h.m.decide.mutateAsync).not.toHaveBeenCalled();
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(h.m.decide.mutateAsync).toHaveBeenCalledWith({ changeId: 'c1', approve: true }));
  });

  it('FR-IMP-002 the proposer and the custodian cannot decide their own amount', () => {
    h.userId = 'u-fin'; h.role = 'Finance';
    h.route.data = { route_kind: 'named', action: 'approve', approvers: [{ id: 'u-fin' }], admin_breakglass: true };
    const { unmount } = renderIt();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    unmount();
    h.userId = 'u-cust'; h.role = 'Project Manager';
    h.route.data = { route_kind: 'named', action: 'approve', approvers: [{ id: 'u-cust' }], admin_breakglass: true };
    renderIt();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('FR-IMP-002 Admin or Finance proposes a new amount only when none is open', async () => {
    const user = userEvent.setup();
    h.changes = ok({ rows: [change({ status: 'Approved' })], truncated: false });
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Propose new limit' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/New limit/), '6000000');
    await user.click(within(dialog).getByRole('button', { name: 'Propose limit' }));
    await waitFor(() => expect(h.m.propose.mutateAsync).toHaveBeenCalledWith({ floatId: 'f1', amount: 6000000 }));
  });

  it('asks before closing an entered proposal and Stay keeps the amount', async () => {
    const user = userEvent.setup();
    h.changes = ok({ rows: [], truncated: false });
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Propose new limit' }));
    const proposal = await screen.findByRole('dialog', { name: 'Propose a new limit' });
    const amount = within(proposal).getByLabelText(/New limit/);
    await user.type(amount, '6000000');
    await user.click(within(proposal).getByRole('button', { name: 'Cancel' }));

    const discard = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await user.click(within(discard).getByRole('button', { name: 'Keep editing' }));
    expect(within(await screen.findByRole('dialog', { name: 'Propose a new limit' })).getByLabelText(/New limit/)).toHaveValue('6000000');
    expect(h.m.propose.mutateAsync).not.toHaveBeenCalled();
  });

  it('FR-IMP-002 no propose button while a change is open or for a non-setup role', () => {
    const { unmount } = renderIt();
    expect(screen.queryByRole('button', { name: 'Propose new limit' })).toBeNull();
    unmount();
    h.changes = ok({ rows: [], truncated: false });
    h.role = 'Executive';
    renderIt();
    expect(screen.queryByRole('button', { name: 'Propose new limit' })).toBeNull();
  });

  it('FR-IMP-002 decided changes are a table with date, amount, status and who', () => {
    h.changes = ok({ rows: [change({ id: 'c0', status: 'Approved', proposed_amount: 4000000, decider: { full_name: 'Sam Senior' } })], truncated: false });
    render(<MemoryRouter><ToastProvider><FloatAmountSection floatId="f1" custodianId="u-cust" currency="IDR" /></ToastProvider></MemoryRouter>);
    const row = screen.getByRole('row', { name: /4,000,000/ });
    expect(within(row).getByText('Approved')).toBeInTheDocument();
    expect(within(row).getByText(/Finn Finance/)).toBeInTheDocument();
    expect(within(row).getByText(/decided by Sam Senior/)).toBeInTheDocument();
  });

  it('lets a person open the full float amount note', async () => {
    const note = 'Cash purchase was missing from the receipt log.';
    h.changes = ok({ rows: [change({ status: 'Approved', notes: note })], truncated: false });
    renderIt();
    const disclosure = screen.getByText('Read full note').closest('details');
    expect(disclosure).not.toHaveAttribute('open');
    await userEvent.click(screen.getByText('Read full note'));
    expect(disclosure).toHaveAttribute('open');
    expect(within(disclosure!).getByText(note)).toBeVisible();
  });

  it('FR-IMP-002 a failed read shows an error, not a missing amount', () => {
    h.changes = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    renderIt();
    expect(screen.getByText('The limit changes could not be loaded.')).toBeInTheDocument();
  });
});
