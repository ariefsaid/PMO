/**
 * #3358: the Purchase orders to receive block sits beside Waiting for your decision in one row, reads on its own,
 * and leaves Waiting the full width when order receiving is off. The ageing headings say what they measure.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import type { FinancePosition } from '@/src/lib/finance/financePosition';

const r = vi.hoisted(() => ({ toReceive: vi.fn(), enabled: vi.fn() }));
vi.mock('@/src/hooks/useSetupWorkflows', () => ({ useSetupWorkflows: () => ({ enabled: false, isLoading: false, isError: false, isSaving: false, setEnabled: vi.fn(), refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useHomeNeedsSnapshot', () => ({ useHomeNeedsSnapshot: () => ({ waiting: { entries: [], count: 0, isPending: false, isError: false, refetch: () => undefined } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (_action: string, entity: string) => entity !== 'integration' }));
const f = vi.hoisted(() => ({ off: [] as string[] }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: (key: string) => !f.off.includes(key) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1', role: 'Finance' } }) }));
vi.mock('@/src/hooks/useStock', () => ({ useMyStockLocations: () => ({ keepsAny: false, isPending: false }) }));
vi.mock('@/src/components/finance/BudgetDraftReview', () => ({ BudgetDraftReview: () => null }));
vi.mock('@/src/components/integrations/InvoicePairReview', () => ({ InvoicePairReview: () => null }));
vi.mock('@/src/hooks/useFinancePosition', () => ({
  useFinancePosition: () => ({
    position: {
      overdue: [], overdueTotals: {}, overdueUnknownCount: 0, receivablesCount: 0, receivablesUnknownCount: 0,
      drafts: { canApprove: [], awaitingOther: [], all: [] }, toSend: [], unappliedPayments: [], unappliedTotals: {},
      payables: [], payablesTotals: {}, payablesUnknownCount: 0, receivablesAgeing: {}, payablesAgeing: {},
    } as unknown as FinancePosition,
    today: '2026-11-07', isPending: false, isError: false, retry: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useErpPurchases', () => ({ useErpPurchases: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/lib/repositories/orderReceiving', () => ({ orderReceivingRepository: { toReceive: r.toReceive, enabled: r.enabled } }));
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return {
    ...actual,
    repositories: {
      ...actual.repositories,
      revenue: { ...actual.repositories.revenue, listMonthlyInvoiceFacts: vi.fn().mockResolvedValue([]), listPaidPaymentFacts: vi.fn().mockResolvedValue([]) },
      reports: { ...actual.repositories.reports, figures: vi.fn().mockResolvedValue({ asAt: '2026-10-01', unbilled: [], contractRows: 0, invoicedBasisRows: 0, netProfit: null }), managementPack: vi.fn().mockResolvedValue(null) },
      financialStatements: { ...actual.repositories.financialStatements, get: vi.fn().mockResolvedValue(null), catalogue: vi.fn().mockResolvedValue([]) },
    },
  };
});

import FinanceHub from './FinanceHub';

const renderHub = () => render(<MemoryRouter><FinanceHub /></MemoryRouter>);

beforeEach(() => {
  r.enabled.mockResolvedValue(true);
  r.toReceive.mockResolvedValue({ rows: [{ id: 'po-1', number: 'PO-1', title: 'Pipe fittings', project_name: 'Project 1', supplier_name: 'Supplier X' }], total: 1 });
});
afterEach(() => { vi.clearAllMocks(); f.off = []; });

describe('the Finance hub orders to receive row', () => {
  it('puts the block in the first row beside Waiting for your decision', async () => {
    renderHub();
    const block = await screen.findByTestId('finance-hub-to-receive');
    const row = screen.getByTestId('finance-hub-first-row');
    expect(row).toContainElement(block);
    expect(row).toContainElement(screen.getByTestId('finance-hub-waiting'));
    expect(await within(block).findByText('PO-1 · Pipe fittings')).toBeInTheDocument();
  });

  it('draws no block, and no message, when order receiving is off', async () => {
    r.enabled.mockResolvedValue(false);
    renderHub();
    await screen.findByTestId('finance-hub-waiting');
    await vi.waitFor(() => expect(screen.queryByTestId('finance-hub-to-receive')).not.toBeInTheDocument());
    expect(screen.queryByText('Nothing is waiting to be received.')).not.toBeInTheDocument();
  });

  it('Waiting for your decision draws at once, even while the receiving switch is still unknown', async () => {
    r.enabled.mockReturnValue(new Promise(() => undefined));
    renderHub();
    expect(await screen.findByTestId('finance-hub-waiting')).toBeInTheDocument();
    // The block holds its place with its own skeleton.
    expect(screen.getByTestId('finance-hub-to-receive')).toBeInTheDocument();
  });

  it("a failed receiving-switch read shows the block's own error with Retry and leaves Waiting standing", async () => {
    r.enabled.mockRejectedValue(new Error('down'));
    renderHub();
    expect(await screen.findByText(/Purchase orders to receive could not be loaded/)).toBeInTheDocument();
    expect(screen.getByTestId('finance-hub-waiting')).toBeInTheDocument();
    expect(r.toReceive).not.toHaveBeenCalled();
  });

  it('draws no block without the stock feature, because its links open the receiving page', async () => {
    f.off = ['stock'];
    renderHub();
    await screen.findByTestId('finance-hub-waiting');
    expect(screen.queryByTestId('finance-hub-to-receive')).not.toBeInTheDocument();
    expect(r.enabled).not.toHaveBeenCalled();
  });

  it('a login the orders read refuses sees no block, no message and no retry', async () => {
    r.toReceive.mockRejectedValue(Object.assign(new Error('refused'), { code: '42501' }));
    renderHub();
    await screen.findByTestId('finance-hub-waiting');
    await vi.waitFor(() => expect(r.toReceive).toHaveBeenCalled());
    await vi.waitFor(() => expect(screen.queryByTestId('finance-hub-to-receive')).not.toBeInTheDocument());
    expect(screen.queryByText('Nothing is waiting to be received.')).not.toBeInTheDocument();
  });

  it('a failed orders read leaves the rest of the page standing', async () => {
    r.toReceive.mockRejectedValue(new Error('down'));
    renderHub();
    expect(await screen.findByText(/Purchase orders to receive could not be loaded/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Receivables by age' })).toBeInTheDocument();
    expect(screen.getByTestId('finance-hub-waiting')).toBeInTheDocument();
  });

  it('names what each age measures', async () => {
    renderHub();
    expect(await screen.findByText('Days past the due date, tax included')).toBeInTheDocument();
    expect(screen.getByText('Days since the supplier invoice was recorded or last updated')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Payables by age' })).toBeInTheDocument();
  });
});
