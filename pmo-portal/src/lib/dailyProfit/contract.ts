/**
 * Daily profit: the shapes the database answers with and the screens read. The functions are in migration 3271, each with its
 * input keys, its answer and its refusals. The server decides who sees money and computes every total, so no screen adds up a day.
 */
// WARNING: a runtime constant. Only the page module (pages/dailySales/dailyProfit/*) may import COST_GROUP_KEYS.
// Every other file uses `import type { CostGroupKey }` and the keys of the setup answer. A second lazy page that
// imports this file at run time turns it into one more JavaScript file, and the build is at its limit (File limit).
export const COST_GROUP_KEYS = [
  'people_monthly', 'machines_monthly', 'people_day_hour', 'machines_day_hour',
  'subcontractors', 'fuel', 'materials', 'expenses',
] as const;
export type CostGroupKey = (typeof COST_GROUP_KEYS)[number];
export type CostMark = 'fixed' | 'variable';
export type DayState = 'complete' | 'not_complete' | 'no_report' | 'non_working';

export interface CostGroupSetting { key: CostGroupKey; name: string | null; mark: CostMark }

export interface ForeignAmount {
  currency: string;             // e.g. 'USD'
  amount: number;               // in that currency. Never added to any profit
  equivalent: number | null;    // rupiah equivalent for information, from fx_rate_on. null when no rate exists
  rate: number | null;
  rateDate: string | null;
}

export interface GroupCell {
  amount: number | null;        // null when failed
  unused: number | null;        // null without the pay right, and 0 outside the two fixed groups
  unusedPeople: number | null;  // count of people without a field record. null outside people_monthly
  unusedMachines: number | null;
  estimate: number;             // part that waits for its bill
  missingCount: number;
  foreignCount: number;
  foreign: ForeignAmount[];
  failed: boolean;
  peopleCount: number | null;   // people groups only: head count behind the total. No hours for a reader without the pay right
}

export interface ProfitDay {
  date: string;                 // 'YYYY-MM-DD'
  working: boolean;
  state: DayState;
  costIncomplete: boolean;      // the one mark "Cost incomplete" (REQ-40): a record with no price or rate, a record in another currency, or revenue with no rate
  revenueMissingCount: number;  // lines of work with no rate (or in another currency). > 0 also sets costIncomplete. The screen says "a line of work has no rate"
  failed: boolean;              // REQ-43: no profit when true
  revenueValidated: number | null;
  revenueWaiting: number | null;
  fixed: number | null;
  variable: number | null;
  cost: number | null;          // fixed and variable together. null when a side could not be read
  unused: number | null;        // inside fixed. null without the pay right (INV-4). The counts stay in byGroup
  estimate: number;             // inside fixed and variable: estimateFixed plus estimateVariable
  estimateFixed: number;
  estimateVariable: number;
  foreign: ForeignAmount[];     // all groups together, for the line under the day
  profit: number | null;        // null when failed, when no report, or when state is not_complete and revenue is unread
  margin: number | null;        // null when revenue is 0
  expectedProfit: number | null;// only when state = 'not_complete'
  pendingCost: number | null;   // the cost of the records that wait, inside expectedProfit. null without an expected profit
  counted: boolean;             // true when the day is in best, worst, average, loss days and trend
  byGroup: Record<CostGroupKey, GroupCell>;   // people groups are totals only (REQ-29)
}

// A period total is null when a day of the period failed (failedDays says why), never a partial sum.
export interface ProfitSummary {
  revenue: number | null; fixed: number | null; variable: number | null; profit: number | null; margin: number | null;
  unused: number | null; estimateFixed: number; estimateVariable: number;
  countedDays: number; averageProfit: number | null;
  best: { date: string; profit: number } | null;
  worst: { date: string; profit: number } | null;
  lossDays: number;
  noReportDays: number; noReportCost: number;
  notCompleteDays: number; costIncompleteDays: number; failedDays: number;
  trend: { state: 'positive' | 'negative' | 'not_enough'; average: number | null; days: number };
}

export interface DailyProfitPage {
  projectName: string;
  projectStart: string | null;   // the start date of the project, null when none is set
  currency: string;
  payAccess: 'full' | 'total';
  projectCurrencyMismatch: boolean;
  groups: CostGroupSetting[];
  days: ProfitDay[];
  summary: ProfitSummary;
  leftOut: { people: number; machines: number };      // organisation wide counts (REQ-11)
  advances: { count: number; outstanding: number } | null;       // null when none or not readable
  notInDailyProfit: { amount: number; asOf: string } | null;     // REQ-44
  notices: { rentalBillsWaiting: number; billsWithoutDay: number }; // counts for two notices, see Known limits
}

export interface DayRecord {
  groupKey: CostGroupKey;
  kind: 'attendance' | 'timesheet' | 'machine_use' | 'stock_issue' | 'receipt' | 'payment'
      | 'expense' | 'progress' | 'fuel' | 'rent' | 'people_total' | 'machine_total';
  recordId: string | null;      // null on a total row
  label: string;                // made by the database. A person name only when payAccess = 'full'
  hours: number | null;
  amount: number | null;
  isEstimate: boolean;
  unused: boolean;
  missing: boolean;
  foreign: boolean;
  countedWithPurchase: boolean; // an expense line whose purchase carries the cost: no amount of its own, and no missing price
}
/** A site report of the day. Every status but 'validated' waits for validation. */
export interface DayReport { id: string; status: 'waiting_check' | 'submitted' | 'returned' | 'validated' }
export interface DailyProfitDay { date: string; payAccess: 'full' | 'total'; cells: ProfitDay; records: DayRecord[]; reports: DayReport[]; changes: DailyProfitChange[] }

export interface ProjectLine {
  projectId: string; projectName: string; profit: number | null; margin: number | null; revenue: number | null;
  lossDays: number; trend: 'positive' | 'negative' | 'not_enough'; notCompleteDays: number; costIncompleteDays: number;
}
// Ordered by the server: negative trend first, then most loss days. managedOnly = true for a Project Manager ("your projects")
export interface DailyProfitProjects {
  currency: string; groups: CostGroupSetting[]; rows: ProjectLine[]; managedOnly: boolean;
  total: { profit: number | null; revenue: number | null; margin: number | null; lossDays: number; notCompleteDays: number };
}
/** The list with the days of each project, for the export only (REQ-42). */
export interface DailyProfitFile extends Omit<DailyProfitProjects, 'rows'> { payAccess: 'full' | 'total'; rows: (ProjectLine & { days: ProfitDay[] })[] }

// Without the pay right the server returns oldProfit = null, newProfit = null and groups = [] (INV-4). Cause and date stay.
export interface DailyProfitChange {
  id: string; projectId: string; date: string; settledAt: string;
  oldProfit: number | null; newProfit: number | null; amountsShown: boolean;
  causes: ('bill' | 'record' | 'revenue' | 'setup')[];
  groups: { key: CostGroupKey; old: number; new: number }[];
}

export interface LeftOutList {
  peopleCount: number; machineCount: number;              // always returned
  people: { id: string; name: string; code: string; reason: 'no_rate' | 'no_rate_no_home' | 'no_record_no_home' | 'no_home' | 'uncharged_days'; records: number }[];   // no_home: for a reader without the pay right, who learns nothing about rates
  machines: { id: string; name: string; code: string; reason: 'no_cost' | 'no_cost_no_home' | 'no_record_no_home' | 'uncharged_days'; records: number }[];
  peopleListed: boolean; machinesListed: boolean;         // rows come back only for the right named in Access
}

/** What the reads ask for. Dates are 'YYYY-MM-DD'. */
export interface DailyProfitFilter { projectId: string; from: string; to: string }
export interface DailyProfitListFilter { from: string; to: string; projectIds?: string[] }

/** The answer of `get_daily_profit_setup`, for the Project setup cards. */
export interface DailyProfitSetup {
  settings: { fuelMethod: 'stock' | 'price'; fuelItemIds: string[]; erpOnlyAccounts: string[]; canEdit: boolean; erpConnected: boolean };
  groups: CostGroupSetting[];
  fuelPrices: { id: string; startsOn: string; pricePerLitre: number; currency: string; daysUsed: number }[];
  canEditGroups: boolean;                           // Admin
}

/** One home project of a person or a machine, newest start first. `projectId` null: no project from that day. */
export interface HomeProjectRow { id: string; projectId: string | null; projectName: string | null; startsOn: string; changedBy: string | null; changedAt: string }

/** One monthly cost of an owned machine, newest start first. `endsOn` null: still in force. */
export interface MonthlyCostRow { id: string; startsOn: string; endsOn: string | null; amount: number; currency: string }

/** The days of a machine or of fuel that one bill covers. Fuel names no machine. `check`: the days of a saved hourly rental check, which is changed there. */
export type BillCoverGroup = Extract<CostGroupKey, 'machines_monthly' | 'machines_day_hour' | 'fuel'>;
export interface BillCoverRow { id: string; invoiceId: string; groupKey: BillCoverGroup; assetId: string | null; assetCode: string | null; assetName: string | null; coverFrom: string; coverTo: string; check: boolean }

/** The home project part of the two imports: one answer for each row sent, in the order sent. */
export type HomeProjectImportReason = 'unknown_person' | 'vendor_worker' | 'unknown_project' | 'project_closed'
  | 'project_missing' | 'start_missing' | 'bad_start' | 'not_after_current' | 'no_right';
export interface HomeProjectImportRow { index: number; code: string; project_code: string | null; starts_on: string | null; new_person: boolean }
export interface HomeProjectImportAnswer {
  index: number; case: 'new' | 'changed' | 'unchanged' | 'refused'; reason: HomeProjectImportReason | null;
  earlier_project: string | null; ends_on: string | null; first_allowed: string | null;
}
