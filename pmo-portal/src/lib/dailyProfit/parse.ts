import {
  COST_GROUP_KEYS, type DailyProfitDay, type DailyProfitFile, type DailyProfitPage, type DailyProfitProjects, type LeftOutList,
} from './contract';

/**
 * Each daily profit answer is one jsonb value, which comes from the database as `unknown`. It is checked here once, before a
 * screen reads it. A malformed answer throws: the screen then shows its error state, never a profit built from a guess.
 */
type Check = (value: unknown, at: string) => void;

function fail(at: string, wanted: string): never {
  throw new Error(`Daily profit answer is malformed: ${at} is not ${wanted}.`);
}

const num: Check = (v, at) => { if (typeof v !== 'number' || !Number.isFinite(v)) fail(at, 'a number'); };
const text: Check = (v, at) => { if (typeof v !== 'string') fail(at, 'text'); };
const flag: Check = (v, at) => { if (typeof v !== 'boolean') fail(at, 'true or false'); };
const date: Check = (v, at) => { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) fail(at, 'a date'); };
const nothing: Check = (v, at) => { if (v !== null) fail(at, 'hidden'); };
const orNull = (check: Check): Check => (v, at) => { if (v !== null) check(v, at); };
const oneOf = (...words: readonly string[]): Check => (v, at) => { if (!words.includes(v as string)) fail(at, `one of ${words.join(', ')}`); };
const listOf = (check: Check): Check => (v, at) => {
  if (!Array.isArray(v)) return fail(at, 'a list');
  v.forEach((item, i) => check(item, `${at}[${i}]`));
};
/** Every named key must be there: a missing value is an explicit null. */
const shape = (keys: Record<string, Check>): Check => (v, at) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return fail(at, 'an object');
  for (const [key, check] of Object.entries(keys)) check((v as Record<string, unknown>)[key], `${at}.${key}`);
};

const payAccess = oneOf('full', 'total');
const trendWord = oneOf('positive', 'negative', 'not_enough');
const groupKey = oneOf(...COST_GROUP_KEYS);
const foreign = listOf(shape({ currency: text, amount: num, equivalent: orNull(num), rate: orNull(num), rateDate: orNull(date) }));

/** Without the pay right no amount of unused capacity comes back. The counts do. */
const unusedOf = (access: unknown): Check => (access === 'full' ? orNull(num) : nothing);

const cellOf = (access: unknown) => shape({
  amount: orNull(num), unused: unusedOf(access), unusedPeople: orNull(num), unusedMachines: orNull(num), estimate: num,
  missingCount: num, foreignCount: num, foreign, failed: flag, peopleCount: orNull(num),
});

function dayOf(access: unknown): Check {
  const cell = cellOf(access);
  const day = shape({
    date, working: flag, state: oneOf('complete', 'not_complete', 'no_report', 'non_working'), costIncomplete: flag, revenueMissingCount: num,
    failed: flag, revenueValidated: orNull(num), revenueWaiting: orNull(num), fixed: orNull(num), variable: orNull(num), cost: orNull(num), unused: unusedOf(access),
    estimate: num, estimateFixed: num, estimateVariable: num, foreign, profit: orNull(num), margin: orNull(num), expectedProfit: orNull(num), pendingCost: orNull(num), counted: flag,
    byGroup: shape(Object.fromEntries(COST_GROUP_KEYS.map((key) => [key, cell]))),
  });
  return (v, at) => {
    day(v, at);
    // A day with a part that could not be read has no profit, not even a partial one.
    if ((v as { failed: boolean }).failed) shape({ profit: nothing, expectedProfit: nothing })(v, at);
  };
}

const costGroups = listOf(shape({ key: groupKey, name: orNull(text), mark: oneOf('fixed', 'variable') }));
const bestOrWorst = orNull(shape({ date, profit: num }));
const summaryOf = (access: unknown) => shape({
  revenue: orNull(num), fixed: orNull(num), variable: orNull(num), profit: orNull(num), margin: orNull(num), unused: unusedOf(access), estimateFixed: num, estimateVariable: num,
  countedDays: num, averageProfit: orNull(num), best: bestOrWorst, worst: bestOrWorst, lossDays: num, noReportDays: num, noReportCost: num,
  notCompleteDays: num, costIncompleteDays: num, failedDays: num, trend: shape({ state: trendWord, average: orNull(num), days: num }),
});

const change: Check = (v, at) => {
  shape({ amountsShown: flag })(v, at);
  const amount = (v as { amountsShown: boolean }).amountsShown ? orNull(num) : nothing;
  shape({
    id: text, projectId: text, date, settledAt: text, oldProfit: amount, newProfit: amount,
    causes: listOf(oneOf('bill', 'record', 'revenue', 'setup')), groups: listOf(shape({ key: groupKey, old: num, new: num })),
  })(v, at);
  if (!(v as { amountsShown: boolean }).amountsShown && (v as { groups: unknown[] }).groups.length > 0) fail(`${at}.groups`, 'hidden');
};

const record = shape({
  groupKey, kind: oneOf('attendance', 'timesheet', 'machine_use', 'stock_issue', 'receipt', 'payment', 'expense', 'progress', 'fuel', 'rent', 'people_total', 'machine_total'),
  recordId: orNull(text), label: text, hours: orNull(num), amount: orNull(num), isEstimate: flag, unused: flag, missing: flag, foreign: flag, countedWithPurchase: flag,
});

/** The answer itself, unchanged, once it has passed its check. */
function checked<T>(value: unknown, at: string, check: Check): T {
  check(value, at);
  return value as T;
}
const accessOf = (value: unknown, at: string): unknown => {
  shape({ payAccess })(value, at);
  return (value as { payAccess: string }).payAccess;
};

export function parseDailyProfitPage(data: unknown): DailyProfitPage {
  const access = accessOf(data, 'page');
  return checked(data, 'page', shape({
    projectName: text, projectStart: orNull(date), currency: text, projectCurrencyMismatch: flag, groups: costGroups,
    days: listOf(dayOf(access)), summary: summaryOf(access), leftOut: shape({ people: num, machines: num }),
    advances: orNull(shape({ count: num, outstanding: num })), notInDailyProfit: orNull(shape({ amount: num, asOf: date })),
    notices: shape({ rentalBillsWaiting: num, billsWithoutDay: num }),
  }));
}

const projectsOf = (more: Record<string, Check>) => shape({
  currency: text, groups: costGroups, managedOnly: flag, total: shape({ profit: orNull(num), revenue: orNull(num), margin: orNull(num), lossDays: num, notCompleteDays: num }),
  rows: listOf(shape({
    projectId: text, projectName: text, profit: orNull(num), margin: orNull(num), revenue: orNull(num), lossDays: num, trend: trendWord,
    notCompleteDays: num, costIncompleteDays: num, ...more,
  })),
});
export const parseDailyProfitProjects = (data: unknown): DailyProfitProjects => checked(data, 'projects', projectsOf({}));

/** The list with the days of each project. The pay rule holds for each day as on the page. */
export function parseDailyProfitFile(data: unknown): DailyProfitFile {
  const access = accessOf(data, 'file');
  return checked(data, 'file', projectsOf({ days: listOf(dayOf(access)) }));
}

export function parseDailyProfitDay(data: unknown): DailyProfitDay {
  const access = accessOf(data, 'day');
  return checked(data, 'day', (value, at) => {
    shape({ date, cells: dayOf(access), records: listOf(record), reports: listOf(shape({ id: text, status: oneOf('waiting_check', 'submitted', 'returned', 'validated') })), changes: listOf(change) })(value, at);
    // Without the pay right a people group is one total row, so no row can name a person.
    if (access === 'total' && (value as DailyProfitDay).records.some((r) => r.groupKey.startsWith('people_') && r.kind !== 'people_total')) fail(`${at}.records`, 'free of person rows');
  });
}

export function parseLeftOut(data: unknown): LeftOutList {
  const row = (...reasons: string[]) => listOf(shape({ id: text, name: text, code: text, reason: oneOf(...reasons), records: num }));
  return checked(data, 'left out', shape({
    peopleCount: num, machineCount: num, peopleListed: flag, machinesListed: flag,
    people: row('no_rate', 'no_rate_no_home', 'no_record_no_home', 'no_home', 'uncharged_days'),
    machines: row('no_cost', 'no_cost_no_home', 'no_record_no_home', 'uncharged_days'),
  }));
}
