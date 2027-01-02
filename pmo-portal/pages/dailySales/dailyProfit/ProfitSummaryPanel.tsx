import React from 'react';
import type { TFunction } from 'i18next';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { ReasonLine } from '@/src/components/blocks/ReasonLine';
import type { DailyProfitPage, ProfitSummary } from '@/src/lib/dailyProfit/contract';
import { formatDay } from '@/src/lib/format';
import { dayLabel } from '../dailySalesSummary';
import { ProfitBars } from './ProfitBars';
import { TrendBadge, money } from './dailyProfitWords';

export const LINK = 'text-left text-primary-text hover:underline';

const Fact: React.FC<{ label: string; sub?: React.ReactNode; children: React.ReactNode }> = ({ label, sub, children }) => (
  <div className="min-w-0">
    <dt className="text-control text-muted-foreground">{label}</dt>
    <dd className="text-base font-semibold tabular-nums">{children}{sub && <span className="block text-control font-normal text-muted-foreground">{sub}</span>}</dd>
  </div>
);
const Loss: React.FC<{ amount: number; currency: string }> = ({ amount, currency }) => <span className={amount < 0 ? 'text-destructive-text' : undefined}>{money(amount, currency)}</span>;

/** One line of the period summary. The desktop facts and the phone total both draw these rows, so they never differ. */
export interface PeriodRow { key: string; label: string; sub?: React.ReactNode; value: React.ReactNode; days?: number; view?: string }

/** The rows of the period summary, built once from the server summary. No amount is added here. */
// eslint-disable-next-line react-refresh/only-export-components -- text helper shared with the phone total and the left-out list; HMR-only lint concern
export function periodRows(t: TFunction, s: ProfitSummary, currency: string): PeriodRow[] {
  const none = <span className="text-muted-foreground">—</span>;
  const amount = (value: number | null) => (value === null ? none : <Loss amount={value} currency={currency} />);
  return [
    { key: 'average', label: t('summary.average'), value: amount(s.averageProfit) },
    { key: 'best', label: t('summary.best'), sub: s.best && dayLabel(s.best.date), value: amount(s.best?.profit ?? null) },
    { key: 'worst', label: t('summary.worst'), sub: s.worst && dayLabel(s.worst.date), value: amount(s.worst?.profit ?? null) },
    { key: 'lossDays', label: t('summary.lossDays'), value: t('summary.days', { count: s.lossDays }), days: s.lossDays, view: 'loss' },
    { key: 'noReportDays', label: t('summary.noReportDays'), sub: s.noReportDays > 0 && t('summary.noReportCost', { amount: money(s.noReportCost, currency) }), value: t('summary.days', { count: s.noReportDays }), days: s.noReportDays, view: 'no_report' },
    { key: 'trend', label: t('summary.trend'), sub: s.trend.state === 'not_enough' || s.trend.average === null ? t('summary.onlyComplete', { count: s.trend.days }) : t('summary.perDay', { amount: money(s.trend.average, currency) }), value: <TrendBadge t={t} state={s.trend.state} /> },
  ];
}

/** The period in short beside its chart (REQ-32, REQ-36). A count opens the days behind it. */
export const ProfitSummaryPanel: React.FC<{ t: TFunction; page: DailyProfitPage; onView: (view: string) => void }> = ({ t, page, onView }) => {
  const { summary: s, currency } = page;
  const count = (row: PeriodRow) => (row.days && row.days > 0 && row.view
    ? <button type="button" className={LINK} aria-label={`${row.value}, ${row.label}`} onClick={() => onView(row.view as string)}>{row.value}</button>
    : row.value);
  return (
    <div className="grid gap-6 border-b px-4 py-4 lg:grid-cols-2">
      <section data-testid="daily-profit-summary" aria-label={t('summary.title')}>
        <h2 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold">{t('summary.title')}<span className="text-control font-normal text-muted-foreground">{t('summary.completeDays', { count: s.countedDays })}</span></h2>
        <dl className="mt-4 grid min-w-0 grid-cols-2 gap-x-4 gap-y-5">
          {periodRows(t, s, currency).map((row) => <Fact key={row.key} label={row.label} sub={row.sub}>{count(row)}</Fact>)}
        </dl>
      </section>
      <section aria-label={t('summary.chart')} className="min-w-0">
        <h2 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold">{t('summary.chart')}<span className="text-control font-normal text-muted-foreground">{t('summary.chartCaption')}</span></h2>
        <ProfitBars t={t} days={page.days} currency={currency} lossDays={s.lossDays} />
      </section>
    </div>
  );
};

export interface BesideLine { key: 'advances' | 'leftOut' | 'notInDailyProfit'; icon: IconName; text: string; caption: string; onClick?: () => void }

/** The amounts that stand beside the profit and never in it (REQ-11, REQ-39, REQ-44). A line with nothing to say is absent. */
// eslint-disable-next-line react-refresh/only-export-components -- text helper shared with the phone total and the left-out list; HMR-only lint concern
export function besideLines(t: TFunction, page: DailyProfitPage, onLeftOut: () => void): BesideLine[] {
  const { advances, leftOut, notInDailyProfit: other, currency } = page;
  return [
    advances && advances.count > 0 && { key: 'advances', icon: 'site-cash', text: t('notice.advances', { amount: money(advances.outstanding, currency) }), caption: t('notice.advancesCaption', { count: advances.count }) },
    leftOut.people + leftOut.machines > 0 && { key: 'leftOut', icon: 'user', text: leftOutText(t, leftOut.people, leftOut.machines), caption: t('notice.leftOutCaption'), onClick: onLeftOut },
    other && { key: 'notInDailyProfit', icon: 'statements', text: t('notice.notInDailyProfit', { amount: money(other.amount, currency) }), caption: t('notice.notInDailyProfitCaption', { date: formatDay(other.asOf) }) },
  ].filter(Boolean) as BesideLine[];
}
// eslint-disable-next-line react-refresh/only-export-components -- text helper shared with the phone total and the left-out list; HMR-only lint concern
export const leftOutText = (t: TFunction, people: number, machines: number) => t('notice.leftOut', { people: t('notice.people', { count: people }), machines: t('notice.machines', { count: machines }) });

/** Bills that no day can count yet, each with its reason. */
// eslint-disable-next-line react-refresh/only-export-components -- text helper shared with the phone total and the left-out list; HMR-only lint concern
export function billLines(t: TFunction, { notices }: DailyProfitPage): string[] {
  return [
    notices.rentalBillsWaiting > 0 && t('notice.rentalBillsWaiting', { count: notices.rentalBillsWaiting }),
    notices.billsWithoutDay > 0 && t('notice.billsWithoutDay', { count: notices.billsWithoutDay }),
  ].filter(Boolean) as string[];
}

export const BesideProfit: React.FC<{ t: TFunction; lines: BesideLine[]; bills: string[] }> = ({ t, lines, bills }) => {
  if (lines.length + bills.length === 0) return null;
  return (
    <div data-testid="daily-profit-beside" className="space-y-3 border-b px-4 py-4">
      {lines.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-3">
          {lines.map((line) => (
            <li key={line.key} className="flex min-w-0 items-start gap-2">
              <span className="flex h-lh shrink-0 items-center text-muted-foreground"><Icon name={line.icon} aria-hidden className="size-4" /></span>
              <span className="min-w-0 text-control">
                <span className="block font-semibold text-foreground tabular-nums">{line.text}</span>
                <span className="text-muted-foreground">{line.caption}</span>
                {line.onClick && <>{' '}<button type="button" className={LINK} onClick={line.onClick}>{t('notice.leftOutLink')}</button></>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {bills.map((text) => <ReasonLine key={text}>{text}</ReasonLine>)}
    </div>
  );
};
