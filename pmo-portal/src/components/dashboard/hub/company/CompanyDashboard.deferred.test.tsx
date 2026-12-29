/**
 * #3180: the company home starts the reads of the sections below the first screen when those sections come near
 * the viewport, not on mount; and it never reads the project's default window just to throw it away.
 * The real hooks run; only the repository seam (the network) is stubbed, so what is counted is what would be asked of the database.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, beforeAll } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';

// The suite's setup replaces the work-in-hand read with a stub; this file counts the real one.
vi.unmock('@/src/hooks/useWorkInHand');

const dash = {
  active_projects: 2, active_delivery_projects: 2, risk_unchecked_projects: 0, total_contract_value: 8_000_000,
  on_hand_value: 8_000_000, on_hand_contract_remaining: 6_000_000, on_hand_realized_margin: 1_000_000,
  on_hand_realized_margin_by_currency: [], on_hand_value_by_currency: [],
  on_hand_actual_coverage_count: 2, on_hand_actual_coverage_total: 2, on_hand_actual_project_count: 2, on_hand_actual_project_total: 2,
  pipeline_weighted_value: 0, pipeline_projected_margin: 0, pipeline_total_value: 0, projects_at_risk: 0,
  projects_by_status: [{ status: 'Ongoing Project', count: 2 }], procurements_by_status: [], top_projects: [], attention_projects: [],
};
const pack = { from: '2026-01-01', to: '2026-10-31', timezone: 'UTC', undatedInvoiceCount: 0, months: [], rows: [], totals: [] };

const h = vi.hoisted(() => ({
  day: '2026-10-27' as string | null,
  dash: null as unknown,
  needsSettled: false,
  idle: [] as Array<() => void>,
  reads: {
    executive: vi.fn(), winRate: vi.fn(), lossBreakdown: vi.fn(), salesPipeline: vi.fn(), financeBudgetReview: vi.fn(),
    managementPack: vi.fn(), workInHand: vi.fn(), openWorkOrders: vi.fn(), pickerOptions: vi.fn(), procurementList: vi.fn(),
  },
}));

vi.mock("@/src/lib/db/homeNeeds", async () => {
  const { homeNeedsSnapshot } = await import("@/src/test/homeNeedsSnapshot");
  return { readHomeNeeds: async () => homeNeedsSnapshot({ dashboard: h.dash }) };
});

vi.mock('@/src/hooks/useWorkOrderBilling', () => ({
  useUnbilledWorkOrders: () => ({ data: { totals: [], incompleteCount: 0 }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrency: () => 'USD',
  useOrgCurrencyState: () => ({ currency: 'USD', isResolved: true, isError: false }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: h.day, isPending: h.day === null, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useIncomingPayments: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useOverdueInvoiceFacts: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  usePaidPaymentFacts: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useHasAnySalesInvoice: () => ({ data: false, isPending: false, isError: false, refetch: vi.fn() }),
  useHasAnyIncomingPayment: () => ({ data: false, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useInvoicesAwaitingViewer', () => ({
  useInvoicesAwaitingViewer: () => ({ rows: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
// The waits-on-you sources this file does not stub never answer here; the idle test marks them answered, keeping their reads.
vi.mock('@/src/components/dashboard/restructure/useNeedsYou', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/dashboard/restructure/useNeedsYou')>();
  return { ...actual, useNeedsYou: (...args: Parameters<typeof actual.useNeedsYou>) => {
    const result = actual.useNeedsYou(...args);
    return { ...result, isPending: !h.needsSettled };
  } };
});
vi.mock('@/src/hooks/useOrgSwitch', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/hooks/useOrgSwitch')>()), useOrgSwitch: () => ({ data: true }) }));
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { ...actual, repositories: {
    ...actual.repositories,
    dashboard: { ...actual.repositories.dashboard, executive: h.reads.executive, winRate: h.reads.winRate, lossBreakdown: h.reads.lossBreakdown, salesPipeline: h.reads.salesPipeline, financeBudgetReview: h.reads.financeBudgetReview },
    reports: { ...actual.repositories.reports, managementPack: h.reads.managementPack },
    workInHand: { get: h.reads.workInHand, getCapacity: vi.fn().mockResolvedValue(null), setCapacity: vi.fn() },
    workOrder: { ...actual.repositories.workOrder, listOpenForHome: h.reads.openWorkOrders },
    project: { ...actual.repositories.project, list: h.reads.pickerOptions },
    erpPurchases: { ...actual.repositories.erpPurchases, list: vi.fn().mockResolvedValue([]) },
    procurement: { ...actual.repositories.procurement, list: h.reads.procurementList, getSupplierPayablesTotals: vi.fn().mockResolvedValue([]) },
  } };
});
vi.mock('@/src/lib/db/dashboard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/db/dashboard')>()),
  getExecutiveDashboard: async () => h.dash,
}));
vi.mock('@/src/hooks/useErpSnapshots', () => ({
  useActualsSnapshot: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useApAgingSnapshot: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useArAgingSnapshot: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1', role: 'Executive' }, role: 'Executive' }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Executive', realRole: 'Executive' }) }));

import { AfterFirstData } from '@/src/components/shell/AfterFirstData';
import { CompanyDashboard } from './CompanyDashboard';

// The dashboard loads its tables and chart cards on use; load them once so the first render settles in a tick.
beforeAll(async () => {
  await Promise.all([import('./ProjectHealthTable'), import('./ProjectPortfolioTable'), import('./FinanceBlocks'), import('./OverdueClientsTable'), import('./OverviewCards'), import('./FinancesCard')]);
}, 60_000);

/** An observer the test drives: sections are "far" until `reveal` says otherwise. */
const watched: Array<{ el: Element; fire: () => void; live: boolean }> = [];
const reveal = async (testId: string) => {
  const target = testId === 'figures-band' ? screen.getByRole('region', { name: /Company figures/ }) : await screen.findByTestId(testId);
  const hit = watched.filter((w) => w.live && w.el.contains(target));
  expect(hit.length, `no watched wrapper holds ${testId}`).toBeGreaterThan(0);
  act(() => hit.forEach((w) => w.fire()));
};
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const names = (fn: { mock: { calls: unknown[][] } }) => fn.mock.calls.length;

const renderHome = (role: 'Executive' | 'Finance' = 'Executive') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><ToastProvider><CompanyDashboard role={role} /></ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);

/** The browser's idle moment is the test's to give: without it no section starts on its own. */
const goIdle = () => act(async () => { h.idle.splice(0).forEach((run) => run()); await new Promise((r) => setTimeout(r, 30)); });

beforeEach(() => {
  h.idle.length = 0;
  vi.stubGlobal('requestIdleCallback', (run: () => void) => h.idle.push(run));
  vi.stubGlobal('cancelIdleCallback', () => {});
  watched.length = 0;
  h.needsSettled = false;
  h.day = '2026-10-27';
  h.dash = { ...dash };
  Object.values(h.reads).forEach((fn) => fn.mockReset().mockResolvedValue([]));
  h.reads.executive.mockResolvedValue(dash);
  h.reads.managementPack.mockResolvedValue(pack);
  h.reads.salesPipeline.mockResolvedValue({ stages: [], projects: [] });
  h.reads.winRate.mockResolvedValue(null);
  h.reads.lossBreakdown.mockResolvedValue({ by_reason: [], by_client: [] });
  h.reads.workInHand.mockResolvedValue(null);
  localStorage.removeItem('home-layout');
  vi.stubGlobal('IntersectionObserver', class {
    cb: (entries: Array<{ isIntersecting: boolean }>) => void;
    rec: { el: Element; fire: () => void; live: boolean } | null = null;
    constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) { this.cb = cb; }
    observe(el: Element) { this.rec = { el, fire: () => this.cb([{ isIntersecting: true }]), live: true }; watched.push(this.rec); }
    disconnect() { if (this.rec) this.rec.live = false; }
    unobserve() {}
  });
});
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); await act(async () => { await i18next.changeLanguage('en'); }); });

describe('company home reads start when a section comes near (#3180)', () => {
  // First in the file: React shows this hold only until the table's code has been used once.
  it('Project health holds its full height while its code loads, so billing below the screen is not taken as near (#3757)', async () => {
    renderHome();
    // No typed height: the hold is the card's own frame with the same five-row loading state the page passes it.
    const hold = screen.getByTestId('project-health-hold');
    expect(hold.className).not.toMatch(/min-h-\[/);
    expect(hold).toHaveTextContent('Project health');
    expect(hold.querySelectorAll('[data-skeleton-shape="rows"] > div')).toHaveLength(5);
    await settle();
  });

  it('on open, the sections below the first screen read nothing: no pipeline, win rate, loss reasons, billing trend, work orders, work in hand or portfolio rows', async () => {
    renderHome();
    await settle();
    // What the first screen needs is read at once.
    expect(names(h.reads.executive)).toBe(1);
    // Below the first screen, nothing yet.
    expect(names(h.reads.salesPipeline)).toBe(0);
    expect(names(h.reads.winRate)).toBe(0);
    expect(names(h.reads.lossBreakdown)).toBe(0);
    expect(names(h.reads.workInHand)).toBe(0);
    expect(names(h.reads.openWorkOrders)).toBe(0);
    expect(names(h.reads.pickerOptions)).toBe(0);
    expect(names(h.reads.managementPack)).toBe(0);
    // Each section already holds its place with its loading state, so the page does not jump when its reads land.
    expect(screen.getByTestId('work-orders-tile').querySelector('[data-testid="liststate-loading"]')).not.toBeNull();
    expect(screen.getByTestId('dashboard-work-in-hand').querySelector('[data-testid="liststate-loading"]')).not.toBeNull();
  });

  it('the budget review comes with the home snapshot: the same database function is not asked a second time', async () => {
    renderHome('Finance');
    await settle();
    expect(names(h.reads.financeBudgetReview)).toBe(0);
  });

  it('a section starts its own reads when it comes near, and only its own', async () => {
    renderHome();
    await settle();
    await reveal('work-orders-tile');
    await settle();
    expect(names(h.reads.openWorkOrders)).toBe(1);
    expect(names(h.reads.workInHand)).toBe(0);
    expect(names(h.reads.salesPipeline)).toBe(0);

    await reveal('dashboard-work-in-hand');
    await settle();
    expect(names(h.reads.workInHand)).toBe(1);

    await reveal('sales-overview');
    await settle();
    expect(names(h.reads.salesPipeline)).toBe(1);
    expect(names(h.reads.winRate)).toBe(1);
    expect(names(h.reads.lossBreakdown)).toBe(1);
  });

  it('the figures band and the billing chart read the management pack, once per window, and the project list is read only for the portfolio', async () => {
    renderHome();
    await settle();
    await reveal('figures-band');
    await settle();
    // The period window only: the billing chart's window waits for its own section.
    const windows = () => h.reads.managementPack.mock.calls.map(([range]) => range);
    expect(windows()).toHaveLength(1);
    await reveal('billing');
    await settle();
    expect(windows()).toHaveLength(2);
    expect(names(h.reads.pickerOptions)).toBe(0);
    await reveal('project-portfolio-table');
    await settle();
    expect(names(h.reads.pickerOptions)).toBe(1);
  });

  it('the portfolio alone coming near starts the figures read its contract value and billed come from', async () => {
    renderHome();
    await settle();
    expect(names(h.reads.managementPack)).toBe(0);
    await reveal('project-portfolio-table');
    await settle();
    expect(names(h.reads.managementPack)).toBe(1);
    expect(names(h.reads.pickerOptions)).toBe(1);
  });

  it('keeps unseen sections unread after the first screen settles and the browser is idle', async () => {
    h.needsSettled = true;
    renderHome();
    await settle();
    expect(names(h.reads.salesPipeline)).toBe(0);
    // An idle browser is not evidence that the reader needs an unseen section.
    await settle();
    await goIdle();
    expect(names(h.reads.salesPipeline)).toBe(0);
    expect(names(h.reads.winRate)).toBe(0);
    expect(names(h.reads.lossBreakdown)).toBe(0);
    expect(names(h.reads.workInHand)).toBe(0);
    expect(names(h.reads.openWorkOrders)).toBe(0);
    expect(names(h.reads.pickerOptions)).toBe(0);
    expect(names(h.reads.managementPack)).toBe(0);
  });

  it('never reads a default window while the organisation day is still unknown (it would be thrown away when the real window resolves)', async () => {
    h.day = null;
    renderHome();
    // Everything is near on a screen that cannot observe; the day is what is missing.
    await settle();
    expect(names(h.reads.winRate)).toBe(0);
    expect(names(h.reads.managementPack)).toBe(0);
    expect(names(h.reads.lossBreakdown)).toBe(0);
  });

  it('an organisation with nothing in it reads everything at once, so its empty page can settle', async () => {
    h.reads.executive.mockResolvedValue({ ...dash, projects_by_status: [], active_projects: 0, active_delivery_projects: 0 });
    renderHome();
    await settle();
    expect(names(h.reads.salesPipeline)).toBe(1);
    expect(names(h.reads.winRate)).toBe(1);
    expect(names(h.reads.managementPack)).toBeGreaterThan(0);
  });

  it('Finance reads the client side when billing comes near, and the purchase list only when the Ready to pay card does', async () => {
    renderHome('Finance');
    await settle();
    const homeReads = () => h.reads.procurementList.mock.calls.filter(([f]) => (f as { homeReadyToPay?: boolean } | undefined)?.homeReadyToPay === true);
    expect(homeReads()).toHaveLength(0);
    await reveal('billing');
    await settle();
    expect(homeReads()).toHaveLength(0);
    await reveal('ready-to-pay');
    await settle();
    expect(homeReads()).toHaveLength(1);
  });

  it('the focused layout reads everything at once, as before', async () => {
    localStorage.setItem('home-layout', 'focused');
    renderHome();
    await settle();
    expect(names(h.reads.salesPipeline)).toBe(1);
    expect(names(h.reads.workInHand)).toBe(1);
    expect(names(h.reads.openWorkOrders)).toBe(1);
    expect(names(h.reads.pickerOptions)).toBe(1);
  });
});

describe('the summary read behind the real first-content gate (#3630)', () => {
  const renderShell = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><ToastProvider><AfterFirstData><main><CompanyDashboard role="Executive" /></main></AfterFirstData></ToastProvider></MemoryRouter>
    </QueryClientProvider>,
  );

  it('held: Project health is loading, not failed, and Billing waits', async () => {
    h.reads.executive.mockReturnValue(new Promise(() => {}));
    renderShell();
    await act(async () => { await new Promise((r) => setTimeout(r, 1_300)); });
    await reveal('billing');
    await settle();
    expect(screen.queryByText('Project health could not be loaded.')).not.toBeInTheDocument();
    expect(within(screen.getByTestId('project-health')).getByTestId('liststate-loading')).toBeInTheDocument();
    expect(names(h.reads.managementPack)).toBe(0);
  });

  it('failed: Project health says so and retries the summary alone, and Billing still loads its own figures', async () => {
    h.reads.executive.mockRejectedValue(new Error('unavailable'));
    renderShell();
    const failure = async () => (await screen.findByText('Project health could not be loaded.')).closest('[role="alert"]') as HTMLElement;
    await failure();
    await reveal('billing');
    await waitFor(() => expect(names(h.reads.managementPack)).toBeGreaterThan(0), { timeout: 4_000 });
    await settle();
    expect(within(screen.getByTestId('billing')).queryByTestId('liststate-loading')).toBeNull();
    // A failed read stays failed until someone presses Retry; the page never asks for it again by itself.
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(names(h.reads.executive)).toBe(1);
    const before = names(h.reads.managementPack);
    h.reads.executive.mockResolvedValue(dash);
    await userEvent.click(within(await failure()).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText('Project health could not be loaded.')).not.toBeInTheDocument());
    expect(names(h.reads.executive)).toBe(2);
    expect(names(h.reads.managementPack)).toBe(before);
  });
});
