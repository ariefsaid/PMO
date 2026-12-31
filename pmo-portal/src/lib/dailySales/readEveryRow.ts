import { isNoReplyError } from '@/src/lib/classifyMutationError';
import { readEveryWindow } from '@/src/lib/export';
import { DAILY_SALES_MAX_LIMIT, type DailySalesCursor, type DailySalesFilter, type DailySalesPageAnswer, type DailySalesPageParams, type DailySalesRow } from './contract';

/**
 * The failure of an export (REQ-37). It says how many rows were read, how many the filter holds when the first page
 * said so, and why. No file is written when it is thrown.
 */
export type DailySalesExportFailure = 'connection' | 'count' | 'read';

export class DailySalesExportError extends Error {
  constructor(readonly rowsRead: number, readonly expected: number | null, readonly failure: DailySalesExportFailure, detail: string) {
    super(detail);
    this.name = 'DailySalesExportError';
  }
}

const COUNT_MISMATCH = 'The rows read are not the rows of the filter.';
// A lost connection is told by the shared helper (the shapes the browser and the Supabase client throw when no reply came), never by wording here.
const looksLikeConnection = (error: unknown) => error instanceof TypeError || isNoReplyError(error);

/**
 * Reads EVERY row of the filter, 1,000 rows a page by cursor (REQ-34). The first page names how many rows the filter
 * holds, and the rows read must equal that count at the end. A page that fails, or a count that differs, throws a
 * `DailySalesExportError`, so the caller writes nothing: the file holds every row or does not exist.
 */
export async function readEveryDailySalesRow(
  filter: DailySalesFilter,
  readPage: (params: DailySalesPageParams) => Promise<DailySalesPageAnswer>,
  /** The count the button named. When the first page itself fails, the message still gives "0 of this many" (REQ-37). */
  shownCount: number | null = null,
): Promise<DailySalesRow[]> {
  let cursor: DailySalesCursor | null = null;
  let expected: number | null = null;
  let read = 0;
  try {
    const rows = await readEveryWindow<DailySalesRow>(async () => {
      const page: DailySalesPageAnswer = await readPage({ ...filter, cursor, limit: DAILY_SALES_MAX_LIMIT });
      expected ??= page.lines_all;
      read += page.rows.length;
      cursor = page.next_cursor;
      return { rows: page.rows, hasMore: page.next_cursor !== null };
    });
    if (expected !== null && rows.length !== expected) throw new Error(COUNT_MISMATCH);
    return rows;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new DailySalesExportError(read, expected ?? shownCount, detail === COUNT_MISMATCH ? 'count' : looksLikeConnection(error) ? 'connection' : 'read', detail);
  }
}
