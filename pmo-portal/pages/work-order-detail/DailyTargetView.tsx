import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DataTable, type Column } from '@/src/components/templates/table';
import { InsetSection, RecordSection } from '@/src/components/blocks/RecordSection';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { Figure, chartTheme } from '@/src/components/blocks/figures';
import { axisTickStyle, tooltipContentStyle, tooltipLabelStyle } from '@/src/components/dashboard/chartChrome';
import { useWorkOrderDailyTarget } from '@/src/hooks/useWorkOrderDailyTarget';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { cardFigure, formatDay, formatNumberMax2, formatTableMoney, formatShortAmount, formatUtcMonthYearFull } from '@/src/lib/format';
import { revenueGap } from '@/src/lib/revenuePlan';
import { asOfForMonth, visibleDays } from '@/src/lib/dailyTarget';
import { shiftMonth } from '@/src/lib/reports/months';
import { buildDailyCost, DAY_CATEGORIES, type SourceGroup } from '@/src/lib/workOrderCostView';
import { useAreaHelp } from './useAreaHelp';
import { RevenuePlanModal } from './RevenuePlanModal';
import { usePlanFigureReport, usePlanFigures, type PlanFigureEntry } from './PlanFiguresContext';

interface Props {
  workOrderId: string;
  /** The cost list's own groups (lines + amounts): the days' cost is grouped from these, never re-read or re-priced (#1126). */
  costGroups?: SourceGroup[] | null;
  /** Where the reader may enter a target: the work order's label for the entry form (the empty month offers it). */
  plan?: { woLabel: string } | null;
  /** True when rendered beneath `RevenuePlanSection` on the same tab: omit cumulative to-date duplicates and keep month-specific projection + daily bars. */
  monthOnly?: boolean;
}

/**
 * Daily target on the work-order page (#2672, FR-WDT-020; per-day cost #1126). One month, with its daily evidence:
 *   1. Are we on target this month? Target, actual and gap to date, the projection to month end, the chart.
 *   2. Did each day pay for itself? Per day: target, revenue, gap, cost by kind, revenue less cost.
 * The target is the #2671 plan row (entered with "Enter plan"); nothing here calculates one (OD-SCOPE-7). Shows ONLY
 * what the database derived and the cost list priced. A refused caller sees "restricted", never a zero; a month with no
 * target says so (FR-WDT-015). A day with nothing on it gets no row: the quiet days are counted under the table.
 * The parent mounts this only while the organisation's switch is on.
 */
export const DailyTargetView: React.FC<Props> = ({ workOrderId, costGroups = null, plan = null, monthOnly = false }) => {
  const { t } = useTranslation('workOrderRevenuePlan');
  const today = useOrgToday();
  const currentMonth = `${today.slice(0, 7)}-01`;
  const [month, setMonth] = useState(currentMonth);
  const [entering, setEntering] = useState(false);
  const q = useWorkOrderDailyTarget(workOrderId, asOfForMonth(month, currentMonth));
  const data = q.data;
  const title = t('daily.title', 'Daily target');
  useAreaHelp('daily-target', title, t('daily.note', 'The projection continues the average actual per working day so far. It is a projection, not a target. Enter targets with "Enter plan".'));
  const daily = useMemo(() => (costGroups && data ? buildDailyCost(costGroups, data.currency) : null), [costGroups, data]);
  // A day that carries cost stays on the table even when it is a non-working day, so the days always add up to the cost list.
  const shown = useMemo(() => (data?.days ?? []).filter((d) => visibleDays([d]).length > 0 || daily?.days[d.date] !== undefined), [data, daily]);
  const chart = useMemo(() => (data?.days ?? []).map((d) => ({ date: d.date.slice(8), target: Number(d.target), actual: Number(d.actual) })), [data]);
  // A day earns a row when something is on it: a target, revenue, a report waiting, cost, or a listed closure.
  const costCells = useMemo(() => (daily ? [...Object.values(daily.days), ...(daily.undated ? [daily.undated] : [])] : []), [daily]);
  const costCols = DAY_CATEGORIES.filter((k) => costCells.some((c) => typeof c[k] === 'number'));
  const hasCostTotal = costCells.some((c) => typeof c.total === 'number');
  // A day earns a row when something on it can be shown: a target, revenue, a report waiting, a listed closure, or cost
  // this reader can read. A day whose only cost cannot be read here (another currency, a restricted amount) is counted apart.
  const readableCost = (date: string) => {
    const c = daily?.days[date];
    return c !== undefined && (typeof c.total === 'number' || costCols.some((k) => typeof c[k] === 'number'));
  };
  const rows = shown.filter((d) => d.hasTarget || Number(d.actual) !== 0 || d.pendingReports > 0 || d.listed || readableCost(d.date));
  const unreadable = shown.filter((d) => !rows.includes(d) && daily?.days[d.date] !== undefined).length;
  const quiet = shown.length - rows.length - unreadable;
  const monthLabel = formatUtcMonthYearFull(new Date(`${month}T00:00:00Z`));
  const sectionTitle = t('daily.sectionTitle', 'Daily target · {{month}}', { month: monthLabel });
  const targetToDateLabel = t('figures.dailyTargetToDate', 'Daily target to date');
  const targetToDateBasis = month === currentMonth ? t('figures.dailyTargetBasis', 'This month, daily targets summed') : t('figures.dailyTargetSelectedBasis', '{{month}}, daily targets summed', { month: monthLabel });
  const monthTargetLabel = month === currentMonth ? t('figures.dailyTargetMonth', 'Daily target this month') : t('figures.dailyTargetSelected', 'Daily target in {{month}}', { month: monthLabel });
  const monthTargetBasis = t('figures.dailyMonthBasis', 'Daily targets in {{month}}', { month: monthLabel });
  const figureState = q.isPending ? 'loading' : q.isError ? 'error' : 'value';
  const allowed = (q.error as { code?: string } | null)?.code !== '42501';
  const summaryEntries: PlanFigureEntry[] = monthOnly && allowed && (q.isPending || q.isError || data) ? [
    { key: 'targetToDate', label: targetToDateLabel, ...cardFigure(data?.hasTarget ? data.mtdTarget : null, data?.currency ?? ''), caption: targetToDateBasis, reason: data && !data.hasTarget ? t('daily.noTarget', 'No target entered') : undefined, state: figureState },
    { key: 'targetMonth', label: monthTargetLabel, ...cardFigure(data?.hasTarget ? data.monthTarget : null, data?.currency ?? ''), caption: monthTargetBasis, reason: data && !data.hasTarget ? t('daily.noTarget', 'No target entered') : undefined, state: figureState },
  ] : [];
  const inStrip = usePlanFigureReport('daily', summaryEntries, () => void q.refetch());

  const todaySlot = usePlanFigures()?.todaySlot ?? null;

  const nav = (
    <div className="flex items-center gap-1.5">
      <Button variant="outline" size="sm" aria-label={t('daily.prevMonth', 'Previous month')} onClick={() => setMonth(shiftMonth(month, -1))}>‹</Button>
      <span className="min-w-[6.5rem] text-center text-control whitespace-nowrap" data-testid="daily-target-month">{monthLabel}</span>
      <Button variant="outline" size="sm" aria-label={t('daily.nextMonth', 'Next month')} onClick={() => setMonth(shiftMonth(month, 1))}>›</Button>
    </div>
  );

  if (q.isPending) return <RecordSection title={sectionTitle} data-testid="wo-page-daily-target"><ListState variant="loading" rows={3} /></RecordSection>;
  if ((q.error as { code?: string } | null)?.code === '42501') {
    return <RecordSection title={sectionTitle} data-testid="wo-page-daily-target"><p role="status" className="text-control text-muted-foreground">{t('restricted', 'The revenue plan is restricted for your role.')}</p></RecordSection>;
  }
  if (q.isError) {
    return <RecordSection title={sectionTitle} data-testid="wo-page-daily-target"><ListState variant="error" title={t('daily.loadError', 'The daily target could not be loaded.')} retryLabel={t('retry', 'Try again')} onRetry={() => void q.refetch()} /></RecordSection>;
  }
  if (!data) return null;

  // Read-only money in whole units (screen rules), through the shared table formatter.
  const money = (v: string) => formatTableMoney(v, data.currency) ?? v;
  const gapWords = (gap: string) => {
    const g = revenueGap(gap);
    return g.state === 'behind' ? t('daily.behind', '{{amount}} behind target', { amount: money(g.by) })
      : g.state === 'ahead' ? t('daily.ahead', '{{amount}} ahead of target', { amount: money(g.by) })
      : t('daily.onTarget', 'On target');
  };
  const figure = (testId: string, label: string, value: React.ReactNode, caption?: React.ReactNode, hide = false) => (
    <div key={testId} hidden={hide} className={hide ? 'hidden' : 'row-span-3 grid min-w-0 grid-rows-subgrid gap-y-1'}>
      <dt className="self-end text-muted-foreground">{label}</dt>
      <dd className="self-start [overflow-wrap:anywhere]" data-testid={testId}><Figure>{value}</Figure></dd>
      {caption}
    </div>
  );
  const targetToDateCaption = <dd className="text-muted-foreground">{targetToDateBasis}</dd>;
  const monthTargetCaption = <dd className="text-muted-foreground">{monthTargetBasis}</dd>;
  const waiting = (d: { actual: string; pendingReports: number }) => d.pendingReports > 0 && Number(d.actual) === 0;
  const costFigure = (v: number | null | undefined) => (typeof v === 'number' ? money(toMoney(v)) : '—');
  const none = t('daily.noTarget', 'No target entered');
  const closure = (d: { nonWorkingLabel: string | null }) => d.nonWorkingLabel ? t('daily.nonWorkingLabelled', 'Non-working day: {{label}}', { label: d.nonWorkingLabel }) : t('daily.nonWorking', 'Non-working day');
  // #3873: today in one line, from the row this read already holds. A listed closure stands in place of the gap.
  // On the work-order page it sits in the plan and targets strip: in the card it falls below a 1280 by 720 screen.
  const now = month === currentMonth ? data.days.find((d) => d.date === today) : undefined;
  const nowGap = !now || !now.hasTarget || waiting(now) ? null : revenueGap(now.gap).state;
  const nowClosed = now && (now.listed || (!now.working && !now.hasTarget));
  const line = now && (
    <InsetSection as="div" variant="surface" radius="compact" compact data-testid="wo-daily-today" className="mb-3 flex flex-col gap-x-2 gap-y-1 py-2 text-control text-foreground sm:flex-row sm:flex-wrap sm:items-baseline sm:[&>span+span]:before:mr-2 sm:[&>span+span]:before:text-muted-foreground sm:[&>span+span]:before:content-['·']">
      <span className="font-semibold">{t('daily.today', 'Today, {{date}}', { date: formatDay(now.date) })}</span>
      {now.hasTarget ? <>
        <span>{t('daily.target', 'Target')} <strong className="font-semibold">{money(now.target)}</strong></span>
        <span>{t('daily.actual', 'Actual')} {waiting(now) ? t('daily.waiting', 'Waiting for validation') : <strong className="font-semibold">{money(now.actual)}</strong>}</span>
      </> : <span>{t('daily.todayNoTarget', 'No target for today')}</span>}
      {nowClosed ? <span className="text-muted-foreground">{closure(now)}</span>
        : nowGap && <span className={nowGap === 'behind' ? 'text-warning-foreground' : nowGap === 'ahead' ? 'text-success-text' : undefined}>{gapWords(now.gap)}</span>}
      {!now.hasTarget && plan && <span><button type="button" className="text-primary-text underline underline-offset-4" onClick={() => setEntering(true)}>{t('enter', 'Enter plan')}</button></span>}
    </InsetSection>
  );
  const todayLine = line && todaySlot ? createPortal(line, todaySlot) : line;
  const summary = t('daily.chartSummary', 'Daily revenue for {{month}}: target against actual per day.', { month: monthLabel });
  const undated = typeof daily?.undated?.total === 'number' ? daily.undated.total : null;

  // Nothing to compare yet: no target, nothing earned, nothing waiting and no cost in the month. Say so once and offer the one fix.
  if (!data.hasTarget && rows.length === 0 && undated === null) {
    return (
      <RecordSection title={sectionTitle} data-testid="wo-page-daily-target" actions={<>{nav}{plan && <Button variant="outline" size="sm" onClick={() => setEntering(true)}>{t('enter', 'Enter plan')}</Button>}</>}>
        {todayLine}
        {monthOnly && <dl className="mb-3 grid grid-cols-2 gap-x-6 gap-y-4 text-control">
          {figure('wo-daily-mtd-target', targetToDateLabel, none, targetToDateCaption, inStrip)}
          {figure('wo-daily-month-target', monthTargetLabel, none, monthTargetCaption, inStrip)}
        </dl>}
        <div className="flex flex-wrap items-center justify-between gap-3" data-testid="wo-daily-empty">
          <p className="text-control text-muted-foreground">{t('daily.nothing', 'No target and no actual in {{month}}.', { month: monthLabel })}</p>
        </div>
        {entering && plan && <RevenuePlanModal workOrderId={workOrderId} woLabel={plan.woLabel} currency={data.currency} onClose={() => setEntering(false)} />}
      </RecordSection>
    );
  }

  const L = {
    target: t('daily.target', 'Target'), actual: t('daily.actual', 'Actual'), gap: t('daily.dayGap', 'Gap'),
    total: t('daily.cost.total', 'Cost'), net: t('daily.cost.net', 'Revenue less cost'),
  };
  type Day = (typeof rows)[number];
  const columns: Column<Day>[] = [
    { key: 'day', header: t('daily.day', 'Day'), rowHeader: true, cell: (d) => <>{formatDay(d.date)}{d.listed && <div className="font-normal text-muted-foreground" data-testid={`wo-daily-nonworking-${d.date}`}>{closure(d)}</div>}</> },
    { key: 'target', header: L.target, align: 'num', keepWhenBlank: true, cell: (d) => <div>{d.hasTarget ? money(d.target) : '—'}</div> },
    { key: 'actual', header: L.actual, align: 'num', cell: (d) => waiting(d) ? <span className="text-muted-foreground">{t('daily.waiting', 'Waiting for validation')}</span> : <span>{money(d.actual)}{d.pendingReports > 0 && <span className="block text-muted-foreground">{t('daily.dayPending', '{{count}} not yet validated', { count: d.pendingReports })}</span>}</span> },
    { key: 'gap', header: L.gap, align: 'num', keepWhenBlank: true, cell: (d) => <div>{waiting(d) ? '—' : d.hasTarget ? gapWords(d.gap) : d.listed && Number(d.actual) === 0 ? '—' : <span className="text-muted-foreground">{t('daily.noTargetDay', 'No target')}</span>}</div> },
    ...costCols.map((k): Column<Day> => ({ key: k, header: t(`daily.cost.${k}`, k), align: 'num', keepWhenBlank: true, cell: (d) => <div data-testid={`wo-daily-cost-${k}-${d.date}`}>{costFigure(daily?.days[d.date]?.[k])}</div> })),
    ...(hasCostTotal ? [
      { key: 'total', header: L.total, align: 'num' as const, keepWhenBlank: true, cell: (d: Day) => <div data-testid={`wo-daily-cost-total-${d.date}`}>{costFigure(daily?.days[d.date]?.total)}</div> },
      { key: 'net', header: L.net, align: 'num' as const, keepWhenBlank: true, cell: (d: Day) => { const amount = daily?.days[d.date]?.total; return <div data-testid={`wo-daily-cost-net-${d.date}`}>{typeof amount === 'number' ? money(toMoney((Math.round(Number(d.actual) * 100) - Math.round(amount * 100)) / 100)) : '—'}</div>; } },
    ] : []),
  ];
  return (
    <div className="flex flex-col gap-[var(--space-section)]" data-testid="wo-page-daily-target">
      <RecordSection title={sectionTitle} actions={nav}>
        {todayLine}
        {monthOnly ? (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-control sm:grid-cols-2">
            {figure('wo-daily-mtd-target', targetToDateLabel, data.hasTarget ? money(data.mtdTarget) : none, targetToDateCaption, inStrip && monthOnly)}
            {figure('wo-daily-month-target', monthTargetLabel, data.hasTarget ? money(data.monthTarget) : none, monthTargetCaption, inStrip && monthOnly)}
            {figure('wo-daily-projection', t('daily.projection', 'Projection to month end'),
              data.projection === null ? t('daily.projectionNone', 'Not enough working days yet') : money(data.projection),
              data.hasTarget && data.projection !== null && data.projectedGap !== null ? <p className="text-control font-normal text-muted-foreground" data-testid="wo-daily-projected-gap">{gapWords(data.projectedGap)}</p> : undefined)}
          </dl>
        ) : (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-control sm:grid-cols-4">
            {figure('wo-daily-mtd-target', targetToDateLabel, data.hasTarget ? money(data.mtdTarget) : none, targetToDateCaption, inStrip && monthOnly)}
            {figure('wo-daily-month-target', monthTargetLabel, data.hasTarget ? money(data.monthTarget) : none, monthTargetCaption, inStrip && monthOnly)}
            {figure('wo-daily-mtd-actual', t('daily.mtdActual', 'Actual to date'), money(data.mtdActual))}
            {figure('wo-daily-mtd-gap', t('daily.mtdGap', 'Gap to date'), data.hasTarget ? gapWords(data.mtdGap) : none)}
            {figure('wo-daily-projection', t('daily.projection', 'Projection to month end'),
              data.projection === null ? t('daily.projectionNone', 'Not enough working days yet') : money(data.projection),
              data.hasTarget && data.projection !== null && data.projectedGap !== null ? <p className="text-control font-normal text-muted-foreground" data-testid="wo-daily-projected-gap">{gapWords(data.projectedGap)}</p> : undefined)}
          </dl>
        )}
        {data.days.some((d) => d.pendingReports > 0) && (
          <p className="mt-1 text-control text-muted-foreground" data-testid="wo-daily-pending">
            {t('daily.pending', 'Daily reports not yet validated are not counted as actual.')}
          </p>
        )}
        {rows.length >= 3 && (
          <figure role="img" aria-label={summary} className="m-0 mt-4" data-testid="wo-daily-chart">
            <div className="min-w-0">
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={chart} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                    <XAxis dataKey="date" ticks={chart.filter((d, i) => i === 0 || i === chart.length - 1 || Number(d.date) % 5 === 0).map((d) => d.date)} tick={axisTickStyle} tickLine={false} axisLine={{ stroke: chartTheme.grid }} />
                    <YAxis tick={axisTickStyle} tickLine={false} axisLine={{ stroke: chartTheme.grid }} width={56} tickFormatter={(v: number) => formatShortAmount(v)} />
                    <Tooltip contentStyle={tooltipContentStyle} labelStyle={tooltipLabelStyle} formatter={(v) => formatNumberMax2(Number(v))} />
                    <Bar dataKey="target" name={t('daily.seriesTarget', 'Target')} fill={chartTheme.series.neutral} fillOpacity={0.22} stroke={chartTheme.series.neutral} strokeWidth={1} isAnimationActive={false} />
                    <Bar dataKey="actual" name={t('daily.seriesActual', 'Actual')} fill={chartTheme.series.success} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
            </div>
          </figure>
        )}
        <div className="mt-4" data-testid="wo-daily-days">
        {rows.length === 0 ? <p className="text-control text-muted-foreground">{shown.length === 0 ? t('daily.empty', 'No working days in this month.') : t('daily.allQuiet', 'No day in {{month}} has a target, revenue or cost yet.', { month: monthLabel })}</p> : (
          <div data-testid="wo-daily-table" className="min-w-0">
            <DataTable tableId="daily-target-view" embedded compactRows sortable={false} cardValuesEnd
              accessibleName={t('daily.caption', 'Daily target and actual for {{month}}', { month: monthLabel })}
              rows={rows} columns={columns} rowKey={(d) => d.date} rowTestId={(d) => `wo-daily-row-${d.date}`} />
          </div>
        )}
        {(quiet > 0 || unreadable > 0 || undated !== null) && (
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-control text-muted-foreground">
            {quiet > 0 && rows.length > 0 && <span data-testid="wo-daily-quiet">{t('daily.quiet', { count: quiet, defaultValue_one: '1 day with nothing on it', defaultValue_other: '{{count}} days with nothing on them' })}</span>}
            {unreadable > 0 && <span data-testid="wo-daily-cost-unreadable">{t('daily.cost.unreadableDays', { count: unreadable, defaultValue_one: '1 day has cost in another currency or not shown to you', defaultValue_other: '{{count}} days have cost in another currency or not shown to you' })}</span>}
            {undated !== null && <span data-testid="wo-daily-cost-undated">{t('daily.cost.undated', 'Not dated to a day: {{amount}}', { amount: money(toMoney(undated)) })}</span>}
          </p>
        )}
        </div>
      </RecordSection>
      {entering && plan && <RevenuePlanModal workOrderId={workOrderId} woLabel={plan.woLabel} currency={data.currency} onClose={() => setEntering(false)} />}
    </div>
  );
};

const toMoney = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
