import { describe, it, expect, vi } from 'vitest';
import { DailySalesExportError, readEveryDailySalesRow } from './readEveryRow';
import type { DailySalesCursor, DailySalesPageAnswer, DailySalesPageParams, DailySalesRow } from './contract';
import { SAMPLE_PAGE_SOME } from './sampleAnswers';

const template = SAMPLE_PAGE_SOME.rows[0];
const FILTER = { from: '2026-10-01', to: '2026-10-31' };

/** A server of `total` rows that returns at most `limit` rows a page, by cursor. */
function serverOf(total: number, failAtPage?: number, reportedTotal = total) {
  const all: DailySalesRow[] = Array.from({ length: total }, (_, i) => ({ ...template, report_id: `r${String(i).padStart(5, '0')}`, position: 0, line_id: `l${i}` }));
  let pageNumber = 0;
  const read = vi.fn(async (p: DailySalesPageParams): Promise<DailySalesPageAnswer> => {
    pageNumber += 1;
    if (failAtPage === pageNumber) throw new TypeError('Failed to fetch');
    const start = p.cursor ? Number(p.cursor.report_id.slice(1)) + 1 : 0;
    const rows = all.slice(start, start + (p.limit ?? 50));
    const last = rows.at(-1);
    const next: DailySalesCursor | null = last && start + rows.length < total ? { work_date: last.work_date, report_id: last.report_id, position: 0 } : null;
    return { money_access: 'some', project_count: 1, columns: [], rows, next_cursor: next, days: [], lines_all: reportedTotal };
  });
  return { read, all };
}

describe('readEveryDailySalesRow (REQ-34, REQ-37)', () => {
  it('REQ-34 reads every row of a filter of more than 1,000 rows, in pages of 1,000', async () => {
    const { read, all } = serverOf(2500);
    const rows = await readEveryDailySalesRow(FILTER, read);
    expect(rows).toHaveLength(2500);
    expect(rows.map((r) => r.line_id)).toEqual(all.map((r) => r.line_id));
    expect(read).toHaveBeenCalledTimes(3);
    for (const [params] of read.mock.calls) expect(params.limit).toBe(1000);
    expect(read.mock.calls[0][0].cursor).toBeNull();
  });

  it('keeps the filter in every page it asks for', async () => {
    const { read } = serverOf(1500);
    await readEveryDailySalesRow({ ...FILTER, project_ids: ['p-a'], status: 'validated' }, read);
    for (const [params] of read.mock.calls) expect(params).toMatchObject({ project_ids: ['p-a'], status: 'validated' });
  });

  it('REQ-37 throws, so no file is written, when a page fails, and names the rows read and the reason', async () => {
    const { read } = serverOf(2500, 3);
    const error = await readEveryDailySalesRow(FILTER, read).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DailySalesExportError);
    expect(error).toMatchObject({ rowsRead: 2000, expected: 2500, failure: 'connection' });
  });

  it('REQ-37 throws when the rows read are not the rows the first page counted', async () => {
    const { read } = serverOf(1200, undefined, 1250);
    const error = await readEveryDailySalesRow(FILTER, read).catch((e: unknown) => e);
    expect(error).toMatchObject({ rowsRead: 1200, expected: 1250, failure: 'count' });
  });

  it('names a refused read as a read failure, not a lost connection', async () => {
    const read = vi.fn(async () => { throw new Error('permission denied'); });
    const error = await readEveryDailySalesRow(FILTER, read).catch((e: unknown) => e);
    expect(error).toMatchObject({ rowsRead: 0, expected: null, failure: 'read' });
  });

  it('REQ-37 a failed first page still gives the rows read, none, of the count the button named', async () => {
    const read = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const error = await readEveryDailySalesRow(FILTER, read, 1).catch((e: unknown) => e);
    expect(error).toMatchObject({ rowsRead: 0, expected: 1, failure: 'connection' });
  });

  it('an empty filter gives no rows and no error', async () => {
    const { read } = serverOf(0);
    expect(await readEveryDailySalesRow(FILTER, read)).toEqual([]);
  });
});
