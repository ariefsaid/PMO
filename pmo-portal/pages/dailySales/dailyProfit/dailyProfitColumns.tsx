import React from 'react';
import type { TFunction } from 'i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import type { Column } from '@/src/components/templates/table';
import { withCurrencyColumn } from '@/src/components/export';
import type { CostGroupSetting, ProfitDay, ProjectLine } from '@/src/lib/dailyProfit/contract';
import { dayLabel } from '../dailySalesSummary';
import { isLoss, isSilentDayOff, profitKind } from './dailyProfitAddress';
import { DayBadge, NotShownText, TrendBadge, dayState, groupName, money, percent, trendWord } from './dailyProfitWords';

const Dash = () => <span className="text-muted-foreground">—</span>;
const Under: React.FC<{ children: React.ReactNode; tone?: 'warning' | 'danger' }> = ({ children, tone }) => (
  <span className={tone === 'warning' ? 'block text-control font-normal text-warning-foreground' : tone === 'danger' ? 'block text-control font-normal text-destructive-text' : 'block text-control font-normal text-muted-foreground'}>{children}</span>
);

const failedGroups = (day: ProfitDay, groups: readonly CostGroupSetting[], mark: CostGroupSetting['mark']) => groups.filter((g) => g.mark === mark && day.byGroup[g.key].failed);

/** One side of the cost of a day, with the estimate and the gaps of that side. A failed cost group stands by name with the way to read again, and no partial sum. */
function CostCell({ t, day, groups, mark, currency, onRetry }: { t: TFunction; day: ProfitDay; groups: readonly CostGroupSetting[]; mark: CostGroupSetting['mark']; currency: string; onRetry: () => void }) {
  const failed = failedGroups(day, groups, mark);
  if (failed.length > 0) {
    return (
      <span className="flex flex-col items-end text-destructive-text">
        {failed.map((g) => <span key={g.key}>{t('state.failedPart', { group: groupName(t, g) })}</span>)}
        <Button type="button" variant="outline" size="sm" onClick={(event) => { event.stopPropagation(); onRetry(); }}>{t('state.retry')}</Button>
      </span>
    );
  }
  const amount = day[mark];
  if (amount === null) return <NotShownText t={t} />;
  if (day.state === 'non_working' && amount === 0) return <Dash />;
  const estimate = mark === 'fixed' ? day.estimateFixed : day.estimateVariable;
  // These are counts of records. Every amount comes from the server.
  const cells = groups.filter((g) => g.mark === mark).map((g) => day.byGroup[g.key]);
  const missing = cells.reduce((sum, c) => sum + c.missingCount, 0);
  const foreign = cells.reduce((sum, c) => sum + c.foreignCount, 0);
  return (
    <>
      {money(amount, currency)}
      {estimate > 0 && <Under tone="warning">{t('state.estimate', { amount: money(estimate, currency) })}</Under>}
      {missing > 0 && <Under tone="warning">{t('state.noPrice', { count: missing })}</Under>}
      {foreign > 0 && <Under tone="warning">{t('state.foreignRecords', { count: foreign })}</Under>}
    </>
  );
}

/** The profit of a day with its words. Colour never stands alone: a loss has its minus sign and the words "Loss day" (REQ-35). */
export function ProfitCell({ t, day, currency }: { t: TFunction; day: ProfitDay; currency: string }) {
  if (day.failed) return <><NotShownText t={t} /><Under>{t('state.failedNote')}</Under></>;
  if (day.state === 'not_complete') {
    return (
      <>
        {day.profit === null ? (day.revenueValidated === null ? <Dash /> : <NotShownText t={t} />) : <span className="text-muted-foreground">{money(day.profit, currency)}</span>}
        {day.expectedProfit !== null && <Under>{t('state.expected', { amount: money(day.expectedProfit, currency) })}</Under>}
      </>
    );
  }
  if (day.profit === null) return isSilentDayOff(day) || day.state === 'no_report' ? <Dash /> : <NotShownText t={t} />;
  if (isLoss(day)) return <><span className="font-semibold text-destructive-text">{money(day.profit, currency)}</span><Under tone="danger">{t('state.loss')}</Under></>;
  return <span className={profitKind(day) === 'loss' ? 'text-destructive-text' : undefined}>{money(day.profit, currency)}</span>;
}

const shownMargin = (day: ProfitDay) => (day.failed || day.state === 'not_complete' ? null : day.margin);

/** The word under the date of a day off. */
const dayNote = (t: TFunction, day: ProfitDay) => (day.state !== 'non_working' ? undefined : isSilentDayOff(day) ? t('state.nonWorking') : t('state.nonWorkingWithRevenue'));

/** The columns of the day table. `data-day-tone` carries the row band to the table frame. */
export function dayColumns(t: TFunction, { currency, groups, onRetry }: { currency: string; groups: readonly CostGroupSetting[]; onRetry: () => void }): Column<ProfitDay>[] {
  return [
    {
      key: 'date', header: t('cols.date'), kind: 'primary', size: 190, sortValue: (d) => d.date,
      cell: (d) => <span className="block" data-day-tone={isLoss(d) ? 'loss' : isSilentDayOff(d) ? 'off' : undefined}>{dayLabel(d.date)}</span>,
      secondaryCell: (d) => dayNote(t, d),
    },
    {
      key: 'revenue', header: t('cols.revenue'), align: 'num', kind: 'money', size: 150, sortValue: (d) => d.revenueValidated ?? -1,
      cell: (d) => (
        <>
          {d.revenueValidated === null || isSilentDayOff(d) ? <Dash /> : money(d.revenueValidated, currency)}
          {d.revenueMissingCount > 0 && <Under tone="warning">{t('state.revenueNoRate')}</Under>}
        </>
      ),
    },
    { key: 'fixed', header: t('cols.fixed'), align: 'num', kind: 'money', size: 140, sortValue: (d) => d.fixed ?? 0, cell: (d) => <CostCell t={t} day={d} groups={groups} mark="fixed" currency={currency} onRetry={onRetry} /> },
    { key: 'variable', header: t('cols.variable'), align: 'num', kind: 'money', size: 210, sortValue: (d) => d.variable ?? 0, cell: (d) => <CostCell t={t} day={d} groups={groups} mark="variable" currency={currency} onRetry={onRetry} /> },
    { key: 'profit', header: t('cols.profit'), align: 'num', kind: 'money', size: 230, hideable: false, sortValue: (d) => d.profit ?? 0, cell: (d) => <ProfitCell t={t} day={d} currency={currency} /> },
    { key: 'margin', header: t('cols.margin'), align: 'num', kind: 'percent', size: 90, sortValue: (d) => shownMargin(d) ?? 0, cell: (d) => { const margin = shownMargin(d); return margin === null ? <Dash /> : percent(margin); } },
    { key: 'status', header: t('cols.status'), kind: 'status', size: 170, sortValue: (d) => dayState(t, d)?.label ?? '', cell: (d) => <DayBadge t={t} day={d} /> },
  ];
}

/** The columns of the project list. The order of the rows is the order of the server (REQ-41). */
export function projectColumns(t: TFunction, currency: string): Column<ProjectLine>[] {
  return [
    { key: 'project', header: t('cols.project'), kind: 'primary', size: 280, cell: (p) => p.projectName, sortValue: (p) => p.projectName },
    { key: 'revenue', header: t('cols.revenue'), align: 'num', kind: 'money', cell: (p) => (p.revenue === null ? <NotShownText t={t} /> : money(p.revenue, currency)), sortValue: (p) => p.revenue ?? 0 },
    { key: 'profit', header: t('cols.profit'), align: 'num', kind: 'money', hideable: false, cell: (p) => <ProjectProfit t={t} line={p} currency={currency} />, sortValue: (p) => p.profit ?? 0 },
    { key: 'margin', header: t('cols.margin'), align: 'num', kind: 'percent', cell: (p) => (p.margin === null ? <Dash /> : percent(p.margin)), sortValue: (p) => p.margin ?? 0 },
    { key: 'lossDays', header: t('cols.lossDays'), align: 'num', kind: 'number', cell: (p) => (p.lossDays > 0 ? t('summary.days', { count: p.lossDays }) : <span className="text-muted-foreground">0</span>), sortValue: (p) => p.lossDays },
    { key: 'trend', header: t('cols.trend'), kind: 'status', cell: (p) => <TrendBadge t={t} state={p.trend} />, sortValue: (p) => trendWord(t, p.trend) },
    { key: 'notComplete', header: t('cols.notComplete'), align: 'num', kind: 'number', keepWhenBlank: true, cell: (p) => (p.notCompleteDays > 0 ? t('summary.days', { count: p.notCompleteDays }) : <Dash />), sortValue: (p) => p.notCompleteDays },
  ];
}

export const ProjectProfit: React.FC<{ t: TFunction; line: ProjectLine; currency: string }> = ({ t, line, currency }) => (
  line.profit === null ? <NotShownText t={t} /> : <span className={line.profit < 0 ? 'font-semibold text-destructive-text' : 'font-semibold'}>{money(line.profit, currency)}</span>
);

/** One row of the file: a day of a project. */
export interface ExportDay { project: string; currency: string; day: ProfitDay }
export const exportDaysOf = (project: string, currency: string, days: readonly ProfitDay[]): ExportDay[] => days.map((day) => ({ project, currency, day }));

/**
 * The columns of the file (REQ-42): every day, and one column for each cost group. A number is a number. An amount the reader may
 * not see is the text "Not shown". The file has no total row, no person and no amount of a person.
 */
export function exportColumns(t: TFunction, groups: readonly CostGroupSetting[]): Column<ExportDay>[] {
  const figure = (key: string, header: string, value: (d: ProfitDay) => number | null, whenNull: (d: ProfitDay) => string): Column<ExportDay> => ({
    key, header, align: 'num', exportType: 'number', cell: () => null, exportValue: ({ day }) => value(day) ?? whenNull(day),
  });
  const hidden = () => t('state.notShown');
  const empty = () => '';
  const cost = (key: string, header: string, value: (d: ProfitDay) => number | null) => figure(key, header, value, hidden);
  return withCurrencyColumn([
    { key: 'date', header: t('cols.date'), exportType: 'date', cell: () => null, exportValue: ({ day }) => day.date },
    { key: 'project', header: t('cols.project'), exportType: 'text', cell: () => null, exportValue: ({ project }) => project },
    figure('revenue', t('cols.revenue'), (d) => d.revenueValidated, empty),
    figure('revenueWaiting', t('cols.revenueWaiting'), (d) => d.revenueWaiting, empty),
    ...groups.map((g) => figure(`group-${g.key}`, groupName(t, g), (d) => d.byGroup[g.key].amount, (d) => (d.byGroup[g.key].failed ? t('state.failedRead') : hidden()))),
    cost('fixed', t('cols.fixed'), (d) => d.fixed),
    cost('variable', t('cols.variable'), (d) => d.variable),
    cost('unused', t('cols.unused'), (d) => d.unused),
    figure('estimate', t('cols.estimate'), (d) => d.estimate, empty),
    figure('profit', t('cols.profit'), (d) => (d.failed ? null : d.profit), (d) => (d.failed || (d.state === 'complete' && d.profit === null) ? hidden() : '')),
    figure('margin', t('cols.margin'), (d) => { const margin = shownMargin(d); return margin === null ? null : Math.round(margin * 10_000) / 10_000; }, empty),
    figure('expected', t('cols.expected'), (d) => d.expectedProfit, empty),
    { key: 'status', header: t('cols.status'), exportType: 'text', cell: () => null, exportValue: ({ day }) => [dayNote(t, day), dayState(t, day)?.label, isLoss(day) && t('state.loss')].filter(Boolean).join(', ') },
  ], 'revenue', (row) => row.currency);
}
