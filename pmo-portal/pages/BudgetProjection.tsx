import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import React, { useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { NumberField} from '@/src/components/blocks/fields/NumberField';
import { ProgressBar } from '@/src/components/blocks/figures';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { TextHelp } from '@/src/components/blocks/HelpPopover';
import { Drawer } from '@/src/components/templates/Drawer';
import { SelectField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import type { ActiveBudgetCategoryPhasing, BudgetComparisonRow, BudgetProjectionCellRow } from '@/src/lib/repositories/budgetProjection';
import { fetchActiveBudgetCategoryPhasing, fetchBudgetComparison, fetchBudgetProjection, fetchPmoFiscalCalendar, fetchProjectFiscalCalendar, listBudgetFiscalYears } from '@/src/lib/repositories/budgetProjection';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import {
  deriveBudgetComparisonForecast,
  chooseDefaultBudgetProjectionScope,
  mergeBudgetProjectionYears,
  summarizeBudgetComparison,
  type BudgetProjectionScope,
} from '@/src/lib/budget/budgetProjection';
import type { BudgetProjectFiscalCalendar } from '@/src/lib/budget/budgetProjectFiscalCalendar';
import { formatCurrency, formatDay, formatPercent } from '@/src/lib/format';
import { useForecastEditor } from './budget-projection/useForecastEditor';
import { interpretForecast } from './budget-projection/forecastInterpretation';
import { useBudgetDistribution } from '@/src/hooks/useBudget';
import type { BudgetProjectionExport } from '@/src/lib/budget/budgetProjectionExport';

import type { Column } from '@/src/components/templates/table';
import { DataTable } from '@/src/components/templates/table';
type BudgetForecastCellRow = BudgetProjectionCellRow & {
  mapped: boolean | null;
  hasLedger: boolean | null;
};

interface BudgetProjectionProps {
  projectId: string;
  orgId: string | undefined;
  budgetVersionId: string;
  projectStartDate: string | null;
  projectEndDate: string | null;
  budgetMode: string;
  approvedBudgetYears: readonly string[];
  currency: string;
  budgetCurrency: string;
  canEdit: boolean;
  committedByCategory: Record<string, number | null>;
  canReadCommitments: boolean;
  /** `pmo` = no accounting system read: recorded is PMO's own paid purchases, split by year by PMO's fiscal calendar when set (#2329). */
  ledgerBasis?: 'erp' | 'pmo' | null;
  onAdjustInDraft: () => void;
  onExport: (payload: BudgetProjectionExport) => void;
}

/**
 * A figure in a table row with its source behind it (#2084). It is a help button, not plain text made focusable: hover and
 * focus show the tooltip, and a press opens the same words, for touch, where a tooltip never opens.
 */
const ExplainedFigure: React.FC<{ content: string; children: React.ReactNode }> = ({ content, children }) => {
  const [pressed, setPressed] = React.useState(false);
  return <Tooltip content={content} suppress={pressed}><TextHelp content={content} onOpenChange={setPressed}>{children}</TextHelp></Tooltip>;
};

const moneyText = (value: number | null, currency: string) => value === null ? '—' : formatCurrency(value, currency);

const unavailableRecordedText = (row: BudgetComparisonRow, t: (key: string, fallback: string) => string, pmoBasis = false) => {
  if (pmoBasis) return t('projectDetail.budget.recordedUnknown', 'Recorded spending is unavailable');
  if (!row.mapped) return t('projectDetail.budget.recordedNoAccount', 'No ledger account is mapped');
  if (!row.hasLedger) return t('projectDetail.budget.recordedNoLedger', 'No ledger reading is available');
  return t('projectDetail.budget.recordedUnknown', 'Recorded spending is unavailable');
};

/** Forecast final over budget as a percent; the projection carries it as a fraction (0.95 = 95%). */
const utilizationPct = (row: BudgetProjectionCellRow) => row.projectedUtilization === null ? null : row.projectedUtilization * 100;

function projectionTone(row: BudgetProjectionCellRow): 'neutral' | 'won' | 'warn' | 'lost' {
  const pct = utilizationPct(row);
  if (pct === null) return 'neutral';
  if (row.projectedVariance !== null && row.projectedVariance < 0) return 'lost';
  if (pct >= 90) return 'warn';
  if (pct >= 70) return 'warn';
  return 'neutral';
}

const ALL_YEARS_PARAM = 'all';
const scopeToken = (scope: BudgetProjectionScope) => JSON.stringify(scope);

export default function BudgetProjection({ projectId, orgId, budgetVersionId, projectStartDate, projectEndDate, budgetMode, approvedBudgetYears, currency, budgetCurrency, canEdit, committedByCategory, canReadCommitments, ledgerBasis, onAdjustInDraft, onExport }: BudgetProjectionProps) {
  const { t } = useTranslation('finance');
  const pmoBasis = ledgerBasis === 'pmo';
  const [searchParams, setSearchParams] = useSearchParams();
  // #2078: the chosen fiscal year lives in the address; the default scope stays out of it.
  const requestedYear = searchParams.get('fiscalYear');
  const identity = JSON.stringify([orgId, projectId, budgetVersionId, projectStartDate, projectEndDate]);
  const mismatchedCalendarRefresh = useRef<string | null>(null);
  const calendarQuery = useQuery<BudgetProjectFiscalCalendar>({
    queryKey: ['budget-project-calendar', pmoBasis ? 'pmo' : 'erp', orgId, projectId, budgetVersionId, projectStartDate, projectEndDate],
    // No accounting system: PMO's own fiscal calendar (#2329), never the ERP read; an accounting system keeps its own.
    queryFn: () => pmoBasis ? fetchPmoFiscalCalendar(projectId) : fetchProjectFiscalCalendar(projectId),
    enabled: Boolean(orgId && projectId && budgetVersionId),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const calendarData = calendarQuery.data;
  const calendarIsError = calendarQuery.isError;
  const calendarIsFetching = calendarQuery.isFetching;
  const calendarIsPending = calendarQuery.isPending;
  const calendarIsSuccess = calendarQuery.isSuccess;
  const refetchCalendar = calendarQuery.refetch;
  const yearsQuery = useQuery({
    queryKey: ['budget-fiscal-years', orgId, projectId, budgetVersionId],
    queryFn: () => listBudgetFiscalYears(projectId),
    enabled: Boolean(orgId && projectId && budgetVersionId),
  });
  const wholeProjectMode = budgetMode === 'whole_project';
  const distributionQuery = useBudgetDistribution(projectId, wholeProjectMode ? budgetVersionId : undefined);
  const yearsReady = yearsQuery.isSuccess && (!wholeProjectMode || distributionQuery.isSuccess);
  const calendarResult = calendarIsError ? null : calendarData;
  const calendarBasisMatches = calendarResult?.status === 'resolved' &&
    calendarResult.project.start === projectStartDate && calendarResult.project.end === projectEndDate;
  const calendarMatches = Boolean(calendarBasisMatches && !calendarIsFetching);
  // No ERP binding, outage or unresolved calendar: Forecast still works from the budget's own years (no "current" claim).
  // A resolved calendar whose project-date basis still differs after the one refetch is unusable too, never an endless load.
  const mismatchSettled = mismatchedCalendarRefresh.current === identity;
  const calendarUnusable = !calendarIsPending && !calendarIsFetching &&
    (calendarIsError || (calendarResult != null && (calendarResult.status !== 'resolved' || (!calendarBasisMatches && mismatchSettled))));
  useEffect(() => {
    if (calendarData?.status !== 'resolved' || calendarBasisMatches || calendarIsFetching) {
      if (calendarIsSuccess && calendarBasisMatches) mismatchedCalendarRefresh.current = null;
      return;
    }
    if (mismatchedCalendarRefresh.current === identity) return;
    mismatchedCalendarRefresh.current = identity;
    void refetchCalendar();
  }, [calendarBasisMatches, calendarData, calendarIsFetching, calendarIsSuccess, identity, refetchCalendar]);
  const currentCalendarYears = calendarBasisMatches && !calendarIsFetching && calendarResult?.status === 'resolved'
    ? calendarResult.years.map((year) => year.name)
    : null;
  const years = useMemo(() => mergeBudgetProjectionYears(
    currentCalendarYears,
    wholeProjectMode ? distributionQuery.data?.rows.map((row) => row.fiscal_year) ?? [] : [],
    yearsQuery.data ?? [],
    approvedBudgetYears,
  ), [approvedBudgetYears, currentCalendarYears, distributionQuery.data, wholeProjectMode, yearsQuery.data]);
  const currentYearNames = new Set(currentCalendarYears ?? []);
  // A usable PMO calendar splits paid spending by its fiscal years; a budget year it does not name cannot hold spending.
  const pmoCalendar = pmoBasis && currentCalendarYears !== null;
  const pmoYearReason = (year: string | null) => pmoCalendar
    ? t('projectDetail.budget.recordedNotFiscalYear', '{{year}} is not a fiscal year of your calendar, so spending cannot be placed in it.', { year: year ?? '' })
    : t('projectDetail.budget.recordedNoYearSplit', 'Spending is not split by year yet. See All years.');
  const currentYearOptions = years.filter((year) => currentYearNames.has(year.fiscalYear));
  const defaultScope: BudgetProjectionScope | null = pmoBasis && yearsReady && calendarUnusable
        ? { kind: 'all' as const }  // no accounting system and no PMO calendar: spending is not split by year, so open on All years
      : calendarMatches && yearsReady
        ? chooseDefaultBudgetProjectionScope(currentYearOptions, new Set())
        : calendarUnusable && yearsReady
          ? chooseDefaultBudgetProjectionScope(years, new Set())
          : null;
  const scope: BudgetProjectionScope | null = requestedYear === ALL_YEARS_PARAM
    ? { kind: 'all' }
    : requestedYear !== null && years.some((year) => year.fiscalYear === requestedYear)
      ? { kind: 'year', year: requestedYear }
      : defaultScope;
  const allYears = scope?.kind === 'all';
  const fiscalYear = scope?.kind === 'year' ? scope.year : null;
  const scopeKey = scope ? scopeToken(scope) : 'unresolved';
  const pmoYearText = pmoYearReason(fiscalYear);
  const comparisonQuery = useQuery({
    queryKey: ['budget-comparison', orgId, projectId, budgetVersionId, scopeKey],
    queryFn: () => fetchBudgetComparison(projectId, fiscalYear),
    enabled: Boolean(orgId && projectId && budgetVersionId && scope),
  });
  const projectionQuery = useQuery({
    queryKey: ['budget-projection', orgId, projectId, budgetVersionId, fiscalYear],
    queryFn: () => fetchBudgetProjection(projectId, fiscalYear!),
    enabled: Boolean(orgId && projectId && budgetVersionId && fiscalYear),
  });
  const phasingQuery = useQuery({
    queryKey: ['active-budget-category-phasing', orgId, projectId, budgetVersionId],
    queryFn: () => fetchActiveBudgetCategoryPhasing(projectId),
    // The key carries no fiscal year, so the read waits for nothing: it starts with the calendar, not after it.
    enabled: Boolean(orgId && projectId && budgetVersionId && budgetMode === 'per_year'),
  });
  const distributionPhasing = useMemo<ActiveBudgetCategoryPhasing | undefined>(() => {
    if (!wholeProjectMode || !distributionQuery.data) return undefined;
    const yearsByCategory: Record<string, string[]> = {};
    for (const row of distributionQuery.data.rows) {
      const yearsForCategory = yearsByCategory[row.category] ?? [];
      if (!yearsForCategory.includes(row.fiscal_year)) yearsForCategory.push(row.fiscal_year);
      yearsByCategory[row.category] = yearsForCategory;
    }
    return { years: yearsByCategory, unphased: {} };
  }, [distributionQuery.data, wholeProjectMode]);
  const phasing = wholeProjectMode ? distributionPhasing : phasingQuery.data;
  const compatibleBasis = budgetCurrency === currency;
  const comparisonRows = useMemo(() => comparisonQuery.isError ? [] : comparisonQuery.data ?? [], [comparisonQuery.data, comparisonQuery.isError]);
  const rows = useMemo<BudgetForecastCellRow[]>(() => {
    if (!fiscalYear) return [];
    const projectionByCategory = new Map((projectionQuery.isError ? [] : projectionQuery.data ?? []).map((row) => [row.category, row]));
    const categoryOrder = [...new Set([...comparisonRows.flatMap((row) => row.category ? [row.category] : []), ...projectionByCategory.keys()])];
    const forecastRows = categoryOrder.map((category) => {
      const comparison = comparisonRows.find((row) => row.category === category);
      const projection = projectionByCategory.get(category);
      const forecast = deriveBudgetComparisonForecast({
        category,
        budgetTotal: comparison?.budgetTotal ?? null,
        recorded: comparison?.recorded ?? null,
        pmoEtc: projection?.pmoEtc ?? 0,
      });
      return {
        category,
        pmoBudgetAmount: forecast.budgetTotal,
        actualsToDate: forecast.recorded,
        actualsAsOf: comparison?.recordedAsOf ?? null,
        pmoEtc: forecast.pmoEtc,
        projectedFinalCost: forecast.projectedFinalCost,
        projectedVariance: compatibleBasis ? forecast.projectedRemaining : null,
        projectedUtilization: compatibleBasis ? forecast.projectedUtilization : null,
        attributionKnown: projection?.attributionKnown ?? true,
        mapped: comparison?.mapped ?? null,
        hasLedger: comparison?.hasLedger ?? null,
      };
    });
    const budgetFacts = interpretForecast(forecastRows, fiscalYear, phasing, committedByCategory, canReadCommitments).rows;
    return forecastRows.map((row, index) => budgetFacts[index].budgetStatus === 'known-absent' && row.projectedFinalCost !== null
      ? { ...row, projectedVariance: compatibleBasis ? -row.projectedFinalCost : null }
      : row);
  }, [canReadCommitments, committedByCategory, comparisonRows, compatibleBasis, fiscalYear, phasing, projectionQuery.data, projectionQuery.isError]);
  const allYearSummary = useMemo(() => summarizeBudgetComparison(comparisonRows), [comparisonRows]);
  const hasForecastRows = Boolean(fiscalYear && !comparisonQuery.isPending && !comparisonQuery.isError && !projectionQuery.isPending && !projectionQuery.isError && rows.length > 0);
  const hasAllYearRows = Boolean(scope?.kind === 'all' && !comparisonQuery.isPending && !comparisonQuery.isError && comparisonRows.length > 0);
  const selectedYearScope = scope?.kind === 'year' ? scope : null;
  const selectedYearRow = selectedYearScope && hasForecastRows ? rows.find((row) => row.category === searchParams.get('open')) ?? null : null;
  const openCategory = searchParams.get('open');  // null when closed; the uncategorised row (category null) must never match it
  const selectedComparisonRow = hasAllYearRows && openCategory ? comparisonRows.find((row) => row.category === openCategory) ?? null : null;
  const selected = selectedYearRow ?? selectedComparisonRow;
  const interpretation = fiscalYear ? interpretForecast(rows, fiscalYear, phasing, committedByCategory, canReadCommitments) : null;
  const incompleteRows = interpretation?.rows.filter((item) => item.incomplete) ?? [];
  const reasonText = (reason: NonNullable<typeof interpretation>['rows'][number]['reason']): string | null => {
    if (!reason) return null;
    if (pmoBasis && (reason.kind === 'no-ledger' || reason.kind === 'no-account')) {
      return pmoCalendar && fiscalYear !== null && currentYearNames.has(fiscalYear)
        ? t('projectDetail.budget.recordedUnknown', 'Recorded spending is unavailable')
        : pmoYearReason(fiscalYear);
    }
    switch (reason.kind) {
      case 'no-ledger': return t('projectDetail.budget.reasonNoLedger', 'No ledger reading is available for this fiscal year.');
      case 'no-account': return t('projectDetail.budget.reasonNoAccount', 'No accounting ledger account is mapped for this category.');
      case 'other-year': return t('projectDetail.budget.reasonBudgetedOtherYear', 'Budgeted in another fiscal year: {{years}}', { years: reason.years.join(', ') });
      case 'stale-attribution': return t('projectDetail.budget.reasonStaleAttribution', 'Budget attribution is stale or incomplete. Review the line phasing.');
      case 'partial-attribution': return t('projectDetail.budget.reasonPartialAttribution', 'Some budget lines cannot be attributed to this fiscal year. Review the line phasing.');
      case 'no-budget-year': return t('projectDetail.budget.reasonNoBudgetYear', 'No budget is recorded for this fiscal year.');
      case 'no-budget-line': return t('projectDetail.budget.reasonNoBudgetLine', 'No budget line is recorded for this category.');
    }
  };
  const openForecastRow = (row: { category: string | null }) => {
    if (!row.category) return;  // the uncategorised row has no per-category drawer
    const next = new URLSearchParams(searchParams);
    next.set('open', row.category);
    setSearchParams(next);
  };
  // The records are listed once, in the category's own drawer, for every year. The address keeps the fiscal year, so Back
  // returns to this drawer and this year.
  const recordsPointer = (category: string) => {
    const next = new URLSearchParams(searchParams);
    next.delete('budgetView');
    next.set('open', category);
    return (
      <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
        {t('budgetRecords.allYears', 'The records are listed for all years together.')}
        <Link className="touch-target rounded-sm font-medium text-primary-text underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" to={{ search: `?${next}` }}>{t('budgetRecords.open', 'See the records')}</Link>
      </p>
    );
  };
  const closeForecast = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('open');
    setSearchParams(next, { replace: true });
  };
  const { editing, draft: etcDraft, errors: etcErrors, sectionRef, triggerRef, beginEdit, cancelEdit, changeDraft, saveEdits, save: saveEtc } = useForecastEditor(projectId, fiscalYear ?? '', rows, orgId, budgetVersionId);

  const worstForecastCategory = rows.reduce<BudgetForecastCellRow | null>((worst, row) => (row.projectedVariance ?? 0) < (worst?.projectedVariance ?? 0) ? row : worst, null)?.category;

  const columns: Column<BudgetForecastCellRow>[] = useMemo(() => [
    {
      key: 'category',
      header: t('financeCopy.category', 'Category'),
      kind: 'primary',
      rowHeader: true,
      cell: (row) => budgetCategoryLabel(row.category, t),
    },
    {
      key: 'budget',
      header: t('financeCopy.budget', 'Budget'),
      kind: 'money',
      align: 'num',
      cell: (row) => <ExplainedFigure content={t('projectDetail.budget.forecastBudgetSource', 'Source: the active budget version, phased to this fiscal year.')}><span className="whitespace-nowrap">{moneyText(row.pmoBudgetAmount, budgetCurrency)}</span></ExplainedFigure>,
    },
    {
      key: 'spent',
      header: t('uxs01.recordedSpending', 'Recorded spending'),
      kind: 'money',
      align: 'num',
      cell: (row) => <ExplainedFigure content={row.actualsAsOf && pmoBasis
        ? t('projectDetail.budget.forecastActualsSourcePmo', 'Paid purchases before tax, paid expense claims and internal equipment charges in this fiscal year, latest payment {{date}}. Commitments are project-wide and not included in the fiscal-year final-cost formula.', { date: formatDay(row.actualsAsOf) })
        : row.actualsAsOf
        ? t('projectDetail.budget.forecastActualsSource', 'ERP ledger through {{date}}. Commitments are project-wide because their source does not assign a fiscal year; they are shown separately and are not included in the fiscal-year final-cost formula.', { date: row.actualsAsOf })
        : pmoBasis
          ? pmoYearText
          : t('projectDetail.budget.forecastActualsUnknown', 'ERP ledger spending is not available for this project and fiscal year. Commitments, when available, are project-wide and not fiscal-year-attributed.')}
      ><span data-testid={`forecast-recorded-${row.category}`} className="whitespace-nowrap">{moneyText(row.actualsToDate, currency)}</span></ExplainedFigure>,
    },
    { key: 'committed', header: t('projectDetail.budget.projectCommitmentsShort', 'Committed · project-wide'), kind: 'money', align: 'num', cell: (row) => canReadCommitments ? moneyText(committedByCategory[row.category] ?? 0, currency) : '—' },
    {
      key: 'etc',
      header: t('projectDetail.budget.costToFinish', 'Cost to finish'),
      kind: 'money',
      align: 'num',
      cell: (row) => editing
        ? <div data-forecast-editor className="min-w-28" onClick={(event) => event.stopPropagation()}>
          <NumberField
            label={t('projectDetail.budget.costToFinishFor', 'Cost to finish for {{category}}', { category: budgetCategoryLabel(row.category, t) })}
            hideLabel
            value={etcDraft[row.category] ?? String(row.pmoEtc)}
            onChange={(value) => changeDraft(row.category, value)}
            error={etcErrors[row.category]}
            aria-label={t('projectDetail.budget.costToFinishFor', 'Cost to finish for {{category}}', { category: budgetCategoryLabel(row.category, t) })}
          />
        </div>
        : <ExplainedFigure content={t('projectDetail.budget.etcSource', 'PM estimate to complete, saved for this fiscal year.')}><span>{formatCurrency(row.pmoEtc, currency)}</span></ExplainedFigure>,
    },
    {
      key: 'final',
      header: t('projectDetail.budget.forecastFinal', 'Forecast final'),
      kind: 'money',
      align: 'num',
      cell: (row) => <ExplainedFigure content={pmoBasis
        ? t('projectDetail.budget.forecastFinalFormulaPmo', 'Calculated as paid spending to date plus cost to finish.')
        : t('projectDetail.budget.forecastFinalFormula', 'Calculated as ERP spending to date plus cost to finish.')}><span className="whitespace-nowrap">{moneyText(row.projectedFinalCost, currency)}</span></ExplainedFigure>,
    },
    {
      key: 'remaining',
      header: <span className="whitespace-nowrap"
        title={t('projectTabs:budgetForecast.remainingFull', 'Forecast remaining / (overrun)')}
        aria-label={t('projectTabs:budgetForecast.remainingFull', 'Forecast remaining / (overrun)')}
      >{t('projectTabs:budgetForecast.remainingShort', 'Remaining')}</span>,
      kind: 'money',
      align: 'num',
      cell: (row) => <ExplainedFigure content={t('projectDetail.budget.forecastRemainingFormula', 'Calculated as fiscal-year budget minus forecast final. Negative values are an overrun.')}><span className={row.projectedVariance !== null && row.projectedVariance < 0 ? 'text-destructive-text' : undefined}>{moneyText(row.projectedVariance, currency)}</span></ExplainedFigure>,
    },
    {
      key: 'status',
      header: <span className="whitespace-nowrap"
        title={t('projectTabs:budgetForecast.budgetUsedFull', 'Forecast budget used')}
        aria-label={t('projectTabs:budgetForecast.budgetUsedFull', 'Forecast budget used')}
      >{t('projectTabs:budgetForecast.budgetUsedShort', '% used')}</span>,
      kind: 'status',
      cell: (row) => row.projectedUtilization === null
        ? <StatusPill variant="neutral">{t('projectDetail.budget.unavailable', 'Unavailable')}</StatusPill>
        : <span className="flex min-w-28 flex-col gap-1">
          {row.category === worstForecastCategory ? <StatusPill variant={projectionTone(row)}>{row.projectedVariance !== null && row.projectedVariance < 0 ? t('projectDetail.budget.overBudget', 'Over budget') : utilizationPct(row)! >= 90 ? t('projectDetail.budget.atRisk', 'At risk') : utilizationPct(row)! >= 70 ? t('projectDetail.budget.watch', 'Watch') : t('projectDetail.budget.onTrack', 'On track')}</StatusPill> : <span className="text-control text-muted-foreground">{row.projectedVariance !== null && row.projectedVariance < 0 ? t('projectDetail.budget.overBudget', 'Over budget') : utilizationPct(row)! >= 90 ? t('projectDetail.budget.atRisk', 'At risk') : utilizationPct(row)! >= 70 ? t('projectDetail.budget.watch', 'Watch') : t('projectDetail.budget.onTrack', 'On track')}</span>}
          <ExplainedFigure content={t('projectDetail.budget.forecastUtilizationFormula', 'Forecast final divided by fiscal-year budget.')}><span className={row.category !== worstForecastCategory ? '[&_[data-testid=progress-fill]]:!bg-mark-neutral/55' : undefined}><ProgressBar compact value={Math.round(utilizationPct(row)!)} showValue aria-label={`${budgetCategoryLabel(row.category, t)} ${t('projectDetail.budget.forecastUtilization', 'forecast utilization')}`} /></span></ExplainedFigure>
        </span>,
    },
  ], [budgetCurrency, canReadCommitments, committedByCategory, currency, editing, etcDraft, etcErrors, changeDraft, pmoBasis, pmoYearText, t, worstForecastCategory]);

  const comparisonColumns: Column<BudgetComparisonRow>[] = useMemo(() => [
    {
      key: 'category',
      header: t('financeCopy.category', 'Category'),
      kind: 'primary',
      rowHeader: true,
      cell: (row) => budgetCategoryLabel(row.category, t),
    },
    {
      key: 'budget',
      header: t('projectDetail.budget.approvedTotal', 'Approved total'),
      kind: 'money',
      align: 'num',
      cell: (row) => <ExplainedFigure content={t('projectDetail.budget.wholeBudgetSource', 'Source: the Active budget version, counted once across the project.')}><span className="whitespace-nowrap">{moneyText(row.budgetTotal, budgetCurrency)}</span></ExplainedFigure>,
    },
    {
      key: 'recorded',
      header: t('projectDetail.budget.recordedToDate', 'Recorded to date'),
      kind: 'money',
      align: 'num',
      cell: (row) => <ExplainedFigure content={row.recorded === null
        ? unavailableRecordedText(row, t, pmoBasis)
        : row.recordedAsOf
          ? pmoBasis
            ? t('projectDetail.budget.wholeRecordedSourcePmo', 'Source: paid purchases before tax, paid expense claims and internal equipment charges, latest payment {{date}}.', { date: formatDay(row.recordedAsOf) })
            : t('projectDetail.budget.wholeRecordedSource', 'Source: mapped ERP ledger through {{date}}.', { date: formatDay(row.recordedAsOf) })
          : pmoBasis
            ? t('projectDetail.budget.wholeRecordedUnknownSourcePmo', 'Source: paid purchases before tax, paid expense claims and internal equipment charges.')
            : t('projectDetail.budget.wholeRecordedUnknownSource', 'Source: mapped ERP ledger. The reading date is unavailable.')}
      ><span className="inline-flex flex-col items-end"><span>{moneyText(row.recorded, currency)}</span>{(row.recorded === null || row.recordedAsOf || !pmoBasis) && <span className="text-sm font-normal text-muted-foreground">{row.recorded === null ? unavailableRecordedText(row, t, pmoBasis) : row.recordedAsOf ? t('projectDetail.budget.recordedAsOf', 'As of {{date}}', { date: formatDay(row.recordedAsOf) }) : t('projectDetail.budget.recordedDateUnknown', 'Date unavailable')}</span>}</span></ExplainedFigure>,
    },
    {
      key: 'remaining',
      header: <span title={t('projectDetail.budget.wholeRemainingFull', 'Approved total remaining after recorded spending')} aria-label={t('projectDetail.budget.wholeRemainingFull', 'Approved total remaining after recorded spending')}>{t('projectDetail.budget.remainingShort', 'Remaining')}</span>,
      kind: 'money',
      align: 'num',
      cell: (row) => <ExplainedFigure content={t('projectDetail.budget.wholeRemainingFormula', 'Calculated as approved project budget minus recorded project spending. This does not include a forecast.') }><span className={compatibleBasis && row.remaining !== null && row.remaining < 0 ? 'text-destructive-text' : undefined}>{moneyText(compatibleBasis ? row.remaining : null, currency)}</span></ExplainedFigure>,
    },
    {
      key: 'percent',
      header: <span title={t('projectDetail.budget.recordedUsedFull', 'Recorded spending as a share of approved budget')} aria-label={t('projectDetail.budget.recordedUsedFull', 'Recorded spending as a share of approved budget')}>{t('projectDetail.budget.percentRecordedShort', '% recorded')}</span>,
      kind: 'status',
      cell: (row) => row.percentUsed === null || !compatibleBasis
        ? <StatusPill variant="neutral">{t('projectDetail.budget.unavailable', 'Unavailable')}</StatusPill>
        : <ExplainedFigure content={t('projectDetail.budget.wholePercentFormula', 'Recorded spending divided by the approved project budget.')}><span><ProgressBar compact value={Math.round(row.percentUsed * 100)} showValue aria-label={`${budgetCategoryLabel(row.category, t)} ${t('projectDetail.budget.recordedPercentAria', 'recorded percent of approved budget')}`} /></span></ExplainedFigure>,
    },
  ], [budgetCurrency, compatibleBasis, currency, pmoBasis, t]);

  const yearSummary = interpretation?.summary;
  const { budget: totalBudget, remaining: totalForecastRemaining, committed: totalCommitted } = yearSummary ?? { budget: null, remaining: null, committed: null };
  const totals = rows.length && yearSummary ? [{
    key: 'total',
    label: t('financeCopy.total', 'Total'),
    values: {
      budget: moneyText(totalBudget, budgetCurrency),
      spent: moneyText(yearSummary.actuals, currency),
      committed: moneyText(totalCommitted, currency),
      etc: formatCurrency(yearSummary.etc, currency),
      final: moneyText(yearSummary.final, currency),
      remaining: moneyText(totalForecastRemaining, currency),
    },
  }] : [];
  const viewLoading = !scope || comparisonQuery.isPending || (scope.kind === 'year' && (!yearsReady || projectionQuery.isPending));
  const viewError = Boolean(scope && (comparisonQuery.isError || (scope.kind === 'year' && projectionQuery.isError)));
  const viewRetry = () => {
    if (comparisonQuery.isError) void comparisonQuery.refetch();
    if (scope?.kind === 'year' && projectionQuery.isError) void projectionQuery.refetch();
  };
  const allYearsScope = { kind: 'all' as const };
  const setScopeFromToken = (value: string) => {
    const next = value === scopeToken(allYearsScope)
      ? allYearsScope
      : years.map(({ fiscalYear }) => ({ kind: 'year' as const, year: fiscalYear })).find((option) => scopeToken(option) === value);
    if (!next) return;
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (defaultScope && scopeToken(defaultScope) === value) params.delete('fiscalYear');
      else params.set('fiscalYear', next.kind === 'all' ? ALL_YEARS_PARAM : next.year);
      return params;
    }, { replace: true });
  };
  const calendarMessage = pmoBasis ? null : calendarIsPending || calendarIsFetching
    ? t('projectDetail.budget.currentCalendarLoading', 'Loading the current project fiscal calendar…')
    : calendarQuery.isError || calendarResult?.status === 'unavailable'
      ? t('projectDetail.budget.currentCalendarUnavailable', 'The current project fiscal calendar is unavailable.')
      : !calendarResult || (calendarResult.status === 'resolved' && !calendarMatches) || calendarResult.status === 'unresolved'
        ? t('projectDetail.budget.currentCalendarUnresolved', 'Current fiscal calendar could not be resolved.')
        : calendarResult.status === 'bad-project-dates'
          ? t('projectDetail.budget.currentCalendarBadDates', 'Project dates are missing or invalid, so the current fiscal years cannot be determined.')
          : calendarResult.status === 'binding-unavailable'
            ? t('projectDetail.budget.currentCalendarBindingUnavailable', 'The connected ERP company fiscal calendar is unavailable.')
            : null;
  const fiscalYearLabel = (year: (typeof years)[number]) => {
    const source = currentYearNames.has(year.fiscalYear)
      ? year.hasActiveBudget ? 'currentApprovedYear' : 'currentYear'
      : year.hasActiveBudget ? 'approvedHistoricalYear' : 'observedHistoricalYear';
    const fallback = source === 'currentApprovedYear' ? 'current · approved budget'
      : source === 'currentYear' ? 'current'
        : source === 'approvedHistoricalYear' ? 'approved / historical' : 'observed / historical';
    return `${year.fiscalYear} · ${t(`projectDetail.budget.${source}`, fallback)}`;
  };
  const fiscalYearOptions = [
    ...(!scope ? [{ value: 'unresolved', label: calendarIsPending || calendarIsFetching || yearsQuery.isPending ? t('projectDetail.budget.scopeLoading', 'Loading fiscal years') : t('projectDetail.budget.scopeUnresolved', 'Current fiscal years unavailable'), disabled: true }] : []),
    { value: scopeToken(allYearsScope), label: t('projectDetail.budget.allYearsProjectToDate', 'All years (project to date)') },
    ...years.map((year) => ({ value: scopeToken({ kind: 'year' as const, year: year.fiscalYear }), label: fiscalYearLabel(year) })),
  ];

  // Shown above the controls while no scope is chosen; below them once Forecast has fallen back to the budget's own years.
  const calendarNote = calendarMessage && <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
    <span>{calendarMessage}</span>
    <Button variant="ghost" size="sm" onClick={() => void calendarQuery.refetch()}>{t('common.retry', 'Retry')}</Button>
  </p>;

  return (
    <section ref={sectionRef} className="min-w-0 space-y-3" aria-label={t('projectDetail.budget.forecast', 'Forecast')} data-testid="budget-forecast-view">
      {!scope && calendarNote}
      {(yearsQuery.isError || (wholeProjectMode && distributionQuery.isError)) && <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span>{t('projectDetail.budget.fiscalYearsError', 'Saved fiscal-year choices could not be loaded.')}</span>
        <Button variant="ghost" size="sm" onClick={() => void (yearsQuery.isError ? yearsQuery.refetch() : distributionQuery.refetch())}>{t('common.retry', 'Retry')}</Button>
      </p>}
      {!compatibleBasis && <p role="status" className="text-sm text-muted-foreground">{t('projectDetail.budget.currencyBasisNotice', 'Budget: {{budgetCurrency}}. Spending and commitments: {{projectCurrency}}. Comparisons are unavailable across currencies.', { budgetCurrency, projectCurrency: currency })}</p>}
      {hasAllYearRows && <>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-3 border-y border-border/70 py-3 text-sm sm:grid-cols-4 sm:max-w-4xl sm:gap-x-6">
          <div className="min-w-0"><dt className="text-sm text-muted-foreground">{t('projectDetail.budget.approvedTotal', 'Approved total')}</dt><dd className="mt-1 whitespace-nowrap font-semibold tabular-nums">{moneyText(allYearSummary.budget, budgetCurrency)}</dd></div>
          <div className="min-w-0"><dt className="text-sm text-muted-foreground">{t('projectDetail.budget.recordedToDate', 'Recorded to date')}</dt><dd className="mt-1 whitespace-nowrap font-semibold tabular-nums">{moneyText(allYearSummary.recorded, currency)}</dd></div>
          <div className="min-w-0"><dt className="text-sm text-muted-foreground">{t('projectDetail.budget.remainingShort', 'Remaining')}</dt><dd className="mt-1 whitespace-nowrap font-semibold tabular-nums">{moneyText(compatibleBasis ? allYearSummary.remaining : null, currency)}</dd></div>
          <div className="min-w-0"><dt className="text-sm text-muted-foreground">{t('projectDetail.budget.percentRecordedShort', '% recorded')}</dt><dd className="mt-1 whitespace-nowrap font-semibold tabular-nums">{compatibleBasis && allYearSummary.percentUsed !== null ? `${Math.round(allYearSummary.percentUsed * 100)}%` : t('projectDetail.budget.unavailable', 'Unavailable')}</dd><dd className="mt-1 text-sm text-muted-foreground">{t('projectDetail.budget.wholePercentFormula', 'Recorded spending divided by the approved project budget.')}</dd></div>
        </dl>
        {(allYearSummary.unknownBudget.length > 0 || allYearSummary.unknownRecorded.length > 0) && <p role="status" data-testid="whole-project-unknown" className="text-sm text-muted-foreground">
          {t('projectDetail.budget.comparisonUnknownCategories', 'Some figures are unavailable: approved budget for {{budgetCategories}}; recorded spending for {{recordedCategories}}.', {
            budgetCategories: allYearSummary.unknownBudget.map((category) => budgetCategoryLabel(category, t)).join(', ') || t('projectDetail.budget.none', 'none'),
            recordedCategories: allYearSummary.unknownRecorded.map((category) => budgetCategoryLabel(category, t)).join(', ') || t('projectDetail.budget.none', 'none'),
          })}
        </p>}
      </>}
      {hasForecastRows && yearSummary && <dl className="grid grid-cols-2 gap-x-3 gap-y-3 border-y border-border/70 py-3 text-sm sm:max-w-2xl sm:gap-x-6">
        <div className="min-w-0"><dt className="text-sm text-muted-foreground">{t('financeCopy.total', 'Total')} {t('financeCopy.budget', 'Budget')}</dt><dd className="mt-1 whitespace-nowrap font-semibold tabular-nums">{moneyText(totalBudget, budgetCurrency)}</dd></div>
        <div className="min-w-0"><dt className="text-sm text-muted-foreground">{t('projectDetail.budget.forecastRemaining', 'Forecast remaining')}</dt><dd className="mt-1 whitespace-nowrap font-semibold tabular-nums">{moneyText(totalForecastRemaining, currency)}</dd></div>
      </dl>}
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
        <SelectField label={t('projectDetail.budget.fiscalYear', 'Fiscal year')} value={scopeKey} options={fiscalYearOptions}
          disabled={editing || saveEtc.isPending} onChange={setScopeFromToken} wrapperClassName="min-w-44"
          />
        <div className="flex flex-wrap items-center gap-2">
          {hasAllYearRows && <Button variant="outline" size="sm" onClick={() => onExport({ scope: allYearsScope, rows: comparisonRows })}>{t('projectDetail.budget.export', 'Export')}</Button>}
          {selectedYearScope && hasForecastRows && <Button variant="outline" size="sm" onClick={() => onExport({ scope: selectedYearScope, rows })}>{t('projectDetail.budget.export', 'Export')}</Button>}
          {selectedYearScope && hasForecastRows && canEdit && rows.length > 0 && (editing ? <>
            <Button variant="primary" size="sm" loading={saveEtc.isPending} onClick={saveEdits}>{saveEtc.data?.failed.length ? t('projectDetail.budget.retryFailedEtc', 'Retry failed edits') : t('common.save', 'Save')}</Button>
            <Button variant="outline" size="sm" onClick={cancelEdit}>{t('common.cancel', 'Cancel')}</Button>
          </> : <Button ref={triggerRef} variant="outline" size="sm" onClick={beginEdit}>{t('projectDetail.budget.editCostToFinish', 'Edit cost to finish')}</Button>)}
        </div>
      </div>
      {scope && calendarNote}
      {viewLoading ? <ListState variant="loading" rows={4} />
        : viewError ? <ListState variant="error" title={t('projectDetail.budget.forecastError', 'Forecast could not be loaded.')} onRetry={viewRetry} />
          : allYears && comparisonRows.length === 0 ? <ListState variant="empty" title={t('projectDetail.budget.noComparisonRows', 'No approved budget or recorded spending is available yet')} sub={pmoBasis ? t('projectDetail.budget.noComparisonRowsSubPmo', 'All-years comparison reads the active approved budget, paid purchases and paid expense claims.') : t('projectDetail.budget.noComparisonRowsSub', 'All-years comparison reads the active approved budget and mapped ledger records.')} />
            : !allYears && rows.length === 0 ? <ListState variant="empty" title={t('projectDetail.budget.noForecastRows', 'No forecast categories for this fiscal year')} sub={pmoBasis ? t('projectDetail.budget.noForecastRowsSubPmo', 'No approved budget is recorded for this fiscal year.') : t('projectDetail.budget.noForecastRowsSub', 'No approved budget or ledger spending is available for this fiscal year.')} />
            : allYears ? <DataTable
              rows={comparisonRows}
              columns={comparisonColumns}
              rowKey={(row) => row.category ?? 'uncategorised'}
              rowLabel={(row) => row.category === null ? '' : t('projectDetail.budget.openComparisonCategory', 'Open {{category}} budget comparison', { category: budgetCategoryLabel(row.category, t) })}
              onActivate={openForecastRow}
              tableId="project-budget-whole-project-comparison"
              accessibleName={t('projectDetail.budget.comparisonTable', 'Approved budget compared with recorded spending')}
              cardBelow={600}
              cardValuesEnd
              embedded
            />
            : scope?.kind === 'year' ? <>
              {saveEtc.data?.failed.length ? <p role="status" className="text-sm text-warning-foreground">{t('projectDetail.budget.etcPartialSaveNamed', 'Saved: {{saved}}. Not saved: {{failed}}. The failed values remain here so you can retry.', { saved: saveEtc.data.saved.map((entry) => budgetCategoryLabel(entry.category, t)).join(', ') || t('projectDetail.budget.none', 'none'), failed: saveEtc.data.failed.map((item) => budgetCategoryLabel(item.category, t)).join(', ') })}</p> : null}
              <DataTable
                rows={rows}
                columns={columns}
                rowKey={(row) => row.category}
                rowLabel={(row) => t('projectDetail.budget.openForecastCategory', 'Open {{category}} forecast details', { category: budgetCategoryLabel(row.category, t) })}
                onActivate={openForecastRow}
                rowMenu={() => canEdit ? [{ label: t('projectDetail.budget.editCostToFinish', 'Edit cost to finish'), onClick: beginEdit }] : []}
                tableId="project-budget-forecast"
                accessibleName={t('projectDetail.budget.forecastTable', 'Budget forecast by category')}
                cardBelow={600}
                cardValuesEnd
                embedded
                totals={totals}
              />
              <p className="text-sm text-muted-foreground">{t('projectDetail.budget.forecastCommitmentScope', 'Committed amounts are project-wide; the current source does not assign them to a fiscal year. They are shown separately and are not included in the fiscal-year forecast final.')}</p>
              {incompleteRows.length > 0 && <div role="status" data-testid="forecast-incomplete" className="space-y-1 text-sm text-muted-foreground">
                <p>{t('projectDetail.budget.forecastIncompleteCategories', 'Incomplete categories: {{categories}}', { categories: incompleteRows.map(({ row }) => budgetCategoryLabel(row.category, t)).join(', ') })}</p>
                {incompleteRows.map(({ row, reason }) => <p key={`reason-${row.category}`}>{budgetCategoryLabel(row.category, t)}: {reasonText(reason)}</p>)}
              </div>}
              {rows.find((row) => row.actualsAsOf)?.actualsAsOf && <p className="text-sm text-muted-foreground">{t('projectDetail.budget.forecastSummaryAsOf', 'Recorded spending as of {{date}}', { date: formatDay(rows.find((row) => row.actualsAsOf)!.actualsAsOf!) })}</p>}
            </> : null}
      <Drawer
        open={Boolean(selected)}
        title={selected ? budgetCategoryLabel(selected.category, t) : ''}
        icon={<Icon name="dollar" />}
        status={selectedYearRow
          ? <StatusPill variant="neutral">{t('projectDetail.budget.forecast', 'Forecast')}</StatusPill>
          : selectedComparisonRow
            ? <StatusPill variant="neutral">{t('projectDetail.budget.comparison', 'Budget comparison')}</StatusPill>
            : <StatusPill variant="neutral">{t('projectDetail.budget.forecast', 'Forecast')}</StatusPill>}
        onClose={closeForecast}
        width="lg"
        headerActions={selected && <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          {canEdit && <Button variant="primary" size="sm" onClick={onAdjustInDraft}>{t('projectDetail.budget.adjustInDraft', 'Adjust in a draft')}</Button>}
          <Link className={buttonClasses('outline', 'sm')} to={`/projects/${encodeURIComponent(projectId)}/budget?${new URLSearchParams({ budgetView: 'forecast' })}`}>{t('projectDetail.budget.openFullPage', 'Open full page')}</Link>
        </div>}
        footer={selected && <div className="flex flex-wrap items-center justify-end gap-2">
          {selectedYearRow && selectedYearScope && <Button variant="ghost" size="sm" onClick={() => onExport({ scope: selectedYearScope, rows: [selectedYearRow] })}>{t('projectDetail.budget.export', 'Export')}</Button>}
          {selectedComparisonRow && <Button variant="ghost" size="sm" onClick={() => onExport({ scope: allYearsScope, rows: [selectedComparisonRow] })}>{t('projectDetail.budget.export', 'Export')}</Button>}
        </div>}
      >
        {selectedYearRow && <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {[
              [t('financeCopy.budget', 'Budget'), moneyText(selectedYearRow.pmoBudgetAmount, budgetCurrency), t('projectDetail.budget.forecastBudgetSource', 'Source: the active budget version, phased to this fiscal year.')],
              [t('projectDetail.budget.spent', 'Spent'), moneyText(selectedYearRow.actualsToDate, currency), t('projectDetail.budget.forecastActualsAsOf', 'Source: ERP ledger through the recorded as-of date.')],
              [t('projectDetail.budget.projectCommitmentsShort', 'Committed · project-wide'), canReadCommitments ? moneyText(committedByCategory[selectedYearRow.category] ?? 0, currency) : '—', t('projectDetail.budget.forecastCommitmentSummary', 'Committed amounts are project-wide and not assigned to a fiscal year.')],
              [t('projectDetail.budget.costToFinish', 'Cost to finish'), formatCurrency(selectedYearRow.pmoEtc, currency), t('projectDetail.budget.etcSource', 'PM estimate to complete, saved for this fiscal year.')],
              [t('projectDetail.budget.forecastFinal', 'Forecast final'), moneyText(selectedYearRow.projectedFinalCost, currency), t('projectDetail.budget.forecastFinalFormula', 'Calculated as ERP spending to date plus cost to finish.')],
              [t('projectDetail.budget.forecastRemaining', 'Forecast remaining'), moneyText(selectedYearRow.projectedVariance, currency), t('projectDetail.budget.forecastRemainingFormula', 'Calculated as fiscal-year budget minus forecast final. Negative values are an overrun.')],
            ].map(([label, value, source]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold tabular-nums"><Tooltip content={source}><span tabIndex={0}>{value}</span></Tooltip></dd></div>)}
          </dl>
          <section aria-labelledby="forecast-records-heading" className="space-y-2">
            <h3 id="forecast-records-heading" className="text-sm font-semibold">{t('projectDetail.budget.recordsBehindSpending', 'Records behind the spending')}</h3>
            {recordsPointer(selectedYearRow.category)}
          </section>
          <section aria-labelledby="forecast-notes-heading" className="space-y-2">
            <h3 id="forecast-notes-heading" className="text-sm font-semibold">{t('projectDetail.budget.notes', 'Notes')}</h3>
            <p className="text-sm text-muted-foreground">{t('projectDetail.budget.categoryNotesUnavailable', 'No category notes are recorded.')}</p>
          </section>
        </div>}
        {selectedComparisonRow && <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {[
              [t('projectDetail.budget.approvedTotal', 'Approved total'), moneyText(selectedComparisonRow.budgetTotal, budgetCurrency), t('projectDetail.budget.wholeBudgetSource', 'Source: the Active budget version, counted once across the project.')],
              [t('projectDetail.budget.recordedToDate', 'Recorded to date'), moneyText(selectedComparisonRow.recorded, currency), selectedComparisonRow.recordedAsOf
                ? pmoBasis
                  ? t('projectDetail.budget.wholeRecordedSourcePmo', 'Source: paid purchases before tax, paid expense claims and internal equipment charges, latest payment {{date}}.', { date: formatDay(selectedComparisonRow.recordedAsOf) })
                  : t('projectDetail.budget.wholeRecordedSource', 'Source: mapped ERP ledger through {{date}}.', { date: formatDay(selectedComparisonRow.recordedAsOf) })
                : unavailableRecordedText(selectedComparisonRow, t, pmoBasis)],
              [t('projectDetail.budget.remainingShort', 'Remaining'), moneyText(compatibleBasis ? selectedComparisonRow.remaining : null, currency), t('projectDetail.budget.wholeRemainingFormula', 'Calculated as approved project budget minus recorded project spending. This does not include a forecast.')],
              [t('projectDetail.budget.percentRecordedShort', '% recorded'), compatibleBasis && selectedComparisonRow.percentUsed !== null ? formatPercent(selectedComparisonRow.percentUsed, 0) : t('projectDetail.budget.unavailable', 'Unavailable'), t('projectDetail.budget.wholePercentFormula', 'Recorded spending divided by the approved project budget.')],
            ].map(([label, value, source]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold tabular-nums"><Tooltip content={source}><span tabIndex={0}>{value}</span></Tooltip></dd></div>)}
          </dl>
          <p className="text-sm text-muted-foreground">{selectedComparisonRow.recorded === null
            ? unavailableRecordedText(selectedComparisonRow, t, pmoBasis)
            : selectedComparisonRow.recordedAsOf
              ? t('projectDetail.budget.recordedAsOf', 'As of {{date}}', { date: formatDay(selectedComparisonRow.recordedAsOf) })
              : t('projectDetail.budget.recordedDateUnknown', 'Date unavailable')}</p>
          <p className="text-sm text-muted-foreground">{t('projectDetail.budget.wholeComparisonScope', 'This is an approved-budget comparison with recorded spending across the project. It does not include cost to finish or a forecast final.')}</p>
          {selectedComparisonRow.category && <section aria-labelledby="comparison-records-heading" className="space-y-2">
            <h3 id="comparison-records-heading" className="text-sm font-semibold">{t('projectDetail.budget.recordsBehindSpending', 'Records behind the spending')}</h3>
            {recordsPointer(selectedComparisonRow.category)}
          </section>}
        </div>}
      </Drawer>
    </section>
  );
}
