import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { formatCurrency } from '@/src/lib/format';

const h = vi.hoisted(() => ({
  addLine: { mutateAsync: vi.fn(), isPending: false },
  updateLine: { mutateAsync: vi.fn(), isPending: false },
  removeLine: { mutateAsync: vi.fn(), isPending: false },
}));
vi.mock('@/src/hooks/useExpenseClaims', () => ({
  useExpenseClaimMutations: () => h,
  useClaimPurchases: () => ({ isPending: false, data: new Map([['p1', { id: 'p1', number: 'PO-1', title: 'Cable' }]]) }),
}));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o' } }) }));
vi.mock('@/src/lib/repositories/expenseClaims', () => ({ claimPurchaseReads: { search: async () => ({ rows: [{ id: 'p2', number: 'PO-2', title: 'Paint' }], hasMore: false }) } }));

import { ExpenseLinesCard } from './ExpenseLinesCard';

const LINE = { id: 'l1', claim_id: 'c1', org_id: 'o', expense_date: '2026-10-01', expense_type: 'Travel', description: 'Taxi', amount: 150000, created_at: '' };
const renderCard = (editable: boolean, lines: unknown[] = []) =>
  render(<ToastProvider><ExpenseLinesCard claimId="c1" lines={lines as never} isPending={false} isError={false} onRetry={vi.fn()} currency="IDR" editable={editable} /></ToastProvider>);

beforeEach(() => {
  h.addLine.mutateAsync.mockReset().mockResolvedValue({ id: 'l2' });
  h.updateLine.mutateAsync.mockReset().mockResolvedValue(undefined);
  h.removeLine.mutateAsync.mockReset().mockResolvedValue(undefined);
});

describe('ExpenseLinesCard', () => {
  it('AC-EXP-062 adding a line sends the parsed amount', async () => {
    renderCard(true);
    await userEvent.click(screen.getByRole('button', { name: 'Add line' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Date/), { target: { value: '2026-10-01' } });
    await userEvent.type(within(dialog).getByLabelText(/Description/), 'Taxi to site');
    await userEvent.type(within(dialog).getByLabelText(/Amount/), '150000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add line' }));
    expect(h.addLine.mutateAsync).toHaveBeenCalledWith({
      claimId: 'c1', input: { expenseDate: '2026-10-01', expenseType: 'Travel', description: 'Taxi to site', amount: 150000 },
    });
  });
  it('AC-EXP-062 a zero amount is refused before any write', async () => {
    renderCard(true);
    await userEvent.click(screen.getByRole('button', { name: 'Add line' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Date/), { target: { value: '2026-10-01' } });
    await userEvent.type(within(dialog).getByLabelText(/Description/), 'Taxi');
    await userEvent.type(within(dialog).getByLabelText(/Amount/), '0');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add line' }));
    expect(await within(dialog).findAllByText('Enter an amount greater than zero.')).not.toHaveLength(0);
    expect(h.addLine.mutateAsync).not.toHaveBeenCalled();
  });
  it('AC-EXP-062 renders the lines and full total in the shared table', () => {
    renderCard(false, [LINE]);
    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Description' })).toBeInTheDocument();
    expect(screen.getByTestId('lines-total')).toHaveTextContent(formatCurrency(150000, 'IDR').replace(/\u00a0/g, ' '));
    expect(within(table).getAllByText(formatCurrency(150000, 'IDR').replace(/\u00a0/g, ' '))).toHaveLength(2);
    expect(within(table).getByText('Taxi')).toBeInTheDocument();
  });
  it('D4: renders USD cents on both an expense line and its transaction total', () => {
    render(<ToastProvider><ExpenseLinesCard claimId="c1" lines={[{ ...LINE, amount: 12.5 }] as never} isPending={false} isError={false} onRetry={vi.fn()} currency="USD" editable={false} /></ToastProvider>);
    expect(screen.getByTestId('lines-total')).toHaveTextContent('$12.50');
    expect(within(screen.getByRole('table')).getAllByText('$12.50')).toHaveLength(2);
  });
  it('AC-EXP-062 keeps the expense line card layout on phones', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    renderCard(false, [LINE]);
    const cards = screen.getByTestId('dt-card-branch');
    expect(within(cards).getByText('Taxi')).toBeInTheDocument();
    expect(within(cards).getAllByText(formatCurrency(150000, 'IDR').replace(/\u00a0/g, ' '))).toHaveLength(2);
    expect(within(cards).getByTestId('lines-total')).toHaveTextContent(formatCurrency(150000, 'IDR').replace(/\u00a0/g, ' '));
    const total = within(cards).getByTestId('lines-total');
    expect(total.closest('dl')).toHaveTextContent('Amount');
    expect(total.closest('dl')).not.toHaveTextContent('Date');
    vi.unstubAllGlobals();
  });
  it('a fixed-width actions column has no resize handle (min = max is inert, #1239)', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({ matches: query.includes('min-width: 768px'), addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    renderCard(true, [LINE]);
    expect(screen.queryByRole('separator', { name: /Resize Actions column/ })).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });
  it('AC-EXP-062 read-only shows lines and no add/edit/remove', () => {
    renderCard(false, [LINE]);
    expect(screen.getByText('Taxi')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add line' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Edit line/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove line/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Line actions/ })).toBeNull();
  });
});

describe('phone: a line row is the edit target', () => {
  const narrow = () => vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({ matches: query.includes('max-width: 639px'), addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  it('tapping a draft line opens it for editing; Edit is not behind a menu', async () => {
    narrow();
    renderCard(true, [LINE]);
    expect(screen.queryByRole('table')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Edit line Taxi' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/Description/)).toHaveValue('Taxi');
    vi.unstubAllGlobals();
  });
  it('Remove lives inside the edit sheet and still asks before deleting', async () => {
    narrow();
    renderCard(true, [LINE]);
    await userEvent.click(screen.getByRole('button', { name: 'Edit line Taxi' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove line Taxi' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    expect(h.removeLine.mutateAsync).toHaveBeenCalledWith('l1');
    vi.unstubAllGlobals();
  });
  it('the total is the list\'s last row, and a read-only line is not a button', () => {
    narrow();
    renderCard(false, [LINE]);
    expect(screen.queryByRole('button', { name: /Edit line/ })).toBeNull();
    const list = screen.getByTestId('expense-lines-list');
    expect(list.lastElementChild).toContainElement(screen.getByTestId('lines-total'));
    vi.unstubAllGlobals();
  });
});

// Floor tests (floor-tests/expense-claim-record.md rows 13, 14).
describe('floor: expense line controls', () => {
  // Desktop table: the row menu is the path here; the phone row-as-button path is covered above.
  beforeEach(() => { vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({ matches: query.includes('min-width: 768px'), addEventListener: vi.fn(), removeEventListener: vi.fn() }))); });
  afterEach(() => { vi.unstubAllGlobals(); });
  it('floor: editing a line saves the values the claimant changed', async () => {
    renderCard(true, [LINE]);
    await userEvent.click(screen.getByRole('button', { name: 'Line actions: Taxi' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    const description = within(dialog).getByLabelText(/Description/);
    await userEvent.clear(description);
    await userEvent.type(description, 'Taxi to the airport');
    const amount = within(dialog).getByLabelText(/Amount/);
    await userEvent.clear(amount);
    await userEvent.type(amount, '175000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save line' }));

    expect(h.updateLine.mutateAsync).toHaveBeenCalledWith({
      id: 'l1', input: { expenseDate: '2026-10-01', expenseType: 'Travel', description: 'Taxi to the airport', amount: 175000 },
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('floor: confirming Remove deletes that line', async () => {
    renderCard(true, [LINE]);
    await userEvent.click(screen.getByRole('button', { name: 'Line actions: Taxi' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));

    expect(h.removeLine.mutateAsync).toHaveBeenCalledWith('l1');
  });

  it('floor: cancelling Remove keeps the line and writes nothing', async () => {
    renderCard(true, [LINE]);
    await userEvent.click(screen.getByRole('button', { name: 'Line actions: Taxi' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByText('Taxi')).toBeInTheDocument();
    expect(h.removeLine.mutateAsync).not.toHaveBeenCalled();
  });
});

describe('the purchase of a line (3280)', () => {
  const LINKED = { ...LINE, procurement_id: 'p1' };
  const renderClaim = (line: unknown, projectId: string | null = 'proj-1', editable = true) => render(
    <QueryClientTestProvider><MemoryRouter><ToastProvider>
      <ExpenseLinesCard claimId="c1" projectId={projectId} lines={[line] as never} isPending={false} isError={false} onRetry={vi.fn()} currency="IDR" editable={editable} />
    </ToastProvider></MemoryRouter></QueryClientTestProvider>);
  const openEdit = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Line actions: Taxi' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    return screen.findByRole('dialog');
  };

  it('shows the purchase as a link under the description', () => {
    renderClaim(LINKED, 'proj-1', false);
    expect(screen.getByRole('link', { name: 'Purchase: PO-1 · Cable' })).toHaveAttribute('href', '/procurement/p1');
  });
  it('an edit that leaves the purchase alone does not write it', async () => {
    renderClaim(LINKED);
    const dialog = await openEdit();
    await userEvent.type(within(dialog).getByLabelText(/Description/), ' home');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save line' }));
    expect(h.updateLine.mutateAsync).toHaveBeenCalledWith({ id: 'l1', input: { expenseDate: '2026-10-01', expenseType: 'Travel', description: 'Taxi home', amount: 150000 } });
  });
  it('an edit names another purchase, and another one takes it away', async () => {
    renderClaim(LINKED);
    let dialog = await openEdit();
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Purchase/ }));
    await userEvent.click(await screen.findByRole('option', { name: /PO-2 · Paint/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save line' }));
    expect(h.updateLine.mutateAsync.mock.calls[0][0].input).toMatchObject({ procurementId: 'p2' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    dialog = await openEdit();
    await userEvent.click(within(dialog).getByRole('button', { name: /clear/i }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save line' }));
    expect(h.updateLine.mutateAsync.mock.calls[1][0].input).toMatchObject({ procurementId: null });
  });
  it('a claim without a project offers no purchase', async () => {
    renderClaim(LINE, null);
    expect(within(await openEdit()).queryByRole('combobox', { name: /Purchase/ })).toBeNull();
  });
});
