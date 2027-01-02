import type { DailyProfitPage } from './contract';

/**
 * The daily profit page as rows of the comparison with checked figures (scripts/lib/compare-rows.mjs, #3954). One row is one day. Each
 * cost group is one compared column, so a difference names its day and its cost group. scripts/daily-profit-compare.mjs reads this file
 * with Node, so its imports are types only. The cost groups come from the answer: no second list of them exists here.
 */
export interface ProfitCompareRow { row: number; values: Record<string, string> }

/** The four figures of a day that are no cost group. */
export const PROFIT_FIGURES = ['revenue', 'fixed', 'variable', 'profit'] as const;

/** An amount with two decimals. An amount that is not known is an empty text, never 0. */
const amount = (value: number | null): string => (value === null ? '' : value.toFixed(2));

/** The columns that can be compared, in the order of the screen. */
export const profitCompareColumns = (page: DailyProfitPage): string[] => [...PROFIT_FIGURES, ...page.groups.map((g) => g.key)];

/** One row for each day of the period: `date`, the four figures and every cost group. */
export function profitRowsForCompare(page: DailyProfitPage): ProfitCompareRow[] {
  return page.days.map((day, i) => ({
    row: i + 1,
    values: {
      date: day.date, revenue: amount(day.revenueValidated), fixed: amount(day.fixed), variable: amount(day.variable), profit: amount(day.profit),
      ...Object.fromEntries(page.groups.map(({ key }) => [key, amount(day.byGroup[key].amount)])),
    },
  }));
}
