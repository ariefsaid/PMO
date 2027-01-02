import type { ProfitDay, ProjectLine } from '@/src/lib/dailyProfit/contract';
import { ISO_DAY } from '@/src/lib/parseDayInput';
import { monthStart } from '@/src/lib/reports/months';
import { monthEnd } from '../periodMath';

/**
 * The address of daily profit holds the period, the project, the view, the opened day and the left-out panel, so Back closes a
 * panel to the same place and a link carries the page. The period opens on the current month.
 */
export const DAY_VIEWS = ['complete', 'loss', 'not_complete', 'no_report', 'cost_incomplete', 'failed', 'non_working'] as const;
export type DayView = (typeof DAY_VIEWS)[number];
export const PROJECT_VIEWS = ['negative', 'positive', 'not_enough', 'with_loss', 'not_complete'] as const;
export type ProjectView = (typeof PROJECT_VIEWS)[number];

export interface DailyProfitAddress {
  from: string;
  to: string;
  projectId: string;
  /** The view of the address, or '' for all rows. A view of the other list reads as all rows. */
  view: DayView | ProjectView | '';
  day: string;
  leftOut: boolean;
}

export function readAddress(params: URLSearchParams, today: string): DailyProfitAddress {
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const chosen = ISO_DAY.test(from) && ISO_DAY.test(to) && from <= to;
  const first = monthStart(today);
  const projectId = params.get('project') ?? '';
  const asked = params.get('view') ?? '';
  const views: readonly string[] = projectId ? DAY_VIEWS : PROJECT_VIEWS;
  const day = params.get('day') ?? '';
  return {
    from: chosen ? from : first,
    to: chosen ? to : monthEnd(first),
    projectId,
    view: views.includes(asked) ? (asked as DayView | ProjectView) : '',
    day: projectId && ISO_DAY.test(day) ? day : '',
    leftOut: params.get('panel') === 'leftOut',
  };
}

/** A loss is a day the server counts, with a profit below zero. */
export const isLoss = (day: ProfitDay) => day.counted && day.profit !== null && day.profit < 0;
/**
 * How the profit of a day is drawn. A day off with a known cost has a true profit or loss, and yet it is no loss day, because only a
 * counted day is one. An open day and a day with an incomplete cost keep a neutral colour, whatever their amount.
 */
export function profitKind(day: ProfitDay): 'profit' | 'loss' | 'open' | 'none' {
  if (day.profit === null || day.failed) return 'none';
  if (!day.counted && (day.state !== 'non_working' || day.costIncomplete)) return 'open';
  return day.profit < 0 ? 'loss' : 'profit';
}
/** A day off with no revenue is one grey row. A day off with revenue is a day with figures. An amount that is not shown is not zero. */
export const isSilentDayOff = (day: ProfitDay) => day.state === 'non_working' && !day.revenueValidated && !day.revenueWaiting && day.fixed === 0 && day.variable === 0 && !day.failed;

const DAY_TEST: Record<DayView, (day: ProfitDay) => boolean> = {
  complete: (d) => d.state === 'complete' && !d.costIncomplete && !d.failed,
  loss: isLoss,
  not_complete: (d) => d.state === 'not_complete',
  no_report: (d) => d.state === 'no_report',
  cost_incomplete: (d) => d.costIncomplete,
  failed: (d) => d.failed,
  non_working: (d) => d.state === 'non_working',
};
const PROJECT_TEST: Record<ProjectView, (line: ProjectLine) => boolean> = {
  negative: (p) => p.trend === 'negative',
  positive: (p) => p.trend === 'positive',
  not_enough: (p) => p.trend === 'not_enough',
  with_loss: (p) => p.lossDays > 0,
  not_complete: (p) => p.notCompleteDays > 0,
};
export const daysOfView = (days: readonly ProfitDay[], view: string): ProfitDay[] => days.filter(DAY_TEST[view as DayView] ?? (() => true));
export const projectsOfView = (rows: readonly ProjectLine[], view: string): ProjectLine[] => rows.filter(PROJECT_TEST[view as ProjectView] ?? (() => true));
