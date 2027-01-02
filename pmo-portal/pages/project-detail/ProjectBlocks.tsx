import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { useMayViewProjectMoney } from '@/src/hooks/useProjectMoneyScope';
import { scrollBehavior } from '@/src/lib/motion';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { FigureHiddenLine, ProgressBar, TaxBasisLabel, useFigureReport, type HiddenFigure } from '@/src/components/blocks/figures';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Icon } from '@/src/components/blocks/Icon';
import { RetryButton } from './RetryButton';
import { ListState } from '@/src/components/blocks/ListState';
import { cn } from '@/src/lib/ui/cn';
import { Figure, StatTiles } from '@/src/components/blocks/figures';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useProjectFinances } from '@/src/hooks/useProjectFinances';
import { useTasks } from '@/src/hooks/useTasks';
import { useBoqItems, useProjectBilling } from '@/src/hooks/useProgressBilling';
import { useSalesInvoices } from '@/src/hooks/useRevenue';
import { useMilestones } from '@/src/hooks/useMilestones';
import { completionPct, formatDayYear, daysOverdue, formatPercent, formatTableMoney, formatTileMoney } from '@/src/lib/format';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { isTaxTreatment } from '@/src/lib/taxTreatment';
import { HALF_CENT, contractBases, contractShare } from '@/src/lib/contractShares';
import { budgetLeftAfterOrders, deriveMargin } from '@/src/lib/projectFinances';
import { isMoneyAtRisk } from '@/src/lib/dashboardConstants';
import { useProjectCommittedSpend, useProjectProcurements } from '@/src/hooks/useProcurements';
import { buildBudgetSummaryRows, resolveProjectCommitment, uncategorizedSpendNote } from '@/src/lib/budget/budgetModel';
import MilestoneStrip from './MilestoneStrip';
import { useBudgetPosition } from '@/src/hooks/useProjectPosition';
import { settlementFromFinanceBuckets, settlementIn } from '@/src/lib/invoiceSettlement';
import ProjectProfitLossSection from './ProjectProfitLossSection';
import { ProjectFinancesSection } from './ProjectFinancesSection';
import { countedTasks } from '@/src/lib/tasks/taskTree';
import { taskMilestoneIds } from '@/src/lib/delivery/milestoneRollup';

/** Full whole-unit amount with its currency, right-aligned and tabular where it sits in a column (screen rules, Numbers). */
const moneyIn = (currency: string) => (value: number) => formatTableMoney(value, currency) ?? String(value);
const pctOf = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

/** The one style for an in-block action: a quiet text action on the heading row, 44px tap area. */
export const BlockAction: React.FC<{ onClick?: () => void; to?: string; children: React.ReactNode; expanded?: boolean; className?: string }> = ({ onClick, to, children, expanded, className }) => {
  const cls = cn('hit-target touch-target inline-flex items-center text-sm font-semibold text-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className);
  return to
    ? <Link to={to} className={cls}>{children}</Link>
    : <button type="button" onClick={onClick} aria-expanded={expanded} className={cls}>{children}</button>;
};

/** Block chrome: heading, its unit/basis once, an optional action on the same baseline. */
export const Block: React.FC<{ id: string; title: string; unit?: React.ReactNode; action?: React.ReactNode; /** A short state beside the title. */ note?: React.ReactNode; fillRow?: boolean; children: React.ReactNode }> = ({ id, title, unit, action, note, fillRow = false, children }) => {
  // The unit sits on the heading row; beside an action it takes the line under the title.
  return <RecordSection headingId={id} title={title} badge={note} subline={action ? unit : undefined} actions={action ?? (unit && <span className="text-sm text-muted-foreground">{unit}</span>)} className={cn('min-w-0', fillRow && 'flex h-full flex-col')} bodyClassName={fillRow ? 'flex flex-1 flex-col' : undefined}>
    {children}
  </RecordSection>;
};

const Headline: React.FC<{ tone?: 'danger'; tooltip?: string; children: React.ReactNode }> = ({ tone, tooltip, children }) => (
  <p className={cn('text-group font-semibold leading-tight tabular-nums', tone === 'danger' ? 'text-destructive-text' : 'text-foreground')}>
    {tooltip ? <Tooltip content={tooltip}><span tabIndex={0}>{children}</span></Tooltip> : children}
  </p>
);
const Sub: React.FC<{ tooltip?: string; children: React.ReactNode }> = ({ tooltip, children }) => (
  <p className="mt-1 text-sm tabular-nums text-muted-foreground">{tooltip ? <Tooltip content={tooltip}><span tabIndex={0}>{children}</span></Tooltip> : children}</p>
);
const Note: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="mt-4 text-sm text-muted-foreground">{children}</p>;
const FixLink: React.FC<{ to: string; children: React.ReactNode }> = ({ to, children }) => (
  <Link to={to} className="font-semibold text-primary-text hover:underline">{children}</Link>
);


/* ── Money: how much of the contract have we billed and collected? ─────────────────────────── */

const MoneyBlockView: React.FC<{ project: ProjectWithRefs; fillRow?: boolean }> = ({ project, fillRow = false }) => {
  const { t } = useTranslation('project');
  const whole = moneyIn(project.currency);
  const [financeDetailsOpen, setFinanceDetailsOpen] = useState(false);
  const q = useProjectFinances(project.id);
  const may = usePermission();
  const canViewMoney = useMayViewProjectMoney();
  const boq = useBoqItems(project.id);
  const billing = useProjectBilling(project.id);
  const invoices = useSalesInvoices(project.id, { enabled: canViewMoney });
  const unit = (
    <>
      {project.currency}
      {isTaxTreatment(project.tax_treatment) && <> · <TaxBasisLabel treatment={project.tax_treatment} showDetails={false} className="inline text-sm text-muted-foreground" /></>}
    </>
  );
  const title = t('projectDetail.money.positionTitle', 'Money position');
  // A block that failed before it loaded keeps its failure, marked as retrying, while Retry re-reads.
  const moneyLoading = q.isPending || boq.isPending || billing.isPending;
  const money = useHeldFailure(!moneyLoading && (q.isError || !q.data || boq.isError || billing.isError || !billing.data), moneyLoading, { identity: project.id });
  // Statements have their own authorized read; keep their keyed host mounted while
  // the independent money projections load or fail, so their catalogue starts immediately.
  if (money.pending) return <Block id="pd-money" title={title} unit={unit} fillRow={fillRow}><ListState variant="loading" rows={4} section={title} holdClass="min-h-32" /><ProjectProfitLossSection key="statements" projectId={project.id} /></Block>;
  if (money.failed || !q.data || !billing.data) {
    return <Block id="pd-money" title={title} unit={unit} fillRow={fillRow}><ListState variant="error" section={title} holdClass="min-h-32" retrying={money.retrying} onRetry={() => { void q.refetch(); void boq.refetch(); void billing.refetch(); }} /><ProjectProfitLossSection key="statements" projectId={project.id} /></Block>;
  }

  const data = q.data;
  const boqItems = boq.data ?? [];
  const hasBoq = boqItems.length > 0;
  const rates = new Map(boqItems.map((item) => [item.id, Number(item.rate)]));
  const itemsTotal = hasBoq ? boqItems.reduce((sum, item) => sum + Number(item.quantity) * Number(item.rate), 0) : null;
  const approvedNet = billing.data.contractNet;
  const contract = contractBases(project, approvedNet, itemsTotal);
  const allocations = billing.data.contractLines.flatMap((line) => line.allocations);
  const ordered = hasBoq
    ? allocations.reduce((sum, allocation) => sum + allocation.quantity * (rates.get(allocation.boqItemId) ?? 0), 0)
    : null;
  const delivered = hasBoq
    ? allocations.reduce((sum, allocation) => sum + (allocation.acceptedQuantity ?? 0) * (rates.get(allocation.boqItemId) ?? 0), 0)
    : null;
  // #2204: Invoiced and Paid read the server projection's per-currency bucket on the gross (incl. tax) basis, so
  // Paid + outstanding = Invoiced. A second or other currency is unknown, never the project-currency subset.
  const settlementReading = settlementFromFinanceBuckets(data.invoices);
  const settlement = settlementReading ? settlementIn(settlementReading, project.currency) : null;
  const settlementCurrencyUnknown = settlementReading !== null && settlement === null;
  const invoiced = settlement?.gross ?? null;
  const paid = settlement?.settled ?? null;
  const cash = data.cash_received;
  const cashSum = cash?.state === 'known'
    ? cash.buckets.filter((bucket) => bucket.currency === project.currency).reduce((sum, bucket) => sum + Number(bucket.amount), 0)
    : null;
  // Zero received next to invoices is more likely receipts not synced yet than a real zero: unknown never reads as 0.
  const cashUnconfirmed = cashSum === 0 && (invoiced ?? 0) > 0;
  const cashReceived = cashUnconfirmed ? null : cashSum;
  const marginBucket = data.invoices.find((bucket) => bucket.currency === project.currency);
  const margin = marginBucket && data.actuals ? deriveMargin(marginBucket, data.actuals) : null;
  const marginAmount = margin && margin.reason === null && margin.amount !== null ? Number(margin.amount) : null;
  const explain = (content: string, value: React.ReactNode, className = 'font-semibold tabular-nums text-foreground') => (
    <Tooltip content={content}><span tabIndex={0} className={className}>{value}</span></Tooltip>
  );
  // C4: a figure the system cannot know is left out of the strip; the reason is said once below it.
  const steps = [
    { key: 'ordered', label: t('projectDetail.money.ordered', 'In work orders'), value: ordered, source: t('projectDetail.money.orderedSource', 'Sum of issued work-order allocations multiplied by BoQ unit rates.') },
    { key: 'delivered', label: t('projectDetail.money.delivered', 'Delivered'), value: delivered, source: t('projectDetail.money.deliveredSource', 'Sum of accepted quantities multiplied by BoQ unit rates.') },
    { key: 'invoiced', label: t('projectDetail.money.invoiced', 'Invoiced'), value: invoiced, source: t('projectDetail.money.invoicedSource', 'Sum of non-draft, non-cancelled invoices in the project currency, including tax.') },
    { key: 'paid', label: t('projectDetail.money.paid', 'Paid'), value: paid, source: t('projectDetail.money.paidSource', 'Invoice amount including tax, less accounting outstanding balance; this is settlement, not receipt cash.') },
  ].filter((step): step is { key: string; label: string; value: number; source: string } => step.value !== null);
  const stepLabels = { ordered: t('projectDetail.money.ordered', 'In work orders'), delivered: t('projectDetail.money.delivered', 'Delivered'), invoiced: t('projectDetail.money.invoiced', 'Invoiced'), paid: t('projectDetail.money.paid', 'Paid') };
  const marginHiddenReason = margin?.reason === 'different-currencies'
    ? t('projectDetail.money.marginOutCurrency', 'Gross margin is left out because spending and billed work use different currencies.')
    : margin?.reason === 'work-unavailable'
      ? t('projectDetail.money.marginOutWork', 'Gross margin is left out until billed-work revenue is complete.')
      : margin?.reason === 'restricted-rows'
        ? t('projectDetail.money.marginOutRestricted', 'Gross margin is hidden because some spending is restricted.')
        : margin?.reason === 'actuals-unavailable'
          ? t('projectDetail.money.marginOutActuals', 'Gross margin is left out until spending is linked for every budget category.')
          : t('projectDetail.money.marginOutNoInvoices', 'Gross margin starts with the first invoice in the project currency.');
  const hidden: HiddenFigure[] = [
    ...(project.contract_value === null && !hasBoq ? [{ label: t('projectDetail.money.contract', 'Contract'), reason: t('projectDetail.money.contractUnavailable', 'Contract value is not recorded.') }] : []),
    ...(ordered === null ? [{ label: stepLabels.ordered, reason: t('projectDetail.money.noBoq', 'Ordered and delivered values are not tracked until the project has a BoQ.') }] : []),
    ...(delivered === null ? [{ label: stepLabels.delivered, reason: t('projectDetail.money.noBoq', 'Ordered and delivered values are not tracked until the project has a BoQ.') }] : []),
    ...(settlementCurrencyUnknown
      ? [{ label: t('projectDetail.money.invoicedAndPaid', 'Invoiced and paid'), reason: t('projectDetail.money.settlementCurrencyOut', 'Invoiced and paid are left out because the invoices are not all in the project currency.') }]
      : [
        ...(invoiced === null ? [{ label: stepLabels.invoiced, reason: t('projectDetail.money.invoicedOut', 'Invoiced is left out until every invoice amount is known.') }] : []),
        ...(paid === null ? [{ label: stepLabels.paid, reason: t('projectDetail.money.paidOut', 'Paid is left out until every invoice balance is known.') }] : []),
      ]),
    ...(marginAmount === null ? [{ label: t('projectDetail.money.grossMargin', 'Gross margin'), reason: marginHiddenReason }] : []),
    ...(cashReceived === null ? [{
      label: cashUnconfirmed
        ? t('projectDetail.money.cashUnmatchedShort', 'Cash received (no receipt matched yet)')
        : cash?.state === 'incomplete'
          ? t('projectDetail.money.cashIncompleteShort', 'Cash received (receipts not allocated to invoices)')
          : cash?.state === 'unavailable' && cash.reason === 'invalid-reading'
            ? t('projectDetail.money.cashInvalidShort', 'Cash received (receipt reading not verified)')
            : t('projectDetail.money.cashReceived', 'Cash received'),
      reason: cashUnconfirmed
        ? t('projectDetail.money.cashUnmatchedShort', 'Cash received (no receipt matched yet)')
        : cash?.state === 'incomplete'
          ? t('projectDetail.money.cashIncompleteShort', 'Cash received (receipts not allocated to invoices)')
          : cash?.state === 'unavailable' && cash.reason === 'invalid-reading'
            ? t('projectDetail.money.cashInvalidShort', 'Cash received (receipt reading not verified)')
            : t('projectDetail.money.cashUnavailable', 'Receipt-backed cash is not available yet.'),
      // Walk G9: the fix lives on Receivables, so only a role Finance admits is sent there.
      link: may('view', 'finance') ? { to: '/finance/receivables?view=payments', label: t('projectDetail.money.matchPayments', 'Match payments') } : undefined,
    }] : []),
  ];
  const tile = (value: number) => formatTileMoney(value, project.currency) ?? whole(value);
  const figures = [
    ...steps,
    // Received qualifies Paid (settled in accounting vs cash matched), so it is Paid's caption; its own figure only when Paid is unknown.
    ...(cashReceived === null || paid !== null ? [] : [{
      key: 'received', label: t('projectDetail.money.cashReceivedFigure', 'Received'), value: cashReceived,
      source: t('projectDetail.money.cashReceivedSource', 'Customer receipts matched to this project’s invoices.'),
    }]),
    // Gross margin is a tile only while it is known; the hidden-figures line says why it is not.
    ...(marginAmount === null ? [] : [{
      key: 'margin', label: t('projectDetail.money.grossMargin', 'Gross margin'), value: marginAmount,
      source: t('projectDetail.money.marginSource', 'Billed-work revenue less complete recorded spending in the same currency.'),
    }]),
  ];

  return (
    <Block id="pd-money" title={title} unit={unit} fillRow={fillRow}>
      {/* The client's money, two figures a row: each amount with its name and its share of the contract. The contract value
          itself is a header fact. Tiles carry 2–3 significant digits; the exact amount is the hover title and the screen-reader text. */}
      {figures.length > 0 && <StatTiles columns={2} captionBeside tiles={figures.map((step) => {
        const pct = step.key === 'received' || step.key === 'margin' || step.value === 0 ? null
          : contractShare(step.value, step.key === 'ordered' || step.key === 'delivered' ? contract.net : contract.withTax);
        return {
          label: explain(step.source, step.label, 'text-foreground'),
          value: tile(step.value),
          exactValue: whole(step.value),
          testId: `money-figure-${step.key}`,
          tone: step.key === 'margin' && step.value < 0 ? 'neg' as const : undefined,
          sub: pct === null && !(step.key === 'paid' && cashReceived !== null) ? undefined : <>
            {pct !== null && t('projectDetail.money.shareOfContract', '{{percent}}% of contract', { percent: pct })}
            {step.key === 'paid' && cashReceived !== null && <span data-testid="money-lead-cash" className="block tabular-nums">{t('projectDetail.money.receivedCaption', 'Received {{amount}}', { amount: tile(cashReceived) })}</span>}
          </>,
        };
      })} />}
      {itemsTotal !== null && Math.abs(itemsTotal - approvedNet) >= HALF_CENT && <Note>{contract.itemsAreContract
        ? t('projectDetail.money.itemsExceed', 'Contract items add up to {{amount}}. The shares above use that total.', { amount: whole(itemsTotal) })
        : t('projectDetail.money.itemsBelow', 'Contract items add up to {{amount}} so far. The shares above use the approved contract value.', { amount: whole(itemsTotal) })}</Note>}
      {invoices.isError && <Note>{t('projectDetail.money.invoiceError', 'Invoice settlement could not be loaded.')} <RetryButton onRetry={() => void invoices.refetch()} /></Note>}
      {cashReceived !== null && paid !== null && paid > cashReceived && (
        <Note>
          {t('projectDetail.money.paidNotReceived', '{{amount}} is settled in accounting but no receipt is matched to it yet.', { amount: whole(paid - cashReceived) })}{' '}
          <FixLink to="/finance/receivables?view=payments">{t('projectDetail.money.matchPayments', 'Match payments')}</FixLink>
        </Note>
      )}
      {/* One foot row: the figures this panel cannot compute yet, and the full finance details. */}
      <div aria-hidden="true" className="h-3 shrink-0" />
      <div className={cn('flex flex-wrap items-center justify-between gap-x-4', fillRow && 'mt-auto')} data-testid="money-position-details">
        {hidden.length > 0 && <FigureHiddenLine compact figures={hidden.map((figure) => ({ ...figure, label: figure.label.replace(/\s*\(.*\)$/u, '') }))} className="text-control text-muted-foreground" />}
        <button type="button" aria-expanded={financeDetailsOpen} onClick={() => setFinanceDetailsOpen((open) => !open)}
          className="hit-target touch-target inline-flex items-center gap-2 cursor-pointer text-sm font-semibold text-muted-foreground hover:text-foreground">
          <Icon name="chev" className={`size-3.5 transition-transform motion-reduce:transition-none ${financeDetailsOpen ? 'rotate-90' : ''}`} />
          {t('projectDetail.money.details', 'Details')}
        </button>
        {financeDetailsOpen && <div className="basis-full space-y-4 pt-4"><ProjectFinancesSection project={project} /></div>}
      </div>
      <ProjectProfitLossSection key="statements" projectId={project.id} />
    </Block>
  );
};

/* ── Cost: are we spending within budget, and where not? ─────────────────────────────────── */
const CostUnit: React.FC<{ project: ProjectWithRefs }> = ({ project }) => (
  <>
    {project.currency}
    {project.tax_treatment && <> · <TaxBasisLabel treatment={project.tax_treatment} showDetails={false} className="inline text-sm text-muted-foreground" /></>}
  </>
);

const EstimatedBudgetBlock: React.FC<{ project: ProjectWithRefs }> = ({ project }) => {
  const { t } = useTranslation('project');
  const whole = moneyIn(project.currency);
  const amount = project.budget;
  return (
    <Block id="pd-cost" title={t('projectDetail.cost.estimateTitle', 'Budget')} unit={<CostUnit project={project} />}>
      <Headline tooltip={t('projectDetail.cost.estimateTooltip', 'Estimated budget from the project record; not an active budget version.')}>{amount == null
        ? t('projectDetail.cost.noEstimate', 'No estimated budget yet')
        : t('projectDetail.cost.estimated', 'Estimated budget {{amount}}', { amount: whole(Number(amount)) })}</Headline>
    </Block>
  );
};

const CostBlockView: React.FC<{ project: ProjectWithRefs; onOpenBudget?: () => void; isPipeline?: boolean; showUnit?: boolean; /** Rows under the categories: billing milestones, performance. */ footer?: React.ReactNode }> = ({ project, onOpenBudget, isPipeline = false, showUnit = true, footer }) => (
  isPipeline ? <EstimatedBudgetBlock project={project} /> : <ActiveCostBlock project={project} onOpenBudget={onOpenBudget} showUnit={showUnit} footer={footer} />
);

const ActiveCostBlock: React.FC<{ project: ProjectWithRefs; onOpenBudget?: () => void; showUnit?: boolean; footer?: React.ReactNode }> = ({ project, onOpenBudget, showUnit = true, footer: footerRows }) => {
  const footer = footerRows && <div className="mt-4 min-w-0 divide-y divide-border/70 border-t border-border/70 [&>*]:py-3 [&>*:last-child]:pb-0 [&>[data-near-viewport=seen]:empty]:hidden">{footerRows}</div>;
  const { t } = useTranslation('project');
  const whole = moneyIn(project.currency);
  const may = usePermission();
  const canFixSetup = may('manage', 'orgAccounting');
  const pos = useBudgetPosition(project, true, { refetchOnMount: false });
  const canReadProcurements = may('view', 'procurement');
  const committed = useProjectCommittedSpend(canReadProcurements ? project.id : null, canReadProcurements);
  const procurements = useProjectProcurements(canReadProcurements ? project.id : null);
  const label = (c: string) => budgetCategoryLabel(c, t);
  const title = t('projectDetail.cost.title', 'Budget');
  const cost = useHeldFailure(pos.isError, pos.isPending || pos.budgetPositionPending, { identity: project.id });
  // No spending to compare: the page's one hidden-figures line says so; the card does not repeat it.
  const spendingUnlinked = pos.hasBudget && pos.canSeeActual && pos.spent === null && !pos.currencyDiffers && !pos.actualsPending && !pos.actualsError;
  const inFigureScope = useFigureReport(spendingUnlinked
    ? [{
      label: t('projectDetail.budget.spent', 'Spent'),
      reason: t('projectDetail.cost.hiddenSpending', 'spending is not linked'),
      link: canFixSetup ? { to: '/administration/accounting#budget-account-map', label: t('projectDetail.cost.setUp', 'Set up') } : undefined,
    }]
    : []);
  const action = onOpenBudget && <BlockAction onClick={onOpenBudget}>{t('projectDetail.cost.openBudgetArea', 'Open budget')}</BlockAction>;

  if (cost.pending) return <Block id="pd-cost" title={title}><ListState variant="loading" rows={4} section={title} holdClass="min-h-32" />{footer}</Block>;
  if (cost.failed) {
    return <Block id="pd-cost" title={title}><ListState variant="error" section={title} holdClass="min-h-32" retrying={cost.retrying} onRetry={() => void pos.refetch()} />{footer}</Block>;
  }
  if (!pos.hasBudget) {
    return (
      <Block id="pd-cost" title={title} action={action}>
        <p data-empty="" className="text-sm text-muted-foreground">{t('projectDetail.cost.noBudget', 'No active budget yet, so spending can’t be compared.')}</p>
        {footer}
      </Block>
    );
  }
  const worst = pos.overRows[0];
  const summaryTooltip = pos.ledgerBasis === 'pmo'
    ? t('projectDetail.cost.summaryTooltip', 'Spent as a share of budget, before tax.')
    : t('projectDetail.cost.summaryTooltipLedger', 'Project budget used is ledger spending divided by the active budget, before tax. Spent and category detail are shown separately.');
  const noActuals = pos.rows.every((row) => row.actual === null);
  const rows = pos.rows.slice().sort((a, b) => {
    // Nothing spent to compare: the rows are a comparison across categories, largest budget first.
    if (noActuals) return b.budget - a.budget;
    if (a.actual === null) return b.actual === null ? label(a.category).localeCompare(label(b.category)) : 1;
    if (b.actual === null) return -1;
    const aOver = a.actual > a.budget ? 1 : 0;
    const bOver = b.actual > b.budget ? 1 : 0;
    if (aOver !== bOver) return bOver - aOver;
    if (aOver && bOver) return (b.actual! - b.budget) - (a.actual! - a.budget);
    const aUse = a.budget > 0 ? a.actual / a.budget : a.actual > 0 ? Number.POSITIVE_INFINITY : 0;
    const bUse = b.budget > 0 ? b.actual / b.budget : b.actual > 0 ? Number.POSITIVE_INFINITY : 0;
    return bUse - aUse;
  });
  const fallbackRows = canReadProcurements && committed.commitmentSource === 'pmo' && !procurements.isPending && !procurements.isError
    ? buildBudgetSummaryRows({
      lines: pos.rows.map((row) => ({ category: row.category, description: null, budgeted_amount: row.budget })),
      actuals: pos.rows, procurements: procurements.data, canReadProcurements, currency: project.currency,
    }) : null;
  const committedFigure = resolveProjectCommitment(pos.openCommitment, fallbackRows);
  const maxBudget = Math.max(0, ...pos.rows.map((row) => row.budget));
  const budgetAvailable = pos.budgetAvailable ?? (pos.spent === null || pos.budgetComparisonKnown);
  // Budget used holds spending and open orders, with an open order and its paid claim once (OD-DP-2).
  const usedWithOrders = pos.ledgerBasis === 'pmo' && pos.spent !== null && pos.openCommitment !== null && pos.consumption != null ? Number(pos.consumption) : null;
  const remaining = budgetLeftAfterOrders(pos.budgetComparisonKnown ? pos.budget : null, usedWithOrders ?? pos.spent, usedWithOrders === null ? committedFigure : 0);
  // The headline follows spending; open orders can separately cross the budget.
  const atRisk = isMoneyAtRisk({ status: project.status as string, budget: pos.budget, budgetCurrency: project.currency, projectCurrency: project.currency, spent: pos.spent, actualCurrency: pos.spent === null ? null : project.currency, actualComplete: pos.spent !== null });
  const overOnceCommitted = remaining !== null && remaining < 0 && pos.projectOver === null && !worst;
  const verdict = !pos.canSeeActual || pos.spent === null || !budgetAvailable ? null
    : pos.projectOver !== null ? <Headline tone="danger" tooltip={summaryTooltip}>{t('projectDetail.cost.projectOver', '{{amount}} over budget', { amount: whole(pos.projectOver) })}</Headline>
      : worst ? <Headline tone="danger" tooltip={summaryTooltip}>{t('projectDetail.cost.categoryOver', '{{category}} is {{amount}} over budget', { category: label(worst.category), amount: whole(worst.actual! - worst.budget) })}</Headline>
        : <Headline tooltip={summaryTooltip}>{overOnceCommitted ? t('projectDetail.cost.withinOnSpend', 'Within budget on spend') : t('projectDetail.cost.within', 'Within budget')}</Headline>;

  // Spending known only as a total has no column to sit in, so the words carry it.
  const totalShown = rows.length > 0 && !noActuals && pos.canSeeActual && pos.spent !== null && pos.budget !== null && budgetAvailable;
  const answer = pos.canSeeActual && pos.spent !== null && !budgetAvailable ? (
    <Sub>{t('projectDetail.cost.spentOnly', 'Spent {{spent}}', { spent: whole(pos.spent) })}</Sub>
  ) : !pos.canSeeActual || pos.spent === null ? (
    <Headline tooltip={summaryTooltip}>{t('projectDetail.cost.budgetOnly', 'Budget {{budget}}', { budget: whole(pos.budget) })}</Headline>
  ) : (
    <Sub tooltip={summaryTooltip}>
      {t('projectDetail.cost.withinSub', 'Spent {{spent}} of {{budget}}', { spent: whole(pos.spent), budget: whole(pos.budget) })}{Number(pos.budget) > 0 && ` (${formatPercent(budgetUse(Number(pos.budget), pos.spent) / 100, 0)})`}
      {atRisk && <span className="ml-2 font-semibold text-warning-foreground">{t('projectDetail.cost.atRisk', 'At risk')}</span>}
    </Sub>
  );

  // One row's cells. A narrow panel reads three lines: name and percent, the full-width bar, then "spent of budget" and what is left.
  const costCells = (name: string, budget: number, actual: number | null, bar: React.ReactNode, total = false) => {
    const over = actual !== null && actual > budget;
    const variance = actual === null ? '—' : over
      ? t('projectDetail.cost.over', '{{amount}} over', { amount: whole(actual - budget) })
      : t('projectDetail.cost.left', '{{amount}} left', { amount: whole(budget - actual) });
    const figure = cn('whitespace-nowrap text-right @3xl:block', total ? 'text-foreground' : 'text-muted-foreground');
    return <>
      <span className={cn('min-w-0 break-words text-foreground', !total && 'font-normal')}>{name}</span>
      <Figure className={cn(figure, !noActuals && 'hidden')}>{whole(budget)}</Figure>
      {!noActuals && <>
        <Figure className={cn(figure, 'hidden')}>{actual === null ? '—' : whole(actual)}</Figure>
        <span aria-hidden="true" className={cn('text-right tabular-nums @3xl:hidden', over ? 'text-destructive-text' : 'text-foreground')}>{actual === null ? '' : budget > 0 || actual === 0 ? formatPercent(budgetUse(budget, actual) / 100, 0) : '—'}</span>
        <Figure className={cn('whitespace-nowrap text-right @max-3xl:order-3 @max-3xl:text-control', over ? 'text-destructive-text' : total ? 'text-foreground' : 'text-muted-foreground')}>{variance}</Figure>
        <Figure className="text-control text-muted-foreground @max-3xl:order-2 @3xl:hidden">{actual === null ? whole(budget) : t('projectDetail.cost.rowSpent', '{{spent}} of {{budget}}', { spent: whole(actual), budget: whole(budget) })}</Figure>
      </>}
      <span className={cn('flex min-w-0 items-center', '@max-3xl:order-1 @max-3xl:col-span-2')}>{bar}</span>
    </>;
  };

  return (
    <Block id="pd-cost" title={title} unit={showUnit ? <CostUnit project={project} /> : undefined} action={action}>
      {/* The Total row carries spent, budget and what is left; the words lead only where no table can. */}
      {!totalShown && verdict}
      {!totalShown && answer}
      <p className="text-sm tabular-nums text-muted-foreground">
        {totalShown && atRisk && <span className="mr-2 font-semibold text-warning-foreground">{t('projectDetail.cost.atRisk', 'At risk')}</span>}
        {committedFigure === null
          ? t('projectDetail.cost.commitmentsUnknown', 'Open orders are unknown')
          : t('projectDetail.cost.committedInOrders', 'Committed {{amount}}', { amount: whole(committedFigure) })}
        {/* The unlinked note says why spending is missing; the clause would say it twice. */}
        {pos.spent === null && !(spendingUnlinked && !inFigureScope) && <> · {t('projectDetail.cost.spendingUnavailable', 'Spending is unavailable')}</>}
        {!budgetAvailable && <> · {t('projectDetail.cost.budgetUnavailable', 'Budget is unavailable for comparison')}</>}
        {pos.spent !== null && budgetAvailable && <> · {committedFigure === null || remaining === null
          ? t('projectDetail.cost.leftUnknown', 'Left after open orders is unknown')
          : remaining < 0
            ? overOnceCommitted
              ? t('projectDetail.cost.snapshotOverOnCommitments', '{{amount}} over once committed orders land', { amount: whole(Math.abs(remaining)) })
              : t('projectDetail.budget.overAfterOrdersAmount', '{{amount}} over after open orders', { amount: whole(Math.abs(remaining)) })
            : t('projectDetail.cost.leftAfterOrders', 'Left after open orders {{amount}}', { amount: whole(remaining) })}</>}
      </p>
      {pos.actualsPending && <Note>{t('projectDetail.cost.spendingChecking', 'Checking spending…')}</Note>}
      {pos.actualsError && <Note>{t('projectDetail.cost.spendingError', "Couldn't check spending")} <RetryButton onRetry={() => void pos.refetchActuals()} /></Note>}
      {pos.budgetPositionError && <Note>{t('projectDetail.cost.spendingError', "Couldn't check spending")} <RetryButton onRetry={() => void pos.refetchActuals()} /></Note>}
      {pos.uncategorized && pos.spent !== null
        ? <Note>{uncategorizedSpendNote(pos.uncategorized.amount, pos.spendCurrency ?? project.currency, t)}</Note>
        : pos.unknown > 0 && pos.spent !== null && <Note>{t('projectDetail.budget.uncategorizedTotalKnown', 'Not split by category')}</Note>}
      {pos.canSeeActual && pos.currencyDiffers && !pos.actualsPending && !pos.actualsError && (
        <Note>{t('projectDetail.cost.currencyDiffers', 'Spending is recorded in {{currency}}, not the project currency, so it is not compared with the budget.', { currency: pos.spendCurrency })}</Note>
      )}
      {spendingUnlinked && !inFigureScope && (
        <Note>
          {t('projectDetail.cost.spendingUnlinked', "Spending isn't linked yet.")}{' '}
          {canFixSetup
            ? <FixLink to="/administration/accounting#budget-account-map">{t('projectDetail.cost.finishSetup', 'Finish spending setup')}</FixLink>
            : t('projectDetail.cost.askAdmin', 'An administrator can finish the setup.')}
        </Note>
      )}
      {rows.length > 0 && (
        // Category, budget, spent, what is left, then the bar column at the right edge. The project total leads.
        <div className="@container mt-4 text-sm">
          {/* Visual column heads; each row link already names its category and use for assistive tech. */}
          <div aria-hidden="true" className={cn(noActuals ? SHARE_GRID : BUDGET_GRID, 'hidden border-b border-border/70 bg-muted/50 px-3 py-2 text-control text-muted-foreground')}>
            <span>{t('projectDetail.cost.colCategory', 'Category')}</span>
            <span className="text-right">{t('projectDetail.cost.colBudget', 'Budget')}</span>
            {!noActuals && <><span className="text-right">{t('projectDetail.budget.spent', 'Spent')}</span><span className="text-right">{t('projectDetail.cost.colVariance', 'Difference')}</span></>}
            <span>{noActuals ? t('projectDetail.cost.colShare', 'Share of budget') : t('projectDetail.cost.colUsed', 'Used')}</span>
          </div>
          {totalShown && <div data-testid="budget-total-row" className={cn(BUDGET_GRID, 'border-b border-border/70 bg-muted/30 px-3 py-2.5 font-semibold')}>
            {costCells(t('projectDetail.cost.total', 'Total'), Number(pos.budget), pos.spent, <ProgressBar value={budgetUse(Number(pos.budget), pos.spent!)} showValue={Number(pos.budget) > 0 || pos.spent === 0} widthless className={USE_BAR} aria-label={t('projectDetail.cost.totalUse', 'The project uses {{percent}}% of budget', { percent: budgetUse(Number(pos.budget), pos.spent!) })} />, true)}
          </div>}
          {rows.map((r) => {
            const pct = r.actual === null ? null : budgetUse(r.budget, r.actual);
            const detail = t('projectDetail.cost.categoryTooltip', 'Active category budget and mapped spending before tax. Source: the active budget and project finance records.');
            return (
              <div key={r.category} className="border-b border-border/70 last:border-b-0">
                <Tooltip content={detail} block>
                  <Link to={`/projects/${project.id}/budget`} onClick={onOpenBudget ? (event) => { event.preventDefault(); onOpenBudget(); } : undefined}
                    aria-label={t('projectDetail.cost.openCategory', 'Open {{category}} in Budget', { category: label(r.category) })}
                    className={cn(noActuals ? SHARE_GRID : BUDGET_GRID, 'w-full px-3 py-2.5 hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}>
                    {costCells(label(r.category), r.budget, r.actual, <>
                      {pct === null && maxBudget > 0 && <span aria-hidden="true" data-testid="category-budget-bar" className="h-1.5 w-full rounded-full bg-secondary">
                        <span className="block h-full rounded-full bg-mark-neutral/60" style={{ width: `${Math.round((r.budget / maxBudget) * 100)}%` }} />
                      </span>}
                      {pct !== null && <ProgressBar value={pct} showValue={r.budget > 0 || r.actual === 0} widthless className={USE_BAR} aria-label={r.budget === 0 && r.actual! > 0
                        ? t('projectDetail.cost.categoryNoBudget', '{{category}} has spending with no budget', { category: label(r.category) })
                        : t('projectDetail.cost.categoryUse', '{{category}} uses {{percent}}% of budget', { category: label(r.category), percent: pct })} />}
                    </>)}
                  </Link>
                </Tooltip>
              </div>
            );
          })}
        </div>
      )}
      {footer}
    </Block>
  );
};

/* ── Delivery: phase progress, dated task work, and phase planning ────────────────────────── */


/** The header's "Update phases": `requested` opens the planner once, `onOpened` clears the request, `onClosed` returns the focus to it. */
export interface PhasePlannerRequest { requested: boolean; onOpened: () => void; onClosed?: () => void }

/** Bring one element of the page under its top bar. Only the page scrolls: scrollIntoView also moves the app frame around it, which hides the phone's bottom bar. */
const scrollPageTo = (element: HTMLElement | null | undefined, behavior: ScrollBehavior) => {
  const page = element?.closest('main');
  if (element && page) page.scrollBy?.({ top: element.getBoundingClientRect().top - page.getBoundingClientRect().top - 88, behavior });
};
const phaseRow = (id: string | null) => (id ? document.querySelector<HTMLElement>(`[data-phase-id="${CSS.escape(id)}"]`) : null);

const DeliveryBlockView: React.FC<{ projectId: string; isPipeline?: boolean; /** The page header holds "Update phases" and asks for the planner here. */ planner?: PhasePlannerRequest; children?: React.ReactNode }> = ({ projectId, isPipeline = false, planner, children }) => {
  const { t } = useTranslation('project');
  const title = t('projectDetail.delivery.timelineTitle', 'Phase timeline');
  if (isPipeline) {
    return <Block id="pd-delivery" title={title}><MilestoneStrip projectId={projectId} compactWhenEmpty /></Block>;
  }
  return <ActiveDeliveryBlock projectId={projectId} title={title} planner={planner}>{children}</ActiveDeliveryBlock>;
};

/** The overview's shared row grid: the name column flexes, figure columns are fixed, and the bar column (10rem) ends every row on the panel inset. Literal strings so Tailwind sees them. */
const PHASE_GRID = 'grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 md:grid-cols-[minmax(0,1fr)_7rem_5rem_4.5rem_8.5rem]';
// The budget rows follow their panel's own width: two lines when narrow, one table row when wide.
const BUDGET_GRID = 'grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 @3xl:grid @3xl:grid-cols-[minmax(0,1fr)_9rem_9rem_10rem_10rem]';
/** The bar's value: spending with no budget fills the bar as an overrun, but it has no percentage to print. */
const budgetUse = (budget: number, actual: number) => budget > 0 ? pctOf(actual, budget) : actual > 0 ? 101 : 0;
// A narrow panel writes the percent beside the name, so the bar takes the whole row.
const USE_BAR = 'w-full [&>span:last-child]:w-12 @max-3xl:[&>span:last-child]:hidden';
const SHARE_GRID = 'grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 @3xl:grid @3xl:grid-cols-[minmax(0,1fr)_9rem_10rem]';

const ActiveDeliveryBlock: React.FC<{ projectId: string; title: string; planner?: PhasePlannerRequest; children?: React.ReactNode }> = ({ projectId, title, planner, children }) => {
  const { t } = useTranslation('project');
  const may = usePermission();
  // #2088: phase lateness is judged against the organization's business day, never the UTC day.
  const today = useOrgToday();
  const [managing, setManaging] = useState(false);
  const { requested = false, onOpened, onClosed } = planner ?? {};
  const q = useMilestones(projectId);
  // #3592: the calendar opens one phase here (?open=). It comes into view with the focus, once, and stays in view in the form.
  const [searchParams] = useSearchParams();
  const asked = searchParams.get('open');
  const openedPhase = asked && q.data?.some((milestone) => milestone.id === asked) ? asked : null;
  const landed = useRef<string | null>(null);
  useEffect(() => {
    if (!openedPhase || landed.current === openedPhase) return;
    // After the shell has moved the focus to the page on a change of route.
    const timer = window.setTimeout(() => {
      const row = phaseRow(openedPhase);
      if (!row) return;
      landed.current = openedPhase;
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
      scrollPageTo(row, 'instant');
    }, 0);
    return () => window.clearTimeout(timer);
  }, [openedPhase]);
  useEffect(() => {
    if (!requested) return;
    setManaging(true);
    scrollPageTo(document.getElementById('pd-delivery'), scrollBehavior());
    onOpened?.();
  }, [requested, onOpened]);
  useEffect(() => { if (managing) scrollPageTo(phaseRow(openedPhase), scrollBehavior()); }, [managing, openedPhase]);
  // Closing the form draws the block again without its Done button: the focus goes to the button that opens it.
  const manageRef = useRef<HTMLSpanElement>(null);
  const toggleManaging = useCallback(() => {
    setManaging((open) => !open);
    if (managing) window.setTimeout(() => { if (onClosed) onClosed(); else manageRef.current?.querySelector('button')?.focus(); }, 0);
  }, [managing, onClosed]);
  const phases = useHeldFailure(q.isError, q.isPending, { identity: projectId, fetching: q.isFetching });
  const tasks = useTasks(projectId);
  // #2807: a phase's task count reads each piece of work once (a parent is a roll-up of its subtasks).
  const countedProjectTasks = useMemo(() => countedTasks(tasks.data ?? []), [tasks.data]);
  // Task-derived figures (task counts, blocked links) stay unknown until the task read has answered.
  const tasksKnown = !tasks.isPending && !tasks.isError && tasks.data !== undefined;
  const manage = may('edit', 'project') && (
    <span ref={manageRef}><BlockAction onClick={toggleManaging} expanded={managing}>
      {managing ? t('projectDetail.delivery.doneManaging', 'Done') : t('projectDetail.delivery.manage', 'Update phases')}
    </BlockAction></span>
  );
  // L10: the task Gantt lives on Tasks › Timeline; the Overview keeps phases and links there.
  const action = (
    <span className="flex items-center gap-x-4">
      <BlockAction to={`/projects/${projectId}/tasks?view=timeline`}>{t('projectDetail.delivery.openTimeline', 'Open timeline')}</BlockAction>
      {!planner && manage}
    </span>
  );
  if (managing) return <Block id="pd-delivery" title={title} action={manage}><MilestoneStrip projectId={projectId} /></Block>;
  if (phases.pending) return <Block id="pd-delivery" title={title}><ListState variant="loading" rows={3} section={title} holdClass="min-h-[104px]" /></Block>;
  // Retry asks again only for a failed read that is not already running, so a second press adds no request.
  const retryFailed = () => {
    if (q.isError && !q.isFetching) void q.refetch();
    if (tasks.isError && !tasks.isFetching) void tasks.refetch();
  };
  // Without phases there is nothing to show; a task failure alone keeps the phases (below).
  if (phases.failed || !q.data) return <Block id="pd-delivery" title={title}><ListState variant="error" section={title} holdClass="min-h-[104px]" retrying={phases.retrying} onRetry={retryFailed} /></Block>;
  const all = q.data ?? [];
  if (all.length === 0) {
    return (
      <Block id="pd-delivery" title={title} action={manage}>
        {/* No phases, no dated points: the progress curve has nothing to draw, so it is not mounted. */}
        <p data-empty="" className="text-sm text-muted-foreground">{t('projectDetail.delivery.empty', 'No phases yet. Add phases to track delivery progress.')}</p>
      </Block>
    );
  }
  const totalWeight = all.reduce((s, m) => s + m.weight, 0);
  const current = all.find((milestone) => milestone.effective_pct < 100);
  const donePhases = all.filter((milestone) => milestone.effective_pct >= 100).length;
  const phasesDone = t('projectDetail.delivery.phasesDone', '{{done}} of {{total}} phases complete', { done: donePhases, total: all.length });
  // A phase past its target is "late" (screen rules: overdue is for tasks and invoices). Exception colour once:
  // only the latest phase is red; the others state their lateness in plain text.
  const lateDaysOf = (milestone: (typeof all)[number]) => {
    const started = milestone.effective_pct > 0 || milestone.task_count > 0;
    return milestone.target_date && milestone.target_date < today && milestone.effective_pct < 100 && started
      ? daysOverdue(milestone.target_date) : null;
  };
  const worstLate = all.reduce<{ id: string | null; days: number }>((worst, milestone) => {
    const days = lateDaysOf(milestone) ?? 0;
    return days > worst.days ? { id: milestone.id, days } : worst;
  }, { id: null, days: 0 });
  return (
    // The card's answer sits beside its title: which phase runs now, and how many are done. The weighted % is a header fact.
    <Block id="pd-delivery" title={title} action={action} note={<span className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
      <Tooltip content={t('projectDetail.delivery.currentTooltip', 'The first phase in plan order that is not complete. Source: the project phase plan and linked task progress.')}><span tabIndex={0}>
        {current
          ? t('projectDetail.delivery.currentPhaseIs', 'Current phase: {{name}}', { name: current.name })
          : t('projectDetail.delivery.allPhasesDone', 'All phases complete')}
      </span></Tooltip>
      <span>{phasesDone}</span>
    </span>}>
      <div className="@container"><div className="grid min-w-0 gap-x-8 gap-y-6 @5xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div data-testid="phase-read-details" className="min-w-0">
        {tasks.isError
          ? <ListState variant="error" quiet title={t('projectDetail.delivery.tasksError', "Couldn't load task counts. Phase progress is shown without them.")} onRetry={retryFailed} />
          : !tasksKnown && <p role="status" className="sr-only">{t('projectDetail.delivery.tasksPending', 'Counting phase tasks…')}</p>}
        {/* One row grid with the Budget block: name, figures, then the bar column (fixed width) at the right edge. */}
        <div role="table" aria-label={title} className="text-sm">
          <div role="row" className={cn(PHASE_GRID, 'max-md:sr-only border-b border-border/70 pb-2 text-control text-muted-foreground')}>
            <span role="columnheader">{t('projectDetail.delivery.colPhase', 'Phase')}</span>
            <span role="columnheader" className="md:text-right">{t('projectDetail.delivery.colDue', 'Due')}</span>
            <span role="columnheader" className="md:text-right">{t('projectDetail.delivery.colLateBy', 'Late by')}</span>
            <span role="columnheader" className="md:text-right">{t('projectDetail.delivery.colTasks', 'Tasks')}</span>
            <span role="columnheader">{t('projectDetail.delivery.colProgress', 'Progress')}</span>
          </div>
          {all.map((milestone, index) => {
            const phaseTasks = countedProjectTasks.filter((task) => taskMilestoneIds(task).includes(milestone.id));
            const doneTasks = phaseTasks.filter((task) => task.status === 'Done').length;
            const blockingTasks = phaseTasks.filter((task) => task.status === 'Blocked');
            const weightShare = totalWeight > 0 ? Math.round((milestone.weight / totalWeight) * 100) : 0;
            const pct = completionPct(milestone.effective_pct);
            const lateDays = lateDaysOf(milestone);
            return (
              <div role="row" key={milestone.id} data-phase-id={milestone.id} className={cn(PHASE_GRID, 'outline-none focus-visible:ring-2 focus-visible:ring-ring border-b border-border/70 py-2.5 last:border-b-0')}>
                <span role="cell" className={cn('min-w-0 break-words text-foreground max-md:col-span-1', milestone.id === current?.id ? 'font-medium' : 'font-normal')}>
                  {milestone.name}{' '}
                  <span className="whitespace-nowrap text-control font-normal text-muted-foreground max-md:hidden">{t('projectDetail.milestones.weightShare', '{{pct}}% of project', { pct: String(weightShare) })}</span>
                  {tasksKnown && blockingTasks.length > 0 && <span className="mt-0.5 flex flex-wrap gap-x-3">{blockingTasks.map((task) => <Link key={task.id} to={`/projects/${projectId}/tasks?open=${encodeURIComponent(task.id)}`} className="hit-target font-medium text-primary-text hover:underline">{task.name}</Link>)}</span>}
                </span>
                <span role="cell" className="tabular-nums text-muted-foreground md:text-right max-md:hidden">
                  {milestone.target_date ? formatDayYear(milestone.target_date) : '—'}
                </span>
                <span role="cell" className={cn('tabular-nums md:text-right max-md:hidden', lateDays === null ? 'text-muted-foreground' : milestone.id === worstLate.id ? 'font-medium text-destructive-text' : 'text-foreground')}>
                  {lateDays === null ? '—' : t('projectDetail.delivery.lateByDays', '{{count}} days', { count: lateDays })}
                </span>
                <span role="cell" className="tabular-nums text-muted-foreground md:text-right max-md:hidden">{tasksKnown ? t('projectDetail.delivery.tasksOf', '{{done}} of {{total}}', { done: doneTasks, total: phaseTasks.length || milestone.task_count }) : '—'}</span>
                {/* N3: a block tooltip trigger spans the cell, so the bar keeps its full track on phone. */}
                <span aria-hidden="true" className="text-right tabular-nums text-foreground md:hidden">{pct}%</span>
                <span role="cell" className="min-w-0 max-md:col-span-2">
                  <Tooltip block content={t('projectDetail.delivery.phaseProgressTooltip', 'Manual phase progress when set; otherwise done phase tasks divided by the phase task count. Source: the project phase plan.')}>
                    {/* One help for every row: the keyboard reads it on the first and is not stopped again. */}
                    <span tabIndex={index === 0 ? 0 : undefined} className="flex w-full min-w-0">
                      {/* Delivery progress stays primary until the phase is complete, then success. */}
                      <ProgressBar value={pct} tone={milestone.effective_pct >= 100 ? 'success' : 'primary'} showValue widthless className="w-full [&>span:last-child]:w-12 max-md:[&>span:last-child]:hidden"
                        aria-label={t('projectDetail.delivery.phaseProgressAria', '{{name}} {{pct}}% complete', { name: milestone.name, pct })} />
                    </span>
                  </Tooltip>
                </span>
                {/* Phone: due date and weight under the bar, and at the right how late the phase is, or its tasks when it is not. */}
                <span className="col-span-2 flex flex-wrap justify-between gap-x-3 text-control tabular-nums text-muted-foreground md:hidden">
                  <span>{[
                    milestone.target_date ? `${t('projectDetail.delivery.colDue', 'Due')} ${formatDayYear(milestone.target_date)}` : null,
                    t('projectDetail.milestones.weightShare', '{{pct}}% of project', { pct: String(weightShare) }),
                  ].filter(Boolean).join(' · ')}</span>
                  <span className={cn(milestone.id === worstLate.id && 'text-destructive-text')}>{lateDays !== null
                    ? t('projectDetail.delivery.phaseLate', '{{count}} days late', { count: lateDays })
                    : tasksKnown ? t('projectDetail.milestones.taskCount', '{{done}} of {{total}} tasks', { done: doneTasks, total: phaseTasks.length || milestone.task_count }) : null}</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>
      {children && <div className="min-w-0">{children}</div>}
      </div></div>
    </Block>
  );
};

// The Overview re-renders on each attention-query settle; these blocks read their own data, so a re-render
// that changes none of their props skips them.
export const MoneyBlock = React.memo(MoneyBlockView);
export const CostBlock = React.memo(CostBlockView);
export const DeliveryBlock = React.memo(DeliveryBlockView);
