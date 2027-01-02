import { describe, expect, it } from 'vitest';
import { COST_GROUP_KEYS, type DailyProfitPage } from './contract';
import { parseDailyProfitDay, parseDailyProfitFile, parseDailyProfitPage, parseDailyProfitProjects, parseLeftOut } from './parse';
import * as sample from './sampleAnswers';

/** An answer comes as one jsonb value, so each sample takes the same way: to JSON and back. */
const sent = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const PAGES = { full: sample.SAMPLE_PROFIT_PAGE, total: sample.SAMPLE_PROFIT_PAGE_TOTAL, failed: sample.SAMPLE_PROFIT_PAGE_FAILED, short: sample.SAMPLE_PROFIT_PAGE_SHORT };
/** A sample page with one value changed by its path. */
function pageWith(path: (string | number)[], value: unknown): DailyProfitPage {
  const copy = sent(sample.SAMPLE_PROFIT_PAGE_TOTAL);
  const last = path[path.length - 1];
  const parent = path.slice(0, -1).reduce<Record<string | number, unknown>>((at, key) => at[key] as Record<string | number, unknown>, copy as unknown as Record<string, unknown>);
  if (value === undefined) delete parent[last]; else parent[last] = value;
  return copy;
}

describe('daily profit answers', () => {
  it('accepts every sample answer as it is', () => {
    for (const page of Object.values(PAGES)) expect(parseDailyProfitPage(sent(page))).toEqual(page);
    for (const day of [sample.SAMPLE_PROFIT_DAY, sample.SAMPLE_PROFIT_DAY_TOTAL]) expect(parseDailyProfitDay(sent(day))).toEqual(day);
    for (const list of [sample.SAMPLE_PROFIT_PROJECTS, sample.SAMPLE_PROFIT_PROJECTS_MANAGED, sample.SAMPLE_PROFIT_PROJECTS_EMPTY]) expect(parseDailyProfitProjects(sent(list))).toEqual(list);
    expect(parseDailyProfitFile(sent(sample.SAMPLE_PROFIT_FILE))).toEqual(sample.SAMPLE_PROFIT_FILE);
    for (const list of [sample.SAMPLE_LEFT_OUT, sample.SAMPLE_LEFT_OUT_PEOPLE_ONLY]) expect(parseLeftOut(sent(list))).toEqual(list);
  });

  it('refuses an unknown shape', () => {
    for (const parse of [parseDailyProfitPage, parseDailyProfitDay, parseDailyProfitProjects, parseDailyProfitFile, parseLeftOut]) {
      for (const value of [null, undefined, 'text', 5, {}]) expect(() => parse(value)).toThrow(/malformed/);
    }
  });

  it.each<[string, (string | number)[], unknown]>([
    ['a missing key', ['currency'], undefined],
    ['a missing group of a day', ['days', 0, 'byGroup', 'fuel'], undefined],
    ['an amount sent as text', ['days', 0, 'fixed'], '100'],
    ['an unknown day state', ['days', 0, 'state'], 'closed'],
    ['an unknown mark of a group', ['groups', 0, 'mark'], 'mixed'],
    ['a date with a time', ['days', 0, 'date'], '2026-10-01T00:00:00Z'],
    ['an unknown trend', ['summary', 'trend', 'state'], 'flat'],
  ])('refuses %s', (_name, path, value) => {
    expect(() => parseDailyProfitPage(pageWith(path, value))).toThrow(/malformed/);
  });

  it('INV-4 refuses an unused amount, a person row and an old profit for a reader without the pay right', () => {
    expect(() => parseDailyProfitPage(pageWith(['days', 0, 'unused'], 5))).toThrow(/days\[0\]\.unused is not hidden/);
    expect(() => parseDailyProfitPage(pageWith(['days', 0, 'byGroup', 'machines_monthly', 'unused'], 5))).toThrow(/not hidden/);
    expect(() => parseDailyProfitPage(pageWith(['summary', 'unused'], 0))).toThrow(/not hidden/);
    expect(() => parseDailyProfitDay({ ...sample.SAMPLE_PROFIT_DAY_TOTAL, records: sample.SAMPLE_PROFIT_DAY.records })).toThrow(/person rows/);
    expect(() => parseDailyProfitFile({ ...sample.SAMPLE_PROFIT_FILE, payAccess: 'total' })).toThrow(/unused is not hidden/);
    const withChange = (change: object) => ({ ...sample.SAMPLE_PROFIT_DAY_TOTAL, changes: [change] });
    expect(() => parseDailyProfitDay(withChange({ ...sample.SAMPLE_PROFIT_CHANGES_TOTAL[0], oldProfit: 1 }))).toThrow(/not hidden/);
    expect(() => parseDailyProfitDay(withChange({ ...sample.SAMPLE_PROFIT_CHANGES[0], amountsShown: false, oldProfit: null, newProfit: null }))).toThrow(/groups is not hidden/);
  });

  it('REQ-43 refuses a profit on a day with a part that could not be read', () => {
    const page = sent(sample.SAMPLE_PROFIT_PAGE_FAILED);
    page.days.find((d) => d.failed)!.profit = 1;
    expect(() => parseDailyProfitPage(page)).toThrow(/profit is not hidden/);
  });
});

describe('daily profit samples follow the rules of the contract', () => {
  it.each(Object.entries(PAGES))('the %s page adds up', (_name, page) => {
    for (const day of page.days) {
      expect(Object.keys(day.byGroup)).toEqual([...COST_GROUP_KEYS]);
      if (day.profit !== null) expect(day.profit).toBe(day.revenueValidated! - day.fixed! - day.variable!);
      if (day.failed) expect(day.profit).toBeNull();
      expect(day.counted).toBe(day.state === 'complete' && !day.costIncomplete && !day.failed);
      expect(day.expectedProfit === null).toBe(day.state !== 'not_complete');
    }
    const { summary } = page;
    if (summary.failedDays === 0) expect(summary.profit).toBe(summary.revenue! - summary.fixed! - summary.variable!);
    else expect([summary.revenue, summary.fixed, summary.variable, summary.profit]).toEqual([null, null, null, null]);
  });

  it('the month tells the story of UJ-1: a loss on the 14th, two days not complete, a positive trend', () => {
    const { summary, days } = sample.SAMPLE_PROFIT_PAGE;
    expect(summary.worst?.date).toBe('2026-10-14');
    expect(summary.lossDays).toBe(1);
    expect(summary).toMatchObject({ notCompleteDays: 2, noReportDays: 1, costIncompleteDays: 1, failedDays: 0, trend: { state: 'positive', days: 7 } });
    expect(days.find((d) => d.date === '2026-10-22')?.foreign).toEqual([expect.objectContaining({ currency: 'USD' })]);
    expect(sample.SAMPLE_PROFIT_PAGE_SHORT.summary.trend.state).toBe('not_enough');
  });

  it('the records of an opened day add up to its groups', () => {
    for (const day of [sample.SAMPLE_PROFIT_DAY, sample.SAMPLE_PROFIT_DAY_TOTAL]) {
      for (const key of COST_GROUP_KEYS) {
        const total = day.records.filter((r) => r.groupKey === key).reduce((sum, r) => sum + (r.amount ?? 0), 0);
        expect([key, total]).toEqual([key, day.cells.byGroup[key].amount]);
      }
    }
  });
});
