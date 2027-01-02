/**
 * Ported from the deleted ExecutiveDashboard.{honesty,mobile}.test.tsx: money honesty on the
 * company figures, asserted through the real figure hook (only the data sources are stubbed).
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, beforeAll } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import idDashboard from '../../../../../public/locales/id/dashboard.json';
import idFinanceHub from '../../../../../public/locales/id/financeHub.json';
import { buildManagementPack } from '@/src/lib/reports/managementPack';
import type { ManagementPackFacts, PackFactsProject } from '@/src/lib/db/managementPack';
import { getActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

const base = {
  active_projects: 2,
  active_delivery_projects: 2,
  risk_unchecked_projects: 0,
  total_contract_value: 8_000_000,
  on_hand_value: 8_000_000,
  on_hand_contract_remaining: 6_000_000,
  on_hand_realized_margin: 1_000_000,
  on_hand_realized_margin_by_currency: [{ currency: 'USD', known_amount: 1_000_000, known_billed_revenue: 8_000_000, unknown_projects: 0 }],
  on_hand_value_by_currency: [{ currency: 'USD', contract_value: 8_000_000, actual_known: 2_000_000, contract_remaining: 6_000_000, actual_coverage_count: 2, actual_coverage_total: 2, realized_margin_known: 1_000_000, unknown_projects: 0 }],
  on_hand_actual_coverage_count: 2,
  on_hand_actual_coverage_total: 2,
  pipeline_weighted_value: 800_000,
  pipeline_projected_margin: 0.2,
  pipeline_total_value: 2_000_000,
  pipeline_total_value_by_currency: [{ currency: 'USD', total_value: 2_000_000, weighted_value: 800_000, forecast_margin: 0.2, no_active_budget: 0 }],
  projects_at_risk: 0,
  projects_by_status: [{ status: 'Ongoing Project', count: 2 }],
  procurements_by_status: [],
  top_projects: [],
};
const h = vi.hoisted(() => ({ pipeline: null as unknown, budgetReviewHangs: false, budgetReview: [] as unknown[], budgetReviewFails: false, dash: null as unknown, win: null as unknown, pack: null as unknown, loss: null as unknown, delivery: {} as Record<string, number>, projectsPending: false, invoices: [] as unknown[] }));
const exportXlsx = vi.hoisted(() => vi.fn());
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx, busy: false }) }));
const attn = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, name, short_name: null, client_name: null, contract_value: 100, currency: 'USD', budget: null, spent: null, actual_complete: true, actual_currency: 'USD', budget_currency: 'USD',
  status: 'Ongoing Project', attention_signals: 0, overdue_items: 0, overdue_tasks: 0, overdue_milestones: 0, overdue_invoices: 0, waiting_approvals: 0, over_budget: false, budget_used_ratio: null, ...over,
});

vi.mock("@/src/hooks/useHomeNeedsSnapshot", async () => {
  const { homeNeedsSnapshot, homeNeedsHookFixture } = await import("@/src/test/homeNeedsSnapshot");
  return { useHomeNeedsSnapshot: () => homeNeedsHookFixture(homeNeedsSnapshot({ dashboard: h.dash, salesInvoices: h.invoices, budgetReview: h.budgetReview }, h.budgetReviewFails ? ["budgetReview"] : []), h.budgetReviewHangs ? ["budgetReview"] : []) };
});

// Ready to pay / payables ageing read linked accounting documents (L12); none linked here.
vi.mock('@/src/hooks/useErpPurchases', () => ({ useErpPurchases: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({
  useUnbilledWorkOrders: () => ({ data: { totals: [], incompleteCount: 0 }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrency: () => 'USD',
  useOrgCurrencyState: () => ({ currency: 'USD', isResolved: true, isError: false }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useOverdueInvoiceFacts: () => ({ data: h.invoices, isPending: false, isError: false, refetch: vi.fn() }),
  useIncomingPayments: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  usePaidPaymentFacts: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useHasAnySalesInvoice: () => ({ data: false, isPending: false, isError: false, refetch: vi.fn() }),
  useHasAnyIncomingPayment: () => ({ data: false, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useInvoicesAwaitingViewer', () => ({
  useInvoicesAwaitingViewer: () => ({ rows: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useManagementPack', () => ({
  useManagementPack: () => ({ data: h.pack, isPending: false, isError: false, refetch: vi.fn() }),
}));
// The needs-you hook reads the same dashboard RPC directly; serve it the same fixture.
vi.mock('@/src/lib/db/dashboard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/db/dashboard')>()),
  getExecutiveDashboard: async () => h.dash,
  // Never resolves when set: a slow read the finding line does not depend on.
  getFinanceBudgetReview: () => (h.budgetReviewHangs ? new Promise(() => {}) : Promise.resolve([])),
}));
vi.mock('@/src/hooks/useDashboard', () => ({
  useDashboard: () => ({ data: h.dash, isPending: false, isError: false, refetch: vi.fn() }),
  usePMDashboardProjects: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useFinanceBudgetReview: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useSalesPipeline: () => ({ data: h.pipeline, isPending: false, isError: false, refetch: vi.fn() }),
  useWinRate: () => ({ data: h.win, isPending: false, isError: false, refetch: vi.fn() }),
  useLossBreakdown: () => ({ data: h.loss, isPending: h.loss === null, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({ useProjectManagementOverview: () => ({ data: [], isPending: false, isError: false }), useProjectsDeliverySummary: () => ({ data: {}, isPending: false, isError: false }),
  useProjectsDelivery: () => ({ data: h.delivery, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProcurements', async () => (await import('@/src/test/supplierTotalsFromRows')).withSupplierTotals({ useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useErpSnapshots', () => ({
  useActualsSnapshot: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useApAgingSnapshot: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useArAgingSnapshot: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectIdentity: () => ({ data: [] }), useProjects: () => ({ data: h.projectsPending ? undefined : [], isPending: h.projectsPending, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Executive' }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Executive', realRole: 'Executive' }) }));

import { CompanyDashboard } from './CompanyDashboard';

// The dashboard loads its tables and chart cards on use; load them once so the first render settles in a tick.
beforeAll(async () => {
  await Promise.all([import('./ProjectHealthTable'), import('./ProjectPortfolioTable'), import('./FinanceBlocks'), import('./OverdueClientsTable'), import('./OverviewCards'), import('./FinancesCard')]);
}, 60_000);

const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
};
const renderDashboard = (role: 'Executive' | 'Finance' = 'Executive') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><LocationProbe /><ToastProvider><CompanyDashboard role={role} /></ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);
const renderExec = () => renderDashboard('Executive');

const figures = () => screen.getByRole('region', { name: /Company figures|Angka perusahaan/ });
const tile = (label: string) => {
  const element = within(figures()).getByText(label, { exact: true }).closest('div.flex-col');
  expect(element).toBeTruthy();
  return element as HTMLElement;
};

beforeEach(() => {
  h.dash = { ...base };
  h.pipeline = { stages: [], projects: [] };
  h.win = null;
  h.pack = { months: [], rows: [], totals: [] };
  h.loss = null;
  h.delivery = {};
  h.projectsPending = false;
  h.invoices = [];
  h.budgetReviewHangs = false;
  h.budgetReview = [];
  h.budgetReviewFails = false;
  exportXlsx.mockClear();
  localStorage.removeItem('home-layout');
});
afterEach(async () => { await act(async () => { await i18next.changeLanguage('en'); }); });

describe('company figures honesty (AC-IXD-DASH-002, mixed currency)', () => {
  it('Finance opens an over-budget project directly on its Budget tab from Project health', async () => {
    h.dash = {
      ...base,
      attention_projects: [attn('p1', 'Over-budget project', {
        budget: 100,
        spent: 120,
        over_budget: true,
        budget_used_ratio: 1.2,
      })],
    };

    // The table is a lazy chunk: load it before the render so the default wait only covers the render.
    await import('./ProjectHealthTable');
    renderDashboard('Finance');

    expect(within((await screen.findByTestId('project-health'))).getByRole('link', { name: /Over-budget project/ }))
      .toHaveAttribute('href', '/projects/p1/budget');
  });

  it('Project health draws budget against actual spending per project, with the share delivered and the contract as a quiet figure', async () => {
    h.dash = {
      ...base,
      attention_projects: [attn('p1', 'River project', { budget: 1_500_000, spent: 900_000, contract_value: 2_000_000 })],
    };
    h.delivery = { p1: 51 };
    renderExec();
    // The project is one table row: its facts sit in the row's cells, the contract under the Contract column.
    const health = within((await screen.findByTestId('project-health')));
    const row = health.getByRole('row', { name: /River project/ });
    expect(row).toHaveTextContent('$900K of $1.5M');
    expect(row).toHaveTextContent('Delivery51%');
    expect(health.getByRole('columnheader', { name: 'Contract' })).toBeInTheDocument();
    expect(within(row).getByText('$2M')).toBeInTheDocument();
    // Spent 60% of budget: the spent bar is the plain colour (orange starts at 90%, red over 100%).
    expect(within(row).getByTestId('health-spent-fill')).toHaveAttribute('data-tone', 'blue');
  });

  it('a project with no spending recorded keeps its budget track, says so in words, and is never drawn as zero spent', async () => {
    h.dash = { ...base, attention_projects: [attn('p1', 'Quiet project', { budget: 500_000, spent: null, actual_complete: false })] };
    renderExec();
    const row = within((await screen.findByTestId('project-health'))).getByRole('row', { name: /Quiet project/ });
    expect(row).toHaveTextContent('Spending not known · $500K budget');
    expect(row).not.toHaveTextContent('$0 spent');
  });

  it('AC-IXD-DASH-002: no figure carries the ambiguous "Projected margin" name; forecast margin appears once, on the weighted pipeline', async () => {
    renderExec();
    expect(screen.queryByText(/^Projected margin$/i)).not.toBeInTheDocument();
    expect(await screen.findAllByText(/Forecast margin/)).toHaveLength(1);
    expect(screen.getByText('Weighted pipeline').parentElement).toHaveTextContent('Forecast margin: 20.0%');
  });

  it('AC-1414: known margin on billed work is the known amount; it is drawn only when the accounting source provides one', () => {
    h.dash = {
      ...base,
      on_hand_realized_margin_by_currency: [
        { currency: 'USD', known_amount: 1_000_000, known_billed_revenue: 8_000_000, unknown_projects: 1 },
      ],
    };
    const { unmount } = renderExec();
    const margin = screen.getByTestId('health-known-margin');
    expect(margin).toHaveTextContent('Known margin on billed work');
    expect(margin).toHaveTextContent('$1M');
    expect(margin.querySelector('[title="$1,000,000"]')).not.toBeNull();
    unmount();

    h.dash = { ...base, on_hand_realized_margin: null, on_hand_realized_margin_by_currency: [{ currency: 'USD', known_amount: null, known_billed_revenue: null, unknown_projects: 2 }] };
    renderExec();
    expect(screen.queryByTestId('health-known-margin')).not.toBeInTheDocument();
  });

  it('AC-RD-SPEND-001: Contract on hand states the contract total only, never a remaining or "left" figure that could hide missing actuals', () => {
    h.dash = { ...base, on_hand_actual_coverage_count: 1, on_hand_actual_coverage_total: 2 };
    renderExec();
    const contract = tile('Contract on hand');
    expect(contract).toHaveTextContent('$8M');
    expect(contract).not.toHaveTextContent(/left|remaining|partial/i);
  });

  it('AC-IXD-DASH-W5-C2A: Contract on hand counts the same on-hand projects it sums, and opens them', () => {
    h.dash = { ...base };
  h.pipeline = { stages: [], projects: [] };
    renderExec();
    expect(tile('Contract on hand')).toHaveTextContent('2 with a signed contract');
    const link = within(figures()).getByRole('link', { name: /Contract on hand · excl\. tax/ });
    expect(link).toHaveAttribute('href', '/projects?filter=on-hand');
    fireEvent.click(link);
    expect(screen.getByTestId('location')).toHaveTextContent('/projects?filter=on-hand');
  });

  it('AC-2077 dashboard figure help opens without following the linked figure', () => {
    h.dash = { ...base };
    renderExec();
    const figure = within(figures()).getByRole('link', { name: /Contract on hand · excl\. tax/ });
    expect(figure).toHaveAttribute('href', '/projects?filter=on-hand');

    fireEvent.click(screen.getByRole('button', { name: 'About Dashboard' }));

    expect(screen.getByTestId('figure-help-list')).toHaveTextContent('Sum of contract values for delivery work');
    expect(screen.getByTestId('location')).toHaveTextContent('/');
  });

  it('AC-IXD-DASH-W5-C2A: the caption counts every on-hand state the figure sums (ongoing, on hold, close-out, won pending kickoff), never leads', () => {
    h.dash = { ...base, active_projects: 1, projects_by_status: [
      { status: 'Ongoing Project', count: 1 }, { status: 'Close Out', count: 2 }, { status: 'On Hold', count: 1 }, { status: 'Won, Pending KoM', count: 1 }, { status: 'Leads', count: 9 },
    ] };
    renderExec();
    expect(tile('Contract on hand')).toHaveTextContent('5 with a signed contract');
  });

  it('AC-UXA-003: labels the Ongoing project count in Bahasa and links to that set', async () => {
    i18next.addResourceBundle('id', 'dashboard', idDashboard, true, true);
    await act(async () => { await i18next.changeLanguage('id'); });
    h.dash = { ...base, active_projects: 2 };
    renderExec();
    expect(tile('Kontrak berjalan')).toHaveTextContent('di luar pajak');
    expect(tile('Kontrak berjalan')).toHaveTextContent('2 dengan kontrak ditandatangani');
    expect(within(figures()).getByRole('link', { name: /Kontrak berjalan · di luar pajak/ })).toHaveAttribute('href', '/projects?filter=on-hand');
  });

  it('AC-FAA-010 keeps a long Indonesian contract figure, its tax basis and exact amount together', async () => {
    const previous = getActiveLocale();
    i18next.addResourceBundle('id', 'dashboard', idDashboard, true, true);
    await act(async () => { await i18next.changeLanguage('id'); });
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' });
    try {
      h.dash = {
        ...base,
        on_hand_value: 33_050_000,
        on_hand_value_by_currency: [{ ...base.on_hand_value_by_currency[0], contract_value: 33_050_000 }],
      };
      renderExec();
      const label = within(figures()).getByText('Kontrak berjalan', { exact: true });
      const contractTile = label.closest('[data-kpi-tile]');
      expect(contractTile).not.toBeNull();
      expect(within(contractTile as HTMLElement).getByText('di luar pajak', { exact: true })).toBeVisible();
      expect(within(contractTile as HTMLElement).getByRole('link', { name: 'Kontrak berjalan · di luar pajak' })).toHaveAttribute('href', '/projects?filter=on-hand');
      expect(within(contractTile as HTMLElement).getByTitle('US$33.050.000')).toHaveTextContent('US$33,1 jt');
    } finally { setActiveLocale(previous); }
  });

  it('AC-RD-RISK-001: unbudgeted active projects are named once, in the page\'s Why list with a link, so no off-track project is not read as all clear', async () => {
    h.dash = { ...base, risk_unchecked_projects: 2 };
    renderExec();
    const notice = /Budget check unavailable for 2 projects/;
    expect(await screen.findByText(notice)).toBeInTheDocument();
    expect(screen.getAllByText(notice)).toHaveLength(1);
    const link = screen.getByRole('link', { name: 'Open projects' });
    expect(link).toHaveAttribute('href', '/projects');
    fireEvent.click(link);
    expect(screen.getByTestId('location')).toHaveTextContent('/projects');
  });

  it('Project health names each non-zero need in words, overdue and late in red, approvals not; zero needs are not printed', async () => {
    h.dash = { ...base, attention_projects: [attn('p1', 'Project One', { attention_signals: 2, overdue_items: 3, overdue_tasks: 2, overdue_milestones: 1, overdue_invoices: 3, waiting_approvals: 1 })] };
    renderExec();
    const wrong = within((await screen.findByTestId('project-health'))).getByTestId('health-wrong');
    const tone = (text: string) => within(wrong).getByText(text).closest('[data-testid="health-fact"]')?.getAttribute('data-tone');
    expect(tone('2 tasks overdue')).toBe('red');
    expect(tone('1 phase late')).toBe('red');
    expect(tone('3 invoices overdue')).toBe('red');
    expect(tone('1 awaiting approval')).toBe('grey');
    expect(wrong).not.toHaveTextContent(/0 invoices overdue/);
  });

  it('F2: an overdue-task count that is unknown is never printed as 0', async () => {
    h.dash = { ...base, attention_projects: [attn('p1', 'Project One', { overdue_tasks: null as unknown as number, overdue_milestones: 1, attention_signals: 1, overdue_items: 1 })] };
    renderExec();
    const health = (await screen.findByTestId('project-health'));
    expect(health).not.toHaveTextContent(/0 tasks? overdue/);
    expect(health).toHaveTextContent('1 phase late');
  });

  it('F1: "All N projects" never reads "All 0 projects" while the project list is loading', () => {
    h.projectsPending = true;
    renderExec();
    expect(screen.queryByText(/All 0 projects/)).not.toBeInTheDocument();
  });

  it('Project health lists projects worst first, off-track before the rest', async () => {
    h.dash = {
      ...base,
      attention_projects: [
        attn('p1', 'Calm project'),
        attn('p2', 'Late project', { attention_signals: 1, overdue_items: 4, overdue_milestones: 4 }),
        attn('p3', 'Worse project', { attention_signals: 2, overdue_items: 2, overdue_tasks: 2, over_budget: true }),
      ],
    };
    renderExec();
    const names = within((await screen.findByTestId('project-health'))).getAllByRole('link').filter((link) => /^\/projects\/p\d$/.test(link.getAttribute('href') ?? '')).map((link) => link.textContent ?? '');
    expect(names.map((name) => name.match(/(Calm|Late|Worse) project/)?.[0])).toEqual(['Worse project', 'Late project', 'Calm project']);
  });

  it('the finding line names the operations fact, the finance fact and what waits, each linked', async () => {
    h.dash = { ...base, active_delivery_projects: 11, attention_projects: [attn('p1', 'Late project', { attention_signals: 1, overdue_items: 1, overdue_milestones: 1 }), attn('p2', 'Calm project')] };
    renderExec();
    const finding = screen.getByTestId('home-finding');
    expect(within(finding).getByRole('link', { name: '1 of 11 active projects off track' })).toHaveAttribute('href', '/projects');
    expect(await within(finding).findByRole('link', { name: 'No client invoice overdue' })).toHaveAttribute('href', '/finance/receivables?overdue=true');
  });

  it('the operations and overdue clauses open the projects list and overdue receivables', () => {
    h.dash = { ...base, active_delivery_projects: 2, attention_projects: [attn('p1', 'Late project', { attention_signals: 1, overdue_items: 1 })] };
    h.invoices = [{ id: 'i1', status: 'Unpaid', currency: 'USD', invoice_date: '2026-06-01', erp_due_date: '2026-06-29', received_date: null, erp_outstanding_amount: 100_000, erp_payment_terms_days: 30 }];
    renderExec();
    const finding = screen.getByTestId('home-finding');
    const operations = within(finding).getByRole('link', { name: /active projects off track/ });
    const overdue = within(finding).getByRole('link', { name: /client invoice overdue/ });

    fireEvent.click(operations);
    expect(screen.getByTestId('location')).toHaveTextContent('/projects');
    fireEvent.click(overdue);
    expect(screen.getByTestId('location')).toHaveTextContent('/finance/receivables?overdue=true');
  });

  it('the off-track finding count matches the projects shown in the focused list', () => {
    h.dash = {
      ...base,
      active_delivery_projects: 2,
      attention_projects: [
        attn('p1', 'Late project', { attention_signals: 1, overdue_items: 1, overdue_tasks: 1 }),
        attn('p2', 'Aggregate-only project', { attention_signals: 1, overdue_items: 1 }),
      ],
    };

    const { unmount } = renderExec();
    const finding = within(screen.getByTestId('home-finding')).getByRole('link', { name: '2 of 2 active projects off track' });
    expect(finding).toHaveAttribute('href', '/projects');
    const findingCount = Number(finding.textContent?.match(/^\d+/)?.[0]);
    unmount();

    localStorage.setItem('home-layout', 'focused');
    const { unmount: unmountFocused } = renderExec();
    const projects = within(screen.getByTestId('project-rows'))
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('/projects/'));
    expect(projects).toHaveLength(findingCount);
    expect(projects.map((link) => link.getAttribute('href'))).toEqual(['/projects/p1', '/projects/p2']);
    unmountFocused();
  });

  it('the finance clause waits only on its own invoices read: a slow unrelated read never drops it from the finding line', async () => {
    h.budgetReviewHangs = true;
    renderExec();
    const finding = screen.getByTestId('home-finding');
    expect(await within(finding).findByRole('link', { name: 'No client invoice overdue' })).toHaveAttribute('href', '/finance/receivables?overdue=true');
  });

  it('shows mixed-currency contract on hand per currency, never as a blend or "USD $", with the exact amounts kept', () => {
    h.dash = {
      ...base,
      on_hand_value: null,
      on_hand_contract_remaining: null,
      on_hand_value_by_currency: [
        { currency: 'IDR', contract_value: 2_000_000_000, actual_known: 1_200_000_000, contract_remaining: 800_000_000, actual_coverage_count: 2, actual_coverage_total: 2, realized_margin_known: 100_000_000, unknown_projects: 0 },
        { currency: 'USD', contract_value: 1_000_000, actual_known: null, contract_remaining: null, actual_coverage_count: 0, actual_coverage_total: 2, realized_margin_known: null, unknown_projects: 1 },
      ],
    };
    renderExec();
    const contract = tile('Contract on hand');
    expect(contract).toHaveTextContent('IDR 2B');
    expect(contract).toHaveTextContent('$1M');
    expect(contract).not.toHaveTextContent(/USD\s*\$/);
    expect(contract).not.toHaveTextContent(/2,001,000,000|2\.001/);
    // The exact amounts stay available (hover / screen reader).
    expect(contract).toHaveTextContent(/2,000,000,000/);
    expect(contract).toHaveTextContent(/1,000,000/);
    expect(contract).not.toHaveTextContent(/\$0\b/);
  });

  it('L6: Won reads "Won · 3" with "$14.4M" once, in the Sales card, with no second "3 projects won" line', () => {
    h.win = { wins_count: 3, losses_count: 2, wins_value: 14_400_000, losses_value: 0, win_rate_count: 0.6, win_rate_value: 0.5, value_by_currency: [{ currency: 'USD', wins_value: 14_400_000, losses_value: 0 }] };
    renderExec();
    const won = screen.getByRole('button', { name: /Won · 3/ });
    expect(won).toHaveTextContent('$14.4M');
    expect(screen.queryByText(/projects? won/)).not.toBeInTheDocument();
  });

  it('L2: Invoiced puts one currency per line, the organisation currency first', () => {
    // January of the year of the mocked organisation day (2026-10-27): it sits inside the year to date.
    const january = '2026-01';
    h.pack = { months: [{ month: january }], rows: [], totals: [
      { currency: 'IDR', months: [{ month: january, invoiced: 11_470_000_000 }] },
      { currency: 'USD', months: [{ month: january, invoiced: 1_180_000_000 }] },
    ] };
    renderExec();
    const invoiced = tile('Invoiced');
    const lines = within(invoiced).getAllByText(/115M|11\.8M/).filter((line) => line.children.length === 0);
    expect(lines.map((line) => line.textContent?.replace(/\u00a0/g, ' '))).toEqual(['$11.8M', '+ IDR 115M']);
    expect(invoiced.querySelector('[title="$11,800,000"]')).not.toBeNull();
    expect(invoiced.querySelector('[title="IDR\u00a0114,700,000"]')).not.toBeNull();
  });

  it('Finances: owed to us is the known total split into not yet due and overdue, with one line of counts; an unknown balance is named there, never added', async () => {
    h.invoices = [
      { id: 'i1', status: 'Unpaid', currency: 'USD', invoice_date: '2026-10-20', erp_due_date: '2026-11-19', received_date: null, erp_outstanding_amount: 300_000, erp_payment_terms_days: 30 },
      { id: 'i2', status: 'Unpaid', currency: 'USD', invoice_date: '2026-06-01', erp_due_date: '2026-06-29', received_date: null, erp_outstanding_amount: 100_000, erp_payment_terms_days: 30 },
      { id: 'i3', status: 'Unpaid', currency: 'USD', invoice_date: '2026-09-01', erp_due_date: '2026-09-30', received_date: null, erp_outstanding_amount: null, erp_payment_terms_days: 30 },
    ];
    renderExec();
    const owed = (await screen.findByTestId('owed-to-us'));
    expect(owed).toHaveTextContent('$400K');
    expect(owed).toHaveTextContent('Not yet due $300K');
    expect(owed).toHaveTextContent('Overdue $100K');
    // 2026-06-29 to the org day 2026-10-27 is 120 days.
    expect(owed).toHaveTextContent('3 invoices · oldest 120 days overdue');
    expect(within(owed).getAllByText('1 balance unknown, not in the total')).toHaveLength(1);
    const notDue = within(owed).getByTestId('owed-to-us-not-due');
    const late = within(owed).getByTestId('owed-to-us-overdue');
    // Each painted side carries its share of the known total: 300K of 400K, 100K of 400K.
    expect(notDue).toHaveAttribute('data-share', '0.75');
    expect(late).toHaveAttribute('data-share', '0.25');
    expect(within(screen.getByTestId('finances')).getByRole('link', { name: /Open receivables/ })).toHaveAttribute('href', '/finance/receivables');
  });

  it('the home owed bar is one picture that names each side and its amount', async () => {
    h.invoices = [
      { id: 'i1', status: 'Unpaid', currency: 'USD', invoice_date: '2026-10-20', erp_due_date: '2026-11-19', received_date: null, erp_outstanding_amount: 300_000, erp_payment_terms_days: 30 },
      { id: 'i2', status: 'Unpaid', currency: 'USD', invoice_date: '2026-06-01', erp_due_date: '2026-06-29', received_date: null, erp_outstanding_amount: 100_000, erp_payment_terms_days: 30 },
    ];
    renderExec();
    // A reader who cannot see the bar still gets the split: both sides, each with its amount.
    const bar = within((await screen.findByTestId('owed-to-us'))).getByRole('img', { name: 'Owed to us, split by due date. Not yet due $300K, Overdue $100K' });
    expect(bar).toBeInTheDocument();
  });

  it('AC-1461: Owed to suppliers carries its payables link, and an empty side reads as a known zero', () => {
    renderExec();
    const suppliers = screen.getByTestId('owed-to-suppliers');
    expect(within(screen.getByTestId('finances')).getByRole('link', { name: /Open payables/ })).toHaveAttribute('href', '/finance/payables');
    expect(suppliers).toHaveTextContent('$0');
    expect(suppliers).not.toHaveTextContent('Not yet due');
    expect(suppliers).toHaveTextContent('No supplier invoice to pay');
    // Nothing known to divide: there is no picture of a split, so no bar is drawn and none is named.
    expect(within(suppliers).queryByRole('img')).toBeNull();
  });

  it('#2431 with no projects the Projects off track link names no count', () => {
    localStorage.setItem('home-layout', 'focused');
    renderExec();
    expect(within(screen.getByTestId('project-rows')).getByRole('link')).toHaveTextContent(/^All projects$/);
  });

  it('Project health links to all projects without restating a count it does not share', async () => {
    renderExec();
    const link = within((await screen.findByTestId('project-health'))).getByRole('link', { name: /All projects/ });
    expect(link).toHaveTextContent(/^All projects$/);
    fireEvent.click(link);
    expect(screen.getByTestId('location')).toHaveTextContent('/projects');
  });
});

describe('home figure band: every caption is read whole (a phone has no hover)', () => {
  it.each(['Executive', 'Finance'] as const)('%s band: no tile caption is cut to one line with a title-only remainder', (role) => {
    renderDashboard(role);
    const band = figures();
    const cut = [...band.querySelectorAll('.truncate')].map((element) => element.textContent);
    expect(cut).toEqual([]);
  });
});

describe('pipeline currency safety', () => {
  const stage = { status: 'Leads', count: 2, total_value: 3000, weighted_value: 1500, win_probability: 0.5 };
  const project = (currency: string) => ({ status: 'Leads', currency, contract_value: 1000 });
  it('withholds mixed stage and pipeline weighted amounts and forecast margin with reasons', async () => {
    h.pipeline = { stages: [stage], projects: [project('USD'), project('IDR')] };
    h.dash = { ...base, pipeline_total_value_by_currency: [{ currency: 'USD', total_value: 1000, weighted_value: 500 }, { currency: 'IDR', total_value: 2000, weighted_value: 1000 }] };
    renderExec();
    const sales = screen.getByTestId('sales-overview');
    expect(within(sales).getByRole('link', { name: /Leads/ })).not.toHaveTextContent('$1.5K');
    expect(within(sales).queryByText('Forecast margin: 20.0%')).toBeNull();
    expect(within(sales).queryByText('Weighted pipeline')).toBeNull();
    expect(screen.getByText(/pipeline.*mixed currencies/i)).toBeInTheDocument();
    expect(screen.getByText(/forecast margin.*currency/i)).toBeInTheDocument();
  });
  it('places won amounts in separate currency lines', () => {
    h.pipeline = { stages: [stage], projects: [project('USD')] };
    h.win = { wins_count: 2, losses_count: 0, value_by_currency: [{ currency: 'USD', wins_value: 1000, losses_value: 0 }, { currency: 'IDR', wins_value: 2000, losses_value: 0 }] };
    renderExec();
    const won = within(screen.getByTestId('sales-overview')).getByRole('button', { name: /Won/ });
    expect([...won.querySelectorAll('[data-currency-line]')].map((line) => line.textContent?.replace(/\u00a0/g, ' '))).toEqual(['$1K', '+ IDR 2K']);
  });
  it('focused home withholds mixed stage amounts and separates won currencies', () => {
    localStorage.setItem('home-layout', 'focused');
    h.pipeline = { stages: [stage], projects: [project('USD'), project('IDR')] };
    h.win = { wins_count: 2, losses_count: 0, value_by_currency: [{ currency: 'USD', wins_value: 1000, losses_value: 0 }, { currency: 'IDR', wins_value: 2000, losses_value: 0 }] };
    renderExec();
    expect(screen.getByRole('button', { name: /Leads/ })).not.toHaveTextContent('$1.5K');
    expect(screen.getByRole('button', { name: /Won/ }).querySelectorAll('[data-currency-line]')).toHaveLength(2);
  });
  it('withholds margin for a foreign-only pipeline', async () => {
    h.pipeline = { stages: [stage], projects: [project('IDR'), project('IDR')] };
    renderExec();
    expect(screen.queryByText(/Forecast margin: 20/)).toBeNull();
    expect(screen.getByText(/forecast margin.*currency/i)).toBeInTheDocument();
  });
  it('keeps stage weighted amount and forecast margin for an org currency pipeline', () => {
    h.pipeline = { stages: [stage], projects: [project('USD'), project('USD')] };
    renderExec();
    const sales = screen.getByTestId('sales-overview');
    expect(within(sales).getByRole('link', { name: /Leads/ })).toHaveTextContent('$1.5K');
    expect(within(sales).getByText('Forecast margin: 20.0%')).toBeInTheDocument();
  });
});

it('focused owed caption omits mixed currency amounts when it cannot show separate lines', () => {
  localStorage.setItem('home-layout', 'focused');
  h.invoices = [
    { id: 'a', status: 'Unpaid', currency: 'USD', invoice_date: '2026-06-01', erp_due_date: '2026-06-29', received_date: null, erp_outstanding_amount: 1000, erp_payment_terms_days: 30 },
    { id: 'b', status: 'Unpaid', currency: 'IDR', invoice_date: '2026-06-01', erp_due_date: '2026-06-29', received_date: null, erp_outstanding_amount: 2000, erp_payment_terms_days: 30 },
  ];
  renderExec();
  expect(tile('Owed by clients')).toHaveTextContent('2 overdue');
  expect(tile('Owed by clients')).not.toHaveTextContent('$1K + IDR 2K overdue');
});

describe('#2203 home Left to bill says the held contracts with no value beside its total', () => {
  const project = (over: Partial<PackFactsProject>): PackFactsProject => ({
    id: 'p1', name: 'Alpha', pmo_project_number: null, code: null, status: 'Ongoing Project', on_hand: true, currency: 'USD',
    contract_net: 1_000_000, start_date: null, end_date: null, project_manager_id: null, client_name: null, ...over,
  });
  const packFacts = (projects: PackFactsProject[]): ManagementPackFacts => ({
    from: '2026-03-01', to: '2026-04-01', timezone: 'UTC', org_currency: 'USD', undated_invoice_count: 0, projects,
    invoiced: [
      { project_id: 'p1', currency: 'USD', month: '2026-03-01', net: 200_000, invoice_count: 1 },
      { project_id: 'p6', currency: 'USD', month: '2026-03-01', net: 50_000, invoice_count: 1 },
    ],
    invoiced_before: [], progress: [],
  });
  const noValue = project({ id: 'p6', name: 'Zeta', contract_net: 0 });

  it('AC-LTB-005: a held contract with no value is said beside the Left to bill total, which stays $800K', () => {
    h.pack = buildManagementPack(packFacts([project({}), noValue]));
    renderExec();
    const leftToBill = tile('Left to bill');
    expect(leftToBill).toHaveTextContent('$800K');
    expect(leftToBill).toHaveTextContent('1 contract with no value, not in the total');
  });

  it('AC-LTB-005: with every held contract valued there is no note', () => {
    h.pack = buildManagementPack(packFacts([project({})]));
    renderExec();
    expect(tile('Left to bill')).toHaveTextContent('$800K');
    expect(screen.queryByText(/with no value/)).not.toBeInTheDocument();
  });

  it('AC-LTB-005: the home note reads in Bahasa Indonesia, plural-correct in English', async () => {
    h.pack = buildManagementPack(packFacts([project({}), noValue, { ...noValue, id: 'p7', name: 'Eta' }]));
    const { unmount } = renderExec();
    expect(tile('Left to bill')).toHaveTextContent('2 contracts with no value, not in the total');
    unmount();
    i18next.addResourceBundle('id', 'dashboard', idDashboard, true, true);
    i18next.addResourceBundle('id', 'financeHub', idFinanceHub, true, true);
    await act(async () => { await i18next.changeLanguage('id'); });
    renderExec();
    expect(tile('Sisa yang harus ditagih')).toHaveTextContent('2 kontrak tanpa nilai, tidak termasuk total');
  });
});

vi.mock('@/src/hooks/useOrgSwitch', async (original) => ({ ...(await original<typeof import('@/src/hooks/useOrgSwitch')>()), useOrgSwitch: () => ({ data: false }) }));

describe('dashboard header: Refresh and Export (#2132)', () => {
  const review = (id: string, over: Record<string, unknown> = {}) => ({
    id, name: `Project ${id}`, client_name: null, status: 'Ongoing Project', currency: 'USD', budget: 1000, budget_currency: 'USD', spent: 400, variance: -600,
    actual_currency: 'USD', actual_complete: true, actual_coverage_count: 1, actual_coverage_total: 1, actual_as_of: null, ledger_owned: true, ...over,
  });
  type ExportCol = { key: string; exportValue: (row: unknown) => unknown };
  const header = () => within(screen.getByTestId('page-header'));

  it('Refresh is a quiet icon button with a name and a hint; the period picker stays', async () => {
    renderExec();
    const refresh = header().getByRole('button', { name: 'Refresh dashboard' });
    expect(refresh).toHaveTextContent('');
    expect(refresh.className).toContain('hover:bg-muted');
    expect(refresh.className).not.toContain('border-border');
    expect(refresh).toHaveClass('touch-target');
    expect(header().getByText('This month')).toBeInTheDocument();
    act(() => { refresh.focus(); });
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Refresh dashboard');
  });

  it.each(['Executive', 'Finance'] as const)('Export saves the budget review rows the page holds, unknown spending blank (%s)', (role) => {
    h.budgetReview = [review('a'), review('b', { spent: null, variance: null, actual_complete: false }), review('lost', { status: 'Loss Tender' })];
    renderDashboard(role);
    fireEvent.click(header().getByRole('button', { name: 'Export' }));
    const [rows, columns, entity] = exportXlsx.mock.calls[0] as [Array<{ id: string }>, ExportCol[], string];
    expect(entity).toBe('Budget review');
    expect(columns.map((column) => column.key)).toEqual(['project', 'review', 'budget', 'spent', 'used', 'variance']);
    expect(rows.map((row) => columns.map((column) => column.exportValue(row)))).toEqual([
      ['Project a', 'Within budget', 1000, 400, 40, -600],
      ['Project b', 'Spending not known', 1000, '', '', ''],
    ]);
  });

  it('the header and the Budget review card export the same file', async () => {
    localStorage.setItem('home-layout', 'focused');
    h.budgetReview = [review('a'), review('b', { spent: 1200, variance: 200, ledger_owned: false })];
    renderDashboard('Finance');
    const card = (await screen.findByRole('heading', { name: 'Budget review' })).closest('[data-card-surface="framed"]') as HTMLElement;
    fireEvent.click(header().getByRole('button', { name: 'Export' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Export' }));
    const file = (call: unknown[]) => {
      const [rows, columns, entity] = call as [unknown[], Array<ExportCol & { header: unknown }>, string];
      return { entity, header: columns.map((column) => column.header), body: rows.map((row) => columns.map((column) => column.exportValue(row))) };
    };
    expect(exportXlsx).toHaveBeenCalledTimes(2);
    expect(file(exportXlsx.mock.calls[0])).toEqual(file(exportXlsx.mock.calls[1]));
  });

  it('Export is absent while the budget review is pending, failed or empty', () => {
    const absent = () => expect(header().queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
    const { unmount } = renderExec();
    absent();
    unmount();
    h.budgetReview = [review('a')];
    h.budgetReviewHangs = true;
    const pendingView = renderExec();
    absent();
    pendingView.unmount();
    h.budgetReviewHangs = false;
    h.budgetReviewFails = true;
    renderExec();
    absent();
  });
});
