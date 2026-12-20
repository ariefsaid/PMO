/**
 * #3392: the Finance page's figures must not wait for the chart library.
 *
 * The revenue trend pulls recharts into the page's module graph. Before this test's fix the
 * static import meant FinanceHub could not mount until that chunk had downloaded, so the
 * primary invoice read (and every figure fed by it) started only afterwards. This test holds
 * the chart component unresolved and requires the receivable figure to be on screen meanwhile,
 * then releases the chart and requires it to arrive — with the card's space already reserved so
 * the page does not jump.
 */
import React from 'react';
import { act, cleanup, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import type { FinancePosition } from '@/src/lib/finance/financePosition';

const startup = vi.hoisted(() => ({ pending: false, positionEnabled: [] as boolean[], budgetMounts: 0 }));

const gate = vi.hoisted(() => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  const state = { released: false, promise, release: () => { state.released = true; resolve(); } };
  return state;
});

vi.mock('@/src/components/finance/FinanceRevenueTrend', () => ({
  default: () => {
    if (!gate.released) throw gate.promise;
    return <div data-testid="finance-chart-loaded">Invoiced and collected · 6 months</div>;
  },
}));

vi.mock('@/src/hooks/useSetupWorkflows', () => ({
  useSetupWorkflows: () => ({ enabled: false, isLoading: false, isError: false, isSaving: false, setEnabled: vi.fn(), refetch: vi.fn() }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }) }));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, entity: string) => {
    if (entity === 'integration') return action === 'manage';
    if (entity === 'finance' || entity === 'financialStatements') return action === 'view';
    return true;
  },
}));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1' } }) }));
vi.mock('@/src/components/finance/BudgetDraftReview', () => ({ BudgetDraftReview: () => { startup.budgetMounts++; return null; } }));
vi.mock('@/src/components/integrations/InvoicePairReview', () => ({ InvoicePairReview: () => <section data-testid="invoice-pair-review" /> }));
vi.mock('@/src/hooks/useFinancePosition', () => ({
  useFinancePosition: (enabled: boolean) => (startup.positionEnabled.push(enabled), ({
    position: {
      overdue: [], overdueTotals: {}, overdueUnknownCount: 0,
      receivablesCount: 1, receivablesUnknownCount: 0, drafts: { canApprove: [], awaitingOther: [], all: [] },
      toSend: [], unappliedPayments: [], unappliedTotals: {}, payables: [], payablesTotals: {},
      payablesUnknownCount: 0,
      receivablesAgeing: { IDR: { notDue: 4_500_000_000, noDueDate: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 } },
      payablesAgeing: {},
    } as unknown as FinancePosition,
    today: '2026-11-07',
    invoicesPending: false,
    invoicesError: false,
    paymentsPending: false,
    paymentsError: false,
    procurementsPending: false,
    procurementsError: false,
    orgDayPending: false,
    orgDayError: false,
    isPending: false,
    isError: false,
    retry: vi.fn(),
  })),
}));
vi.mock('@/src/hooks/useFinanceHubFigures', () => ({ useFinanceHubFigures: () => ({ data: undefined, isPending: startup.pending, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useErpPurchases', () => ({ useErpPurchases: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }),
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useHomeNeedsSnapshot', async () => {
  const { homeNeedsSnapshot, homeNeedsHookFixture } = await import('@/src/test/homeNeedsSnapshot');
  return { useHomeNeedsSnapshot: () => homeNeedsHookFixture(homeNeedsSnapshot()) };
});

import FinanceHub from './FinanceHub';

const renderHub = () => render(<MemoryRouter><FinanceHub /></MemoryRouter>);

beforeEach(() => {
  gate.released = false; startup.pending = false; startup.positionEnabled = []; startup.budgetMounts = 0;
});

afterEach(() => { cleanup(); });

describe('Finance hub first read vs the chart chunk (#3392)', () => {
  it('starts the position read at once but waits for the first figures to paint before other secondary work', async () => {
    startup.pending = true;
    const view = renderHub();
    // E02-REQ-02 (#3617 task D): the position read never waits for the figures read.
    expect(startup.positionEnabled.at(-1)).toBe(true);
    expect(startup.budgetMounts).toBe(0);
    expect(document.querySelector('[data-first-content]')).toHaveAttribute('data-first-content', 'pending');
    startup.pending = false;
    view.rerender(<MemoryRouter><FinanceHub /></MemoryRouter>);
    expect(document.querySelector('[data-first-content]')).toHaveAttribute('data-first-content', 'ready');
    await vi.waitFor(() => expect(startup.budgetMounts).toBeGreaterThan(0));
  });

  it('shows the receivable figure while the chart component is still loading, then the chart', async () => {
    renderHub();

    // The figures are mounted and readable while the chart has not arrived: the tile carries the
    // real receivable amount from the primary invoice read, not a skeleton.
    const receivables = screen.getByRole('link', { name: 'Open Receivables' }).parentElement!;
    expect(receivables).toHaveTextContent(/45,000,000/);

    // The chart's card space is reserved by the fallback — height equal to the chart's own frame —
    // so releasing the chunk does not shift the page under the reader.
    const fallback = screen.getByTestId('finance-revenue-trend-loading');
    expect(fallback).toBeInTheDocument();
    expect(fallback.querySelector('[style*="min-height"]')).not.toBeNull();
    expect(screen.queryByTestId('finance-chart-loaded')).not.toBeInTheDocument();

    await act(async () => { gate.release(); });
    expect(await screen.findByTestId('finance-chart-loaded')).toBeInTheDocument();
    expect(screen.queryByTestId('finance-revenue-trend-loading')).not.toBeInTheDocument();
  });
});
