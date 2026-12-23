import React from 'react';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import { axe } from 'jest-axe';
import 'jest-axe/extend-expect'; // global registration moved out of test/setup.ts (unit-speed #1584)
import type { FinancePosition } from '@/src/lib/finance/financePosition';

vi.mock('@/src/hooks/useSetupWorkflows', () => ({ useSetupWorkflows: () => ({ enabled: state.setupEnabled, isLoading: false, isError: false, isSaving: false, setEnabled: vi.fn(), refetch: vi.fn() }) }));

const state = vi.hoisted(() => ({
  role: 'Finance',
  setupEnabled: false,
  currency: 'IDR',
  position: null as FinancePosition | null,
  financeSources: {
    invoicesPending: false,
    invoicesError: false,
    paymentsPending: false,
    paymentsError: false,
    procurementsPending: false,
    procurementsError: false,
    orgDayPending: false,
    orgDayError: false,
  },
  erp: { isPending: false, isError: false },
  figures: {
    data: undefined as unknown,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
}));

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: state.role, effectiveRole: state.role }),
}));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, entity: string) => {
    if (entity === 'integration') return state.role === 'Admin' && action === 'manage';
    if (entity === 'finance') return ['Finance', 'Executive', 'Admin'].includes(state.role) && (action === 'view' || (action === 'act' && state.role !== 'Executive'));
    return action === 'view' && state.role !== 'Project Manager' && state.role !== 'Engineer';
  },
}));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1' } }) }));
vi.mock('@/src/components/finance/BudgetDraftReview', () => ({ BudgetDraftReview: () => null }));
vi.mock('@/src/components/integrations/InvoicePairReview', () => ({
  InvoicePairReview: ({ orgId }: { orgId?: string }) => <section data-testid="invoice-pair-review">{orgId}</section>,
}));
vi.mock('@/src/hooks/useFinancePosition', () => ({
  useFinancePosition: () => ({
    position: state.position,
    today: '2026-10-27',
    ...state.financeSources,
    isPending: Object.entries(state.financeSources).some(([key, value]) => key.endsWith('Pending') && value),
    isError: Object.entries(state.financeSources).some(([key, value]) => key.endsWith('Error') && value),
    retry: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useErpPurchases', () => ({ useErpPurchases: () => ({ data: [], ...state.erp }) }));
vi.mock('@/src/hooks/useFinanceHubFigures', () => ({
  useFinanceHubFigures: () => state.figures,
}));
vi.mock('@/src/hooks/useManagementPack', () => ({
  useManagementPack: () => ({
    data: { totals: [{ currency: 'IDR', months: ['2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01'].map((month) => ({ month, invoiced: 100_000 })) }] },
    isPending: false, isError: false, refetch: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useRevenue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/hooks/useRevenue')>()),
  useMonthlyInvoiceFacts: () => ({ data: [{ invoice_date: '2026-09-01', currency: 'IDR', net: 1000, recovery: 0 }], isPending: false, isError: false, refetch: vi.fn() }),
  usePaidPaymentFacts: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrencyState: () => ({ currency: state.currency, isResolved: true, isError: false }),
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => ({ data: [{ id: 'project-1', name: 'North delivery', short_name: 'North delivery', pm: { full_name: 'Alex Rivera' } }] }) }));

vi.mock('@/src/hooks/useHomeNeedsSnapshot', async () => {
  const { homeNeedsSnapshot, homeNeedsHookFixture } = await import('@/src/test/homeNeedsSnapshot');
  return { useHomeNeedsSnapshot: () => homeNeedsHookFixture(homeNeedsSnapshot()) };
});

import FinanceHub from './FinanceHub';

function positionFixture(): FinancePosition {
  return {
    overdue: Array.from({ length: 5 }, (_, index) => ({
      invoice: {
        id: `invoice-${index + 1}`, project_id: null, customer_name: `Client ${index + 1}`, si_number: `INV-${index + 1}`,
        invoice_date: '2026-07-15', erp_payment_terms_days: 0, erp_due_date: '2026-07-15', received_date: null,
        amount: 10_000_000, tax_amount: 0, tax_treatment: 'exclusive', currency: 'IDR', status: 'Unpaid', erp_outstanding_amount: 9_000_000,
      } as never,
      daysOverdue: 104 - index,
      outstanding: 900_000_000,
    })),
    overdueTotals: { IDR: 4_500_000_000 },
    overdueUnknownCount: 0,
    receivablesCount: 5, receivablesUnknownCount: 0,
    drafts: { canApprove: [], awaitingOther: [], all: [] },
    toSend: [],
    unappliedPayments: [],
    unappliedTotals: {},
    payables: [{ procurement: { id: 'procurement-1', vendor_id: 'supplier-1', vendor: { name: 'Supplier A' } } as never, ageDays: 100, amount: 6_240_000_000 }],
    payablesTotals: { IDR: 6_240_000_000, USD: 500_000 },
    payablesUnknownCount: 0,
    receivablesAgeing: { IDR: { notDue: 3_820_000_000, noDueDate: 0, d1_30: 1_220_000_000, d31_60: 1_430_000_000, d61_90: 0, over90: 1_850_000_000 } },
    receivablesNoDueDateCounts: {},
    payablesAgeing: { IDR: { d0_30: 2_100_000_000, d31_60: 940_000_000, d61_90: 1_200_000_000, over90: 2_000_000_000 } },
  };
}

function renderHub(role = 'Finance') {
  state.role = role;
  state.position = positionFixture();
  return render(<MemoryRouter><FinanceHub /></MemoryRouter>);
}

beforeEach(() => {
  state.setupEnabled = false;
  state.currency = 'IDR';
  state.position = positionFixture();
  state.financeSources = {
    invoicesPending: false,
    invoicesError: false,
    paymentsPending: false,
    paymentsError: false,
    procurementsPending: false,
    procurementsError: false,
    orgDayPending: false,
    orgDayError: false,
  };
  state.erp = { isPending: false, isError: false };
  state.figures = {
    data: {
      pack: { asAt: '2026-10-01', unbilled: [{ currency: 'IDR', cents: 1_230_000 }, { currency: 'USD', cents: 500_000 }], contractRows: 2, invoicedBasisRows: 2 },
      statement: { unpublished: true, periodStart: null, netProfit: null, currency: null },
    },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  state.role = 'Finance';
  state.setupEnabled = false;
});

describe('Finance hub', () => {
  // The trend is a lazy chunk with the chart library (#3392). Its first transform can take seconds on a
  // busy machine, longer than findBy waits; load it once here so the tests judge the layout, not the transform.
  beforeAll(() => import('@/src/components/finance/FinanceRevenueTrend'), 30_000);
  it('AC-OBS-007 shows opening balances only after the organisation setting is enabled', () => {
    renderHub();
    expect(screen.queryByTestId('finance-hub-opening-balances-link')).not.toBeInTheDocument();
    cleanup();
    state.setupEnabled = true;
    renderHub();
    expect(screen.getByTestId('finance-hub-opening-balances-link')).toHaveAttribute('href', '/finance/opening-balances');
  });

  it('fix-billing item 6: Finance reaches the claims board by step and age in one tap from the Finance page', () => {
    state.position = positionFixture();
    render(<MemoryRouter><FinanceHub /></MemoryRouter>);
    expect(screen.getByTestId('finance-hub-claims-board-link')).toHaveAttribute('href', '/finance/billing-board');
  });

  it('keeps billing destinations together after the figures', () => {
    renderHub();
    const navigation = screen.getByRole('navigation', { name: 'Billing and work' });
    expect(within(navigation).getByRole('link', { name: /Claims board/ })).toHaveAttribute('href', '/finance/billing-board');
    expect(within(navigation).getByRole('link', { name: 'Work in hand' })).toHaveAttribute('href', '/finance/work-in-hand');
  });

  it('shows known zero for no receivables and no supplier invoices', () => {
    state.position = { ...positionFixture(), receivablesCount: 0, receivablesAgeing: {}, payables: [], payablesTotals: {} };
    render(<MemoryRouter><FinanceHub /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Open Receivables' }).parentElement).toHaveTextContent(/IDR\s*0/);
    expect(screen.getByRole('link', { name: 'Open Payables' }).parentElement).toHaveTextContent(/IDR\s*0/);
  });

  it('keeps receivable and payable areas visible while an unrelated payment read is pending', () => {
    state.financeSources.paymentsPending = true;
    renderHub();

    const receivablesTile = screen.getByRole('link', { name: 'Open Receivables' }).parentElement as HTMLElement;
    const payablesTile = screen.getByRole('link', { name: 'Open Payables' }).parentElement as HTMLElement;
    expect(within(receivablesTile).getByText('IDR 83.2M')).toBeInTheDocument();
    expect(within(payablesTile).getByText('IDR 62.4M')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Receivables by age' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Payables by age' })).toBeInTheDocument();
    expect(screen.getByTestId('finance-attention-loading')).toBeInTheDocument();
  });

  it('shows an invoice-read error only on receivables while payables keep their figures', () => {
    state.financeSources.invoicesError = true;
    renderHub();

    const receivablesTile = screen.getByRole('link', { name: 'Open Receivables' }).parentElement as HTMLElement;
    const payablesTile = screen.getByRole('link', { name: 'Open Payables' }).parentElement as HTMLElement;
    expect(receivablesTile).not.toHaveTextContent('IDR 83.2M');
    expect(receivablesTile).not.toHaveTextContent('IDR 0');
    expect(within(payablesTile).getByText('IDR 62.4M')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Receivables by age' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Payables by age' })).toBeInTheDocument();
    expect(screen.getAllByText(/could not be loaded/).length).toBeGreaterThan(0);
  });

  it('keeps receivables visible when the procurement read fails on the payables side', () => {
    state.financeSources.procurementsError = true;
    renderHub();

    const receivablesTile = screen.getByRole('link', { name: 'Open Receivables' }).parentElement as HTMLElement;
    const payablesTile = screen.getByRole('link', { name: 'Open Payables' }).parentElement as HTMLElement;
    expect(within(receivablesTile).getByText('IDR 83.2M')).toBeInTheDocument();
    expect(payablesTile).not.toHaveTextContent('IDR 62.4M');
    expect(payablesTile).not.toHaveTextContent('IDR 0');
    expect(screen.getByRole('region', { name: 'Receivables by age' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Payables by age' })).not.toBeInTheDocument();
    expect(screen.getAllByText(/could not be loaded/).length).toBeGreaterThan(0);
  });

  it('lets receivables finish while linked supplier invoices are still loading', async () => {
    state.erp.isPending = true;
    renderHub();

    const receivablesTile = screen.getByRole('link', { name: 'Open Receivables' }).parentElement as HTMLElement;
    expect(within(receivablesTile).getByText('IDR 83.2M')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Receivables by age' })).toBeInTheDocument();
    // The supplier invoices are read after the first paint: Payables holds back from then on.
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Payables by age' })).not.toBeInTheDocument());
  });

  it('keeps receivables visible and reports the linked supplier invoice error on payables', () => {
    state.erp.isError = true;
    renderHub();

    const receivablesTile = screen.getByRole('link', { name: 'Open Receivables' }).parentElement as HTMLElement;
    const payablesTile = screen.getByRole('link', { name: 'Open Payables' }).parentElement as HTMLElement;
    expect(within(receivablesTile).getByText('IDR 83.2M')).toBeInTheDocument();
    expect(payablesTile).not.toHaveTextContent('IDR 0');
    expect(payablesTile).not.toHaveTextContent('IDR 62.4M');
    expect(screen.getByRole('region', { name: 'Receivables by age' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Ageing' })).toHaveTextContent('could not be loaded');
  });

  it('I2 mounts the invoice pair review on the page Finance lands on, handing it the caller org', async () => {
    renderHub('Finance');
    expect(await screen.findByTestId('invoice-pair-review')).toHaveTextContent('org-1');
  });

  it('F1: shows only known receivable currencies beside the unknown invoice count', () => {
    state.currency = 'USD';
    state.position = {
      ...positionFixture(),
      receivablesAgeing: { IDR: { notDue: 40_000_000, noDueDate: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 } },
      receivablesUnknownCount: 1,
      overdueUnknownCount: 1,
      overdue: [],
    };
    render(<MemoryRouter><FinanceHub /></MemoryRouter>);
    const receivables = screen.getByRole('link', { name: 'Open Receivables' }).parentElement as HTMLElement;
    expect(receivables).toHaveTextContent('IDR 400K');
    expect(receivables).toHaveTextContent('1 balance unknown');
    expect(receivables).not.toHaveTextContent('$0');
    expect(screen.getByRole('region', { name: /Receivables/ })).toHaveTextContent('1 balance unknown');
  });

  it('CV Phase 2: keeps unknown receivable balances on the tile and ageing, not the Waiting on Finance header', () => {
    const invoice = { ...positionFixture().overdue[0]!.invoice, id: 'unknown-invoice', erp_outstanding_amount: null } as never;
    state.position = {
      ...positionFixture(),
      receivablesCount: 1,
      receivablesUnknownCount: 1,
      receivablesAgeing: { IDR: { notDue: 0, noDueDate: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 } },
      overdue: [{ invoice, daysOverdue: 104, outstanding: null }],
      overdueTotals: {},
      overdueUnknownCount: 1,
    };
    state.role = 'Executive';
    render(<MemoryRouter><FinanceHub /></MemoryRouter>);

    expect(screen.getByRole('heading', { name: 'Waiting on Finance' })).toBeInTheDocument();
    const receivables = screen.getByRole('link', { name: 'Open Receivables' }).parentElement as HTMLElement;
    expect(receivables).toHaveTextContent('1 balance unknown');
    expect(screen.getByRole('region', { name: /Receivables/ })).toHaveTextContent('1 balance unknown');

    const attention = screen.getByRole('region', { name: 'Finance attention' });
    expect(within(attention).getByRole('heading', { name: /Overdue/ })).not.toHaveTextContent('balance unknown');
    const row = screen.getByRole('link', { name: /Open Client 1 invoice INV-1/ });
    expect(row).toBeInTheDocument();
    expect(row).not.toHaveTextContent(/balance unknown|—|IDR 0/);
  });

  it('F1: names a wholly unknown balance and keeps a known unbilled zero as zero', async () => {
    state.currency = 'USD';
    state.position = { ...positionFixture(), receivablesAgeing: {}, receivablesUnknownCount: 1, overdueUnknownCount: 1, overdue: [] };
    state.figures.data = {
      pack: { asAt: '2026-10-01', unbilled: [], contractRows: 2, invoicedBasisRows: 2 },
      statement: { unpublished: true, periodStart: null, netProfit: null, currency: null },
    };
    render(<MemoryRouter><FinanceHub /></MemoryRouter>);

    expect(screen.getByRole('link', { name: 'Open Receivables' }).parentElement).toHaveTextContent('—');
    expect(screen.getByRole('link', { name: 'Open Receivables' }).parentElement).toHaveTextContent('Unknown');
    expect(screen.getByText(/invoice balances unknown/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See invoices' })).toHaveAttribute('href', '/finance/receivables');
    expect(screen.getByRole('region', { name: /Receivables/ })).toHaveTextContent('1 balance unknown');
    const unbilled = screen.getByRole('link', { name: 'Open Reports' }).parentElement as HTMLElement;
    expect(unbilled).toHaveTextContent('Done, not yet billed');
    expect(unbilled).toHaveTextContent('$0');
  });

  it('AC-1405-HUB-001: shows whole-unit figures and four linked figure tiles with one caption each', () => {
    renderHub();

    expect(screen.getByRole('heading', { name: 'Finance', level: 1 })).toBeInTheDocument();
    // Intended change (#3358): the heading states the compact total and the word "outstanding"; the exact amount stays on hover.
    expect(screen.getByRole('heading', { name: /Overdue · 5 invoices·\s?IDR\s45M outstanding/ })).toBeInTheDocument();
    expect(screen.queryByText(/\.00\b/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Receivables' })).toHaveAttribute('href', '/finance/receivables');
    expect(screen.getByRole('link', { name: 'Open Payables' })).toHaveAttribute('href', '/finance/payables');
    expect(screen.getByRole('link', { name: 'Open Reports' })).toHaveAttribute('href', '/finance/reports');
    expect(screen.getAllByText('Receivables').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Payables by age').length).toBeGreaterThan(0);
    expect(screen.getByText('through Oct 2026')).toBeInTheDocument();
    // The foreign currency is a separate footer fact, with both amounts available in full.
    const payables = screen.getByRole('link', { name: 'Open Payables' }).parentElement as HTMLElement;
    expect(within(payables).getByText('Owed to suppliers')).toBeInTheDocument();
    const otherCurrency = within(payables).getByText('USD 5K');
    expect(otherCurrency.closest('[data-kpi-footer]')).not.toBeNull();
    expect(otherCurrency).not.toHaveTextContent('+');
    expect(within(payables).getByText('IDR 62,400,000')).toHaveClass('sr-only');
    expect(within(payables).getByText('USD 5,000')).toHaveClass('sr-only');
    const earned = screen.getByRole('link', { name: 'Open Reports' }).parentElement as HTMLElement;
    expect(within(earned).getByText('Done, not yet billed')).toBeInTheDocument();
    const areas = screen.getByRole('region', { name: 'Finance areas' });
    expect(areas).toHaveClass('min-[900px]:grid-cols-4');
    expect(areas.children).toHaveLength(4);
  });

  it('L6: each overdue and supplier figure is shown once on the hub', () => {
    renderHub();
    // Overdue is owned by the attention block; payables by the Payables area card.
    expect(screen.getAllByText(/IDR\s45M outstanding/)).toHaveLength(1);
    expect(screen.getByTitle(/45,000,000/)).toBeInTheDocument();
    expect(screen.getAllByText(/62,400,000/)).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Open Payables' }).parentElement).toHaveTextContent('IDR 62.4M');
    expect(screen.getByText(/1 unpaid supplier invoices?/)).toBeInTheDocument();
  });

  it('F11: figure tiles show short amounts with the exact amount kept for hover and screen readers', () => {
    renderHub();
    const receivables = screen.getByRole('link', { name: 'Open Receivables' }).parentElement as HTMLElement;
    expect(within(receivables).getByText('IDR 83.2M').getAttribute('title')).toMatch(/^IDR\s83,200,000$/);
    expect(within(receivables).getByText('IDR 83,200,000')).toHaveClass('sr-only');
  });

  it('AC-1405-HUB-002: Finance can create an invoice, while Executive stays read-only', () => {
    const finance = renderHub('Finance');
    expect(screen.getByRole('button', { name: /New invoice/ })).toBeInTheDocument();
    finance.unmount();

    renderHub('Executive');
    expect(screen.queryByRole('button', { name: /New invoice/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Finance', level: 1 })).toBeInTheDocument();
  });

  it('AC-1405-HUB-003: keeps area cards, ageing figures and attention content accessible', async () => {
    const { container } = renderHub('Executive');

    expect(screen.getByRole('heading', { name: 'Ageing' })).toBeInTheDocument();
    // The trend is its own chunk (#3392): it arrives a tick after the figures, in the same place.
    const trend = await screen.findByTestId('finance-revenue-trend');
    const ageing = screen.getByRole('region', { name: 'Ageing' });
    expect(ageing.parentElement).toBe(trend.parentElement);
    expect(trend.compareDocumentPosition(ageing) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(ageing.compareDocumentPosition(screen.getByTestId('finance-hub-claims-board-link')) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(screen.getByRole('region', { name: 'Receivables by age' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Payables by age' })).toBeInTheDocument();
    expect(screen.getAllByTestId('ageing-bar-IDR')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: /Waiting on Finance/ })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Finance areas' }).children).toHaveLength(4);
    const firstRow = screen.getByTestId('finance-hub-first-row');
    const [left] = Array.from(firstRow.children) as HTMLElement[];
    // The picture's order: the first row holds waiting and orders to receive; Off track follows it, full width.
    const attention = screen.getByRole('region', { name: 'Finance attention' });
    const waiting = screen.getByTestId('finance-hub-waiting');
    expect(waiting.compareDocumentPosition(attention) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(left).toContainElement(waiting);
    expect(firstRow).not.toContainElement(attention);
    expect(firstRow.compareDocumentPosition(attention) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(screen.getByRole('region', { name: 'Finance areas' }).compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(firstRow.compareDocumentPosition(trend) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(ageing.parentElement).toBe(trend.parentElement);
    expect(attention).toHaveClass('gap-0');
    expect(within(trend).getByText('Invoiced, excl. tax')).toBeInTheDocument();
    expect(within(trend).getByText('Collected')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    expect(within(screen.getByRole('region', { name: 'Receivables by age' })).getByText(/38[,.]?200[,.]?000/)).toBeInTheDocument();
  });

  it('AC-1405-HUB-005: Executive sees no finance action controls while the read-only waiting list remains visible', () => {
    renderHub('Executive');

    expect(screen.getByRole('heading', { name: 'Waiting on Finance' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New invoice|Review|Record delivery|Apply|Open payables/ })).not.toBeInTheDocument();
  });

  it('AC-1405-HUB-006: no statement catalogue states the reason once, shows no placeholder value, and does not spin', async () => {
    renderHub();

    expect(screen.getByRole('link', { name: 'Open Statements' }).parentElement).toHaveTextContent('—');
    expect(screen.getByRole('link', { name: 'Open Statements' }).parentElement).toHaveTextContent('Unknown');
    expect(screen.queryByText('Not available yet')).not.toBeInTheDocument();
    const hidden = screen.getByTestId('figures-hidden');
    expect(hidden).toHaveTextContent('1 figure');
    expect(screen.getAllByText(/accounting disconnected/i)).toHaveLength(1);
  });

  it('C4: with no statement yet, an Admin gets the link to where statements are set up', async () => {
    renderHub('Admin');
    expect(screen.getByRole('link', { name: 'Set up' })).toHaveAttribute('href', '/administration/integrations');
  });

  it('C4: with no statement yet, Finance gets no link to a setup page it cannot open', async () => {
    renderHub('Finance');
    expect(screen.queryByRole('link', { name: 'Set up' })).not.toBeInTheDocument();
  });

  it('L12(b): the hub ageing counts a supplier invoice with an unknown balance in its age group', () => {
    state.role = 'Finance';
    const position = positionFixture();
    position.payables = [{ procurement: { id: 'procurement-2', vendor_id: 'supplier-2', currency: 'IDR', vendor: { name: 'Supplier B' } } as never, ageDays: 101, amount: null }, ...position.payables];
    position.payablesUnknownCount = 1;
    state.position = position;
    render(<MemoryRouter><FinanceHub /></MemoryRouter>);
    const ageing = screen.getByRole('region', { name: 'Payables by age' });
    expect(within(ageing).getByTestId('ageing-bucket-IDR-over90')).toHaveTextContent('+ 1 balance unknown');
  });

  it('G1c/F7: places an unknown overdue receivable in its due-date bucket without inventing a value', () => {
    const position = positionFixture();
    position.receivablesCount = 2;
    position.receivablesUnknownCount = 1;
    position.receivablesAgeing = { IDR: { notDue: 40_000_000, noDueDate: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 } };
    position.overdueUnknownCount = 1;
    position.overdue = [{
      invoice: { ...position.overdue[0]!.invoice, id: 'unknown-overdue', erp_outstanding_amount: null } as never,
      daysOverdue: 120,
      outstanding: null,
    }];
    state.position = position;
    state.role = 'Executive';
    render(<MemoryRouter><FinanceHub /></MemoryRouter>);

    const receivables = screen.getByRole('region', { name: 'Receivables by age' });
    expect(within(receivables).getByTestId('ageing-bucket-IDR-notDue')).toHaveTextContent('IDR 400,000');
    const over90 = within(receivables).getByTestId('ageing-bucket-IDR-over90');
    expect(over90).toHaveTextContent('1 balance unknown');
    expect(over90).not.toHaveTextContent('IDR 0');
    expect(within(receivables).getAllByText('1 balance unknown')).toHaveLength(1);
  });

  it('F8: keeps a known balance with no due date in its own counted bucket and preserves the receivable total', () => {
    const position = positionFixture();
    position.receivablesCount = 1;
    position.receivablesAgeing = { IDR: { notDue: 0, noDueDate: 10_000, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 } };
    position.receivablesNoDueDateCounts = { IDR: 1 };
    position.overdue = [];
    state.position = position;
    state.role = 'Executive';
    render(<MemoryRouter><FinanceHub /></MemoryRouter>);

    const receivables = screen.getByRole('region', { name: 'Receivables by age' });
    const noDueDate = within(receivables).getByTestId('ageing-bucket-IDR-noDueDate');
    expect(noDueDate).toHaveTextContent('No due date');
    expect(noDueDate).toHaveTextContent('1 invoice');
    expect(noDueDate).toHaveTextContent('IDR 100');
    expect(within(receivables).getByTestId('ageing-bucket-IDR-notDue')).toHaveTextContent('IDR 0');
    expect(screen.getByRole('link', { name: 'Open Receivables' }).parentElement).toHaveTextContent('IDR 100');
  });

  it('F6: each ageing chart uses its own currency total and zero buckets recede visually', () => {
    const position = positionFixture();
    position.receivablesAgeing = { IDR: { notDue: 100, noDueDate: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 } };
    position.payablesAgeing = { IDR: { d0_30: 1_000_000, d31_60: 0, d61_90: 0, over90: 0 } };
    state.position = position;
    state.role = 'Executive';
    render(<MemoryRouter><FinanceHub /></MemoryRouter>);

    const receivables = screen.getByRole('region', { name: 'Receivables by age' });
    const payables = screen.getByRole('region', { name: 'Payables by age' });
    expect(within(receivables).getByTestId('ageing-bar-IDR')).toHaveAttribute('data-scale-max', '100');
    expect(within(payables).getByTestId('ageing-bar-IDR')).toHaveAttribute('data-scale-max', '1000000');
    const zeroBucket = within(receivables).getByTestId('ageing-bucket-IDR-d1_30').querySelector('[data-figure-tier]');
    const positiveBucket = within(receivables).getByTestId('ageing-bucket-IDR-notDue').querySelector('[data-figure-tier]');
    expect(zeroBucket).toHaveClass('text-muted-foreground');
    expect(zeroBucket).not.toHaveClass('font-semibold');
    expect(positiveBucket).not.toHaveClass('text-muted-foreground');
  });

  it('AC-1405-HUB-007: figure read errors offer a retry action', () => {
    const refetch = vi.fn();
    state.figures = { data: undefined, isPending: false, isError: true, refetch };
    renderHub();

    screen.getAllByRole('button', { name: 'Retry' }).forEach((button) => button.click());
    expect(refetch).toHaveBeenCalled();
  });

  it.each(['Project Manager', 'Engineer'])('AC-1405-HUB-004: %s deep links receive AccessDenied', (role) => {
    renderHub(role);
    expect(screen.getByRole('region')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Receivables' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New invoice/ })).not.toBeInTheDocument();
  });
});

it("#2438 failed reads offer one retry per notice without loading placeholders or stale captions", () => {
  state.financeSources.invoicesError = true;
  state.financeSources.procurementsError = true;
  state.financeSources.paymentsPending = true;
  state.financeSources.orgDayPending = true;
  state.figures.isError = true;
  state.figures.isPending = true;
  renderHub();
  expect(screen.queryByTestId("finance-attention-loading")).not.toBeInTheDocument();
  expect(screen.queryAllByTestId("kpi-skeleton")).toHaveLength(0);
  expect(screen.queryByText("unpaid", { exact: true })).not.toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: 'Ageing' })).getAllByRole('alert')).toHaveLength(2);
  for (const alert of screen.getAllByRole("alert")) {
    expect(within(alert).getAllByRole("button", { name: "Retry" })).toHaveLength(1);
  }
});
