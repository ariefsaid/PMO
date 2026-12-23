/**
 * Story 11.3 (epic-ux-hub-order, owner order 21 Dec 2026): the Finance hub opens with its key figure cards,
 * above the fold, then what waits for Finance, then the ageing and the links. Every action and waiting row is kept.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import type { FinancePosition } from '@/src/lib/finance/financePosition';

vi.mock('@/src/hooks/useSetupWorkflows', () => ({ useSetupWorkflows: () => ({ enabled: false, isLoading: false, isError: false, isSaving: false, setEnabled: vi.fn(), refetch: vi.fn() }) }));

const w = vi.hoisted(() => ({ list: { entries: [] as unknown[], count: 0 as number | undefined, isPending: false, isError: false, refetch: () => undefined } }));
vi.mock('@/src/hooks/useHomeNeedsSnapshot', () => ({ useHomeNeedsSnapshot: () => ({ waiting: w.list }) }));
const h = vi.hoisted(() => ({
  figures: vi.fn(),
  monthlyInvoices: vi.fn(),
  paidPayments: vi.fn(),
  managementPack: vi.fn(),
  statementGet: vi.fn(),
  statementCatalogue: vi.fn(),
}));

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }),
}));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, entity: string) => {
    if (entity === 'integration') return action === 'manage';
    if (entity === 'finance' || entity === 'financialStatements') return action === 'view';
    return true;
  },
}));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1' } }) }));
vi.mock('@/src/components/finance/BudgetDraftReview', () => ({ BudgetDraftReview: () => null }));
vi.mock('@/src/components/integrations/InvoicePairReview', () => ({
  InvoicePairReview: () => <section data-testid="invoice-pair-review" />,
}));
vi.mock('@/src/hooks/useFinancePosition', () => ({
  useFinancePosition: () => ({
    position: {
      overdue: [], overdueTotals: {}, overdueUnknownCount: 0,
      receivablesCount: 0, receivablesUnknownCount: 0, drafts: { canApprove: [], awaitingOther: [], all: [] },
      toSend: [], unappliedPayments: [], unappliedTotals: {}, payables: [], payablesTotals: {},
      payablesUnknownCount: 0, receivablesAgeing: {}, payablesAgeing: {},
    } as unknown as FinancePosition,
    today: '2026-11-07',
    isPending: false,
    isError: false,
    retry: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useErpPurchases', () => ({ useErpPurchases: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }),
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
// Only the repository seam is stubbed: the real hooks run, so the narrow read and its absent
// alternatives are what is under test.
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return {
    ...actual,
    repositories: {
      ...actual.repositories,
      revenue: { ...actual.repositories.revenue, listMonthlyInvoiceFacts: h.monthlyInvoices, listPaidPaymentFacts: h.paidPayments },
      reports: { ...actual.repositories.reports, figures: h.figures, managementPack: h.managementPack },
      financialStatements: { ...actual.repositories.financialStatements, get: h.statementGet, catalogue: h.statementCatalogue },
    },
  };
});

import FinanceHub from './FinanceHub';

const entry = (kind: string, id: string, title: string) => ({ key: `${kind}:${id}`, kind, createdAt: '2026-11-18T00:00:00Z', row: { kind, recordId: id, projectId: null, title, createdAt: '2026-11-18T00:00:00Z' } });

const renderHub = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><FinanceHub /></MemoryRouter>
  </QueryClientProvider>,
);

describe('the Finance hub opens with its key figure cards', () => {
  it('shows the figure cards before the waiting block, the attention list, the trend and the ageing', async () => {
    w.list = { ...w.list, count: 1, entries: [entry('daily_report', 'd1', 'WO-7 · Slab')] };
    renderHub();
    const waiting = await screen.findByTestId('finance-hub-waiting');
    const figures = screen.getByRole('region', { name: 'Finance areas' });
    const firstRow = screen.getByTestId('finance-hub-first-row');
    const ageing = screen.getByRole('region', { name: 'Ageing' });
    const follows = (a: HTMLElement, b: HTMLElement) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(figures, waiting)).toBe(true);
    expect(follows(figures, firstRow)).toBe(true);
    expect(follows(waiting, ageing)).toBe(true);
  });

  it('keeps the waiting rows, their count and the link to the inbox', async () => {
    w.list = { ...w.list, count: 1, entries: [entry('daily_report', 'd1', 'WO-7 · Slab')] };
    renderHub();
    const card = await screen.findByTestId('finance-hub-waiting');
    expect(within(card).getByText('Waiting for your decision (1)')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: /All 1 approval/ })).toHaveAttribute('href', '/approvals');
  });
  it('draws the waiting block on the tinted surface and labels the groups: figures, waiting, off track, links', async () => {
    w.list = { ...w.list, count: 1, entries: [entry('daily_report', 'd1', 'WO-7 · Slab')] };
    renderHub();
    const waiting = await screen.findByTestId('finance-hub-waiting');
    expect(waiting.className).toContain('bg-waiting-surface');
    const figures = screen.getByRole('region', { name: 'Finance areas' });
    const offTrack = screen.getByTestId('group-label-off-track');
    const attention = screen.getByRole('region', { name: /Needs attention|Waiting on Finance/ });
    const ageing = screen.getByRole('region', { name: 'Ageing' });
    const links = screen.getByTestId('group-label-links');
    const inOrder = [figures, waiting, offTrack, attention, ageing, links];
    inOrder.slice(1).forEach((el, i) => expect(inOrder[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
    expect(offTrack).toHaveTextContent('Off track');
    expect(links).toHaveTextContent('Links');
  });
});
