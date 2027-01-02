import React from 'react';
import type { TFunction } from 'i18next';
import type { ProfitDay } from '@/src/lib/dailyProfit/contract';
import { formatDay } from '@/src/lib/format';
import { wholeMonthOf } from '../periodMath';
import { isLoss } from './dailyProfitAddress';
import { money, periodName } from './dailyProfitWords';

const WIDTH = 520;
const HALF = 64;
const LEFT = 4;

type Bar = 'profit' | 'loss' | 'open' | 'none';
const FILL: Record<Bar, string> = { profit: 'fill-success', loss: 'fill-destructive', open: 'fill-muted-foreground/35', none: 'fill-muted-foreground/40' };
const barOf = (day: ProfitDay): Bar => (day.profit === null || day.failed ? 'none' : isLoss(day) ? 'loss' : day.counted || day.state === 'non_working' ? 'profit' : 'open');

/** The days under the chart that carry a label: 1, 8, 15, 22 and 29 of a month, else about six dates of the range. */
function labelled(days: readonly ProfitDay[], whole: boolean): (day: ProfitDay, index: number) => string | null {
  if (whole) return (_day, index) => (index % 7 === 0 ? String(index + 1) : null);
  const step = Math.max(1, Math.ceil(days.length / 6));
  return (day, index) => (index % step === 0 ? formatDay(day.date) : null);
}

/**
 * Profit per day, one bar a day from left to right. Plain SVG with the colour tokens: a chart library would be one more script file
 * (chunkCount.test.ts). The table says the same in words, and the picture has a text label of its own.
 */
export const ProfitBars: React.FC<{ t: TFunction; days: readonly ProfitDay[]; currency: string; lossDays: number }> = ({ t, days, currency, lossDays }) => {
  if (days.length === 0) return null;
  const from = days[0].date;
  const to = days[days.length - 1].date;
  const pitch = (WIDTH - LEFT * 2) / days.length;
  const width = Math.max(0.5, pitch * 0.74);
  const top = Math.max(1, ...days.map((d) => Math.abs(d.profit ?? 0)));
  const label = labelled(days, wholeMonthOf(from, to));
  const legend: [Bar, string][] = [['profit', t('cols.profit')], ['loss', t('state.loss')], ['open', t('summary.chartOpen')]];
  return (
    <>
      <svg viewBox={`0 0 ${WIDTH} ${HALF * 2 + 22}`} className="mt-2 block w-full max-w-160" role="img" aria-label={t('summary.chartLabel', { period: periodName(from, to), loss: lossDays })}>
        <line x1={0} x2={WIDTH} y1={HALF} y2={HALF} className="stroke-border" />
        {days.map((day, index) => {
          const kind = barOf(day);
          const height = kind === 'none' ? 2 : Math.max(2, (Math.abs(day.profit ?? 0) / top) * (HALF - 4));
          const y = kind === 'none' ? HALF - 1 : (day.profit ?? 0) >= 0 ? HALF - height : HALF;
          return (
            <rect key={day.date} data-bar={kind} x={LEFT + index * pitch} y={y} width={width} height={height} rx={Math.min(2, width / 4)} className={FILL[kind]}>
              <title>{day.profit === null || day.failed ? formatDay(day.date) : `${formatDay(day.date)}: ${money(day.profit, currency)}`}</title>
            </rect>
          );
        })}
        {days.map((day, index) => {
          const text = label(day, index);
          return text && <text key={day.date} x={LEFT + index * pitch + width / 2} y={HALF * 2 + 16} textAnchor={index === 0 ? 'start' : 'middle'} className="fill-muted-foreground text-xs">{text}</text>;
        })}
      </svg>
      <ul data-testid="daily-profit-legend" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-control text-muted-foreground">
        {legend.map(([kind, word]) => (
          <li key={kind} className="flex items-center gap-1.5"><svg aria-hidden="true" viewBox="0 0 10 10" className="size-2.5"><rect width={10} height={10} rx={2} className={FILL[kind]} /></svg>{word}</li>
        ))}
      </ul>
    </>
  );
};
