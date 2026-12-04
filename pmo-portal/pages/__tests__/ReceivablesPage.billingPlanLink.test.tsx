import React from 'react';
import { cleanup, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';

const state = vi.hoisted(() => ({ rows: 0, settings: null as null | { monthlyTarget: number | null; targetCurrency?: string | null; reminderOn: boolean; monthTargets: unknown[] } }));
const position = () => ({
  receivablesCount: 0, receivablesUnknownCount: 0, overdue: [], overdueTotals: {}, overdueUnknownCount: 0,
  drafts: { canApprove: [], awaitingOther: [], all: [] }, toSend: [],
  unappliedPayments: [], unappliedTotals: {}, payables: [], payablesTotals: {}, payablesUnknownCount: 0,
  receivablesAgeing: { IDR: { notDue: 0, noDueDate: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 } },
  receivablesNoDueDateCounts: {}, payablesAgeing: {},
});

vi.mock('@/src/hooks/useBillingEntryLinks', () => ({ useBillingEntryLinks: () => ({ data: { hasPlanCandidates: state.rows > 0, hasBoardClaims: false, hasPlanSettings: Boolean(state.settings && (state.settings.monthlyTarget !== null || state.settings.monthTargets.length > 0 || state.settings.reminderOn)) } }) }));
vi.mock('@/src/hooks/useBillingPlan', () => ({
  useBillingPlanSettings: () => ({ data: state.settings }),
}));
vi.mock('@/src/hooks/useFinancePosition', () => ({
  useFinancePosition: () => ({ position: position(), today: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useIncomingPayments: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/lib/finance/financePosition', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/finance/financePosition')>();
  return { ...actual, buildFinancePosition: () => position() };
});
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrency: () => 'IDR',
  useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/pages/SalesInvoices', () => ({ default: () => null }));
vi.mock('@/pages/IncomingPayments', () => ({ default: () => null }));

import ReceivablesPage from '../finance/ReceivablesPage';

const renderPage = () => render(<FinanceI18nTestProvider><MemoryRouter initialEntries={['/finance/receivables']}><ReceivablesPage /></MemoryRouter></FinanceI18nTestProvider>);

describe('Receivables billing plan link', () => {
  afterEach(() => cleanup());

  it('AC-MBP-017 no link with no settings and no candidate', () => {
    state.rows = 0; state.settings = null;
    renderPage();
    expect(screen.queryByTestId('receivables-billing-plan-link')).toBeNull();
  });
  it('AC-MBP-017 a candidate shows the link to the plan', () => {
    state.rows = 1; state.settings = null;
    renderPage();
    expect(screen.getByTestId('receivables-billing-plan-link').getAttribute('href')).toBe('/finance/billing-plan');
  });
  it('AC-MBP-017 a configured target shows the link even with no candidate', () => {
    state.rows = 0; state.settings = { monthlyTarget: 5000, targetCurrency: 'IDR', reminderOn: false, monthTargets: [] };
    renderPage();
    expect(screen.getByTestId('receivables-billing-plan-link')).toBeTruthy();
  });
});
