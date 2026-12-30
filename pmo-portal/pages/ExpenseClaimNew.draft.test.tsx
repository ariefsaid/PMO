// #3570: an unsaved expense claim survives an interruption and never reaches another person.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast as sonnerToast } from 'sonner';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ create: vi.fn(), addLine: vi.fn(), userId: 'ana', orgId: 'org-1' }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: h.orgId }, session: { user: { id: h.userId, last_sign_in_at: 't1' } } }) }));
vi.mock('./expenses/useOwnAdvanceOptions', () => ({ useOwnAdvanceOptions: () => ({ options: [], truncated: false, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('./expenses/useExpenseFloatSearch', () => ({ useExpenseFloatSearch: () => ({ eligibleFloatId: '', selectedFloat: null }) }));
vi.mock('./expenses/ExpenseFloatField', () => ({ ExpenseFloatCombobox: () => null }));
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: [], status: 'ready', onQueryChange: vi.fn(), onOpenChange: vi.fn(), onRetry: vi.fn(), hasMore: false, onLoadMore: vi.fn() }) }));
vi.mock('@/src/hooks/useExpenseClaims', () => ({ EXPENSE_QUERY_ROOTS: [], useExpenseClaims: () => ({ data: { rows: [] } }), useExpenseClaimMutations: () => ({ transition: { mutateAsync: vi.fn() } }) }));
vi.mock('@/src/hooks/useImprest', () => ({ useImprestProcurementLimit: () => ({ data: null }), useSetClaimFloat: () => ({ mutateAsync: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));
vi.mock('@/src/hooks/useExpensePostingReadiness', () => ({ useExpensePostingReadiness: () => ({ state: 'ready', retry: vi.fn() }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { expenseClaim: { addLine: h.addLine } } }));
vi.mock('@/src/lib/repositories/expenseCapture', () => ({ expenseCaptureRepository: { create: h.create }, confirmExpenseCaptureReceipt: vi.fn(), cleanupUnlinkedExpenseCaptureReceipt: vi.fn() }));
vi.mock('@/src/lib/repositories/workOrderCosts', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/lib/repositories/workOrderCosts')>(), workOrderCostRepository: { attributeOrRefuse: vi.fn().mockResolvedValue(undefined) },
}));
import ExpenseClaimNew from './ExpenseClaimNew';

const open = () => render(<QueryClientTestProvider><MemoryRouter initialEntries={['/expenses/new']}><ToastProvider><Routes>
  <Route path="/expenses/new" element={<ExpenseClaimNew />} /><Route path="/expenses" element={<p>list</p>} /><Route path="/expenses/:id" element={<p>saved claim</p>} />
</Routes></ToastProvider></MemoryRouter></QueryClientTestProvider>);
const type = (label: RegExp, value: string, at = 0) => fireEvent.change(screen.getAllByLabelText(label)[at], { target: { value } });
const line = (at: number, description: string, amount: string) => {
  type(/^Date/, '2026-10-20', at); type(/^Type/, 'Travel', at); type(/^Description/, description, at); type(/^Amount/, amount, at);
};
const startClaim = () => {
  type(/^Title/, 'Site visit'); type(/^Purpose/, 'Inspection');
  line(0, 'Taxi', '42.50');
  fireEvent.click(screen.getByRole('button', { name: 'Add line' }));
  line(1, 'Rail', '18.25');
};
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

describe('an unsaved expense claim', () => {
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); h.userId = 'ana'; h.orgId = 'org-1'; h.create.mockResolvedValue('claim-1'); h.addLine.mockResolvedValue(undefined); });
  afterEach(() => { act(() => { sonnerToast.dismiss(); }); cleanup(); localStorage.clear(); });

  it('comes back with every line and says so', () => {
    const first = open();
    startClaim();
    first.unmount();
    open();
    expect(screen.getByTestId('draft-restored')).toHaveTextContent(/unsaved claim from .* is back/i);
    expect(screen.getByLabelText(/^Title/)).toHaveValue('Site visit');
    expect(screen.getByLabelText(/^Purpose/)).toHaveValue('Inspection');
    expect(screen.getAllByLabelText(/^Description/).map((el) => (el as HTMLInputElement).value)).toEqual(['Taxi', 'Rail']);
    expect(screen.getAllByLabelText(/^Amount/)).toHaveLength(2);
  });

  it.each([['person', 'budi', 'org-1'], ['organisation', 'ana', 'org-2']])('is never offered to another %s', (_what, user, org) => {
    const first = open();
    startClaim();
    first.unmount();
    h.userId = user; h.orgId = org;
    open();
    expect(screen.queryByTestId('draft-restored')).toBeNull();
    expect(screen.getByLabelText(/^Title/)).toHaveValue('');
  });

  it('goes away when the claim is saved, on Start over and on a deliberate discard', async () => {
    open();
    startClaim();
    expect(localStorage).toHaveLength(1);
    save();
    expect(await screen.findByText('saved claim')).toBeInTheDocument();
    expect(localStorage).toHaveLength(0);
    cleanup();

    const first = open();
    startClaim();
    first.unmount();
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.getByLabelText(/^Title/)).toHaveValue('');
    expect(screen.getAllByLabelText(/^Amount/)).toHaveLength(1);
    expect(localStorage).toHaveLength(0);

    startClaim();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('list')).toBeInTheDocument();
    expect(localStorage).toHaveLength(0);
  });

  it('a save whose answer was lost is retried as the same claim after a reload; a changed claim is a new one', async () => {
    h.create.mockRejectedValue(new TypeError('Failed to fetch'));
    const first = open();
    startClaim();
    save();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
    first.unmount();
    open();
    save();
    await waitFor(() => expect(h.create).toHaveBeenCalledTimes(2));
    expect(h.create.mock.calls[1][0]).toEqual(h.create.mock.calls[0][0]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
    type(/^Title/, 'Another visit');
    save();
    await waitFor(() => expect(h.create).toHaveBeenCalledTimes(3));
    expect(h.create.mock.calls[2][0].claimId).not.toBe(h.create.mock.calls[0][0].claimId);
  });

  it('the copy is gone as soon as the claim exists, so an interruption between lines never adds a line twice', async () => {
    h.addLine.mockReturnValue(new Promise(() => undefined));
    open();
    startClaim();
    save();
    await waitFor(() => expect(h.addLine).toHaveBeenCalled());
    expect(localStorage).toHaveLength(0);
  });
});
