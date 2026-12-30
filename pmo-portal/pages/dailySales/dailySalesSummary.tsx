import React from 'react';
import type { TFunction } from 'i18next';
import type { ListSummaryConfig, ListSummaryFigure } from '@/src/components/templates/ListPage';
import { formatCurrency, formatShortMoney, formatWeekdayLongDayMonth } from '@/src/lib/format';
import { NotShown } from './DailySalesAmounts';
import type { DailySalesFigure, DailySalesTotalsAnswer } from '@/src/lib/dailySales/contract';

const localDate = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/** "Sat, 31 Oct" for a day heading. */
export const dayLabel = (iso: string) => formatWeekdayLongDayMonth(localDate(iso));

/** How the lines of a figure are counted: "137 of 186 lines" when some are hidden, else "186 lines". */
function linesText(t: TFunction, figure: DailySalesFigure): string {
  return figure.lines_readable !== undefined && figure.lines_readable < figure.lines_all
    ? t('figures.linesOf', { shown: figure.lines_readable, all: figure.lines_all })
    : t('figures.lines', { count: figure.lines_all });
}

function figureOf(t: TFunction, key: 'validated' | 'inProcess', figure: DailySalesFigure, mine: boolean, siblingCurrency: string | undefined, extra: Partial<ListSummaryFigure>): ListSummaryFigure {
  const word = t(`figures.${key}`);
  const label = mine ? t('figures.yourProjects', { label: word }) : word;
  const base = { key, label, iconName: key === 'validated' ? 'circle-check' as const : 'clock' as const, iconTone: key === 'validated' ? 'positive' as const : 'warning' as const, testId: `daily-sales-figure-${key}`, ...extra };
  // A filter on hidden projects only: the amounts are absent and a lock stands in their place. The counts stay.
  if (figure.lines_readable === 0 && figure.lines_all > 0) {
    return { ...base, value: <NotShown t={t} className="inline-flex items-center gap-1" />, sub: t('figures.lines', { count: figure.lines_all }) };
  }
  // No amount in any currency: a zero in the currency of the other figure, and a bare 0 when neither has one. No currency is guessed.
  const [first, ...others] = figure.amounts?.length ? figure.amounts : siblingCurrency ? [{ currency: siblingCurrency, amount: 0, lines: 0 }] : [];
  if (!first) return { ...base, value: '0', sub: t('figures.lines', { count: figure.lines_all }) };
  const many = others.length > 0;
  return {
    ...base,
    value: formatShortMoney(first.amount, first.currency),
    sub: (
      <span className="flex flex-col">
        <span>{formatCurrency(first.amount, first.currency)} · {many ? t('figures.lines', { count: first.lines }) : linesText(t, figure)}</span>
        {others.map((a) => <span key={a.currency}>+ {formatCurrency(a.amount, a.currency)} · {t('figures.lines', { count: a.lines })}</span>)}
      </span>
    ),
  };
}

export interface SummaryActions { onValidated: () => void; onInProcess: () => void; active: string | undefined }

/**
 * The two figures. The labels end with "your projects" when some lines are hidden, and each caption gives the lines in
 * the sum and all lines. No money person gets no figure at all (the no-money picture).
 */
export function dailySalesSummary(t: TFunction, totals: DailySalesTotalsAnswer | undefined, actions: SummaryActions): ListSummaryConfig | undefined {
  if (!totals || totals.money_access === 'none') return undefined;
  const mine = (totals.lines_hidden ?? 0) > 0 && (totals.lines_readable ?? 0) > 0;
  return {
    exceptions: [
      figureOf(t, 'validated', totals.validated, mine, totals.in_process.amounts?.[0]?.currency, { onClick: actions.onValidated, active: actions.active === 'validated' }),
      figureOf(t, 'inProcess', totals.in_process, mine, totals.validated.amounts?.[0]?.currency, { onClick: actions.onInProcess, active: actions.active === 'in_process' }),
    ],
    oneLineCaptions: false,
    summaryLabel: t('title'),
  };
}

export interface PhoneTotalRow { key: 'validated' | 'inProcess'; label: string; short: React.ReactNode; amount: React.ReactNode; lines: string; onClick: () => void }

/** The two figures as the phone draws them (picture ds-phone): the short amount when closed, the exact amount and the lines when opened. */
export function dailySalesPhoneRows(t: TFunction, totals: DailySalesTotalsAnswer | undefined, actions: SummaryActions): PhoneTotalRow[] {
  if (!totals || totals.money_access === 'none') return [];
  const mine = (totals.lines_hidden ?? 0) > 0 && (totals.lines_readable ?? 0) > 0;
  const one = (key: 'validated' | 'inProcess', figure: DailySalesFigure, siblingCurrency: string | undefined, onClick: () => void): PhoneTotalRow => {
    const word = t(`figures.${key}`);
    const label = mine ? t('figures.yourProjects', { label: word }) : word;
    const lines = linesText(t, figure);
    if (figure.lines_readable === 0 && figure.lines_all > 0) {
      return { key, label, short: <NotShown t={t} className="inline-flex items-center gap-1" />, amount: <NotShown t={t} className="inline-flex items-center gap-1" />, lines, onClick };
    }
    const amounts = figure.amounts?.length ? figure.amounts : siblingCurrency ? [{ currency: siblingCurrency, amount: 0, lines: 0 }] : [];
    if (!amounts.length) return { key, label, short: '0', amount: '0', lines, onClick };
    const [first] = amounts;
    return {
      key, label, lines, onClick,
      short: formatShortMoney(first.amount, first.currency),
      amount: <span className="flex flex-col items-end">{amounts.map((a, i) => <span key={a.currency}>{i > 0 ? '+ ' : ''}{formatCurrency(a.amount, a.currency)}</span>)}</span>,
    };
  };
  return [
    one('validated', totals.validated, totals.in_process.amounts?.[0]?.currency, actions.onValidated),
    one('inProcess', totals.in_process, totals.validated.amounts?.[0]?.currency, actions.onInProcess),
  ];
}
