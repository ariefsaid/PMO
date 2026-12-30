/**
 * Daily sales: the contract of the two reads (design section 9, story #3953).
 *
 * This file is the one place that names the parameter and answer shapes of `daily_sales_page(p jsonb)` and
 * `daily_sales_totals(p jsonb)`. The database part follows it. Each function returns ONE jsonb value, so the API's
 * 1,000-row cut cannot truncate an answer. Money is revenue only (REQ-26): no cost figure exists in any answer.
 *
 * Money has three forms on a row (design section 9, "Money, and what a hidden cell carries"):
 *   1. the caller reads revenue on no project: no money key at all, and `money_access` is `none`;
 *   2. the caller reads revenue on some projects, this one is not one: `money_hidden: true` and no other money key;
 *   3. the caller reads revenue on this project: the five keys `rate`, `revenue`, `no_rate`, `stage_weight_pct` and
 *      `currency`, ALL present on EVERY such row. A value that is empty is an explicit `null`, never a missing key, so a
 *      server that strips nulls from its jsonb would break the form. `no_rate` is a boolean and `currency` a string.
 *      A report without lines takes the form of its project, with `rate`, `revenue` and `stage_weight_pct` null and
 *      `no_rate` false.
 *      The money of a form 3 row, complete. `rate` is the FULL catalogue rate of the rate id the line used, BEFORE the stage
 *      weight (a stage line shows Rp 1.250.000 beside "Las 60%"), and a contract rate has no stage and is shown as it is.
 *      `revenue` is authoritative: the screen shows it and never calculates it from the rate. This replaces the earlier
 *      design text that the weight is already inside the rate.
 *
 *        | line                                        | rate | revenue | no_rate |
 *        | item, quantity above 0, with a rate         | rate | revenue | false   |
 *        | item, quantity above 0, without a rate      | null | null    | true    |
 *        | item, quantity 0 (also a removed line)      | null | 0       | false   |
 *        | no quantity                                 | null | 0       | false   |
 *        | quantity above 0, no item                   | null | null    | false   |
 *        | no item, quantity 0                         | null | 0       | false   |
 *        | report without lines                        | null | null    | false   |
 *
 *      The screen draws a null as a dash and a number as a number. `stage_weight_pct` is a percentage above 0 up to 100
 *      (60 means 60%), taken from the weights in force on the work date, and null without a stage. `currency` is the
 *      currency of the work order.
 *
 * Money access is whole for an answer: `money_access` `none` means no row has a money key, and `some` means no row is in
 * form 1 (a row is form 2 or form 3). `parse.ts` refuses an answer that breaks this.
 *
 * Refusals: `daily_sales_page` and `daily_sales_totals` refuse a missing `from` or `to`, and a `from` after `to`, with
 * code 22023. They refuse a light account and a person who is not an active member with code 42501. The screen shows its
 * normal error state for both.
 *
 * Counting rule for both answers: every count (`lines_all`, `lines_readable`, `lines_hidden`, `status_counts`, the counts of a
 * figure and of a day, `not_checked_lines`) counts ROWS, and a report without lines is one row. The one exception is
 * `no_rate_lines`, which counts lines without a rate (a report without lines has none).
 */

/** The states of a listed report. A draft, an archived report and a replaced version are never listed (REQ-28). */
export const DAILY_SALES_STATUSES = ['waiting_check', 'submitted', 'returned', 'validated'] as const;
export type DailySalesStatus = (typeof DAILY_SALES_STATUSES)[number];

/** "In process" is every listed state that is not validated: not checked, not validated and returned together. */
export const DAILY_SALES_IN_PROCESS = 'in_process' as const;
export type DailySalesStatusFilter = DailySalesStatus | typeof DAILY_SALES_IN_PROCESS;

/** Largest page the server returns. The screen asks for 50, the export for this many. */
export const DAILY_SALES_MAX_LIMIT = 1000;

/**
 * The position after the last row of a page: the three values of the order `work_date` descending, `report_id`
 * descending, `position` ASCENDING. The cursor is EXCLUSIVE: the next page starts after this row.
 */
export interface DailySalesCursor {
  work_date: string;
  report_id: string;
  position: number;
}

/** What the person filters on. Every key is optional. `status` takes one state or `in_process`. */
export interface DailySalesFilter {
  /** First and last work date, inclusive, ISO days. Both are required and `from` is not after `to`. */
  from: string;
  to: string;
  project_ids?: string[];
  work_order_id?: string;
  foreman_person_id?: string;
  crew_id?: string;
  status?: DailySalesStatusFilter;
  /** Only lines whose item has no rate on the work date, on projects the caller reads money of. */
  no_rate?: boolean;
  /** Only projects the caller reads money of. Serves the link "Show my projects only". */
  money_only?: boolean;
}

/** `p` of `daily_sales_page`. No parameter sorts by money. */
export interface DailySalesPageParams extends DailySalesFilter {
  cursor?: DailySalesCursor | null;
  /** 1 to 1,000. The default is 50. */
  limit?: number;
}

/**
 * `p` of `daily_sales_totals`: the filter without `status` and `no_rate`. The totals ignore the view, so the figures,
 * the counts of the view menu and the finding line stay whole while a person walks the views. `daily_sales_page` and its
 * `lines_all` honour every key, so the export names the rows of the view.
 */
export type DailySalesTotalsParams = Omit<DailySalesFilter, 'status' | 'no_rate'>;

/**
 * One amount per currency. `lines` counts EVERY readable row of that currency in the figure, also a row without a rate or
 * with revenue 0. When the figure has readable rows, `amounts` always names their currencies, with amount 0 when nothing is
 * earned. PMO never adds two currencies. The org currency comes first.
 */
export interface DailySalesAmount { currency: string; amount: number; lines: number }

/** The value of an organisation column on a line, keyed by the column id (`extra`). */
export type DailySalesExtraValue = string | number | null;

/** The fields every row carries, whatever the caller may see of the money. */
export interface DailySalesRowBase {
  /** Null for a report in a listed state that has no line (REQ-38): one row with its own start and end time and its note. */
  line_id: string | null;
  report_id: string;
  /** Position of the line in its report, from 1 (the table's own numbering). A report without lines has position 0. */
  position: number;
  work_date: string;
  status: DailySalesStatus;
  /** A correction waits: the row shows the validated lines, marked (REQ-29). */
  correction_waiting: boolean;

  project_id: string;
  project_name: string;
  work_order_id: string;
  work_order_label: string;

  foreman_name: string | null;
  crew_name: string | null;
  start_time: string | null;
  end_time: string | null;

  contract_item_name: string | null;
  contract_item_code: string | null;
  /** The name of the stage of the item. The screen adds its weight. */
  stage_label: string | null;
  /** The activity text of a line without a contract item. */
  description: string | null;
  sub_area: string | null;
  scope_of_work: string | null;
  remark: string | null;
  /** The quantity the reporter sent. */
  reported_quantity: number | null;
  /** The checked quantity. Before the check it equals the reported quantity. 0 for a removed line (REQ-13). */
  quantity: number | null;
  unit: string | null;
  removed: boolean;
  /** A key for EVERY active column definition, null when empty. No key for an archived column. */
  extra: Record<string, DailySalesExtraValue>;

  /** Only on a row without a line: the note of the report. Its own times are `start_time` and `end_time`. */
  note: string | null;
}

/** Money form 3: the caller reads revenue on this project. All five keys, always. */
export interface DailySalesMoneyReadable {
  money_hidden?: undefined;
  rate: number | null;
  revenue: number | null;
  no_rate: boolean;
  stage_weight_pct: number | null;
  currency: string;
}
/** Money form 2: the caller reads revenue on some projects, not this one. This key and no other money key. */
export interface DailySalesMoneyHidden {
  money_hidden: true;
  rate?: undefined;
  revenue?: undefined;
  no_rate?: undefined;
  stage_weight_pct?: undefined;
  currency?: undefined;
}
/** Money form 1: the caller reads revenue on no project. No money key. */
export interface DailySalesMoneyNone {
  money_hidden?: undefined;
  rate?: undefined;
  revenue?: undefined;
  no_rate?: undefined;
  stage_weight_pct?: undefined;
  currency?: undefined;
}

export type DailySalesRow = DailySalesRowBase & (DailySalesMoneyReadable | DailySalesMoneyHidden | DailySalesMoneyNone);

/**
 * One date of the page, computed over the whole day, also when the day continues on the next page. Every filter key is
 * honoured, `status` and `no_rate` included: under a status filter only the amount of that state is non-empty (the other
 * state is an empty list), and the screen shows only that one. `days` of an answer is sorted by date, newest first.
 */
export interface DailySalesDay {
  work_date: string;
  lines_all: number;
  /** Money keys are absent when the caller reads revenue on no project. */
  lines_hidden?: number;
  lines_readable?: number;
  /** Absent when `lines_readable` is 0. Over readable lines only. */
  validated?: DailySalesAmount[];
  in_process?: DailySalesAmount[];
}

export interface DailySalesPageAnswer {
  /** `none`: the caller reads revenue on no project, and the no-money layout and columns apply. On every page. */
  money_access: DailySalesMoneyAccess;
  /** Projects with at least one row in the filter, EVERY filter key honoured (`status`, `no_rate` too). The project column shows when it is above 1 (REQ-35). */
  project_count: number;
  /** The active organisation column definitions, in order. The screen builds its columns and the file's columns from this answer. */
  columns: DailySalesColumnDef[];
  rows: DailySalesRow[];
  next_cursor: DailySalesCursor | null;
  days: DailySalesDay[];
  /** Rows of the whole filter. The export compares the rows it read with this count (REQ-37). */
  lines_all: number;
}

export type DailySalesColumnKind = 'text' | 'number' | 'choice';

/** An organisation column definition. Active ones only, in order. */
export interface DailySalesColumnDef {
  id: string;
  label: string;
  kind: DailySalesColumnKind;
  options: string[];
  sort_order: number;
}

export interface DailySalesFigure {
  lines_all: number;
  /** Money keys are absent when the caller reads revenue on no project. */
  lines_readable?: number;
  /** Absent when `lines_readable` is 0. A currency that only hidden projects use does not appear. */
  amounts?: DailySalesAmount[];
}

export type DailySalesMoneyAccess = 'none' | 'some';

export interface DailySalesTotalsAnswer {
  /** `none`: the caller reads revenue on no project, and the no-money layout applies. */
  money_access: DailySalesMoneyAccess;
  lines_all: number;
  /** Lines whose money the caller may see, and lines whose money is hidden. Absent for `none`. */
  lines_readable?: number;
  lines_hidden?: number;
  validated: DailySalesFigure;
  in_process: DailySalesFigure;
  /** Lines without a rate, on readable projects only. Absent for `none`. */
  no_rate_lines?: number;
  /** Rows of every project in the filter that wait for a check. */
  not_checked_lines: number;
  status_counts: Record<DailySalesStatus, number>;
}
