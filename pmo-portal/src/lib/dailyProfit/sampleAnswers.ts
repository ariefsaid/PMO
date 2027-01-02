import type {
  CostGroupKey, CostGroupSetting, DailyProfitChange, DailyProfitDay, DailyProfitFile, DailyProfitPage, DailyProfitProjects, DailyProfitSetup, DayRecord,
  DayState, ForeignAmount, GroupCell, LeftOutList, ProfitDay, ProfitSummary, ProjectLine,
} from './contract';

/**
 * Sample answers of the daily profit functions, one for each state the screen shows. Unit tests and the screen render from them,
 * and the database tests can compare an answer with them. Every name and amount is invented. The month is October 2026: a loss on
 * the 14th because of subcontractors, a day without a report on the 20th, a cost in another currency on the 22nd, and the last two
 * days not complete.
 */
export const SAMPLE_PROFIT_PROJECT = { id: 'p-a', name: 'Harbour Road' };
export const SAMPLE_PROFIT_PROJECT_B = { id: 'p-b', name: 'Warehouse South' };

export const SAMPLE_COST_GROUPS: CostGroupSetting[] = [
  { key: 'people_monthly', name: null, mark: 'fixed' },
  { key: 'machines_monthly', name: null, mark: 'fixed' },
  { key: 'people_day_hour', name: null, mark: 'variable' },
  { key: 'machines_day_hour', name: null, mark: 'variable' },
  { key: 'subcontractors', name: null, mark: 'variable' },
  { key: 'fuel', name: 'Diesel', mark: 'variable' },
  { key: 'materials', name: null, mark: 'variable' },
  { key: 'expenses', name: null, mark: 'variable' },
];
const PEOPLE: readonly CostGroupKey[] = ['people_monthly', 'people_day_hour'];

const cell = (key: CostGroupKey, over: Partial<GroupCell> = {}): GroupCell => ({
  amount: 0, unused: 0, unusedPeople: key === 'people_monthly' ? 0 : null, unusedMachines: key === 'machines_monthly' ? 0 : null,
  estimate: 0, missingCount: 0, foreignCount: 0, foreign: [], failed: false, peopleCount: PEOPLE.includes(key) ? 0 : null, ...over,
});

interface DayInput { state: DayState; revenue: number | null; waiting?: number; pending?: number; groups: Partial<Record<CostGroupKey, Partial<GroupCell>>>; noRate?: number }

/** One day from its parts, with the sums of the contract, so a sample can never disagree with itself. */
export function sampleDay(date: string, input: DayInput): ProfitDay {
  const byGroup = Object.fromEntries(SAMPLE_COST_GROUPS.map(({ key }) => [key, cell(key, input.groups[key])])) as Record<CostGroupKey, GroupCell>;
  const cells = Object.values(byGroup);
  const failed = cells.some((c) => c.failed);
  const sum = (fixed: boolean): number | null => {
    const side = SAMPLE_COST_GROUPS.filter(({ mark }) => (mark === 'fixed') === fixed).map(({ key }) => byGroup[key]);
    return side.some((c) => c.failed) ? null : side.reduce((total, c) => total + (c.amount ?? 0), 0);
  };
  const fixed = sum(true);
  const variable = sum(false);
  const costIncomplete = cells.some((c) => c.missingCount > 0 || c.foreignCount > 0) || (input.noRate ?? 0) > 0;
  const estimateOf = (mark: string) => SAMPLE_COST_GROUPS.filter((g) => g.mark === mark).reduce((total, { key }) => total + byGroup[key].estimate, 0);
  const open = input.state === 'not_complete' && fixed !== null && variable !== null;
  const profit = input.revenue === null || fixed === null || variable === null ? null : input.revenue - fixed - variable;
  return {
    date, working: input.state !== 'non_working', state: input.state, costIncomplete, revenueMissingCount: input.noRate ?? 0, failed,
    revenueValidated: input.revenue, revenueWaiting: input.waiting ?? 0, fixed, variable, cost: fixed === null || variable === null ? null : fixed + variable,
    unused: cells.reduce((total, c) => total + (c.unused ?? 0), 0), estimate: estimateOf('fixed') + estimateOf('variable'), estimateFixed: estimateOf('fixed'), estimateVariable: estimateOf('variable'),
    foreign: cells.flatMap((c) => c.foreign), profit, margin: profit !== null && input.revenue ? profit / input.revenue : null,
    expectedProfit: open ? (input.revenue ?? 0) + (input.waiting ?? 0) - fixed - variable - (input.pending ?? 0) : null, pendingCost: open ? input.pending ?? 0 : null,
    counted: input.state === 'complete' && !costIncomplete && !failed, byGroup,
  };
}

const USD: ForeignAmount = { currency: 'USD', amount: 1_200, equivalent: 19_200_000, rate: 16_000, rateDate: '2026-10-22' };
const MONTHLY = { people_monthly: { amount: 6_500_000, peopleCount: 14 }, machines_monthly: { amount: 4_100_000 } };

function inputOf(day: number): DayInput {
  // 3 October 2026 is a Saturday. The organisation of the sample works from Monday to Saturday.
  if (day % 7 === 4) return { state: 'non_working', revenue: null, groups: {} };
  const usual = {
    people_day_hour: { amount: 5_200_000, peopleCount: 20 }, machines_day_hour: { amount: 3_000_000 },
    subcontractors: { amount: 9_000_000, estimate: 9_000_000 }, fuel: { amount: 1_750_000 }, materials: { amount: 7_400_000 }, expenses: { amount: 350_000 },
  };
  switch (day) {
    case 9: return { state: 'complete', revenue: 46_200_000, groups: { ...MONTHLY, ...usual, people_monthly: { amount: 6_500_000, peopleCount: 14, unused: 1_300_000, unusedPeople: 3 }, machines_monthly: { amount: 4_100_000, unused: 820_000, unusedMachines: 1 } } };
    case 14: return { state: 'complete', revenue: 44_800_000, groups: { ...MONTHLY, ...usual, subcontractors: { amount: 31_500_000, estimate: 31_500_000 } } };
    case 20: return { state: 'no_report', revenue: null, groups: { ...MONTHLY, people_monthly: { amount: 6_500_000, peopleCount: 14, unused: 6_500_000, unusedPeople: 14 } } };
    case 22: return { state: 'complete', revenue: 45_000_000, groups: { ...MONTHLY, ...usual, materials: { amount: 2_000_000, foreignCount: 1, foreign: [USD] } } };
    case 30: return { state: 'not_complete', revenue: 21_000_000, waiting: 24_000_000, pending: 2_600_000, groups: { ...MONTHLY, ...usual, people_day_hour: { amount: 2_600_000, peopleCount: 10 } } };
    case 31: return { state: 'not_complete', revenue: null, waiting: 41_500_000, pending: 8_200_000, groups: { ...MONTHLY, ...usual, people_day_hour: {}, machines_day_hour: {} } };
    default: return { state: 'complete', revenue: 44_000_000 + (day % 5) * 750_000, groups: { ...MONTHLY, ...usual } };
  }
}
const MONTH = Array.from({ length: 31 }, (_, i) => sampleDay(`2026-10-${String(i + 1).padStart(2, '0')}`, inputOf(i + 1)));

/** The summary of a list of days, by the rules of the contract: totals over every day, the rest over counted days. */
export function sampleSummary(days: ProfitDay[]): ProfitSummary {
  const failedDays = days.filter((d) => d.failed).length;
  const total = (value: (day: ProfitDay) => number | null) => (failedDays > 0 ? null : days.reduce((sum, day) => sum + (value(day) ?? 0), 0));
  const revenue = total((d) => d.revenueValidated);
  const fixed = total((d) => d.fixed);
  const variable = total((d) => d.variable);
  const profit = revenue === null || fixed === null || variable === null ? null : revenue - fixed - variable;
  const counted = days.filter((d) => d.counted).map((d) => ({ date: d.date, profit: d.profit ?? 0 }));
  const average = (list: { profit: number }[]) => (list.length ? list.reduce((sum, d) => sum + d.profit, 0) / list.length : null);
  const ranked = [...counted].sort((a, b) => b.profit - a.profit);
  const last = counted.slice(-7);
  const lastAverage = last.length === 7 ? average(last) : null;
  const silent = days.filter((d) => d.state === 'no_report');
  return {
    revenue, fixed, variable, profit, margin: profit !== null && revenue ? profit / revenue : null, unused: total((d) => d.unused),
    estimateFixed: days.reduce((sum, d) => sum + d.estimateFixed, 0), estimateVariable: days.reduce((sum, d) => sum + d.estimateVariable, 0), countedDays: counted.length, averageProfit: average(counted),
    best: ranked[0] ?? null, worst: ranked[ranked.length - 1] ?? null, lossDays: counted.filter((d) => d.profit < 0).length,
    noReportDays: silent.length, noReportCost: silent.reduce((sum, d) => sum + (d.fixed ?? 0) + (d.variable ?? 0), 0),
    notCompleteDays: days.filter((d) => d.state === 'not_complete').length, costIncompleteDays: days.filter((d) => d.costIncomplete).length, failedDays,
    trend: { state: lastAverage === null ? 'not_enough' : lastAverage < 0 ? 'negative' : 'positive', average: lastAverage, days: last.length },
  };
}

const pageOf = (days: ProfitDay[]): DailyProfitPage => ({
  projectName: SAMPLE_PROFIT_PROJECT.name, projectStart: '2026-09-14',
  currency: 'IDR', payAccess: 'full', projectCurrencyMismatch: false, groups: SAMPLE_COST_GROUPS, days, summary: sampleSummary(days),
  leftOut: { people: 2, machines: 1 }, advances: { count: 2, outstanding: 12_500_000 }, notInDailyProfit: { amount: 38_000_000, asOf: '2026-10-31' },
  notices: { rentalBillsWaiting: 1, billsWithoutDay: 1 },
});

/** An Executive: every amount (UJ-1). */
export const SAMPLE_PROFIT_PAGE: DailyProfitPage = pageOf(MONTH);

/** What the server leaves out of a day for a reader without the pay right: the unused amounts. Counts stay. */
const withoutPay = (day: ProfitDay): ProfitDay => ({
  ...day, unused: null, byGroup: Object.fromEntries(Object.entries(day.byGroup).map(([key, c]) => [key, { ...c, unused: null }])) as ProfitDay['byGroup'],
});
/** The Project Manager of the project: the same totals, no unused amount (REQ-29, INV-4). */
export const SAMPLE_PROFIT_PAGE_TOTAL: DailyProfitPage = {
  ...SAMPLE_PROFIT_PAGE, payAccess: 'total', days: MONTH.map(withoutPay), summary: { ...SAMPLE_PROFIT_PAGE.summary, unused: null }, advances: null,
};
/** One part of one day could not be read: that day has no profit and the period has no total (REQ-43). */
export const SAMPLE_PROFIT_PAGE_FAILED: DailyProfitPage = pageOf(MONTH.map((day) => (day.date === '2026-10-15'
  ? sampleDay(day.date, { ...inputOf(15), groups: { ...inputOf(15).groups, materials: { amount: null, failed: true } } }) : day)));
/** Too few days for a trend: the first three days of the month. */
export const SAMPLE_PROFIT_PAGE_SHORT: DailyProfitPage = { ...pageOf(MONTH.slice(0, 3)), leftOut: { people: 0, machines: 0 }, advances: null, notInDailyProfit: null, notices: { rentalBillsWaiting: 0, billsWithoutDay: 0 } };

export const SAMPLE_PROFIT_CHANGES: DailyProfitChange[] = [
  { id: 'c-1', projectId: 'p-a', date: '2026-10-14', settledAt: '2026-11-18T19:15:00+00:00', oldProfit: -14_000_000, newProfit: -13_500_000, amountsShown: true, causes: ['bill'], groups: [{ key: 'subcontractors', old: 32_000_000, new: 31_500_000 }] },
  { id: 'c-2', projectId: 'p-a', date: '2026-10-09', settledAt: '2026-10-12T19:15:00+00:00', oldProfit: 9_500_000, newProfit: 8_900_000, amountsShown: true, causes: ['record', 'setup'], groups: [{ key: 'people_day_hour', old: 4_600_000, new: 5_200_000 }] },
];
export const SAMPLE_PROFIT_CHANGES_TOTAL: DailyProfitChange[] = SAMPLE_PROFIT_CHANGES.map((c) => ({ ...c, oldProfit: null, newProfit: null, amountsShown: false, groups: [] }));

const record = (groupKey: CostGroupKey, kind: DayRecord['kind'], label: string, amount: number | null, over: Partial<DayRecord> = {}): DayRecord => ({
  groupKey, kind, recordId: `${kind}-${label.length}`, label, hours: null, amount, isEstimate: false, unused: false, missing: false, foreign: false, countedWithPurchase: false, ...over,
});
const OTHER_RECORDS: DayRecord[] = [
  record('machines_monthly', 'machine_use', 'Excavator EX-01', 4_100_000, { hours: 8 }),
  record('machines_day_hour', 'machine_use', 'Crane CR-02', 3_000_000, { hours: 6 }),
  record('subcontractors', 'progress', 'Pipe welding, 40 m', 31_500_000, { isEstimate: true }),
  record('fuel', 'stock_issue', 'Diesel, 125 L', 1_750_000),
  record('materials', 'receipt', 'Steel plate, 3 t', 7_400_000),
  record('expenses', 'expense', 'Site transport', 350_000),
];
const dayOf = (page: DailyProfitPage, date: string) => page.days.find((d) => d.date === date)!;
/** The 14th, opened by an Executive: people by name. */
export const SAMPLE_PROFIT_DAY: DailyProfitDay = {
  date: '2026-10-14', payAccess: 'full', cells: dayOf(SAMPLE_PROFIT_PAGE, '2026-10-14'),
  records: [
    record('people_monthly', 'attendance', 'Ayu Lestari', 2_500_000, { hours: 8 }),
    record('people_monthly', 'timesheet', 'Budi Santoso', 4_000_000, { hours: 8 }),
    record('people_day_hour', 'attendance', 'Rudi Hartono', 5_200_000, { hours: 9 }),
    ...OTHER_RECORDS,
  ],
  reports: [{ id: 'r-14', status: 'validated' }],
  changes: SAMPLE_PROFIT_CHANGES.slice(0, 1),
};
/** The 14th, opened by the Project Manager: one total for each people group and no name. */
export const SAMPLE_PROFIT_DAY_TOTAL: DailyProfitDay = {
  date: '2026-10-14', payAccess: 'total', cells: dayOf(SAMPLE_PROFIT_PAGE_TOTAL, '2026-10-14'),
  records: [
    record('people_monthly', 'people_total', '14 people', 6_500_000, { recordId: null }),
    record('people_day_hour', 'people_total', '20 people', 5_200_000, { recordId: null }),
    ...OTHER_RECORDS,
  ],
  reports: [{ id: 'r-14', status: 'validated' }],
  changes: SAMPLE_PROFIT_CHANGES_TOTAL.slice(0, 1),
};

const totalOf = (rows: ProjectLine[]): DailyProfitProjects['total'] => {
  const sum = (value: (row: ProjectLine) => number | null) => rows.reduce((all, row) => all + (value(row) ?? 0), 0);
  const [profit, revenue] = [sum((r) => r.profit), sum((r) => r.revenue)];
  return { profit, revenue, margin: revenue ? profit / revenue : null, lossDays: sum((r) => r.lossDays), notCompleteDays: sum((r) => r.notCompleteDays) };
};
const PROJECT_LINES: ProjectLine[] = [
  { projectId: 'p-b', projectName: SAMPLE_PROFIT_PROJECT_B.name, profit: -21_000_000, margin: -0.07, revenue: 300_000_000, lossDays: 9, trend: 'negative', notCompleteDays: 1, costIncompleteDays: 0 },
  {
    projectId: 'p-a', projectName: SAMPLE_PROFIT_PROJECT.name, profit: SAMPLE_PROFIT_PAGE.summary.profit, margin: SAMPLE_PROFIT_PAGE.summary.margin, revenue: SAMPLE_PROFIT_PAGE.summary.revenue,
    lossDays: SAMPLE_PROFIT_PAGE.summary.lossDays, trend: 'positive', notCompleteDays: SAMPLE_PROFIT_PAGE.summary.notCompleteDays, costIncompleteDays: SAMPLE_PROFIT_PAGE.summary.costIncompleteDays,
  },
];
/** Side by side, in the order of the server: a negative trend first, then most loss days (REQ-41). */
export const SAMPLE_PROFIT_PROJECTS: DailyProfitProjects = { currency: 'IDR', groups: SAMPLE_COST_GROUPS, managedOnly: false, rows: PROJECT_LINES, total: totalOf(PROJECT_LINES) };
/** A Project Manager reads only the projects they manage. */
export const SAMPLE_PROFIT_PROJECTS_MANAGED: DailyProfitProjects = {
  ...SAMPLE_PROFIT_PROJECTS, managedOnly: true, rows: PROJECT_LINES.slice(1), total: totalOf(PROJECT_LINES.slice(1)),
};
/** An organisation without a project the caller may read. */
export const SAMPLE_PROFIT_PROJECTS_EMPTY: DailyProfitProjects = { currency: 'IDR', groups: SAMPLE_COST_GROUPS, managedOnly: false, rows: [], total: { profit: null, revenue: null, margin: null, lossDays: 0, notCompleteDays: 0 } };
/** The same list with the days of each project, as the export reads it. */
export const SAMPLE_PROFIT_FILE: DailyProfitFile = {
  ...SAMPLE_PROFIT_PROJECTS, payAccess: 'full', rows: PROJECT_LINES.map((line) => ({ ...line, days: SAMPLE_PROFIT_PAGE.days })),
};

export const SAMPLE_LEFT_OUT: LeftOutList = {
  peopleCount: 2, machineCount: 1, peopleListed: true, machinesListed: true,
  people: [
    { id: 'w-1', name: 'Joko Susilo', code: 'EMP-104', reason: 'no_rate', records: 6 },
    { id: 'w-2', name: 'Sari Dewi', code: 'EMP-118', reason: 'no_record_no_home', records: 0 },
  ],
  machines: [{ id: 'm-1', name: 'Generator GN-03', code: 'GN-03', reason: 'no_cost_no_home', records: 0 }],
};
/** The HR Officer: the people are listed, the machines are counted only. */
export const SAMPLE_LEFT_OUT_PEOPLE_ONLY: LeftOutList = { ...SAMPLE_LEFT_OUT, machines: [], machinesListed: false };

export const SAMPLE_PROFIT_SETUP: DailyProfitSetup = {
  settings: { fuelMethod: 'stock', fuelItemIds: ['item-diesel'], erpOnlyAccounts: [], canEdit: true, erpConnected: false },
  groups: SAMPLE_COST_GROUPS, canEditGroups: true,
  fuelPrices: [{ id: 'fp-1', startsOn: '2026-10-01', pricePerLitre: 14_000, currency: 'IDR', daysUsed: 26 }],
};
