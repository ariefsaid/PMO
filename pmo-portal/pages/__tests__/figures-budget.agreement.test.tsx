// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { budgetAgreementRoutes } from '@/src/test/figureAgreementRoutes';
import { renderFigureAgreementRoute } from '@/src/test/figureAgreementHarness';
import { setFigureAgreementBudgetPositionOverride, setFigureAgreementProcurementOverride } from '@/src/test/figureAgreementRepositoryMock';
import type { CanonicalBudgetReading } from '@/src/lib/db/projectMoney';
import type { ProjectMoneyRead } from '@/src/lib/db/projectMoney';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { figureAgreementFixture } from '@/src/test/fixtures/figureAgreement';
import { projectTableColumns } from '../projects/projectTableColumns';
import type { TFunction } from 'i18next';
import { OverviewContent } from '../project-detail/lazyProjectChunks';

// The project record's lazily loaded parts and the project card: load them before the tests so no render is cold (#3524).
await Promise.all([
  OverviewContent.preload(), import('../../components/ProjectCard'), import('../project-detail/tabs/BudgetTab'),
  import('../project-detail/ProjectDetailRail'), import('../project-detail/ProjectPerformance'), import('../project-detail/ProjectActivity'),
  import('../../components/ProjectStatusControl'), import('../project-detail/ProjectErpLink'), import('../project-detail/ProjectApprovalPins'),
  import('../projects/ProjectListActions'), import('../project-detail/budget/BudgetErpNotice'), import('../BudgetProjection'),
  import('../project-detail/AttributedSpendingNote'), import('../project-budget/BudgetLineItemEditor'),
]);

vi.unmock('@/src/hooks/useProjectsMoneyCollection');

vi.mock('@/src/hooks/useProjectListHealth', () => ({ useProjectListHealth: () => ({ data: undefined, isPending: false, isError: false, fetchStatus: 'idle', refetch: () => Promise.resolve() }) }));
vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: globalThis.__figureAgreementAuth?.session ?? null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: globalThis.__figureAgreementAuth?.profile ?? null, error: null }) }) }) }),
  },
}));

vi.mock('@/src/lib/i18n/index', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/i18n/index')>();
  return { ...actual, initI18n: async () => actual.i18next };
});

vi.mock('@/src/lib/db/homeNeeds', async () => {
  const { figureAgreementHomeNeeds } = await import('@/src/test/figureAgreementRepositoryMock');
  return { readHomeNeeds: figureAgreementHomeNeeds };
});

vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  const { createFigureAgreementRepositoryModule } = await import('@/src/test/figureAgreementRepositoryMock');
  return createFigureAgreementRepositoryModule(actual as unknown as { repositories: Record<string, unknown> });
});

const tableRoute = budgetAgreementRoutes.find((route) => route.id === 'budget.projects.table')!;
const cardRoute = budgetAgreementRoutes.find((route) => route.id === 'budget.projects.cards')!;
const pmHomeRoute = budgetAgreementRoutes.find((route) => route.id === 'budget.home.pm')!;
const projectOverviewRoute = budgetAgreementRoutes.find((route) => route.id === 'budget.project.overview')!;
const projectBudgetRoute = budgetAgreementRoutes.find((route) => route.id === 'budget.project.budget')!;
const procurementRecordRoute = budgetAgreementRoutes.find((route) => route.id === 'budget.procurement.record')!;

const renderBudgetAgreementRoute = async () => {
  // ProjectDetail's budget tab is a lazy chunk; match the project's own harness so a
  // parallel test run cannot assert against Suspense's temporary "Loading…" fallback.
  await import('../project-detail/tabs/BudgetTab');
  return renderFigureAgreementRoute(projectBudgetRoute);
};

afterEach(() => { setFigureAgreementBudgetPositionOverride(undefined); setFigureAgreementProcurementOverride(undefined); });

for (const route of budgetAgreementRoutes) {
  if (route.id === 'budget.projects.table' || route.id === 'budget.projects.cards') continue;
  it(`manifest mount: ${route.id}`, async () => {
    const { container } = renderFigureAgreementRoute(route);
    await waitFor(() => expect(container.textContent?.trim()).not.toBe(''));
  });
}

describe('S01 budget figure agreement on real screens', () => {
  it('smoke: the real Projects table renders PMO Budget used at 50%', async () => {
    renderFigureAgreementRoute(tableRoute);
    await waitFor(() => expect(screen.getByRole('row', { name: /S01 Primary Project/u })).toHaveTextContent('$500'));
    const primaryRow = screen.getByRole('row', { name: /S01 Primary Project/u });
    expect(primaryRow).toBeInTheDocument();
    const header = screen.getByRole('columnheader', { name: /budget used/iu });
    expect(header).toBeInTheDocument();
    expect(header.querySelector('[title]')).toHaveAttribute('title', 'Spent as a share of budget, before tax');
    expect(primaryRow).toHaveTextContent('50%');
    // Spent remains a separate $500 reading (50% of the same $1,000 Active budget).
    expect(primaryRow).toHaveTextContent('$500');
  });

  it('exports the same 50% number with the Budget used header', () => {
    const project = figureAgreementFixture.projects.primary as unknown as ProjectWithRefs;
    const budgetPosition: CanonicalBudgetReading = {
      projectId: project.id, ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000.00',
      spent: '500.00', openCommitment: '400.00', consumption: '900.00', complete: true, usedRatio: '0.9', usedPercent: '90',
      consumptionVariance: '-100.00', riskEligible: true, atRisk: true,
    };
    const money: ProjectMoneyRead = {
      ledgerBasis: 'pmo',
      actuals: { currency: 'USD', total: '500.00', asOf: null, excludesRestrictedRows: false, complete: true, categories: [] },
      activeBudgetAmount: '1000.00', activeBudgetCurrency: 'USD', hasActiveBudget: true, budgetPosition,
    };
    const { exportColumns } = projectTableColumns({
      filtered: [project], deliverySummary: {}, deliveryPending: false, deliveryError: false,
      projectMoney: { [project.id]: money }, moneyPending: false, moneyError: false, canViewMoney: true,
      viewerId: null, isAtRiskActual: () => true, onOpen: vi.fn(), t: ((_key: string, fallback: string) => fallback) as unknown as TFunction,
    });
    const budgetUsed = exportColumns.find((column) => column.key === 'budget-used');
    expect(budgetUsed?.header).toBe('Budget used');
    expect(budgetUsed?.kind).toBe('percent');
    expect(budgetUsed?.exportValue?.(project)).toBe(50);
  });

  // The real card must agree with spending, including when orders exist.
  it('Budget used agrees with the Active budget consumption on the real Projects card', async () => {
    const { container } = renderFigureAgreementRoute(cardRoute);
    await waitFor(() => expect(container.textContent).toContain('Budget used'));
    const observed = container.textContent?.replace(/\s+/gu, ' ').trim() ?? '';
    console.info(`FIGURE AGREEMENT RED · budget-used · Projects cards · expected 50% · observed screen: ${observed}`);
    expect(observed).toContain('50%');
  });

  it('keeps PM home and project header on the canonical 50% while showing spending separately at 50%', async () => {
    const home = renderFigureAgreementRoute(pmHomeRoute);
    await waitFor(() => expect(home.container.textContent).toContain('Budget used'));
    expect(home.container.textContent).toContain('50%');
    const budgetHelp = home.container.querySelector('[title="Spent as a share of budget, before tax"]');
    expect(budgetHelp).toBeInTheDocument();
    expect(budgetHelp?.closest('[aria-hidden="true"]')).toBeNull();
    home.unmount();

    const overview = renderFigureAgreementRoute(projectOverviewRoute);
    // The project record's first draw takes 0.5 to 0.8 s on its own, close to the default 1 s wait.
    await waitFor(() => expect(overview.container.querySelector('[role="region"][aria-labelledby="pd-cost"]')).toHaveTextContent('Spent $500 of $1,000'), { timeout: 3000 });
    expect(overview.container.textContent).not.toContain('Spent (% of budget before tax)');
    await waitFor(() => expect(overview.container.textContent).toContain('Committed'));
    expect(overview.container.textContent).toContain('Left after open orders');
    expect(overview.container.textContent).toContain('$500');
    expect(overview.container.textContent).toContain('Not split by category');
  });

  it('AC-RB-015: the Requested purchase record shows Left after this purchase $25, which is the project Overview\'s Left after open orders ($100) less Reserved (50) and this purchase (25)', async () => {
    const record = renderFigureAgreementRoute(procurementRecordRoute);
    const label = await screen.findByText(/^Left after this purchase$/u, undefined, { timeout: 8000 });
    const tile = label.closest('[data-testid="stat-tile"]') as HTMLElement;
    expect(tile).toHaveTextContent('$25');
    record.unmount();

    const overview = renderFigureAgreementRoute(projectOverviewRoute);
    await waitFor(() => expect(overview.container.textContent).toContain('Left after open orders $100'));
  });

  it('AC-RB-015: on the ERP basis the ledger actual is the spending and the open orders come from the committed position: still $25', async () => {
    setFigureAgreementBudgetPositionOverride({
      projectId: 'project-figure-primary', ledgerBasis: 'erp', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000.00',
      spent: '500.00', openCommitment: null, consumption: '500.00', complete: true, usedRatio: '0.5', usedPercent: '50',
      consumptionVariance: '-500.00', riskEligible: true, atRisk: false,
    });
    renderFigureAgreementRoute(procurementRecordRoute);
    const label = await screen.findByText(/^Left after this purchase$/u, undefined, { timeout: 8000 });
    expect(label.closest('[data-testid="stat-tile"]')).toHaveTextContent('$25');
  });

  it('keeps the project budget total known when category allocation is unknown', async () => {
    const { container } = await renderBudgetAgreementRoute();
    await waitFor(() => expect(container.textContent).toContain('Left after open orders'));
    expect(container.textContent).toContain('Budget used');
    await waitFor(() => expect(container.textContent).toContain('50%'));
    expect(container.textContent).not.toContain('Spent (% of budget before tax)');
    expect(container.textContent).toContain('50%');
    expect(container.textContent).toContain('$500');
    expect(container.textContent).toContain('$100');
    const tiles = screen.getByRole('region', { name: 'Budget figures' });
    expect(tiles).toHaveTextContent(/Budget.*Budget used.*Spent.*Committed.*Left after open orders/u);
    expect(screen.getByRole('columnheader', { name: 'Left after spending' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '% used' })).toBeInTheDocument();
    const laborRow = screen.getByRole('row', { name: /Labor/u });
    expect(laborRow).not.toHaveTextContent('$500');
  });

  it('shows an unknown budget-used reading as unknown, never zero', async () => {
    setFigureAgreementBudgetPositionOverride({
      projectId: 'project-figure-primary', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000.00',
      spent: null, openCommitment: null, consumption: null, complete: false, usedRatio: null, usedPercent: null,
      consumptionVariance: null, riskEligible: false, atRisk: null,
    });
    const { container } = await renderBudgetAgreementRoute();
    // The budget page reads spending after its lines are painted, so it draws three times: 0.5 to 0.9 s measured, close to the 1 s default (#3524).
    await waitFor(() => expect(container.textContent).toContain('Spending is not linked'), { timeout: 3_000 });
    expect(container.textContent).not.toMatch(/Budget used\s*0%/u);
    expect(container.textContent).not.toMatch(/Budget used\s*0(?:\.0+)?% of/u);
  });

  it('uses ledger spending only for an ERP Budget used and left position', async () => {
    const erpPosition: CanonicalBudgetReading = {
      projectId: 'project-figure-primary', ledgerBasis: 'erp', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000.00',
      spent: '500.00', openCommitment: null, consumption: '500.00', complete: true, usedRatio: '0.5', usedPercent: '50',
      consumptionVariance: '-500.00', riskEligible: true, atRisk: false,
    };
    setFigureAgreementBudgetPositionOverride(erpPosition);
    const { container } = await renderBudgetAgreementRoute();
    await waitFor(() => expect(container.textContent).toContain('Left after spending'));
    expect(container.textContent).toContain('Budget used');
    expect(container.textContent).toContain('50%');
    expect(container.textContent).toContain('$500');
    expect(container.textContent).toContain('Left after open orders');
  });


  for (const route of [tableRoute, cardRoute, pmHomeRoute, projectOverviewRoute, projectBudgetRoute]) {
    it.each([
      ['with orders', '400.00', '900.00', '-100.00'],
      ['without orders', '0.00', '500.00', '-500.00'],
    ])(`shows spending as budget used on ${route.id}: %s`, async (_case, commitment, consumption, variance) => {
      setFigureAgreementBudgetPositionOverride({
        projectId: 'project-figure-primary', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000.00',
        spent: '500.00', openCommitment: commitment, consumption, complete: true,
        usedRatio: commitment === '0.00' ? '0.5' : '0.9', usedPercent: commitment === '0.00' ? '50' : '90',
        consumptionVariance: variance, riskEligible: false, atRisk: false,
      });
      const view = route === projectBudgetRoute ? await renderBudgetAgreementRoute() : renderFigureAgreementRoute(route);
      // Every surface names the same figure "budget used" (the list header says it as a share: "% of budget used").
      // The Overview says it in money: with no category split of the spending there is no total row to carry the share.
      if (route !== projectOverviewRoute) await waitFor(() => expect(view.container.textContent).toMatch(/budget used/iu));
      await waitFor(() => { if (route === projectBudgetRoute) expect(view.container.querySelector('[aria-label="Budget figures"]')).toBeInTheDocument(); });
      const surface = route === projectOverviewRoute
        ? await screen.findByRole('region', { name: 'Budget' })
        : route === projectBudgetRoute
          ? view.container.querySelector('[aria-label="Budget figures"]')
          : route === tableRoute ? screen.getByRole('row', { name: /S01 Primary Project/u }) : view.container;
      await waitFor(() => expect(surface).toHaveTextContent(route === projectOverviewRoute ? 'Spent $500 of $1,000' : '50%'));
      expect(surface).not.toHaveTextContent('90%');
      view.unmount();
    });
  }

  it('keeps unknown spending unknown on the list, header, overview and budget', async () => {
    setFigureAgreementBudgetPositionOverride({
      projectId: 'project-figure-primary', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000.00',
      spent: null, openCommitment: null, consumption: null, complete: false,
      usedRatio: null, usedPercent: null, consumptionVariance: null, riskEligible: false, atRisk: null,
    });
    const list = renderFigureAgreementRoute(tableRoute);
    await screen.findByRole('row', { name: /S01 Primary Project/u });
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: /Budget used/u })).not.toBeInTheDocument());
    expect(screen.getByRole('row', { name: /S01 Primary Project/u }).querySelector('[aria-label*="budget"]')).toBeNull();
    list.unmount();
    const cards = renderFigureAgreementRoute(cardRoute);
    await screen.findByText('S01 Primary Project');
    await waitFor(() => expect(cards.container).toHaveTextContent('Some project financial figures are still being confirmed.'));
    expect(cards.container).not.toHaveTextContent(/Budget used\s*\d+(?:\.\d+)?%/u);
    cards.unmount();
    const home = renderFigureAgreementRoute(pmHomeRoute);
    await screen.findAllByText('S01 Primary Project');
    await waitFor(() => expect(home.container).not.toHaveTextContent('Checking budget use…'));
    expect(home.container).not.toHaveTextContent(/Budget used\s*\d+(?:\.\d+)?%/u);
    home.unmount();
    const overview = renderFigureAgreementRoute(projectOverviewRoute);
    const budgetCard = () => overview.container.querySelector('[role="region"][aria-labelledby="pd-cost"]');
    await waitFor(() => expect(budgetCard()).toHaveTextContent("Spending isn't linked yet."));
    expect(overview.container.querySelector('[data-testid="budget-total-row"]')).toBeNull();
    expect(budgetCard()).not.toHaveTextContent('0%');
    overview.unmount();
    const budget = await renderBudgetAgreementRoute();
    await waitFor(() => expect(budget.container.textContent).toContain('Spending is not linked'), { timeout: 3_000 }); // The same late read as above.
    expect(budget.container.textContent).not.toMatch(/Budget used\s*0%/u);
    budget.unmount();
  });

  it('shows spending and the position after open orders on two budget card lines', async () => {
    const view = renderFigureAgreementRoute(projectOverviewRoute);
    const card = await waitFor(() => {
      const node = view.container.querySelector('[role="region"][aria-labelledby="pd-cost"]');
      expect(node).toHaveTextContent('Committed');
      return node!;
    });
    expect(card).toHaveTextContent('Spent $500 of $1,000');
    expect(card).not.toHaveTextContent('50% used');
    expect(card).toHaveTextContent('Committed $400 · Left after open orders $100');
  });

  it('names unknown open orders without inventing a remainder', async () => {
    setFigureAgreementProcurementOverride([{ id: 'unknown-order', status: 'Ordered', budget_category: 'Labor', currency: 'USD', open_commitment: null, approved_total_value: null, total_value: null }]);
    setFigureAgreementBudgetPositionOverride({
      projectId: 'project-figure-primary', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000.00',
      spent: '500.00', openCommitment: null, consumption: null, complete: false,
      usedRatio: null, usedPercent: null, consumptionVariance: null, riskEligible: false, atRisk: null,
    });
    const view = renderFigureAgreementRoute(projectOverviewRoute);
    await waitFor(() => expect(view.container.querySelector('[role="region"][aria-labelledby="pd-cost"]')).toHaveTextContent('Open orders are unknown'));
    expect(view.container.querySelector('[role="region"][aria-labelledby="pd-cost"]')).not.toHaveTextContent(/Left after (?:open )?orders \$[\d,]+/u);
  });

  it('uses the canonical PMO commitment on both cards even if order rows differ', async () => {
    setFigureAgreementBudgetPositionOverride({
      projectId: 'project-figure-primary', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000.00',
      spent: '500.00', openCommitment: '400.00', consumption: '900.00', complete: true,
      usedRatio: '0.9', usedPercent: '90', consumptionVariance: '-100.00', riskEligible: true, atRisk: true,
    });
    setFigureAgreementProcurementOverride([{ id: 'order-1', status: 'Ordered', budget_category: 'Labor', currency: 'USD', open_commitment: 900, approved_total_value: 900, total_value: 900 }]);
    const overview = renderFigureAgreementRoute(projectOverviewRoute);
    const card = () => overview.container.querySelector('[role="region"][aria-labelledby="pd-cost"]');
    await waitFor(() => expect(card()).toHaveTextContent('Committed $400'));
    expect(card()).toHaveTextContent('Left after open orders $100');
    overview.unmount();
    const budget = await renderBudgetAgreementRoute();
    const tiles = () => screen.getByRole('region', { name: 'Budget figures' });
    await screen.findByRole('region', { name: 'Budget figures' });
    await waitFor(() => expect(tiles()).toHaveTextContent('Left after open orders'));
    await waitFor(() => expect(tiles()).toHaveTextContent('$400'));
    expect(tiles()).toHaveTextContent('$100');
    budget.unmount();
  });

  it.each([
    ['with orders', 400, '$400', '$100'],
    ['without orders', 0, '$0', '$500'],
    ['orders unknown', null, 'Open orders are unknown', null],
  ])('agrees on ERP commitments and remaining on overview and budget: %s', async (_case, amount, committed, left) => {
    setFigureAgreementBudgetPositionOverride({
      projectId: 'project-figure-primary', ledgerBasis: 'erp', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000.00',
      spent: '500.00', openCommitment: null, consumption: '500.00', complete: true,
      usedRatio: '0.5', usedPercent: '50', consumptionVariance: '-500.00', riskEligible: true, atRisk: false,
    });
    setFigureAgreementProcurementOverride([{ id: 'order-1', status: 'Ordered', budget_category: 'Labor', currency: 'USD', open_commitment: amount, approved_total_value: amount, total_value: amount }]);
    const overview = renderFigureAgreementRoute(projectOverviewRoute);
    const card = () => overview.container.querySelector('[role="region"][aria-labelledby="pd-cost"]');
    await waitFor(() => expect(card()).toHaveTextContent(committed));
    if (left === null) expect(card()).toHaveTextContent('Left after open orders is unknown');
    else expect(card()).toHaveTextContent(`Left after open orders ${left}`);
    overview.unmount();
    const budget = await renderBudgetAgreementRoute();
    const tiles = () => screen.getByRole('region', { name: 'Budget figures' });
    await screen.findByRole('region', { name: 'Budget figures' });
    if (left === null) await waitFor(() => expect(budget.container).toHaveTextContent('Open orders are unknown'));
    else { await waitFor(() => expect(tiles()).toHaveTextContent('Left after open orders')); await waitFor(() => expect(tiles()).toHaveTextContent(left)); expect(tiles()).toHaveTextContent(committed); }
    budget.unmount();
  });

  it.each([
    ['budget', null, '500.00', 'Budget is unavailable for comparison', null],
    // #design-1115: spending that is not linked is named once, by the setup note, never also as "unavailable".
    ['spending', '1000.00', null, "Spending isn't linked yet.", 'Spending is unavailable'],
  ])('names unavailable %s on Overview and Budget without a remainder', async (_case, budgetAmount, spent, reason, saidOnceInstead) => {
    setFigureAgreementBudgetPositionOverride({
      projectId: 'project-figure-primary', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: budgetAmount,
      spent, openCommitment: '400.00', consumption: null, complete: false,
      usedRatio: null, usedPercent: null, consumptionVariance: null, riskEligible: false, atRisk: null,
    });
    const overview = renderFigureAgreementRoute(projectOverviewRoute);
    const card = () => overview.container.querySelector('[role="region"][aria-labelledby="pd-cost"]');
    await waitFor(() => expect(card()).toHaveTextContent(reason));
    if (saidOnceInstead) expect(card()).not.toHaveTextContent(saidOnceInstead);
    expect(card()).not.toHaveTextContent(/Within budget|over budget/i);
    expect(card()).not.toHaveTextContent(/Left after (?:open )?orders \$[\d,]+/u);
    overview.unmount();
    const budget = await renderBudgetAgreementRoute();
    const budgetNotice = spent === null
      ? 'Spending is not linked'
      : 'Budget is unavailable';
    await waitFor(() => expect(budget.container).toHaveTextContent(budgetNotice));
    expect(budget.container).not.toHaveTextContent(/Left after open orders\s*\$[\d,]+/u);
    budget.unmount();
  });

  it('names every missing input when budget, spending and orders are all unknown', async () => {
    setFigureAgreementProcurementOverride([{ id: 'unknown-order', status: 'Ordered', budget_category: 'Labor', currency: 'USD', open_commitment: null, approved_total_value: null, total_value: null }]);
    setFigureAgreementBudgetPositionOverride({
      projectId: 'project-figure-primary', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: null,
      spent: null, openCommitment: null, consumption: null, complete: false,
      usedRatio: null, usedPercent: null, consumptionVariance: null, riskEligible: false, atRisk: null,
    });
    const overview = renderFigureAgreementRoute(projectOverviewRoute);
    const card = () => overview.container.querySelector('[role="region"][aria-labelledby="pd-cost"]');
    await waitFor(() => expect(card()).toHaveTextContent('Budget is unavailable for comparison'));
    expect(card()).toHaveTextContent("Spending isn't linked yet.");
    expect(card()).not.toHaveTextContent('Spending is unavailable');
    expect(card()).toHaveTextContent('Open orders are unknown');
    expect(card()).not.toHaveTextContent(/Within budget|over budget/i);
    expect(card()).not.toHaveTextContent(/Left after (?:open )?orders \$[\d,]+/u);
    overview.unmount();
    const budget = await renderBudgetAgreementRoute();
    await waitFor(() => expect(budget.container).toHaveTextContent('Spending is not linked'));
    expect(budget.container).toHaveTextContent('Open orders are unknown');
    // One line carries every reason; no second line repeats them.
    expect(budget.container.querySelectorAll('[data-testid="figures-hidden"]')).toHaveLength(1);
    expect(budget.container).not.toHaveTextContent(/Left after open orders\s*\$[\d,]+/u);
    budget.unmount();
  });

  it('names the spending overrun and the overrun after open orders as separate measures', async () => {
    const overrun: CanonicalBudgetReading = {
      projectId: 'project-figure-primary', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000.00',
      spent: '1100.00', openCommitment: '400.00', consumption: '1500.00', complete: true, usedRatio: '1.5', usedPercent: '150',
      consumptionVariance: '500.00', riskEligible: true, atRisk: true,
    };
    setFigureAgreementBudgetPositionOverride(overrun);
    const { container } = renderFigureAgreementRoute(projectOverviewRoute);
    await waitFor(() => expect(container.textContent).toContain('100 over budget'));
    expect(container.textContent).toContain('500 over after open orders');
    expect(container.textContent).not.toContain('500 over budget');
  });
});
