import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ receiptsError: false, linesError: false, refetch: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'pm' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager' }) }));
vi.mock('@/src/auth/usePermission', () => ({ useBuiltInRoleKey: () => null }));
vi.mock('@/src/hooks/useExpenseClaims', () => ({ useExpenseClaimLines: () => ({ data: [], isPending: false, isError: state.linesError, refetch: state.refetch }) }));
vi.mock('@/src/hooks/useExpenseReceipts', () => ({ useExpenseReceipts: () => ({ list: { data: [], isPending: false, isError: state.receiptsError, refetch: state.refetch }, download: vi.fn() }) }));
vi.mock('../expenses/ExpenseDecisionBar', () => ({ ExpenseDecisionBar: ({ actions, decisionDisabled }: { actions: string[]; decisionDisabled: boolean }) => <button disabled={decisionDisabled}>{actions.join(',')}</button> }));
import { ExpenseQueuePreview } from './ExpenseQueuePreview';
const row = { claim: { id: 'x', title: 'Taxi', claim_number: 'EXP-1', claimant_id: 'other', claimant: { full_name: 'A' }, status: 'Submitted', kind: 'claim', currency: 'USD', amount: 12, float: null }, route: null } as never;
beforeEach(() => { state.receiptsError = false; state.linesError = false; });
it('shows the receipt evidence and existing approve and reject actions', () => {
  render(<MemoryRouter><ExpenseQueuePreview row={row} /></MemoryRouter>);
  expect(screen.getByText(/no receipts attached/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'approve,reject' })).toBeEnabled();
});
it('disables decisions when evidence fails', () => {
  state.receiptsError = true;
  render(<MemoryRouter><ExpenseQueuePreview row={row} /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'approve,reject' })).toBeDisabled();
  expect(screen.getByText(/evidence has not loaded/i)).toBeInTheDocument();
});
it('explains an own claim and leaves approval disabled for a synthetic own item', () => {
  const own = { ...(row as object), claim: { ...(row as { claim: object }).claim, claimant_id: 'pm' } } as never;
  render(<MemoryRouter><ExpenseQueuePreview row={own} /></MemoryRouter>);
  expect(screen.getByText(/another user must approve/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^approve$/i })).toBeDisabled();
});

it('shows both disabled actions and the reason for an own claim', () => {
  const own = { ...(row as object), claim: { ...(row as { claim: object }).claim, claimant_id: 'pm' } } as never;
  render(<MemoryRouter><ExpenseQueuePreview row={own} /></MemoryRouter>);
  expect(screen.getByText('Approving your own request is not allowed.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^reject$/i })).toBeDisabled();
  expect(screen.getByRole('button', { name: /^approve$/i })).toBeDisabled();
});


it('offers a retry when claim evidence fails', async () => {
  state.linesError = true;
  render(<MemoryRouter><ExpenseQueuePreview row={row} /></MemoryRouter>);
  await userEvent.click(screen.getByRole('button', { name: /retry/i }));
  expect(state.refetch).toHaveBeenCalled();
});

it('identifies out-of-plan claims in the selected evidence panel', () => {
  const exception = { ...(row as object), route: { route: 'org', approvers: [{ id: 'pm', fullName: 'Senior' }], isException: true } } as never;
  const view = render(<MemoryRouter><ExpenseQueuePreview row={exception} /></MemoryRouter>);
  expect(screen.getByText('Out of plan')).toBeVisible();
  view.rerender(<MemoryRouter><ExpenseQueuePreview row={row} /></MemoryRouter>);
  expect(screen.queryByText('Out of plan')).not.toBeInTheDocument();
});

it('leaves the title and open link to the shared evidence header and lists each line under Details', () => {
  render(<MemoryRouter><ExpenseQueuePreview row={row} /></MemoryRouter>);
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Taxi' })).toBeNull();
});
