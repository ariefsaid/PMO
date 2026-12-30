import type {
  DailySalesColumnDef, DailySalesDay, DailySalesPageAnswer, DailySalesRow, DailySalesTotalsAnswer,
} from './contract';
import { DAILY_SALES_STATUSES } from './contract';

/**
 * The two answers are one jsonb value each. They come from the database as `unknown`, so each is checked here
 * once, before a screen reads it. A malformed answer throws: the screen then shows its error state and the export
 * writes no file (REQ-37), never a screen or a file built from a guess.
 */
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function fail(what: string): never {
  throw new Error(`Daily sales answer is malformed: ${what}.`);
}

const MONEY_KEYS = ['rate', 'revenue', 'no_rate', 'stage_weight_pct', 'currency'] as const;

function rowOf(value: unknown): DailySalesRow {
  if (!isObject(value)) return fail('a row is not an object');
  if (typeof value.report_id !== 'string' || typeof value.work_date !== 'string' || typeof value.project_id !== 'string') return fail('a row has no report, date or project');
  if (!(DAILY_SALES_STATUSES as readonly unknown[]).includes(value.status)) return fail('a row has an unknown status');
  if (typeof value.position !== 'number') return fail('a row has no position');
  const present = MONEY_KEYS.filter((key) => key in value);
  // Form 2 carries `money_hidden` and no other money key; form 3 carries all five; form 1 carries none (contract.ts).
  if (value.money_hidden === true ? present.length > 0 : present.length !== 0 && (present.length !== MONEY_KEYS.length || typeof value.currency !== 'string' || typeof value.no_rate !== 'boolean')) {
    return fail('a row has an incomplete or forbidden money form');
  }
  return value as unknown as DailySalesRow;
}

/** The money access of an answer rules every row: `none` has no money key anywhere, `some` has no row in form 1 (contract.ts). */
function checkAccess(access: 'none' | 'some', rows: DailySalesRow[]): void {
  for (const row of rows) {
    const hasMoney = row.money_hidden === true || MONEY_KEYS.some((key) => key in row);
    if (access === 'none' && hasMoney) return fail('money_access is none, and a row has a money key');
    if (access === 'some' && !hasMoney) return fail('money_access is some, and a row has no money form');
  }
}

function daysOf(value: unknown): DailySalesDay[] {
  if (!Array.isArray(value)) return fail('days is not a list');
  return value.map((day): DailySalesDay => {
    if (!isObject(day) || typeof day.work_date !== 'string' || typeof day.lines_all !== 'number') return fail('a day has no date or count');
    return day as unknown as DailySalesDay;
  });
}

export function parseDailySalesPage(data: unknown): DailySalesPageAnswer {
  if (!isObject(data)) return fail('the page is not an object');
  if (!Array.isArray(data.rows)) return fail('rows is not a list');
  if (typeof data.lines_all !== 'number') return fail('lines_all is missing');
  if (data.money_access !== 'none' && data.money_access !== 'some') return fail('money_access is missing');
  if (typeof data.project_count !== 'number') return fail('project_count is missing');
  if (!Array.isArray(data.columns)) return fail('columns is not a list');
  const cursor = data.next_cursor;
  if (cursor !== null && cursor !== undefined && !(isObject(cursor) && typeof cursor.work_date === 'string' && typeof cursor.report_id === 'string' && typeof cursor.position === 'number')) return fail('next_cursor is not a cursor');
  const rows = data.rows.map(rowOf);
  checkAccess(data.money_access, rows);
  return {
    money_access: data.money_access,
    project_count: data.project_count,
    columns: data.columns as DailySalesColumnDef[],
    rows,
    next_cursor: (cursor ?? null) as DailySalesPageAnswer['next_cursor'],
    days: daysOf(data.days ?? []),
    lines_all: data.lines_all,
  };
}

export function parseDailySalesTotals(data: unknown): DailySalesTotalsAnswer {
  if (!isObject(data)) return fail('the totals are not an object');
  if (data.money_access !== 'none' && data.money_access !== 'some') return fail('money_access is missing');
  if (typeof data.lines_all !== 'number' || !isObject(data.validated) || !isObject(data.in_process) || !isObject(data.status_counts)) return fail('counts are missing');
  return data as unknown as DailySalesTotalsAnswer;
}
