/**
 * Project money position — one finance reading, every Overview consumer agrees.
 *
 * Ported after the #1402 restructure deleted the previous file (it drove the old OverviewTab and the
 * full header strip, neither of which the project page mounts any more). The consumers are now the
 * Budget vs actual block, the Money position block and its Details drill-down (Project finances).
 * The repository read is the only network seam; the hooks, the money model and the blocks are real.
 * Also carries the budget-read states from the deleted OverviewTab.budgetUtil/atrisk/budgetBasis files.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { ProjectFinances } from '@/src/lib/projectFinances';
import { formatExactMoney } from '@/src/lib/format';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';

const h = vi.hoisted(() => ({
  getProjectFinances: vi.fn(),
  boqPending: false,
  billingPending: false,
  versions: { data: [] as unknown[] | undefined, isPending: false, isError: false },
  budgetPosition: null as unknown,
  procurements: { data: [] as unknown[], isPending: false, isError: false },
  committed: { data: 0, commitmentSource: 'not-tracked' as string },
}));

vi.mock('@/src/lib/repositories', () => ({ repositories: { revenue: { getProjectFinances: h.getProjectFinances } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-A' }, role: 'Finance' }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }) }));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, entity: string) => !(entity === 'orgAccounting' && action === 'manage'),
}));
vi.mock('@/src/hooks/useBudget', () => ({
  useBudgetVersions: () => ({ ...h.versions, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({
  useProjectBudgetPositions: () => ({
    data: h.budgetPosition ? { '11111111-1111-4111-8111-111111111111': h.budgetPosition } : {},
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProjectProcurements: () => ({ ...h.procurements, refetch: vi.fn() }),
  useProjectCommittedSpend: () => ({ data: h.committed.data, otherCurrencies: [], commitmentSource: h.committed.commitmentSource, ledgerBasis: 'erp', isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProgressBilling', () => ({
  useBoqItems: () => ({ data: [], isPending: h.boqPending, isError: false, refetch: vi.fn() }),
  useProjectBilling: () => ({ data: { contractLines: [] }, isPending: h.billingPending, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/components/fx/FxEquivalent', () => ({ default: () => null }));
vi.mock('../ProjectProfitLossSection', () => ({ default: ({ projectId }: { projectId: string }) => <div data-testid="statement-host">{projectId}</div> }));

import { CostBlock, MoneyBlock } from '../ProjectBlocks';

const project = {
  id: '11111111-1111-4111-8111-111111111111', name: 'Sample project', status: 'Ongoing Project',
  currency: 'USD', contract_value: 100, budget: 0, tax_treatment: 'exclusive', tax_amount: 0, contract_date: null,
} as unknown as ProjectWithRefs;

const activeVersion = (lines: Array<[string, number]>) => ({
  id: 'bv1', status: 'Active', line_items: lines.map(([category, budgeted_amount]) => ({ category, budgeted_amount })),
});

const actuals = (
  categories: ProjectFinances['actuals']['categories'],
  total: string | null = '10.10',
  currency = 'USD',
): ProjectFinances['actuals'] => ({ currency, as_of: '2026-10-17T00:00:00Z', total, excludes_restricted_rows: false, categories });
const position = (overrides: Record<string, unknown> = {}) => ({
  projectId: project.id, ledgerBasis: 'erp', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '40.00',
  spent: '10.10', openCommitment: '0.00', consumption: '10.10', complete: true, usedRatio: '0.2525', usedPercent: '25',
  consumptionVariance: '-29.90', riskEligible: true, atRisk: false, ...overrides,
});

const reading = (overrides: Partial<ProjectFinances> = {}): ProjectFinances => ({
  project_id: project.id,
  // #2204: Invoiced now reads this projection's bucket (25 settled), so project-currency cash is the 25 received; a bare
  // zero beside known invoicing is the "no receipt matched yet" case, which another test owns.
  cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '25.00' }, { currency: 'IDR', amount: '7.50' }], receipt_count: 1 },
  contract_invoiced: '25.00',
  remaining_to_invoice: '75.00',
  invoices: [{ currency: 'USD', invoice_count: 1, invoiced: '25.00', settled: '25.00', outstanding: '0.00', missing_amount: 0, missing_outstanding: 0, tax_basis: 'exclusive', work_revenue: '20.00', missing_work: 0 }],
  budget: null,
  actuals: actuals([{ category: 'Labor', mapped: true, amount: '10.00' }, { category: 'Materials', mapped: true, amount: '0.10' }]),
  ...overrides,
} as ProjectFinances);

const renderOverviewMoney = (value: ProjectWithRefs = project) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><ToastProvider>
        <CostBlock project={value} />
        <MoneyBlock project={value} />
      </ToastProvider></MemoryRouter>
    </QueryClientProvider>,
  );
};
const costBlock = () => screen.getByRole('region', { name: /^Budget$/ });
const definitionValueText = (scope: HTMLElement, label: string) => {
  const term = within(scope).getByText(label, { exact: true });
  return term.parentElement?.querySelector(':scope > dd')?.textContent ?? null;
};

beforeEach(() => {
  h.boqPending = false;
  h.billingPending = false;
  h.getProjectFinances.mockReset();
  h.getProjectFinances.mockResolvedValue(reading());
  h.versions = { data: [activeVersion([['Labor', 30], ['Materials', 10]])], isPending: false, isError: false };
  h.procurements = { data: [], isPending: false, isError: false };
  h.committed = { data: 0, commitmentSource: 'not-tracked' };
  h.budgetPosition = position();
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
});

describe('project money position consumer parity (AC-PMP-003)', () => {
  it.each(['finances', 'boq', 'billing'] as const)('AC-008 starts statements independently of pending %s', (pending) => {
    if (pending === 'finances') h.getProjectFinances.mockReturnValue(new Promise(() => {}));
    h.boqPending = pending === 'boq';
    h.billingPending = pending === 'billing';
    renderOverviewMoney();
    expect(screen.getByTestId('statement-host')).toHaveTextContent(project.id);
    expect(within(screen.getByRole('region', { name: 'Money position' })).getByTestId('liststate-loading')).toHaveAttribute('aria-busy', 'true');
  });

  it('AC-008 retains the statement host when the money projection finishes', async () => {
    let finish!: (value: ProjectFinances) => void;
    h.getProjectFinances.mockReturnValue(new Promise<ProjectFinances>((resolve) => { finish = resolve; }));
    renderOverviewMoney();
    const host = screen.getByTestId('statement-host');
    finish(reading());
    await screen.findByRole('button', { name: 'Details' });
    expect(screen.getByTestId('statement-host')).toBe(host);
  });

  it('keeps the shared currency and tax basis visible when the money read fails', async () => {
    h.getProjectFinances.mockRejectedValue(new Error('unavailable'));
    renderOverviewMoney();
    const money = screen.getByRole('region', { name: 'Money position' });
    await within(money).findByText('Money position could not be loaded.');
    expect(money).toHaveTextContent('USD · excl. tax');
  });

  it.each([['en', 'en-US'], ['id', 'id-ID']] as const)('AC-PMP-003 one complete ERP reading gives the same spending to Budget vs actual and Project finances (%s)', async (locale, numberLocale) => {
    setActiveLocale({ locale, numberLocale, timezone: 'UTC' });
    renderOverviewMoney();
    await waitFor(() => expect(h.getProjectFinances).toHaveBeenCalled());
    // One read serves every consumer (shared query key).
    expect(h.getProjectFinances.mock.calls.every(([id]) => id === project.id)).toBe(true);
    expect(await within(costBlock()).findByTestId('budget-total-row')).toHaveTextContent(/\$40.*\$10/);
    await userEvent.click(await screen.findByRole('button', { name: 'Details' }));
    const section = await screen.findByTestId('project-finances');
    // Whole-unit display: the independent ERP reading 10.10 appears as 10; 100 − 10.10 = 89.90 appears as 90.
    const expectedRecorded = formatExactMoney('10.10', 'USD', numberLocale, { wholeUnits: true, omitCurrency: true }) ?? 'invalid expected format';
    const expectedRemaining = formatExactMoney('89.90', 'USD', numberLocale, { wholeUnits: true, omitCurrency: true }) ?? 'invalid expected format';
    const expectedSettled = formatExactMoney('25.00', 'USD', numberLocale, { wholeUnits: true, omitCurrency: true }) ?? 'invalid expected format';
    const expectedProjectCash = formatExactMoney('25', 'USD', numberLocale, { wholeUnits: true, omitCurrency: true }) ?? 'invalid expected format';
    const expectedForeignCash = formatExactMoney('7.50', 'IDR', numberLocale, { wholeUnits: true }) ?? 'invalid expected format';
    const recordedHeading = within(section).getByRole('heading', { name: 'Recorded spending · USD' });
    // The amount is the paragraph's direct text; the following span is the separate Updated date.
    expect(recordedHeading.nextElementSibling?.firstChild?.textContent).toBe(expectedRecorded);
    expect(definitionValueText(section, 'Contract remaining after cost')).toBe(expectedRemaining);
    expect(definitionValueText(within(section).getByTestId('project-finances-USD'), 'Settled')).toBe(expectedSettled);
    // Project-currency receipt cash stays its own known figure in the strip; foreign receipt cash remains separate from settlement.
    expect(screen.getByTestId('money-lead-cash')).toHaveTextContent(new RegExp(`${expectedProjectCash}$`));
    expect(definitionValueText(section, 'Cash received')).toBe(expectedForeignCash);
  });

  it('shows each stage as a figure with no share under a known zero and draws no per-row bars', async () => {
    h.getProjectFinances.mockResolvedValue(reading({ invoices: [{ ...reading().invoices![0], invoiced: '0', settled: '0', outstanding: '0' }] }));
    renderOverviewMoney();
    const money = await screen.findByRole('region', { name: /Money position/ });
    await within(money).findByTestId('money-figure-invoiced');
    // Known zeros keep their figure; a share under a zero says nothing, so it has no caption.
    expect(within(money).getByText('Invoiced')).toBeInTheDocument();
    expect(within(money).queryByText(/% of contract/)).not.toBeInTheDocument();
    expect(within(money).queryAllByRole('progressbar')).toHaveLength(0);
  });

  it('AC-PMP-003 a mapped category with no ERP amount is never reported as complete spending', async () => {
    h.getProjectFinances.mockResolvedValue(reading({ actuals: actuals([{ category: 'Labor', mapped: true, amount: null }], '10.10') }));
    h.versions = { data: [activeVersion([['Labor', 40]])], isPending: false, isError: false };
    h.budgetPosition = position({ spent: null, consumption: null, complete: false, usedRatio: null, usedPercent: null, consumptionVariance: null, riskEligible: false, atRisk: null });
    renderOverviewMoney();
    expect(await within(costBlock()).findByText(/Spending isn't linked yet/)).toBeInTheDocument();
    expect(within(costBlock()).getByText('Budget $40')).toBeInTheDocument();
    expect(within(costBlock()).queryByText(/within budget|% used/i)).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Details' }));
    const section = await screen.findByTestId('project-finances');
    expect(section).not.toHaveTextContent(/Partial coverage/);
  });

  it('AC-PMP-003 spending recorded in another currency is never compared with the project-currency budget', async () => {
    h.getProjectFinances.mockResolvedValue(reading({ actuals: actuals([{ category: 'Labor', mapped: true, amount: '10.10' }], '10.10', 'EUR') }));
    h.versions = { data: [activeVersion([['Labor', 40]])], isPending: false, isError: false };
    h.budgetPosition = position({ currency: 'EUR', spent: '10.10', consumption: null, complete: false, usedRatio: null, usedPercent: null, consumptionVariance: null, riskEligible: false, atRisk: null });
    renderOverviewMoney();
    expect(await within(costBlock()).findByText('Budget $40')).toBeInTheDocument();
    expect(within(costBlock()).queryByText(/% used|within budget|over budget/i)).not.toBeInTheDocument();
  });
});

describe('budget read states never show a false zero (AC-B-0-4, AC-PMP-003 budget precedence)', () => {
  it('AC-B-0-4: while the budget read is pending there is no budget-use figure and no zero', async () => {
    h.versions = { data: undefined, isPending: true, isError: false };
    h.budgetPosition = null;
    renderOverviewMoney();
    await waitFor(() => expect(h.getProjectFinances).toHaveBeenCalled());
    expect(within(costBlock()).queryByText(/% used/)).not.toBeInTheDocument();
    expect(costBlock().textContent).not.toMatch(/\b0 of 0\b|0% used/);
  });

  it('AC-B-0-4: a failed budget read shows an error with retry and no budget-use figure', async () => {
    h.versions = { data: undefined, isPending: false, isError: true };
    h.budgetPosition = null;
    renderOverviewMoney();
    expect(await within(costBlock()).findByText('Budget could not be loaded.')).toBeInTheDocument();
    expect(within(costBlock()).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(within(costBlock()).queryByText(/% used/)).not.toBeInTheDocument();
  });

  it('DD-MONEY-4: with no Active budget there is no utilization against a zero denominator', async () => {
    h.versions = { data: [], isPending: false, isError: false };
    h.budgetPosition = null;
    renderOverviewMoney();
    expect(await within(costBlock()).findByText(/No active budget yet/)).toBeInTheDocument();
    expect(within(costBlock()).queryByText(/% used|At risk/)).not.toBeInTheDocument();
  });

  it('AC-W2-1-FE-01: use is Actual over the Active budget lines, not the stored project budget column', async () => {
    h.getProjectFinances.mockResolvedValue(reading({ actuals: actuals([{ category: 'Labor', mapped: true, amount: '95.00' }], '95.00') }));
    h.versions = { data: [activeVersion([['Labor', 100]])], isPending: false, isError: false };
    h.budgetPosition = position({ activeBudgetAmount: '100.00', spent: '95.00', consumption: '95.00', usedRatio: '0.95', usedPercent: '95', consumptionVariance: '-5.00', atRisk: true });
    renderOverviewMoney();
    expect(await within(costBlock()).findByText(/Spent \$95 of \$100/)).toBeInTheDocument();
    expect(within(costBlock()).getByText('At risk')).toBeInTheDocument();
  });

  it('AC-W6-IXD-ATRISK: a healthy project shows its use and no At risk mark', async () => {
    h.getProjectFinances.mockResolvedValue(reading({ actuals: actuals([{ category: 'Labor', mapped: true, amount: '40.00' }], '40.00') }));
    h.versions = { data: [activeVersion([['Labor', 90]])], isPending: false, isError: false };
    h.budgetPosition = position({ activeBudgetAmount: '90.00', spent: '40.00', consumption: '40.00', usedRatio: '0.4444', usedPercent: '44', consumptionVariance: '-50.00' });
    renderOverviewMoney();
    expect(await within(costBlock()).findByText(/Spent \$40 of \$90/)).toBeInTheDocument();
    expect(within(costBlock()).queryByText('At risk')).not.toBeInTheDocument();
  });

  it('AC-W6-IXD-ATRISK: a zero budget gives no use figure, no At risk mark and never NaN', async () => {
    h.getProjectFinances.mockResolvedValue(reading({ actuals: actuals([{ category: 'Labor', mapped: true, amount: '50.00' }], '50.00') }));
    h.versions = { data: [activeVersion([['Labor', 0]])], isPending: false, isError: false };
    h.budgetPosition = position({ activeBudgetAmount: '0.00', spent: '50.00', consumption: '50.00', complete: true, usedRatio: null, usedPercent: null, consumptionVariance: '50.00', riskEligible: false, atRisk: null });
    renderOverviewMoney();
    await within(costBlock()).findByText(/50 over budget/i);
    expect(within(costBlock()).queryByText(/% used/)).not.toBeInTheDocument();
    expect(within(costBlock()).queryByText('At risk')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/NaN/);
  });
});

// Ported from the deleted OverviewTab.test.tsx (Budget snapshot T16 / UX-027 / OD-TAX-1 / T18), against
// the Budget vs actual and Money position blocks that replaced the snapshot card.
describe('Budget vs actual block carries the snapshot behaviours', () => {
  it('UX-027/AC-W2-9-02: an overrun is named an overrun in destructive text, with the spend against the budget', async () => {
    h.getProjectFinances.mockResolvedValue(reading({ actuals: actuals([{ category: 'Labor', mapped: true, amount: '320.00' }], '320.00') }));
    h.versions = { data: [activeVersion([['Labor', 150]])], isPending: false, isError: false };
    h.budgetPosition = position({ activeBudgetAmount: '150.00', spent: '320.00', consumption: '320.00', usedRatio: '2.1333', usedPercent: '213', consumptionVariance: '170.00', atRisk: true });
    renderOverviewMoney();
    const headline = await within(costBlock()).findByText('$170 over budget');
    expect(headline.closest('p')).toHaveClass('text-destructive-text');
    expect(within(costBlock()).getByText(/Spent \$320 of \$150/)).toBeInTheDocument();
  });

  it('UX-027: under-budget money reads as remaining, never as a negative overrun', async () => {
    h.getProjectFinances.mockResolvedValue(reading({ actuals: actuals([{ category: 'Labor', mapped: true, amount: '50.00' }], '50.00') }));
    h.versions = { data: [activeVersion([['Labor', 150]])], isPending: false, isError: false };
    h.budgetPosition = position({ activeBudgetAmount: '150.00', spent: '50.00', consumption: '50.00', usedRatio: '0.3333', usedPercent: '33', consumptionVariance: '-100.00' });
    renderOverviewMoney();
    expect(await within(costBlock()).findByText(/Left after open orders \$100/)).toBeInTheDocument();
    expect(within(costBlock()).getByText(/Committed \$0/)).toBeInTheDocument();
    expect(within(costBlock()).getByText('Within budget')).toBeInTheDocument();
    expect(within(costBlock()).queryByText(/over budget/i)).not.toBeInTheDocument();
  });

  it('issue-1531: spend within budget but commitments over it reads as one verdict that states its basis, not two opposite verdicts', async () => {
    // Spent 30 of 100; an 80 order leaves 10 over after orders.
    h.getProjectFinances.mockResolvedValue(reading({ actuals: actuals([{ category: 'Labor', mapped: true, amount: '30.00' }], '30.00') }));
    h.versions = { data: [activeVersion([['Labor', 100]])], isPending: false, isError: false };
    h.budgetPosition = position({ ledgerBasis: 'pmo', activeBudgetAmount: '100.00', spent: '30.00', openCommitment: '80.00', consumption: '110.00', usedRatio: '1.1', usedPercent: '110', consumptionVariance: '10.00', atRisk: true });
    h.procurements = { data: [{ status: 'Ordered', budget_category: 'Labor', currency: 'USD', open_commitment: 80 }], isPending: false, isError: false };
    h.committed = { data: 80, commitmentSource: 'pmo' };
    renderOverviewMoney();
    // The headline states its basis instead of a bare "Within budget" verdict contradicting the line below it.
    expect(await within(costBlock()).findByText('Within budget on spend')).toBeInTheDocument();
    expect(within(costBlock()).getByText(/10 over once committed orders land/)).toBeInTheDocument();
    expect(within(costBlock()).queryByText('Within budget')).not.toBeInTheDocument();
    expect(within(costBlock()).queryByText('At risk')).not.toBeInTheDocument();
  });

  it('OD-DP-2: an open order and its paid claim count once in what is left after open orders', async () => {
    h.getProjectFinances.mockResolvedValue(reading({ actuals: actuals([{ category: 'Labor', mapped: true, amount: '80.00' }], '80.00') }));
    h.versions = { data: [activeVersion([['Labor', 100]])], isPending: false, isError: false };
    h.budgetPosition = position({ ledgerBasis: 'pmo', activeBudgetAmount: '100.00', spent: '80.00', openCommitment: '80.00', consumption: '80.00', usedRatio: '0.8', usedPercent: '80', consumptionVariance: '-20.00' });
    h.procurements = { data: [{ status: 'Ordered', budget_category: 'Labor', currency: 'USD', open_commitment: 80 }], isPending: false, isError: false };
    h.committed = { data: 80, commitmentSource: 'pmo' };
    renderOverviewMoney();
    expect(await within(costBlock()).findByText(/Left after open orders \$20/)).toBeInTheDocument();
    expect(within(costBlock()).queryByText(/over once committed orders land/)).not.toBeInTheDocument();
  });

  it('item F: by-category figures are money amounts, never a raw "Nh" hours suffix', async () => {
    h.getProjectFinances.mockResolvedValue(reading({ actuals: actuals([{ category: 'Labor', mapped: true, amount: '10.00' }, { category: 'Materials', mapped: true, amount: '0.10' }]) }));
    h.versions = { data: [activeVersion([['Labor', 100_000], ['Materials', 50_000]])], isPending: false, isError: false };
    h.budgetPosition = position({ activeBudgetAmount: '150000.00', spent: '10.10', consumption: '10.10', usedRatio: '0.0001', usedPercent: '0', consumptionVariance: '-149989.90' });
    renderOverviewMoney();
    expect(await within(costBlock()).findByText('$10 of $100,000')).toBeInTheDocument();
    expect(within(costBlock()).getByText('$0.10 of $50,000')).toBeInTheDocument();
    expect(costBlock().textContent).not.toMatch(/\b\d+h\b/);
  });

  it('T18: the block opens the Budget area', async () => {
    const onOpenBudget = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><CostBlock project={project} onOpenBudget={onOpenBudget} /></MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Open budget' }));
    expect(onOpenBudget).toHaveBeenCalledOnce();
  });

  it('OD-TAX-1 §2: the money blocks state the tax basis from the project row itself', async () => {
    renderOverviewMoney();
    const money = await screen.findByRole('region', { name: /Money position/ });
    expect(within(money).getAllByText(/excl\. tax/).length).toBeGreaterThan(0);
    expect(within(costBlock()).getAllByText(/excl\. tax/).length).toBeGreaterThan(0);
  });
});
