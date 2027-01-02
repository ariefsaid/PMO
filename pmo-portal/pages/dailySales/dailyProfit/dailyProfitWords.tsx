/* eslint-disable react-refresh/only-export-components -- the words and badges of a day are shared by the daily profit screens; HMR-only lint concern */
import React from 'react';
import type { TFunction } from 'i18next';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import type { Tone } from '@/src/components/blocks/tone';
import type { CostGroupSetting, ProfitDay, ProfitSummary } from '@/src/lib/dailyProfit/contract';
import { formatDayRange, formatMonthYear, formatPercent, formatTableMoney } from '@/src/lib/format';
import { localDate, wholeMonthOf } from '../periodMath';
import { isLoss, isSilentDayOff } from './dailyProfitAddress';

/** "October 2026" for a whole month, else the two dates. */
export const periodName = (from: string, to: string) => (wholeMonthOf(from, to) ? formatMonthYear(localDate(from)) : formatDayRange(from, to));

/** An exact amount with a true minus sign. */
export const money = (amount: number, currency: string) => formatTableMoney(amount, currency) ?? '—';

/** A share or a margin, with the same true minus sign as the amounts beside it. */
export const percent = (ratio: number) => formatPercent(ratio).replace('-', '−');

/** The name an Admin gave the group, else its own words. */
export const groupName = (t: TFunction, group: Pick<CostGroupSetting, 'key' | 'name'>) => group.name ?? t(`groups.${group.key}`);

/** "3 people and 1 machine". A count of zero is left out; nothing at all gives an empty text. */
export function peopleAndMachines(t: TFunction, people: number, machines: number): string {
  const parts = [people > 0 && t('notice.people', { count: people }), machines > 0 && t('notice.machines', { count: machines })].filter(Boolean) as string[];
  return parts.length === 2 ? t('day.and', { a: parts[0], b: parts[1] }) : parts[0] ?? '';
}

/** The state of a day as one or two words. A failed read wins, then an open day, then a cost without a price. A day off has no completeness. */
export function dayState(t: TFunction, day: ProfitDay): { tone: Tone; label: string } | null {
  if (day.failed) return { tone: 'danger', label: t('state.failed') };
  if (isSilentDayOff(day)) return null;
  if (day.state === 'not_complete') return { tone: 'warning', label: t('state.notComplete') };
  if (day.state === 'no_report') return { tone: 'info', label: t('state.noReport') };
  if (day.costIncomplete) return { tone: 'warning', label: t('state.costIncomplete') };
  return day.state === 'non_working' ? null : { tone: 'positive', label: t('state.complete') };
}

/** The words of a day off. They name revenue only when the day has some. */
export const dayOffNote = (t: TFunction, day: ProfitDay) => (day.state !== 'non_working' ? undefined : day.revenueValidated || day.revenueWaiting ? t('state.nonWorkingWithRevenue') : t('state.nonWorking'));

export const DayBadge: React.FC<{ t: TFunction; day: ProfitDay }> = ({ t, day }) => {
  const state = dayState(t, day);
  return state && <StatusBadge tone={state.tone}>{state.label}</StatusBadge>;
};
export const LossBadge: React.FC<{ t: TFunction; day: ProfitDay }> = ({ t, day }) => (isLoss(day) ? <StatusBadge tone="danger">{t('state.loss')}</StatusBadge> : null);

const TREND: Record<ProfitSummary['trend']['state'], { tone: Tone; key: string }> = {
  positive: { tone: 'positive', key: 'summary.trendPositive' },
  negative: { tone: 'danger', key: 'summary.trendNegative' },
  not_enough: { tone: 'neutral', key: 'summary.trendNotEnough' },
};
export const trendWord = (t: TFunction, state: ProfitSummary['trend']['state']) => t(TREND[state].key);
export const TrendBadge: React.FC<{ t: TFunction; state: ProfitSummary['trend']['state'] }> = ({ t, state }) => <StatusBadge tone={TREND[state].tone}>{trendWord(t, state)}</StatusBadge>;

/** A total the server could not add: the words, never a dash and never a partial sum (REQ-43). */
export const NotShownText: React.FC<{ t: TFunction }> = ({ t }) => <span className="text-muted-foreground">{t('state.notShown')}</span>;
