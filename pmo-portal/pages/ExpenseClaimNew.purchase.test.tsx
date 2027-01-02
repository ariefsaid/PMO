// 3280: a line of a new claim names the purchase that it paid, and never one of another project.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast as sonnerToast } from 'sonner';
import { pickOption } from '@/src/test/pickCombobox';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import { ToastProvider } from '@/src/components/blocks/Toast';

const PROJECTS = vi.hoisted(() => [{ id: 'proj-1', name: 'North', short_name: null }, { id: 'proj-2', name: 'South', short_name: null }]);
const h = vi.hoisted(() => ({ create: vi.fn(), addLine: vi.fn(), userId: 'ana', orgId: 'org-1' }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: h.orgId }, session: { user: { id: h.userId, last_sign_in_at: 't1' } } }) }));
vi.mock('./expenses/useOwnAdvanceOptions', () => ({ useOwnAdvanceOptions: () => ({ options: [], truncated: false, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('./expenses/useExpenseFloatSearch', () => ({ useExpenseFloatSearch: () => ({ eligibleFloatId: '', selectedFloat: null }) }));
vi.mock('./expenses/ExpenseFloatField', () => ({ ExpenseFloatCombobox: () => null }));
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: PROJECTS, status: 'ready', onQueryChange: vi.fn(), onOpenChange: vi.fn(), onRetry: vi.fn(), hasMore: false, onLoadMore: vi.fn() }) }));
vi.mock('@/src/hooks/useExpenseClaims', () => ({ EXPENSE_QUERY_ROOTS: [], useExpenseClaims: () => ({ data: { rows: [] } }), useClaimPurchases: () => ({ isPending: false, data: new Map() }), useExpenseClaimMutations: () => ({ transition: { mutateAsync: vi.fn() } }) }));
vi.mock('@/src/hooks/useImprest', () => ({ useImprestProcurementLimit: () => ({ data: null }), useSetClaimFloat: () => ({ mutateAsync: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));
vi.mock('@/src/hooks/useExpensePostingReadiness', () => ({ useExpensePostingReadiness: () => ({ state: 'ready', retry: vi.fn() }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { expenseClaim: { addLine: h.addLine } } }));
vi.mock('@/src/lib/repositories/expenseCapture', () => ({ expenseCaptureRepository: { create: h.create }, confirmExpenseCaptureReceipt: vi.fn(), cleanupUnlinkedExpenseCaptureReceipt: vi.fn() }));
vi.mock('@/src/lib/repositories/workOrderCosts', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/lib/repositories/workOrderCosts')>(), workOrderCostRepository: { attributeOrRefuse: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock('@/src/hooks/useProjectIdentities', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/hooks/useProjectIdentities')>()), useProjectIdentityById: (id?: string) => ({ data: PROJECTS.find((r) => r.id === id) ?? null, isError: false, isFetching: false, refetch: vi.fn() }) }));
vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({ CostAttributionFields: () => null }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
vi.mock('@/src/lib/repositories/expenseClaims', () => ({ claimPurchaseReads: { search: async (project: string) => ({ rows: [{ id: `buy-${project}`, number: 'PO-1', title: `Cable of ${project}` }], hasMore: false }) } }));
import ExpenseClaimNew from './ExpenseClaimNew';

const open = () => render(<QueryClientTestProvider><MemoryRouter initialEntries={['/expenses/new']}><ToastProvider><Routes>
  <Route path="/expenses/new" element={<ExpenseClaimNew />} /><Route path="/expenses/:id" element={<p>saved claim</p>} />
</Routes></ToastProvider></MemoryRouter></QueryClientTestProvider>);
const type = (label: RegExp, value: string, at = 0) => fireEvent.change(screen.getAllByLabelText(label)[at], { target: { value } });
const fillLine = (at: number, description: string) => { type(/^Date/, '2026-10-20', at); type(/^Type/, 'Travel', at); type(/^Description/, description, at); type(/^Amount/, '42.50', at); };
const pickProject = (name: RegExp) => pickOption(screen.getByRole('combobox', { name: 'Project' }), name);
const purchase = (at = 0) => screen.getAllByRole('combobox', { name: /^Purchase/ })[at];
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

describe('the purchase of a line on a new claim', () => {
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); h.create.mockResolvedValue('claim-1'); h.addLine.mockResolvedValue(undefined); });
  afterEach(() => { act(() => { sonnerToast.dismiss(); }); cleanup(); localStorage.clear(); });

  it('is offered once a project is chosen, and each line sends its own', async () => {
    open();
    expect(screen.queryByRole('combobox', { name: /^Purchase/ })).toBeNull();
    await pickProject(/North/);
    fillLine(0, 'Cable');
    fireEvent.click(screen.getByRole('button', { name: 'Add line' }));
    fillLine(1, 'Taxi');
    fireEvent.click(screen.getByRole('button', { name: 'Add line' }));
    fillLine(2, 'More cable');
    await pickOption(purchase(0), /Cable of proj-1/);
    await pickOption(purchase(2), /Cable of proj-1/);
    save();
    await waitFor(() => expect(h.addLine).toHaveBeenCalledTimes(2));
    expect(h.create.mock.calls[0][0].firstLine).toMatchObject({ description: 'Cable', procurementId: 'buy-proj-1' });
    expect(h.addLine.mock.calls[0][1]).toEqual({ expenseDate: '2026-10-20', expenseType: 'Travel', description: 'Taxi', amount: 42.5 });
    expect(h.addLine.mock.calls[1][1]).toMatchObject({ description: 'More cable', procurementId: 'buy-proj-1' });
  });

  it('stays visible with a reason when the project changes, and nothing is saved until the person decides', async () => {
    open();
    await pickProject(/North/);
    fillLine(0, 'Cable');
    await pickOption(purchase(), /Cable of proj-1/);
    await pickProject(/South/);
    expect(purchase()).toHaveTextContent('Cable of proj-1');
    expect(purchase()).toHaveAccessibleDescription(/belongs to another project/);
    save();
    expect(h.create).not.toHaveBeenCalled();
    await pickOption(purchase(), /Cable of proj-2/);
    save();
    await waitFor(() => expect(h.create).toHaveBeenCalled());
    expect(h.create.mock.calls[0][0].firstLine).toMatchObject({ procurementId: 'buy-proj-2' });
  });

  it('comes back with an unsaved claim, and an older unsaved claim without the field still comes back', async () => {
    const first = open();
    await pickProject(/North/);
    fillLine(0, 'Cable');
    await pickOption(purchase(), /Cable of proj-1/);
    first.unmount();
    const second = open();
    expect(screen.getByTestId('draft-restored')).toBeInTheDocument();
    expect(purchase()).toHaveTextContent('PO-1 · Cable of proj-1');
    second.unmount();
    const key = Object.keys(localStorage)[0];
    const kept = JSON.parse(localStorage.getItem(key)!) as unknown;
    localStorage.setItem(key, JSON.stringify(kept, (name, value: unknown) => (name === 'purchase' ? undefined : value)));
    open();
    const line = screen.getByRole('group', { name: 'Expense line 1' });
    expect(within(line).getByLabelText(/^Description/)).toHaveValue('Cable');
    expect(purchase()).toHaveTextContent('No purchase');
  });
});
